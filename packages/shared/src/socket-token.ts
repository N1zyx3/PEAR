import { createHmac, timingSafeEqual } from "node:crypto";

import type { SocketAuthTokenPayload } from "./realtime";

/**
 * Short-lived handshake token for the realtime service.
 *
 * The web app already knows the Better Auth session and membership, so it
 * signs a compact token. Socket.IO runs as a separate process and only needs
 * this token plus HMAC verification; it never parses Better Auth cookies.
 */
const TOKEN_VERSION = 1;

function base64url(input: Buffer | string): string {
  return Buffer.from(input).toString("base64url");
}

function sign(encodedPayload: string, secret: string): string {
  return createHmac("sha256", secret).update(encodedPayload).digest("base64url");
}

export function signSocketToken(
  payload: Omit<SocketAuthTokenPayload, "exp">,
  secret: string,
  ttlSeconds = 120,
  now = Date.now(),
): string {
  const body: SocketAuthTokenPayload = {
    ...payload,
    exp: Math.floor(now / 1000) + ttlSeconds,
  };

  const encoded = base64url(JSON.stringify({ v: TOKEN_VERSION, ...body }));
  return `${encoded}.${sign(encoded, secret)}`;
}

export function verifySocketToken(
  token: string,
  secret: string,
  now = Date.now(),
): SocketAuthTokenPayload | null {
  const [encoded, signature] = token.split(".");
  if (!encoded || !signature) {
    return null;
  }

  const expected = sign(encoded, secret);
  const provided = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);

  if (provided.length !== expectedBuffer.length || !timingSafeEqual(provided, expectedBuffer)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as
      | (SocketAuthTokenPayload & { v?: number })
      | null;

    if (!parsed || parsed.v !== TOKEN_VERSION) {
      return null;
    }

    if (
      typeof parsed.userId !== "string" ||
      typeof parsed.membershipId !== "string" ||
      typeof parsed.workspaceId !== "string" ||
      typeof parsed.exp !== "number" ||
      parsed.exp * 1000 <= now
    ) {
      return null;
    }

    return {
      userId: parsed.userId,
      membershipId: parsed.membershipId,
      workspaceId: parsed.workspaceId,
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}
