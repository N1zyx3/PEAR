"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { authClient } from "@/lib/auth-client";

const fieldClass =
  "w-full border border-olive-700 bg-olive-950/70 px-3 py-2 font-mono text-sm text-paper outline-none transition-colors placeholder:text-paper-dim/50 focus:border-phosphor/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-phosphor";
const labelClass =
  "flex flex-col gap-1.5 font-mono text-[10px] uppercase tracking-[0.2em] text-paper-dim";
const buttonClass =
  "border border-phosphor/60 bg-phosphor/10 px-4 py-2.5 font-mono text-xs uppercase tracking-[0.2em] text-phosphor transition-colors hover:bg-phosphor/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-phosphor disabled:cursor-not-allowed disabled:opacity-50";

export interface RegisterFormProps {
  mode: "setup" | "invite";
  inviteCode?: string;
  workspaceName?: string;
  roleName?: string | null;
}

export function RegisterForm({
  mode,
  inviteCode,
  workspaceName = "Г.Р.У.Ш.А.",
  roleName,
}: RegisterFormProps) {
  const router = useRouter();
  const [displayName, setDisplayName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (password !== confirm) {
      setError("Пароли не совпадают");
      return;
    }

    setPending(true);

    try {
      const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
      const response = await fetch("/api/register", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          inviteCode,
          username,
          password,
          displayName,
          timezone,
          ...(email.trim() ? { email: email.trim() } : {}),
        }),
      });

      if (!response.ok) {
        const data = (await response.json().catch(() => null)) as { message?: string } | null;
        setError(data?.message ?? "Не удалось зарегистрироваться");
        return;
      }

      router.replace("/");
      router.refresh();
    } catch {
      setError("Сеть недоступна. Попробуйте ещё раз.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
      {mode === "setup" ? (
        <p className="border-l-2 border-phosphor/50 bg-phosphor/5 px-3 py-2 text-xs leading-relaxed text-paper-dim">
          Это первая учётная запись установки. Она станет владельцем «{workspaceName}» и получит
          полный набор прав.
        </p>
      ) : (
        <p className="border-l-2 border-patina/50 bg-patina/5 px-3 py-2 text-xs leading-relaxed text-paper-dim">
          Приглашение в «{workspaceName}»{roleName ? ` · роль «${roleName}»` : ""}.
        </p>
      )}

      <label className={labelClass}>
        Отображаемое имя
        <input
          autoComplete="name"
          className={fieldClass}
          maxLength={64}
          minLength={1}
          onChange={(event) => setDisplayName(event.target.value)}
          required
          value={displayName}
        />
      </label>

      <label className={labelClass}>
        Имя пользователя
        <input
          autoCapitalize="none"
          autoComplete="username"
          className={fieldClass}
          maxLength={32}
          minLength={3}
          onChange={(event) => setUsername(event.target.value)}
          pattern="[A-Za-z0-9](?:[A-Za-z0-9_.]*[A-Za-z0-9])?"
          required
          spellCheck={false}
          value={username}
        />
        <span className="normal-case tracking-normal text-[11px] text-paper-dim/80">
          Латиница, цифры, точка и подчёркивание; вход по этому имени.
        </span>
      </label>

      <label className={labelClass}>
        Email <span className="text-paper-dim/60">(необязательно)</span>
        <input
          autoComplete="email"
          className={fieldClass}
          onChange={(event) => setEmail(event.target.value)}
          type="email"
          value={email}
        />
      </label>

      <div className="grid gap-4 sm:grid-cols-2">
        <label className={labelClass}>
          Пароль
          <input
            autoComplete="new-password"
            className={fieldClass}
            maxLength={128}
            minLength={8}
            onChange={(event) => setPassword(event.target.value)}
            required
            type="password"
            value={password}
          />
        </label>
        <label className={labelClass}>
          Повтор пароля
          <input
            autoComplete="new-password"
            className={fieldClass}
            maxLength={128}
            minLength={8}
            onChange={(event) => setConfirm(event.target.value)}
            required
            type="password"
            value={confirm}
          />
        </label>
      </div>

      {error ? (
        <p className="border border-rust/60 bg-rust/10 px-3 py-2 text-xs text-paper" role="alert">
          {error}
        </p>
      ) : null}

      <button className={buttonClass} disabled={pending} type="submit">
        {pending
          ? "Настраиваем канал…"
          : mode === "setup"
            ? "Создать пространство"
            : "Войти в пространство"}
      </button>
    </form>
  );
}

export function LoginForm() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setPending(true);

    try {
      const { error: signInError } = await authClient.signIn.username({
        username,
        password,
        rememberMe: true,
      });

      if (signInError) {
        setError(signInError.message ?? "Неверное имя пользователя или пароль");
        return;
      }

      router.replace("/");
      router.refresh();
    } catch {
      setError("Сеть недоступна. Попробуйте ещё раз.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
      <label className={labelClass}>
        Имя пользователя
        <input
          autoCapitalize="none"
          autoComplete="username"
          className={fieldClass}
          onChange={(event) => setUsername(event.target.value)}
          required
          spellCheck={false}
          value={username}
        />
      </label>

      <label className={labelClass}>
        Пароль
        <input
          autoComplete="current-password"
          className={fieldClass}
          onChange={(event) => setPassword(event.target.value)}
          required
          type="password"
          value={password}
        />
      </label>

      {error ? (
        <p className="border border-rust/60 bg-rust/10 px-3 py-2 text-xs text-paper" role="alert">
          {error}
        </p>
      ) : null}

      <button className={buttonClass} disabled={pending} type="submit">
        {pending ? "Проверяем канал…" : "Войти"}
      </button>
    </form>
  );
}
