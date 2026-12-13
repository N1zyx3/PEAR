import { getPrisma } from "@pear/db";
import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";

import { LoginForm } from "@/components/auth-forms";
import { AuthShell } from "@/components/auth-shell";
import { auth } from "@/server/auth";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  const users = await getPrisma().user.count();

  if (users === 0) {
    redirect("/setup");
  }

  const session = await auth.api.getSession({ headers: await headers() });

  if (session) {
    const user = await getPrisma().user.findUnique({
      where: { id: session.user.id },
      select: { bannedAt: true },
    });

    if (!user?.bannedAt) {
      redirect("/");
    }

    // A banned account must not bounce between "/" and "/login" forever.
    await getPrisma().session.deleteMany({ where: { userId: session.user.id } });
  }

  return (
    <AuthShell
      description="Вход по имени пользователя и паролю. Публичной регистрации нет: доступ выдаётся инвайтом, который создаёт владелец или участник с правом create_invites."
      eyebrow="Закрытый контур"
      footer={
        <Link
          className="font-mono text-[10px] uppercase tracking-[0.24em] text-phosphor-dim underline decoration-phosphor-dim/40 underline-offset-4 transition-colors hover:text-phosphor"
          href="/api/health"
        >
          Диагностика узла ↗
        </Link>
      }
      title="Вход в «Грушу»"
    >
      <LoginForm />
    </AuthShell>
  );
}
