import { timingSafeEqual } from "node:crypto";

import { getPrisma } from "@pear/db";
import { getServerEnv } from "@pear/shared";

import { cleanupOrphanAttachments } from "@/server/media-cleanup";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function matchesSecret(provided: string, expected: string): boolean {
  const left = Buffer.from(provided);
  const right = Buffer.from(expected);

  return left.length === right.length && timingSafeEqual(left, right);
}

export async function POST(request: Request): Promise<Response> {
  const env = getServerEnv();

  if (!env.MEDIA_CLEANUP_SECRET) {
    return Response.json(
      { error: "MEDIA_CLEANUP_SECRET is not configured" },
      { status: 503 },
    );
  }

  const header = request.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";

  if (!token || !matchesSecret(token, env.MEDIA_CLEANUP_SECRET)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const result = await cleanupOrphanAttachments(getPrisma());
  return Response.json(result, { headers: { "cache-control": "no-store" } });
}
