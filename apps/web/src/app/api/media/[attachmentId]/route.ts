import { auth } from "@/server/auth";
import { getPrisma } from "@pear/db";

import { bodyToWebStream, getObject } from "@/server/media-storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function contentDisposition(fileName: string | null, inline: boolean): string {
  if (!fileName) {
    return inline ? "inline" : "attachment";
  }

  const encoded = encodeURIComponent(fileName);
  return `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encoded}`;
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ attachmentId: string }> },
): Promise<Response> {
  const session = await auth.api.getSession({ headers: request.headers });

  if (!session?.user) {
    return new Response("Unauthorized", { status: 401 });
  }

  const { attachmentId } = await params;
  const db = getPrisma();
  const attachment = await db.attachment.findUnique({
    where: { id: attachmentId },
    include: {
      message: {
        select: {
          chat: {
            select: {
              id: true,
              workspaceId: true,
              type: true,
              isPrivate: true,
              members: {
                where: { userId: session.user.id },
                select: { userId: true },
              },
            },
          },
        },
      },
    },
  });

  if (!attachment || attachment.status !== "READY") {
    return new Response("Not found", { status: 404 });
  }

  if (attachment.message) {
    const chat = attachment.message.chat;
    const member = chat.members.length > 0;
    const publicChannel = chat.type === "CHANNEL" && !chat.isPrivate;

    if (!member && !publicChannel) {
      return new Response("Forbidden", { status: 403 });
    }

    if (chat.workspaceId) {
      const membership = await db.membership.findFirst({
        where: { userId: session.user.id, workspaceId: chat.workspaceId },
        select: { id: true },
      });

      if (!membership) {
        return new Response("Forbidden", { status: 403 });
      }
    }
  } else if (attachment.uploaderId !== session.user.id) {
    return new Response("Forbidden", { status: 403 });
  }

  const url = new URL(request.url);
  const variant = url.searchParams.get("variant");
  const download = url.searchParams.get("download") === "1";

  let key: string | null = attachment.storageKey;
  let contentType = attachment.mime;
  let inline = attachment.kind !== "FILE";

  if (variant === "thumb") {
    key = attachment.thumbnailKey;
    contentType = "image/webp";
    inline = true;
  } else if (variant === "waveform") {
    key = attachment.waveformKey;
    contentType = "application/json";
    inline = true;
  }

  if (!key) {
    return new Response("Not found", { status: 404 });
  }

  if (download || attachment.kind === "FILE") {
    inline = false;
  }

  const range = request.headers.get("range");
  const object = await getObject(key, { range });

  if (!object.Body) {
    return new Response("Not found", { status: 404 });
  }

  const headers = new Headers({
    "content-type": object.ContentType ?? contentType,
    "cache-control": "private, max-age=3600",
    "x-content-type-options": "nosniff",
    "content-disposition": contentDisposition(
      download || attachment.kind === "FILE" ? attachment.fileName : null,
      inline,
    ),
    "accept-ranges": "bytes",
  });

  if (object.ContentLength !== undefined) {
    headers.set("content-length", String(object.ContentLength));
  }
  if (object.ContentRange) {
    headers.set("content-range", object.ContentRange);
  }
  if (object.ETag) {
    headers.set("etag", object.ETag);
  }

  return new Response(bodyToWebStream(object), {
    status: object.ContentRange ? 206 : 200,
    headers,
  });
}
