import { auth } from "@/server/auth";
import { getPrisma } from "@pear/db";

import { bodyToWebStream, getObject } from "@/server/media-storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Link preview images are re-hosted in S3 and served from our own origin, so
 * the browser never contacts external hosts. Only authenticated sessions may
 * read them; the image itself is public OG data.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ previewId: string }> },
): Promise<Response> {
  const session = await auth.api.getSession({ headers: request.headers });

  if (!session?.user) {
    return new Response("Unauthorized", { status: 401 });
  }

  const { previewId } = await params;
  const preview = await getPrisma().linkPreview.findUnique({
    where: { id: previewId },
    select: { imageKey: true, imageMime: true, status: true },
  });

  if (!preview || preview.status !== "READY" || !preview.imageKey) {
    return new Response("Not found", { status: 404 });
  }

  const object = await getObject(preview.imageKey);

  if (!object.Body) {
    return new Response("Not found", { status: 404 });
  }

  const headers = new Headers({
    "content-type": preview.imageMime ?? object.ContentType ?? "application/octet-stream",
    "cache-control": "private, max-age=86400",
    "x-content-type-options": "nosniff",
    "content-disposition": "inline",
  });

  if (object.ContentLength !== undefined) {
    headers.set("content-length", String(object.ContentLength));
  }
  if (object.ETag) {
    headers.set("etag", object.ETag);
  }

  return new Response(bodyToWebStream(object), { status: 200, headers });
}
