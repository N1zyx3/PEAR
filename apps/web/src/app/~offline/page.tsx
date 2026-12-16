import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Нет соединения",
  robots: { index: false, follow: false },
};

export default function OfflinePage() {
  return (
    <main className="relative z-10 mx-auto flex min-h-dvh w-full max-w-2xl flex-col justify-center gap-6 px-5 py-10">
      <div className="crt-panel flex flex-col gap-5 p-6 sm:p-8">
        <p className="font-mono text-[10px] uppercase tracking-[0.3em] text-rust">Связь потеряна</p>
        <h1 className="font-display text-3xl tracking-wide text-paper phosphor-glow">
          Ретранслятор офлайн
        </h1>
        <p className="text-sm leading-relaxed text-paper-dim">
          Оболочка приложения загружена из кэша, но сети нет. Последние сообщения и очередь отправки
          хранятся на устройстве: после восстановления связи всё уйдёт автоматически.
        </p>

        <ol className="flex flex-col gap-2 border-y border-olive-700/70 py-4 font-mono text-[11px] text-paper-dim">
          <li>01 · проверьте Wi-Fi или мобильную сеть;</li>
          <li>02 · дождитесь индикатора «канал активен»;</li>
          <li>03 · вернитесь в приложение — outbox проиграется сам.</li>
        </ol>

        <div className="flex flex-wrap gap-2">
          <a
            className="border border-phosphor/60 bg-phosphor/10 px-3 py-2 font-mono text-[11px] uppercase tracking-[0.18em] text-phosphor transition-colors hover:bg-phosphor/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-phosphor"
            href="/"
          >
            Повторить
          </a>
          <a
            className="border border-olive-700 px-3 py-2 font-mono text-[11px] uppercase tracking-[0.18em] text-paper-dim transition-colors hover:border-phosphor/60 hover:text-phosphor focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-phosphor"
            href="/~offline"
          >
            Обновить экран
          </a>
        </div>
      </div>

      <p className="text-center font-mono text-[10px] uppercase tracking-[0.24em] text-paper-dim">
        Гражданское Ретранслирующее Устройство · офлайн-оболочка
      </p>
    </main>
  );
}
