import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";

import { RegisterForm } from "@/components/auth-forms";
import { AuthShell } from "@/components/auth-shell";
import { auth } from "@/server/auth";
import { previewInvite } from "@/server/invites";

export const dynamic = "force-dynamic";

export default async function JoinPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const session = await auth.api.getSession({ headers: await headers() });

  if (session) {
    redirect("/");
  }

  const preview = await previewInvite(code);

  if (!preview) {
    return (
      <AuthShell
        description="Код не найден, отозван, истёк или уже исчерпал лимит использований. Попросите новый инвайт у администратора пространства."
        eyebrow="Инвайт отклонён"
        footer={
          <Link
            className="font-mono text-[10px] uppercase tracking-[0.24em] text-phosphor-dim underline decoration-phosphor-dim/40 underline-offset-4 transition-colors hover:text-phosphor"
            href="/login"
          >
            Перейти ко входу
          </Link>
        }
        title="Приглашение недействительно"
      >
        <p className="font-mono text-xs uppercase tracking-[0.2em] text-rust">
          Код {code.toUpperCase()} · ошибка доступа
        </p>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      description={`Вас приглашают в рабочее пространство «${preview.workspaceName}». Придумайте имя пользователя и пароль — email можно не указывать.`}
      eyebrow="Приглашение действительно"
      footer={
        <p className="font-mono text-[10px] uppercase tracking-[0.24em] text-paper-dim">
          Осталось использований: {preview.usesLeft}
          {preview.expiresAt
            ? ` · до ${new Intl.DateTimeFormat("ru-RU", {
                dateStyle: "medium",
                timeStyle: "short",
              }).format(preview.expiresAt)}`
            : ""}
        </p>
      }
      title="Подключиться к каналу"
    >
      <RegisterForm
        inviteCode={code}
        mode="invite"
        roleName={preview.roleName}
        workspaceName={preview.workspaceName}
      />
    </AuthShell>
  );
}
