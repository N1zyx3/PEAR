import { describe, expect, it } from "vitest";

import {
  extractFirstUrl,
  isPrivateHostname,
  isPrivateIp,
  isPrivateIpv4,
  isPublicHttpUrl,
  normalizeLinkUrl,
} from "./link-previews";

describe("link URL extraction", () => {
  it("finds the first URL and strips trailing punctuation", () => {
    expect(extractFirstUrl("Смотри https://example.com/page?x=1. И ещё http://two.test")).toBe(
      "https://example.com/page?x=1",
    );
  });

  it("rejects non-http schemes and credentials", () => {
    expect(normalizeLinkUrl("javascript:alert(1)")).toBeNull();
    expect(normalizeLinkUrl("https://user:pass@example.com")).toBeNull();
    expect(normalizeLinkUrl("https://example.com")).toBe("https://example.com/");
  });

  it("keeps plain text without links untouched", () => {
    expect(extractFirstUrl("просто текст без ссылок")).toBeNull();
  });
});

describe("SSRF guards", () => {
  it("detects private IPv4 ranges", () => {
    for (const address of [
      "127.0.0.1",
      "10.1.2.3",
      "172.16.0.1",
      "192.168.1.1",
      "169.254.169.254",
      "100.64.0.1",
      "0.0.0.0",
      "224.0.0.1",
    ]) {
      expect(isPrivateIpv4(address), address).toBe(true);
    }

    expect(isPrivateIpv4("8.8.8.8")).toBe(false);
    expect(isPrivateIpv4("1.1.1.1")).toBe(false);
  });

  it("detects loopback, unique-local and mapped IPv6", () => {
    expect(isPrivateIp("::1")).toBe(true);
    expect(isPrivateIp("fd00::1")).toBe(true);
    expect(isPrivateIp("fe80::1")).toBe(true);
    expect(isPrivateIp("::ffff:127.0.0.1")).toBe(true);
    expect(isPrivateIp("2606:4700:4700::1111")).toBe(false);
  });

  it("rejects local hostnames", () => {
    expect(isPrivateHostname("localhost")).toBe(true);
    expect(isPrivateHostname("printer.local")).toBe(true);
    expect(isPrivateHostname("example.com")).toBe(false);
    expect(isPublicHttpUrl("http://192.168.0.1/admin")).toBe(false);
    expect(isPublicHttpUrl("https://example.com/article")).toBe(true);
  });
});
