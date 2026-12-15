import { z } from "zod";

/**
 * Link previews are fetched by the server (never by the browser) with strict
 * SSRF guards: only public http(s) URLs, DNS answers re-checked, limited
 * redirects, timeouts and capped response bodies. Images are re-hosted in S3
 * so the client never contacts an external host either.
 */
export const MAX_LINK_URL_LENGTH = 2048;
export const MAX_LINK_PREVIEW_TITLE_LENGTH = 200;
export const MAX_LINK_PREVIEW_DESCRIPTION_LENGTH = 400;
export const MAX_LINK_PREVIEW_SITE_NAME_LENGTH = 120;

const TRAILING_PUNCTUATION = /[.,;:!?)\]}»"'`]+$/u;
const URL_PATTERN = /https?:\/\/[^\s<>"']+/giu;

/** Validates and canonicalizes an external http(s) URL, or returns null. */
export function normalizeLinkUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_LINK_URL_LENGTH) {
    return null;
  }

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return null;
  }
  if (url.username || url.password) {
    return null;
  }

  url.hash = "";
  return url.toString();
}

/** First http(s) URL in a text, with trailing punctuation removed. */
export function extractFirstUrl(text: string): string | null {
  URL_PATTERN.lastIndex = 0;
  const match = URL_PATTERN.exec(text);
  if (!match) {
    return null;
  }

  return normalizeLinkUrl(match[0].replace(TRAILING_PUNCTUATION, ""));
}

export function isPrivateIpv4(address: string): boolean {
  const parts = address.split(".").map(Number);
  if (
    parts.length !== 4 ||
    parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)
  ) {
    return false;
  }

  const [a, b, c] = parts as [number, number, number, number];

  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a === 169 && b === 254) return true; // link-local + cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 192 && b === 0 && c === 0) return true;
  if (a === 192 && b === 0 && c === 2) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a === 198 && b === 51 && c === 100) return true;
  if (a === 203 && b === 0 && c === 113) return true;
  if (a >= 224) return true; // multicast, reserved, broadcast

  return false;
}

export function isPrivateIp(address: string): boolean {
  const value = address
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, "");

  if (value.includes(".")) {
    const mapped = /^::ffff:(.+)$/.exec(value);
    return isPrivateIpv4(mapped ? mapped[1]! : value);
  }

  if (!value.includes(":")) {
    return false;
  }

  if (value === "::" || value === "::1") return true;

  // IPv4-mapped addresses written in hexadecimal (::ffff:7f00:1).
  const mappedHex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(value);
  if (mappedHex) {
    const high = parseInt(mappedHex[1]!, 16);
    const low = parseInt(mappedHex[2]!, 16);
    return isPrivateIpv4(`${high >> 8}.${high & 0xff}.${low >> 8}.${low & 0xff}`);
  }

  if (/^f[cd][0-9a-f]{2}:/.test(value)) return true; // fc00::/7 unique local
  if (/^fe[89ab][0-9a-f]:/.test(value)) return true; // fe80::/10 link-local
  if (value.startsWith("ff")) return true; // multicast
  if (value.startsWith("2001:db8:")) return true; // documentation

  return false;
}

export function isPrivateHostname(hostname: string): boolean {
  const value = hostname
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .replace(/\.$/, "");
  if (!value) {
    return true;
  }

  if (
    value === "localhost" ||
    value.endsWith(".localhost") ||
    value.endsWith(".local") ||
    value.endsWith(".internal") ||
    value.endsWith(".home") ||
    value.endsWith(".lan")
  ) {
    return true;
  }

  if (value.includes(":") || /^\d{1,3}(\.\d{1,3}){3}$/.test(value)) {
    return isPrivateIp(value);
  }

  return false;
}

/** Synchronous pre-flight check; DNS answers must still be validated server-side. */
export function isPublicHttpUrl(raw: string): boolean {
  const normalized = normalizeLinkUrl(raw);
  if (!normalized) {
    return false;
  }

  return !isPrivateHostname(new URL(normalized).hostname);
}

export const LINK_PREVIEW_STATUSES = ["PENDING", "READY", "FAILED"] as const;
export const linkPreviewStatusSchema = z.enum(LINK_PREVIEW_STATUSES);
export type LinkPreviewStatusName = z.infer<typeof linkPreviewStatusSchema>;

export interface LinkPreviewDto {
  id: string;
  url: string;
  title: string | null;
  description: string | null;
  siteName: string | null;
  /** Same-origin proxied image; external hosts are never loaded directly. */
  imageUrl: string | null;
}

export function linkPreviewImageUrl(previewId: string): string {
  return `/api/link-previews/${previewId}/image`;
}
