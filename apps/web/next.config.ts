import path from "node:path";

import { withSerwist } from "@serwist/turbopack";
import { config as loadEnv } from "dotenv";
import type { NextConfig } from "next";

// The canonical .env lives at the repository root. Load it before Next.js
// reads its own environment files so `next dev`, `next build` and
// `next start` see the same values as Prisma commands.
loadEnv({ path: path.resolve(process.cwd(), "../../.env"), quiet: true });
loadEnv({ quiet: true });

const workspaceRoot = path.resolve(process.cwd(), "../..");

function safeOrigin(value: string): string {
  try {
    return new URL(value).origin;
  } catch {
    return "";
  }
}

const nextConfig: NextConfig = {
  output: "standalone",
  reactStrictMode: true,
  poweredByHeader: false,
  transpilePackages: ["@pear/db", "@pear/shared"],
  outputFileTracingRoot: workspaceRoot,
  serverExternalPackages: [
    "@prisma/adapter-pg",
    "@prisma/client",
    "ffmpeg-static",
    "file-type",
    "ioredis",
    "music-metadata",
    "pg",
    "sharp",
  ],
  turbopack: {
    root: workspaceRoot,
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
      },
    },
  },
  async headers() {
    const isDev = process.env.NODE_ENV !== "production";
    const realtimeUrl = process.env.NEXT_PUBLIC_REALTIME_URL ?? "http://localhost:3001";
    const s3Url = process.env.S3_PUBLIC_URL ?? process.env.S3_ENDPOINT ?? "http://localhost:9000";
    const realtimeOrigin = safeOrigin(realtimeUrl);
    const s3Origin = safeOrigin(s3Url);
    const connectSrc = [
      "'self'",
      realtimeOrigin,
      s3Origin,
      "https:",
      "wss:",
      ...(isDev ? ["ws://localhost:*", "http://localhost:*", "http://127.0.0.1:*"] : []),
    ]
      .filter(Boolean)
      .join(" ");
    const scriptSrc = isDev ? "'self' 'unsafe-inline' 'unsafe-eval'" : "'self' 'unsafe-inline'";
    const csp = [
      "default-src 'self'",
      `script-src ${scriptSrc}`,
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: https:",
      "media-src 'self' blob:",
      "font-src 'self' data:",
      `connect-src ${connectSrc}`,
      "worker-src 'self' blob:",
      "frame-src 'self'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join("; ");

    const securityHeaders = [
      { key: "Content-Security-Policy", value: csp },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      {
        key: "Permissions-Policy",
        value: "camera=(), geolocation=(), microphone=(self), payment=()",
      },
      { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
      { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
    ];

    return [
      {
        source: "/:path*",
        headers: securityHeaders,
      },
      {
        // The worker is served by a route handler; browsers must not cache it.
        source: "/serwist/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=0, must-revalidate",
          },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
    ];
  },
};

export default withSerwist(nextConfig);
