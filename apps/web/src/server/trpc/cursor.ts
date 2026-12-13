export interface MessageCursor {
  createdAt: Date;
  id: string;
}

/**
 * Cursor encodes the (createdAt, id) pair so pagination stays stable when
 * several messages share the same timestamp.
 */
export function encodeMessageCursor(cursor: MessageCursor): string {
  return Buffer.from(JSON.stringify({ t: cursor.createdAt.toISOString(), i: cursor.id })).toString(
    "base64url",
  );
}

export function decodeMessageCursor(value: string | undefined): MessageCursor | null {
  if (!value) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(value, "base64url").toString("utf8")) as {
      t?: unknown;
      i?: unknown;
    };

    if (typeof parsed.t !== "string" || typeof parsed.i !== "string") {
      return null;
    }

    const createdAt = new Date(parsed.t);
    if (Number.isNaN(createdAt.getTime())) {
      return null;
    }

    return { createdAt, id: parsed.i };
  } catch {
    return null;
  }
}
