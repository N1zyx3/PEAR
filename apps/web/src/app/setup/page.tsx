import { getPrisma } from "@pear/db";
import { redirect } from "next/navigation";

import { RegisterForm } from "@/components/auth-forms";
import { AuthShell } from "@/components/auth-shell";

export const dynamic = "force-dynamic";

export default async function SetupPage() {
  const users = await getPrisma().user.count();

  if (users > 0) {
    redirect("/login");
  }

  return (
    <AuthShell
      description="Установка пуста. Первый зарегистрированный пользователь становится владельцем рабочего пространства: он сможет настроить роли, пригласить людей и вести аудит."
      eyebrow="Первичная настройка"
      footer={
        <p className="font-mono text-[10px] uppercase tracking-[0.24em] text-paper-dim">
          Второй и последующие входы — только по инвайтам.
        </p>
      }
      title="Развернуть терминал"
    >
      <RegisterForm mode="setup" />
    </AuthShell>
  );
}
