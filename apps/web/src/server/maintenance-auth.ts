import { timingSafeEqual } from "node:crypto";

import { getServerEnv } from "@pear/shared";

function matchesSecret(provided: string, expected: string): boolean {
  const left = Buffer.from(provided);
  const right = Buffer.from(expected);

  return left.length === right.length && timingSafeEqual(left, right);
}

/**
 * Guards worker-triggered endpoints with the shared MAINTENANCE_SECRET.
 * Returns a ready-to-send error response, or null when the request is allowed.
 */
export function authorizeMaintenance(request: Request): Response | null {
  const env = getServerEnv();

  if (!env.MAINTENANCE_SECRET) {
    return Response.json({ error: "MAINTENANCE_SECRET is not configured" }, { status: 503 });
  }

  const header = request.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";

  if (!token || !matchesSecret(token, env.MAINTENANCE_SECRET)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  return null;
}
