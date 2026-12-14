import path from "node:path";

import { config as loadEnv } from "dotenv";
import type { NextConfig } from "next";

// The canonical .env lives at the repository root. Load it before Next.js
// reads its own environment files so `next dev`, `next build` and
// `next start` see the same values as Prisma commands.
loadEnv({ path: path.resolve(process.cwd(), "../../.env"), quiet: true });
loadEnv({ quiet: true });

const workspaceRoot = path.resolve(process.cwd(), "../..");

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
};

export default nextConfig;
