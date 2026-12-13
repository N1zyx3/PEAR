import { toNextJsHandler } from "better-auth/next-js";

import { auth } from "@/server/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Better Auth's own endpoint (sign-in, sign-out, session, accounts). Public
 * registration is intentionally guarded in `auth-hooks.ts`: sign-up requires an
 * invite code header, set only by our `/api/register` route.
 */
export const { GET, POST } = toNextJsHandler(auth);
