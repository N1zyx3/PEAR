import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import type { Prisma, PrismaClient } from "@pear/db";
import {
  getServerEnv,
  isAllowedMediaMime,
  mediaLimitBytes,
  normalizeMime,
  type MediaKind,
} from "@pear/shared";
import { encode as encodeBlurhash } from "blurhash";
import ffmpegStatic from "ffmpeg-static";
import { fileTypeFromFile } from "file-type";
import { parseFile, TrackType } from "music-metadata";
import sharp from "sharp";

import { deleteObject, downloadObjectToFile, putObject } from "./media-storage";

const FFMPEG_TIMEOUT_MS = 120_000;
const WAVEFORM_BUCKETS = 96;
const MAX_WAVEFORM_SECONDS = 600;

type AttachmentEntity = Prisma.AttachmentGetPayload<Record<string, never>>;

export class MediaProcessingError extends Error {}

export function mediaLimits(): Record<MediaKind, number> {
  const env = getServerEnv();

  return {
    IMAGE: env.MEDIA_MAX_IMAGE_MB * 1024 * 1024,
    VIDEO: env.MEDIA_MAX_VIDEO_MB * 1024 * 1024,
    AUDIO: env.MEDIA_MAX_AUDIO_MB * 1024 * 1024,
    VOICE: env.MEDIA_MAX_VOICE_MB * 1024 * 1024,
    FILE: env.MEDIA_MAX_FILE_MB * 1024 * 1024,
  };
}

export function limitForKind(kind: MediaKind): number {
  return mediaLimitBytes(kind, mediaLimits());
}

const EXTENSION_BY_MIME: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/avif": "avif",
  "image/gif": "gif",
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
  "audio/mpeg": "mp3",
  "audio/mp4": "m4a",
  "audio/webm": "webm",
  "audio/ogg": "ogg",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/flac": "flac",
};

export function extensionForMime(mime: string): string {
  return EXTENSION_BY_MIME[normalizeMime(mime)] ?? "bin";
}

export function sanitizeFileName(value: string | null | undefined): string | null {
  if (!value) {
    return null;
  }

  const cleaned = value
    .replace(/[/\\]/g, "_")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, 180);

  return cleaned.length > 0 ? cleaned : null;
}

function objectKey(prefix: string, name: string, extension: string): string {
  return `${prefix}/${name}.${extension}`;
}

export function pendingObjectKey(token: string, mime: string, fileName: string | null): string {
  const extension = fileName?.split(".").pop()?.toLowerCase();
  return `uploads/${token}.${extension && /^[a-z0-9]{1,10}$/.test(extension) ? extension : extensionForMime(mime)}`;
}

interface FfmpegResult {
  stdout: Buffer;
  stderr: string;
}

function runFfmpeg(
  args: readonly string[],
  maxStdoutBytes = 32 * 1024 * 1024,
): Promise<FfmpegResult> {
  const binary = typeof ffmpegStatic === "string" ? ffmpegStatic : null;

  if (!binary) {
    return Promise.reject(new MediaProcessingError("ffmpeg недоступен на этой платформе"));
  }

  return new Promise((resolve, reject) => {
    const child = spawn(binary, [...args], { stdio: ["ignore", "pipe", "pipe"] });
    const chunks: Buffer[] = [];
    let total = 0;
    let stderr = "";
    let settled = false;

    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      finish(new MediaProcessingError("Обработка медиа превысила лимит времени"));
    }, FFMPEG_TIMEOUT_MS);

    function finish(error: Error | null, result?: FfmpegResult) {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      if (error) {
        reject(error);
      } else {
        resolve(result!);
      }
    }

    child.stdout.on("data", (chunk: Buffer) => {
      total += chunk.length;
      if (total > maxStdoutBytes) {
        child.kill("SIGKILL");
        finish(new MediaProcessingError("Выход ffmpeg превысил допустимый размер"));
        return;
      }
      chunks.push(chunk);
    });

    child.stderr.on("data", (chunk: Buffer) => {
      stderr = `${stderr}${chunk.toString("utf8")}`.slice(-8_000);
    });

    child.on("error", (error) => finish(error));
    child.on("close", (code) => {
      if (code !== 0) {
        finish(new MediaProcessingError(stderr.trim() || `ffmpeg завершился с кодом ${code}`));
        return;
      }
      finish(null, { stdout: Buffer.concat(chunks), stderr });
    });
  });
}

async function extractVideoPoster(file: string): Promise<Buffer | null> {
  for (const position of ["1", "0"]) {
    try {
      const result = await runFfmpeg([
        "-v",
        "error",
        "-ss",
        position,
        "-i",
        file,
        "-frames:v",
        "1",
        "-f",
        "image2pipe",
        "-vcodec",
        "png",
        "pipe:1",
      ]);

      if (result.stdout.length > 0) {
        return result.stdout;
      }
    } catch {
      // A broken/unsupported codec should not fail the whole upload.
    }
  }

  return null;
}

async function computeWaveform(file: string): Promise<number[] | null> {
  try {
    const result = await runFfmpeg(
      [
        "-v",
        "error",
        "-i",
        file,
        "-t",
        String(MAX_WAVEFORM_SECONDS),
        "-ac",
        "1",
        "-ar",
        "8000",
        "-f",
        "s16le",
        "pipe:1",
      ],
      20 * 1024 * 1024,
    );

    const samples = Math.floor(result.stdout.length / 2);
    if (samples < WAVEFORM_BUCKETS) {
      return null;
    }

    const peaks: number[] = [];
    for (let bucket = 0; bucket < WAVEFORM_BUCKETS; bucket += 1) {
      const start = Math.floor((bucket * samples) / WAVEFORM_BUCKETS);
      const end = Math.floor(((bucket + 1) * samples) / WAVEFORM_BUCKETS);
      let peak = 0;

      for (let index = start; index < end; index += 1) {
        const value = Math.abs(result.stdout.readInt16LE(index * 2));
        if (value > peak) {
          peak = value;
        }
      }

      peaks.push(Math.min(1, peak / 32_768));
    }

    return peaks;
  } catch {
    return null;
  }
}

