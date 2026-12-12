const foundations = [
  "pnpm workspace, strict TypeScript, ESLint и Prettier",
  "Next.js 16 App Router в режиме standalone",
  "Prisma-схема домена и начальная миграция",
  "Postgres, Redis и MinIO в compose.dev",
  "Валидация env через Zod и /api/health",
  "GitHub Actions: lint, typecheck, test, build",
  "ADR: realtime-сервис, Better Auth, единый Chat, UTC",
];

const nextSteps = [
  { step: "01", title: "Auth + workspace", note: "Better Auth, инвайты, роли, аудит" },
  { step: "02", title: "Ядро сообщений", note: "Чаты, курсоры, realtime, реакции" },
  { step: "03", title: "Медиа", note: "Presigned upload, превью, голосовые" },
];

export default function HomePage() {
  return (
    <main className="relative z-10 mx-auto flex min-h-dvh w-full max-w-6xl flex-col gap-10 px-5 py-8 sm:px-8 lg:py-12">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-olive-700/70 pb-5">
        <div className="flex items-center gap-3">
          <span className="grid size-10 place-items-center border border-phosphor/50 bg-olive-900 font-mono text-lg text-phosphor phosphor-glow">
            Г
          </span>
          <div className="leading-tight">
            <p className="font-display text-lg tracking-[0.24em] text-paper">Г.Р.У.Ш.А.</p>
            <p className="font-mono text-[10px] uppercase tracking-[0.3em] text-paper-dim">
              PEAR // polymer terminal
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.22em] text-paper-dim">
          <span className="status-lamp size-1.5 rounded-full bg-patina" aria-hidden="true" />
          <span>Узел связи готов · этап 0</span>
        </div>
      </header>

      <section className="grid gap-8 lg:grid-cols-[1.15fr_0.85fr] lg:items-start">
        <div className="flex flex-col gap-6">
          <p className="font-mono text-[11px] uppercase tracking-[0.34em] text-phosphor-dim">
            Приватный канал · self-hosted
          </p>
          <h1 className="max-w-2xl font-display text-4xl leading-[1.08] tracking-tight text-paper sm:text-5xl xl:text-6xl">
            Связь налажена.{" "}
            <span className="text-phosphor phosphor-glow">Терминал собирается.</span>
          </h1>
          <p className="max-w-xl text-base leading-relaxed text-paper-dim sm:text-lg">
            «Груша» — мессенджер для друзей и небольшой команды: текст, фото, видео, аудио, слайды и
            роли с рассылкой по <span className="font-mono text-paper">@</span>. Без облаков,
            подписок и чужих серверов.
          </p>

          <div className="crt-panel flex flex-wrap items-center gap-4 px-5 py-4">
            <span className="grid size-9 place-items-center border border-rust/60 bg-rust/10 font-mono text-sm text-rust">
              II
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-mono text-[10px] uppercase tracking-[0.24em] text-phosphor-dim">
                Текущая фаза
              </p>
              <p className="text-sm text-paper">
                Фундамент готов. Вход по инвайтам появится на этапе 1.
              </p>
            </div>
            <a
              className="border border-olive-700 px-3 py-2 font-mono text-[10px] uppercase tracking-[0.2em] text-paper-dim transition-colors hover:border-phosphor/60 hover:text-phosphor focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-phosphor"
              href="/api/health"
            >
              Проверить узел ↗
            </a>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            {nextSteps.map(({ step, title, note }) => (
              <article key={step} className="crt-panel px-4 py-4">
                <p className="font-mono text-[10px] tracking-[0.24em] text-phosphor-dim">{step}</p>
                <h2 className="mt-2 font-display text-sm tracking-wide text-paper">{title}</h2>
                <p className="mt-1 text-xs leading-relaxed text-paper-dim">{note}</p>
              </article>
            ))}
          </div>
        </div>

        <aside className="crt-panel flex flex-col gap-5 p-5 sm:p-6">
          <div className="flex items-start justify-between gap-3 border-b border-olive-700/70 pb-4">
            <div>
              <p className="font-mono text-[10px] uppercase tracking-[0.26em] text-paper-dim">
                Диагностика
              </p>
              <h2 className="mt-1 font-display text-lg text-paper">Этап 0 · Фундамент</h2>
            </div>
            <span className="border border-patina/40 bg-patina/10 px-2 py-1 font-mono text-[9px] uppercase tracking-[0.18em] text-patina">
              buildable
            </span>
          </div>

          <ul className="flex flex-col gap-3">
            {foundations.map((item) => (
              <li key={item} className="flex items-start gap-3 text-sm leading-snug text-paper-dim">
                <span
                  className="mt-0.5 grid size-4 shrink-0 place-items-center border border-patina/50 bg-patina/10 font-mono text-[9px] text-patina"
                  aria-hidden="true"
                >
                  ✓
                </span>
                <span>{item}</span>
              </li>
            ))}
          </ul>

          <div className="border-t border-olive-700/70 pt-4 font-mono text-[10px] leading-relaxed text-paper-dim">
            <p>
              <span className="text-phosphor-dim">web</span> · next 16 / react 19
            </p>
            <p>
              <span className="text-phosphor-dim">data</span> · postgres 17 / prisma 7
            </p>
            <p>
              <span className="text-phosphor-dim">media</span> · minio / s3 presigned
            </p>
          </div>
        </aside>
      </section>

      <footer className="mt-auto flex flex-wrap items-center justify-between gap-3 border-t border-olive-700/70 pt-5 font-mono text-[10px] uppercase tracking-[0.2em] text-paper-dim">
        <span>Гражданское Ретранслирующее Устройство · 2026</span>
        <span className="text-phosphor-dim">v0.1.0 · stage 0</span>
      </footer>
    </main>
  );
}
