import { getPrisma } from "@pear/db";
import { registerInputSchema } from "@pear/shared";

import { auth } from "@/server/auth";
import { INVITE_HEADER } from "@/server/auth-hooks";
import { consumeRateLimit } from "@/server/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function jsonError(message: string, code: string, status = 400): Response {
  return Response.json({ message, code }, { status });
}

export async function POST(request: Request): Promise<Response> {
  const forwarded = request.headers.get("x-forwarded-for");
  const ip = forwarded?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "unknown";
  const limit = await consumeRateLimit({
    scope: "auth.register",
    identifier: ip,
    limit: 10,
    windowSeconds: 60,
  });

  if (!limit.allowed) {
    return Response.json(
      { message: "Слишком много попыток регистрации", code: "RATE_LIMITED" },
      { status: 429, headers: { "retry-after": String(limit.retryAfterSeconds) } },
    );
  }

  let payload: unknown;

  try {
    payload = await request.json();
  } catch {
    return jsonError("Некорректный запрос", "INVALID_BODY");
  }

  const parsed = registerInputSchema.safeParse(payload);

  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return jsonError(first?.message ?? "Проверьте введённые данные", "VALIDATION_ERROR");
  }

  const input = parsed.data;
  const db = getPrisma();
  const totalUsers = await db.user.count();

  if (totalUsers > 0 && !input.inviteCode) {
    return jsonError("Регистрация доступна только по инвайту", "INVITE_REQUIRED");
  }

  const email = input.email ?? `${input.username}@pear.local`;

  const existing = await db.user.findFirst({
    where: { OR: [{ username: input.username }, { email }] },
    select: { username: true, email: true },
  });

  if (existing) {
    if (existing.username === input.username) {
      return jsonError("Это имя пользователя уже занято", "USERNAME_TAKEN", 409);
    }

    return jsonError("Пользователь с таким email уже существует", "EMAIL_TAKEN", 409);
  }

  const headers = new Headers(request.headers);

  if (input.inviteCode) {
    headers.set(INVITE_HEADER, input.inviteCode);
  }

  const response = await auth.api.signUpEmail({
    body: {
      email,
      password: input.password,
      name: input.displayName,
      username: input.username,
      displayName: input.displayName,
      timezone: input.timezone,
      locale: input.locale,
    },
    headers,
    asResponse: true,
  });

  return response;
}
