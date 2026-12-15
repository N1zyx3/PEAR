import { createHash } from "node:crypto";
import { lookup } from "node:dns/promises";

import type { PrismaClient } from "@pear/db";
import {
  chatRoom,
  extractFirstUrl,
  isPrivateIp,
  isPublicHttpUrl,
  normalizeLinkUrl,
  RealtimeEvent,
  userRoom,
  type LinkPreviewDto,
} from "@pear/shared";

import { publishToRoom } from "./events";
import { toLinkPreviewDto } from "./link-preview-dto";
import { messageInclude, toMessageDto } from "./message-dto";
import { putObject } from "./media-storage";

const PREVIEW_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const PREVIEW_RETRY_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 3;
const MAX_HTML_BYTES = 512 * 1024;
const MAX_IMAGE_BYTES = 3 * 1024 * 1024;
const MAX_REDIRECTS = 3;
const FETCH_TIMEOUT_MS = 8_000;

const IMAGE_EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif",
};

interface FetchedPreview {
  title: string | null;
  description: string | null;
  siteName: string | null;
  imageKey: string | null;
  imageMime: string | null;
}

function previewHash(url: string): string {
  return createHash("sha256").update(url).digest("hex").slice(0, 40);
}

async function assertPublicHost(url: URL): Promise<void> {
  if (!isPublicHttpUrl(url.toString())) {
    throw new Error("Запрещённый адрес");
  }

  const addresses = await lookup(url.hostname, { all: true, verbatim: true });
  if (addresses.length === 0) {
    throw new Error("Хост не разрешается");
  }

  if (addresses.some((entry) => isPrivateIp(entry.address))) {
    throw new Error("Хост указывает на приватный адрес");
  }
}

async function readCapped(response: Response, limit: number): Promise<Buffer> {
  const reader = response.body?.getReader();
  if (!reader) {
    return Buffer.alloc(0);
  }

  const chunks: Buffer[] = [];
  let total = 0;

  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    if (!value) {
      continue;
    }

    total += value.length;
    if (total > limit) {
      await reader.cancel().catch(() => undefined);
      throw new Error("Ответ слишком большой");
    }
    chunks.push(Buffer.from(value));
  }

  return Buffer.concat(chunks);
}

async function safeFetch(
  rawUrl: string,
  accept: string,
): Promise<{ url: URL; response: Response }> {
  let current = new URL(rawUrl);

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    await assertPublicHost(current);

    const response = await fetch(current, {
      redirect: "manual",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: {
        accept,
        "user-agent": "PEAR-LinkPreview/1.0",
        "accept-language": "ru,en;q=0.8",
      },
    });

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      await response.body?.cancel().catch(() => undefined);
      if (!location) {
        throw new Error("Редирект без адреса");
      }
      current = new URL(location, current);
      if (!isPublicHttpUrl(current.toString())) {
        throw new Error("Редирект на запрещённый адрес");
      }
      continue;
    }

    return { url: current, response };
  }

  throw new Error("Слишком много редиректов");
}

function decodeHtml(value: string): string {
  return value
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&#x0*27;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, " ")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code: string) => String.fromCodePoint(parseInt(code, 16)));
}

function cleanText(value: string | null, limit: number): string | null {
  if (!value) {
    return null;
  }

  const text = decodeHtml(value)
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!text) {
    return null;
  }

  return text.length > limit ? `${text.slice(0, limit - 1).trimEnd()}…` : text;
}

function parseMetaAttributes(tag: string): Record<string, string> {
  const attributes: Record<string, string> = {};
  const pattern = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'>]+))/g;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(tag)) !== null) {
    const name = (match[1] ?? "").toLowerCase();
    attributes[name] = match[3] ?? match[4] ?? match[5] ?? "";
  }

  return attributes;
}

function extractMeta(html: string): Record<string, string> {
  const meta: Record<string, string> = {};
  const tagPattern = /<meta\b[^>]*>/gi;
  let match: RegExpExecArray | null;

  while ((match = tagPattern.exec(html)) !== null) {
    const attributes = parseMetaAttributes(match[0]);
    const key = (attributes.property ?? attributes.name ?? "").toLowerCase();
    const content = attributes.content;
    if (key && content && !(key in meta)) {
      meta[key] = content;
    }
  }

  return meta;
}

function extractTitle(html: string): string | null {
  const match = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  return match?.[1] ? match[1] : null;
}

async function fetchPreviewImage(
  rawUrl: string,
  urlHash: string,
): Promise<{ key: string; mime: string } | null> {
  const normalized = normalizeLinkUrl(rawUrl);
  if (!normalized || !isPublicHttpUrl(normalized)) {
    return null;
  }

  try {
    const { response } = await safeFetch(normalized, "image/*");
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      return null;
    }

    const mime = (response.headers.get("content-type") ?? "").split(";")[0]?.trim().toLowerCase();
    const extension = mime ? IMAGE_EXTENSIONS[mime] : undefined;
    if (!mime || !extension) {
      await response.body?.cancel().catch(() => undefined);
      return null;
    }

    const body = await readCapped(response, MAX_IMAGE_BYTES);
    if (body.length === 0) {
      return null;
    }

    const key = `link-previews/${urlHash}.${extension}`;
    await putObject({ key, body, contentType: mime });
    return { key, mime };
  } catch (error) {
    console.warn(
      `[link-preview] image fetch failed for ${normalized}:`,
      error instanceof Error ? error.message : error,
    );
    return null;
  }
}

