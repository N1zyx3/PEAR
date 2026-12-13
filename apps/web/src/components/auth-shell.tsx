import type { ReactNode } from "react";

export function AuthShell({
  eyebrow,
  title,
  description,
  children,
  footer,
}: {
  eyebrow: string;
  title: string;
  description: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <main className="relative z-10 mx-auto flex min-h-dvh w-full max-w-5xl flex-col justify-center gap-8 px-5 py-10 sm:px-8">
      <header className="flex items-center gap-3">
        <span className="grid size-10 place-items-center border border-phosphor/50 bg-olive-900 font-mono text-lg text-phosphor phosphor-glow">
          Г
        </span>
        <div className="leading-tight">
          <p className="font-display text-lg tracking-[0.24em] text-paper">Г.Р.У.Ш.А.</p>
          <p className="font-mono text-[10px] uppercase tracking-[0.3em] text-paper-dim">
            PEAR // polymer terminal
          </p>
        </div>
      </header>

      <section className="grid gap-8 lg:grid-cols-[0.9fr_1.1fr] lg:items-center">
        <div className="flex flex-col gap-4">
          <p className="font-mono text-[11px] uppercase tracking-[0.34em] text-phosphor-dim">
            {eyebrow}
          </p>
          <h1 className="font-display text-3xl leading-tight text-paper sm:text-4xl">{title}</h1>
          <p className="max-w-lg text-sm leading-relaxed text-paper-dim sm:text-base">
            {description}
          </p>
          {footer}
        </div>

        <div className="crt-panel p-5 sm:p-7">{children}</div>
      </section>
    </main>
  );
}
