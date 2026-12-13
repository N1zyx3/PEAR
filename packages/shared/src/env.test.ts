import { describe, expect, it } from "vitest";

import { parseClientEnv, parseServerEnv } from "./env";

describe("parseServerEnv", () => {
  it("fills local-development defaults", () => {
    const env = parseServerEnv({ NODE_ENV: "test" });

    expect(env.NODE_ENV).toBe("test");
    expect(env.DATABASE_URL).toBe("postgresql://pear:pear@localhost:5432/pear");
    expect(env.REDIS_URL).toBe("redis://localhost:6379");
    expect(env.S3_BUCKET).toBe("pear-media");
    expect(env.LOG_LEVEL).toBe("info");
  });

  it("keeps explicit values", () => {
    const env = parseServerEnv({
      NODE_ENV: "production",
      APP_URL: "https://pear.example.com",
      BETTER_AUTH_SECRET: "production-secret-0123456789abcdef0123456789",
      DATABASE_URL: "postgresql://pear:secret@db:5432/pear",
      LOG_LEVEL: "debug",
    });

    expect(env.APP_URL).toBe("https://pear.example.com");
    expect(env.DATABASE_URL).toBe("postgresql://pear:secret@db:5432/pear");
    expect(env.LOG_LEVEL).toBe("debug");
  });

  it("rejects the development auth secret in production", () => {
    expect(() => parseServerEnv({ NODE_ENV: "production" })).toThrow(/BETTER_AUTH_SECRET/);
  });

  it("rejects a malformed URL", () => {
    expect(() => parseServerEnv({ APP_URL: "not-a-url" })).toThrow(/Invalid server environment/);
  });

  it("rejects an unknown log level", () => {
    expect(() => parseServerEnv({ LOG_LEVEL: "verbose" })).toThrow(/Invalid server environment/);
  });
});

describe("parseClientEnv", () => {
  it("uses branded defaults", () => {
    const env = parseClientEnv({});

    expect(env.NEXT_PUBLIC_APP_NAME).toBe("Г.Р.У.Ш.А.");
    expect(env.NEXT_PUBLIC_APP_URL).toBe("http://localhost:3000");
  });
});
