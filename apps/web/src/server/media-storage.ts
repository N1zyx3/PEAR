import { createWriteStream } from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
  type GetObjectCommandOutput,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { getServerEnv } from "@pear/shared";

let storageClient: S3Client | undefined;
let signingClient: S3Client | undefined;

function createClient(endpoint: string): S3Client {
  const env = getServerEnv();

  return new S3Client({
    region: env.S3_REGION,
    endpoint,
    forcePathStyle: true,
    credentials: {
      accessKeyId: env.S3_ACCESS_KEY,
      secretAccessKey: env.S3_SECRET_KEY,
    },
  });
}

/** Internal endpoint used for server-side reads and writes. */
export function getStorageClient(): S3Client {
  storageClient ??= createClient(getServerEnv().S3_ENDPOINT);
  return storageClient;
}

/**
 * Presigned URLs must be signed for the exact host the browser will call.
 * In production that is usually a public media domain in front of MinIO.
 */
export function getSigningClient(): S3Client {
  const env = getServerEnv();
  signingClient ??= createClient(env.S3_PUBLIC_URL ?? env.S3_ENDPOINT);
  return signingClient;
}

function bucket(): string {
  return getServerEnv().S3_BUCKET;
}

export async function createPresignedUpload(input: {
  key: string;
  mime: string;
  expiresInSeconds: number;
}): Promise<string> {
  const command = new PutObjectCommand({
    Bucket: bucket(),
    Key: input.key,
    ContentType: input.mime,
  });

  return getSignedUrl(getSigningClient(), command, { expiresIn: input.expiresInSeconds });
}

export async function createPresignedDownload(input: {
  key: string;
  fileName: string | null;
  expiresInSeconds: number;
}): Promise<string> {
  const command = new GetObjectCommand({
    Bucket: bucket(),
    Key: input.key,
    ResponseContentDisposition: input.fileName
      ? `attachment; filename*=UTF-8''${encodeURIComponent(input.fileName)}`
      : "attachment",
  });

  return getSignedUrl(getSigningClient(), command, { expiresIn: input.expiresInSeconds });
}

export async function putObject(input: {
  key: string;
  body: Buffer | Uint8Array;
  contentType: string;
}): Promise<void> {
  await getStorageClient().send(
    new PutObjectCommand({
      Bucket: bucket(),
      Key: input.key,
      Body: input.body,
      ContentType: input.contentType,
    }),
  );
}

export async function deleteObject(key: string): Promise<void> {
  try {
    await getStorageClient().send(new DeleteObjectCommand({ Bucket: bucket(), Key: key }));
  } catch (error) {
    console.error(`[media] failed to delete object ${key}`, error);
  }
}

export async function deleteObjects(keys: readonly (string | null | undefined)[]): Promise<void> {
  await Promise.all(
    keys.filter((key): key is string => Boolean(key)).map((key) => deleteObject(key)),
  );
}

export async function headObject(
  key: string,
): Promise<{ size: number; contentType: string | null } | null> {
  try {
    const result = await getStorageClient().send(
      new HeadObjectCommand({ Bucket: bucket(), Key: key }),
    );

    return {
      size: result.ContentLength ?? 0,
      contentType: result.ContentType ?? null,
    };
  } catch (error) {
    if ((error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode === 404) {
      return null;
    }

    throw error;
  }
}

export async function getObject(
  key: string,
  options: { range?: string | null } = {},
): Promise<GetObjectCommandOutput> {
  return getStorageClient().send(
    new GetObjectCommand({
      Bucket: bucket(),
      Key: key,
      Range: options.range ?? undefined,
    }),
  );
}

export async function downloadObjectToFile(key: string, destination: string): Promise<number> {
  const object = await getObject(key);

  if (!object.Body) {
    throw new Error("Storage returned an empty object");
  }

  await pipeline(object.Body as Readable, createWriteStream(destination));
  return object.ContentLength ?? 0;
}

/** Converts the SDK body stream into a Web stream accepted by Response. */
export function bodyToWebStream(output: GetObjectCommandOutput): ReadableStream {
  return Readable.toWeb(output.Body as Readable) as ReadableStream;
}
