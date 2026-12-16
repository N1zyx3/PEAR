import { spawnSync } from "node:child_process";

import { createSerwistRoute } from "@serwist/turbopack";

/**
 * Builds and serves the Serwist service worker at `/serwist/sw.js`.
 *
 * Turbopack builds the worker through esbuild while this route handler serves
 * the result. The revision keeps the precached offline shell fresh whenever
 * the repository moves forward.
 */
const revision =
  spawnSync("git", ["rev-parse", "HEAD"], { encoding: "utf-8" }).stdout?.trim() ||
  crypto.randomUUID();

export const { dynamic, dynamicParams, revalidate, generateStaticParams, GET } = createSerwistRoute(
  {
    swSrc: "src/app/sw.ts",
    additionalPrecacheEntries: [
      { url: "/~offline", revision },
      { url: "/icons/icon-192.png", revision },
      { url: "/icons/icon-512.png", revision },
    ],
    useNativeEsbuild: true,
    rebuildOnChange: process.env.NODE_ENV === "development",
  },
);