async function fetchPreview(url: string, urlHash: string): Promise<FetchedPreview> {
  const { url: finalUrl, response } = await safeFetch(url, "text/html,application/xhtml+xml");

  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error(`Сайт ответил HTTP ${response.status}`);
  }

  const contentType = response.headers.get("content-type") ?? "";
  if (contentType && !/text\/html|application\/xhtml\+xml/i.test(contentType)) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error("Ссылка ведёт не на HTML-страницу");
  }

  const html = (await readCapped(response, MAX_HTML_BYTES)).toString("utf8");
  const meta = extractMeta(html);

  const imageSource = meta["og:image"] ?? meta["og:image:url"] ?? meta["twitter:image"] ?? null;
  let image: { key: string; mime: string } | null = null;

  if (imageSource) {
    try {
      image = await fetchPreviewImage(new URL(imageSource, finalUrl).toString(), urlHash);
    } catch {
      image = null;
    }
  }

  return {
    title: cleanText(meta["og:title"] ?? meta["twitter:title"] ?? extractTitle(html), 200),
    description: cleanText(
      meta["og:description"] ?? meta["description"] ?? meta["twitter:description"] ?? null,
      400,
    ),
    siteName: cleanText(meta["og:site_name"] ?? finalUrl.hostname, 120),
    imageKey: image?.key ?? null,
    imageMime: image?.mime ?? null,
  };
}

/**
 * Links a message to its cached preview, or queues a PENDING preview for the
 * worker. Called after the message transaction commits; never throws so a
 * slow or hostile site cannot fail message delivery.
 */
export async function queueLinkPreviewForMessage(
  db: PrismaClient,
  input: {
    messageId: string;
    chatId: string;
    authorId: string;
    contentText: string;
    scheduled: boolean;
  },
): Promise<void> {
  try {
    const url = extractFirstUrl(input.contentText);
    if (!url || !isPublicHttpUrl(url)) {
      return;
    }

    const urlHash = previewHash(url);
    const now = new Date();
    let preview = await db.linkPreview.findUnique({ where: { urlHash } });

    if (!preview) {
      try {
        preview = await db.linkPreview.create({
          data: {
            urlHash,
            url,
            status: "PENDING",
            expiresAt: new Date(now.getTime() + PREVIEW_TTL_MS),
          },
        });
      } catch {
        // A concurrent send created the same URL cache row first.
        preview = await db.linkPreview.findUniqueOrThrow({ where: { urlHash } });
      }
    } else if (preview.status === "READY" && preview.expiresAt.getTime() <= now.getTime()) {
      preview = await db.linkPreview.update({
        where: { id: preview.id },
        data: {
          status: "PENDING",
          attempts: 0,
          error: null,
          fetchedAt: now,
          expiresAt: new Date(now.getTime() + PREVIEW_TTL_MS),
        },
      });
    }

    await db.message.update({
      where: { id: input.messageId },
      data: { linkPreviewId: preview.id },
    });

    if (preview.status !== "READY") {
      return;
    }

    const message = await db.message.findUnique({
      where: { id: input.messageId },
      include: messageInclude,
    });

    if (!message) {
      return;
    }

    await publishToRoom(
      input.scheduled ? userRoom(input.authorId) : chatRoom(input.chatId),
      RealtimeEvent.MessageUpdated,
      toMessageDto(message, input.authorId),
    );
  } catch (error) {
    console.error(
      "[link-preview] failed to queue preview:",
      error instanceof Error ? error.message : error,
    );
  }
}

async function publishPreviewToMessages(
  db: PrismaClient,
  previewId: string,
  preview: LinkPreviewDto | null,
): Promise<void> {
  const messages = await db.message.findMany({
    where: { linkPreviewId: previewId },
    select: { id: true, chatId: true, authorId: true, sentAt: true },
  });

  for (const message of messages) {
    await publishToRoom(
      message.sentAt ? chatRoom(message.chatId) : userRoom(message.authorId),
      RealtimeEvent.LinkPreviewUpdated,
      { chatId: message.chatId, messageId: message.id, preview },
    );
  }
}

/** Worker step: fetches queued previews one batch at a time. */
export async function processPendingLinkPreviews(db: PrismaClient): Promise<number> {
  const candidates = await db.linkPreview.findMany({
    where: { status: "PENDING", attempts: { lt: MAX_ATTEMPTS } },
    orderBy: { fetchedAt: "asc" },
    take: 3,
  });

  let processed = 0;

  for (const candidate of candidates) {
    const claimed = await db.linkPreview.updateMany({
      where: { id: candidate.id, status: "PENDING", attempts: candidate.attempts },
      data: { attempts: { increment: 1 } },
    });

    if (claimed.count === 0) {
      continue;
    }

    try {
      const fetched = await fetchPreview(candidate.url, candidate.urlHash);
      const updated = await db.linkPreview.update({
        where: { id: candidate.id },
        data: {
          ...fetched,
          status: "READY",
          error: null,
          fetchedAt: new Date(),
          expiresAt: new Date(Date.now() + PREVIEW_TTL_MS),
        },
      });

      await publishPreviewToMessages(db, updated.id, toLinkPreviewDto(updated));
      processed += 1;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Ошибка загрузки";
      const attempts = candidate.attempts + 1;
      await db.linkPreview.update({
        where: { id: candidate.id },
        data: {
          status: attempts >= MAX_ATTEMPTS ? "FAILED" : "PENDING",
          error: message.slice(0, 500),
          fetchedAt: new Date(),
          expiresAt: new Date(Date.now() + PREVIEW_RETRY_MS),
        },
      });
      processed += 1;
    }
  }

  return processed;
}
