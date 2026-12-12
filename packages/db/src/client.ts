import { PrismaPg } from "@prisma/adapter-pg";

import { PrismaClient } from "./generated/prisma/client";

export type { PrismaClient } from "./generated/prisma/client";

let client: PrismaClient | undefined;

/**
 * Lazily creates the shared Prisma client.
 *
 * Lazy creation keeps the module importable during builds and in scripts that
 * do not touch the database, while still giving the app one pool per process.
 */
export function getPrisma(): PrismaClient {
  if (client) {
    return client;
  }

  const connectionString = process.env.DATABASE_URL;

  if (!connectionString) {
    throw new Error("DATABASE_URL is not set; cannot create PrismaClient");
  }

  client = new PrismaClient({
    adapter: new PrismaPg({ connectionString }),
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });

  return client;
}

/** Cheap round-trip used by readiness checks. */
export async function pingDatabase(): Promise<void> {
  await getPrisma().$queryRaw`SELECT 1`;
}