async function readDurationAndDimensions(file: string): Promise<{
  durationMs: number | null;
  width: number | null;
  height: number | null;
}> {
  try {
    const metadata = await parseFile(file, { duration: true });
    const duration = metadata.format.containerDuration ?? metadata.format.duration ?? null;
    const videoTrack = metadata.format.trackInfo?.find((track) => track.type === TrackType.video);
    const video = videoTrack?.video;

    return {
      durationMs: duration && Number.isFinite(duration) ? Math.round(duration * 1000) : null,
      width: video?.pixelWidth ?? null,
      height: video?.pixelHeight ?? null,
    };
  } catch {
    return { durationMs: null, width: null, height: null };
  }
}

async function processImage(
  attachment: AttachmentEntity,
  file: string,
): Promise<Partial<AttachmentEntity>> {
  const full = await sharp(file)
    .rotate()
    .resize({ width: 2560, height: 2560, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 84 })
    .toBuffer({ resolveWithObject: true });

  const thumbnail = await sharp(full.data)
    .resize({ width: 480, height: 480, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 76 })
    .toBuffer({ resolveWithObject: true });

  const placeholder = await sharp(full.data)
    .resize(32, 32, { fit: "inside" })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const blurhash = encodeBlurhash(
    new Uint8ClampedArray(placeholder.data),
    placeholder.info.width,
    placeholder.info.height,
    4,
    3,
  );

  const storageKey = objectKey("media", attachment.id, "webp");
  const thumbnailKey = objectKey("thumbs", attachment.id, "webp");

  await Promise.all([
    putObject({ key: storageKey, body: full.data, contentType: "image/webp" }),
    putObject({ key: thumbnailKey, body: thumbnail.data, contentType: "image/webp" }),
    deleteObject(attachment.storageKey),
  ]);

  return {
    storageKey,
    thumbnailKey,
    mime: "image/webp",
    size: full.info.size,
    width: full.info.width,
    height: full.info.height,
    blurhash,
  };
}

async function processVideo(
  attachment: AttachmentEntity,
  file: string,
): Promise<Partial<AttachmentEntity>> {
  const details = await readDurationAndDimensions(file);
  const poster = await extractVideoPoster(file);

  if (!poster) {
    return details;
  }

  const thumbnail = await sharp(poster)
    .resize({ width: 720, height: 720, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 76 })
    .toBuffer({ resolveWithObject: true });

  const thumbnailKey = objectKey("thumbs", attachment.id, "webp");
  await putObject({ key: thumbnailKey, body: thumbnail.data, contentType: "image/webp" });

  return { ...details, thumbnailKey };
}

async function processAudio(
  attachment: AttachmentEntity,
  file: string,
): Promise<Partial<AttachmentEntity>> {
  const details = await readDurationAndDimensions(file);
  const waveform = await computeWaveform(file);

  if (!waveform) {
    return details;
  }

  const waveformKey = objectKey("waveforms", attachment.id, "json");
  await putObject({
    key: waveformKey,
    body: Buffer.from(JSON.stringify({ peaks: waveform })),
    contentType: "application/json",
  });

  return { ...details, waveformKey };
}

/**
 * Downloads an uploaded object, validates it by magic bytes, normalises it and
 * stores derived assets. Runs synchronously in the web process for now; the
 * same function is ready to be moved into a BullMQ worker later.
 */
export async function processAttachment(
  db: PrismaClient,
  attachment: AttachmentEntity,
): Promise<AttachmentEntity> {
  const limit = limitForKind(attachment.kind);
  if (attachment.size > limit) {
    throw new MediaProcessingError("Файл превышает допустимый размер");
  }

  const directory = await mkdtemp(path.join(tmpdir(), "pear-media-"));
  const file = path.join(directory, `upload.${extensionForMime(attachment.mime)}`);

  try {
    await downloadObjectToFile(attachment.storageKey, file);

    const detected = await fileTypeFromFile(file);
    const mime = normalizeMime(detected?.mime ?? attachment.mime);

    if (!isAllowedMediaMime(attachment.kind, mime)) {
      throw new MediaProcessingError(
        `Недопустимый тип файла: ${detected?.mime ?? attachment.mime}`,
      );
    }

    if (attachment.kind !== "FILE" && !detected) {
      throw new MediaProcessingError("Не удалось распознать формат файла");
    }

    let derived: Partial<AttachmentEntity> = {};

    switch (attachment.kind) {
      case "IMAGE":
        derived = await processImage(attachment, file);
        break;
      case "VIDEO":
        derived = await processVideo(attachment, file);
        break;
      case "AUDIO":
      case "VOICE":
        derived = await processAudio(attachment, file);
        break;
      case "FILE":
        derived = { mime };
        break;
    }

    return db.attachment.update({
      where: { id: attachment.id },
      data: {
        ...derived,
        mime: derived.mime ?? mime,
        status: "READY",
      },
    });
  } catch (error) {
    await db.attachment
      .update({ where: { id: attachment.id }, data: { status: "FAILED" } })
      .catch(() => undefined);
    await deleteObject(attachment.storageKey);

    if (error instanceof MediaProcessingError) {
      throw error;
    }

    console.error("[media] processing failed", error);
    throw new MediaProcessingError("Не удалось обработать вложение");
  } finally {
    await rm(directory, { recursive: true, force: true }).catch(() => undefined);
  }
}
