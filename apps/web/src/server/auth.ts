import { getPrisma } from "@pear/db";
import { getServerEnv } from "@pear/shared";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { nextCookies } from "better-auth/next-js";
import { username } from "better-auth/plugins";

import { afterUserCreated, guardSessionCreation, guardUserCreation } from "./auth-hooks";

const env = getServerEnv();
const baseURL = env.BETTER_AUTH_URL ?? env.APP_URL;

/**
 * Better Auth owns credentials, password hashing and sessions. Workspace
 * membership, roles and audit live in our own tables and are provisioned by
 * the database hooks in `auth-hooks.ts`.
 */
export const auth = betterAuth({
  appName: "Г.Р.У.Ш.А.",
  baseURL,
  secret: env.BETTER_AUTH_SECRET,
  basePath: "/api/auth",
  trustedOrigins: [...new Set([baseURL, env.APP_URL])],
  database: prismaAdapter(getPrisma(), { provider: "postgresql" }),
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 8,
    maxPasswordLength: 128,
    autoSignIn: true,
  },
  user: {
    additionalFields: {
      displayName: { type: "string", required: false, input: true },
      timezone: { type: "string", required: false, input: true, defaultValue: "UTC" },
      locale: { type: "string", required: false, input: true, defaultValue: "ru" },
    },
  },
  session: {
    expiresIn: 60 * 60 * 24 * 30,
    updateAge: 60 * 60 * 24,
  },
  rateLimit: {
    enabled: true,
    window: 60,
    max: 100,
    customRules: {
      "/sign-in/username": { window: 60, max: 10 },
      "/sign-in/email": { window: 60, max: 10 },
      "/sign-up/email": { window: 60, max: 10 },
    },
  },
  databaseHooks: {
    user: {
      create: {
        before: guardUserCreation,
        after: afterUserCreated,
      },
    },
    session: {
      create: {
        before: guardSessionCreation,
      },
    },
  },
  plugins: [username({ minUsernameLength: 3, maxUsernameLength: 32 }), nextCookies()],
});

export type Auth = typeof auth;
