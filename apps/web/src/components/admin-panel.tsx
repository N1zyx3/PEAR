"use client";

import { Alert, Panel, Spinner } from "@/components/ui/primitives";
import { trpc } from "@/lib/trpc";

function formatBytes(value: number | null | undefined): string {
  if (value === null || value === undefined) {
    return "—";
  }

  if (value < 1024) {
    return `${value} Б`;
  }

  const units = ["КБ", "МБ", "ГБ", "ТБ"];
  let amount = value / 1024;
  let unit = units[0];

  for (let index = 1; index < units.length && amount >= 1024; index += 1) {
    amount /= 1024;
    unit = units[index];
  }

  return `${amount.toFixed(amount >= 10 ? 0 : 1)} ${unit}`;
}

function formatDateTime(value: string | null | undefined): string {
  if (!value) {
    return "—";
  }

  return new Intl.DateTimeFormat("ru-RU", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function Stat({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return (
    <div className="border border-olive-700/70 bg-olive-950/50 px-3 py-3">
      <p className="font-display text-2xl text-phosphor">{value}</p>
      <p className="mt-1 font-mono text-[9px] uppercase tracking-[0.16em] text-paper-dim">
        {label}
      </p>
      {hint ? <p className="mt-1 font-mono text-[9px] text-paper-dim/70">{hint}</p> : null}
    </div>
  );
}

export function AdminPanel() {
  const stats = trpc.admin.stats.useQuery();

  if (stats.isLoading) {
    return (
      <Panel title="Админка" description="Статистика установки и состояние хранилища.">
        <Spinner label="Считаем сводку…" />
      </Panel>
    );
  }

  if (stats.error || !stats.data) {
    return (
      <Panel title="Админка">
        <Alert>{stats.error?.message ?? "Не удалось загрузить статистику"}</Alert>
      </Panel>
    );
  }

  const data = stats.data;
  const ready = data.attachmentsByStatus.READY ?? { count: 0, bytes: 0 };
  const pending = data.attachmentsByStatus.PENDING ?? { count: 0, bytes: 0 };
  const failed = data.attachmentsByStatus.FAILED ?? { count: 0, bytes: 0 };

  return (
    <div className="flex flex-col gap-4">
      <Panel
        description="Сводка собирается из PostgreSQL по текущему workspace. Обновляется при каждом открытии раздела."
        title="Статистика установки"
      >
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
          <Stat hint="включая забаненных" label="Участники" value={data.members} />
          <Stat hint="сессии не выдаются" label="Забанены" value={data.banned} />
          <Stat label="Роли" value={data.roles} />
          <Stat label="Чаты всего" value={data.chats} hint={`архив: ${data.archivedChats}`} />
          <Stat label="Сообщения" value={data.messages} hint={`удалено: ${data.deletedMessages}`} />
          <Stat label="Отложенные" value={data.scheduledMessages} />
          <Stat label="Активные сессии" value={data.activeSessions} />
          <Stat label="Link previews" value={data.linkPreviews} />
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="border border-olive-700/70 bg-olive-950/40 px-3 py-3">
            <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-paper-dim">
              Чаты по типам
            </p>
            <div className="mt-2 flex flex-wrap gap-3 font-mono text-xs text-paper">
              <span>DM: {data.chatByType.DM ?? 0}</span>
              <span>Группы: {data.chatByType.GROUP ?? 0}</span>
              <span>Каналы: {data.chatByType.CHANNEL ?? 0}</span>
            </div>
          </div>
          <div className="border border-olive-700/70 bg-olive-950/40 px-3 py-3">
            <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-paper-dim">
              Хранилище
            </p>
            <div className="mt-2 flex flex-wrap gap-3 font-mono text-xs text-paper">
              <span>БД: {formatBytes(data.databaseBytes)}</span>
              <span>Медиа: {formatBytes(ready.bytes)}</span>
              <span>
                READY: {ready.count} · PENDING: {pending.count} · FAILED: {failed.count}
              </span>
            </div>
          </div>
        </div>

        <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-paper-dim/70">
          Снимок на {formatDateTime(data.generatedAt)}
        </p>
      </Panel>

      <Panel
        description="Очистка удаляет PENDING/FAILED вложения и не привязанные к сообщениям файлы старше MEDIA_ORPHAN_TTL_HOURS. Ночной cron также вызывает /api/media/cleanup."
        title="Обслуживание"
      >
        <p className="text-xs leading-relaxed text-paper-dim">
          Бэкапы, восстановление и проверка здоровья описаны в docs/RUNBOOK.md. Перед обновлением
          продакшна выполните резервное копирование и примените миграции one-shot сервисом migrate.
        </p>
      </Panel>
    </div>
  );
}
