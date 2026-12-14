import { describe, expect, it } from "vitest";

import {
  attachmentPreviewLabel,
  formatMediaSize,
  inferMediaKind,
  isAllowedMediaMime,
  isForbiddenMediaMime,
  mediaUploadInputSchema,
  normalizeMime,
} from "./media";

describe("media rules", () => {
  it("normalizes MIME types with parameters", () => {
    expect(normalizeMime("Audio/WebM; codecs=opus")).toBe("audio/webm");
  });

  it("blocks active content everywhere", () => {
    expect(isForbiddenMediaMime("image/svg+xml")).toBe(true);
    expect(isForbiddenMediaMime("text/html")).toBe(true);
    expect(isAllowedMediaMime("FILE", "text/html")).toBe(false);
    expect(isAllowedMediaMime("IMAGE", "image/svg+xml")).toBe(false);
  });

  it("accepts audio-only WebM for voice messages", () => {
    expect(isAllowedMediaMime("VOICE", "audio/webm")).toBe(true);
    expect(isAllowedMediaMime("VOICE", "video/webm")).toBe(true);
    expect(isAllowedMediaMime("VIDEO", "video/webm")).toBe(true);
    expect(isAllowedMediaMime("VOICE", "video/mp4")).toBe(true);
    expect(isAllowedMediaMime("VOICE", "video/quicktime")).toBe(false);
  });

  it("infers a media kind from MIME", () => {
    expect(inferMediaKind("image/png")).toBe("IMAGE");
    expect(inferMediaKind("video/mp4")).toBe("VIDEO");
    expect(inferMediaKind("audio/mpeg")).toBe("AUDIO");
    expect(inferMediaKind("application/pdf")).toBe("FILE");
  });

  it("formats sizes", () => {
    expect(formatMediaSize(512)).toBe("512 Б");
    expect(formatMediaSize(1536)).toBe("1.5 КБ");
    expect(formatMediaSize(20 * 1024 * 1024)).toBe("20 МБ");
  });

  it("validates upload payloads", () => {
    expect(
      mediaUploadInputSchema.safeParse({
        chatId: "0198f0f0-0000-7000-8000-000000000001",
        kind: "IMAGE",
        mime: "image/png",
        size: 1024,
        fileName: "photo.png",
      }).success,
    ).toBe(true);

    expect(
      mediaUploadInputSchema.safeParse({
        chatId: "0198f0f0-0000-7000-8000-000000000001",
        kind: "IMAGE",
        mime: "",
        size: 0,
      }).success,
    ).toBe(false);
  });

  it("builds compact attachment previews", () => {
    expect(attachmentPreviewLabel([])).toBe("");
    expect(attachmentPreviewLabel([{ kind: "IMAGE" }])).toBe("Фото");
    expect(attachmentPreviewLabel([{ kind: "IMAGE" }, { kind: "VIDEO" }])).toBe("Фото +1");
  });
});
