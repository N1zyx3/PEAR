import { config as loadEnv } from "dotenv";
import { defineConfig } from "prisma/config";

// CLI commands run with packages/db as cwd, so the repository-level .env
// must be loaded explicitly. A package-local .env still takes precedence
// for variables that are not defined at the repository root.
loadEnv({ path: "../../.env", quiet: true });
loadEnv({ quiet: true });

const devDatabaseUrl = "postgresql://pear:pear@localhost:5432/pear";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: process.env.DATABASE_URL ?? devDatabaseUrl,
  },
});
