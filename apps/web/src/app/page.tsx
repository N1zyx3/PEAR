import { getPrisma } from "@pear/db";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { WorkspaceConsole } from "@/components/workspace-console";
import { auth } from "@/server/auth";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const db = getPrisma();
  const users = await db.user.count();

  if (users === 0) {
    redirect("/setup");
  }

  const session = await auth.api.getSession({ headers: await headers() });

  if (!session) {
    redirect("/login");
  }

  const user = await db.user.findUnique({
    where: { id: session.user.id },
    select: { bannedAt: true },
  });

  if (!user || user.bannedAt) {
    redirect("/login");
  }

  const membership = await db.membership.findFirst({
    where: { userId: session.user.id },
    select: { id: true },
  });

  if (!membership) {
    return (
      <main className="relative z-10 mx-auto flex min-h-dvh w-full max-w-2xl flex-col justify-center gap-4 px-6 py-10">
        <p className="font-mono text-[11px] uppercase tracking-[0.3em] text-rust">
          Доступ не настроен
        </p>
        <h1 className="font-display text-3xl text-paper">Учётная запись без пространства</h1>
        <p className="text-sm leading-relaxed text-paper-dim">
          Сессия существует, но членство в рабочем пространстве не найдено. Обратитесь к владельцу
          установки или создайте инвайт заново после очистки базы.
        </p>
        <a
          className="w-fit border border-olive-700 px-3 py-2 font-mono text-[10px] uppercase tracking-[0.2em] text-paper-dim hover:border-phosphor/60 hover:text-phosphor"
          href="/login"
        >
          Вернуться ко входу
        </a>
      </main>
    );
  }

  return <WorkspaceConsole />;
}
