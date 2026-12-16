"use client";

import { PERMISSIONS, type Permission } from "@pear/shared";
import type { inferRouterOutputs } from "@trpc/server";
import { useState } from "react";

import {
  Alert,
  Badge,
  Button,
  Field,
  inputClass,
  Panel,
  Select,
  Spinner,
} from "@/components/ui/primitives";
import { trpc } from "@/lib/trpc";
import type { AppRouter } from "@/server/trpc/routers";

type RouterOutputs = inferRouterOutputs<AppRouter>;
type AdminChannel = RouterOutputs["admin"]["channels"][number];
type Role = RouterOutputs["roles"]["list"][number];

export function ChannelsPanel() {
  const channels = trpc.admin.channels.useQuery();
  const roles = trpc.roles.list.useQuery();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = channels.data?.find((channel) => channel.id === selectedId) ?? null;

  if (channels.isLoading) {
    return (
      <Panel title="Каналы" description="Управление каналами, группами и правами ролей.">
        <Spinner label="Загружаем каналы…" />
      </Panel>
    );
  }

  if (channels.error) {
    return (
      <Panel title="Каналы">
        <Alert>{channels.error.message}</Alert>
      </Panel>
    );
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[0.9fr_1.1fr]">
      <Panel
        description="Группы и каналы workspace. Архив скрывает чат из списков, но сохраняет историю и вложения."
        title="Каналы и группы"
      >
        <div className="flex flex-col gap-2">
          {channels.data?.map((channel) => (
            <button
              className={
                channel.id === selectedId
                  ? "flex flex-col gap-1 border border-phosphor/60 bg-phosphor/10 px-3 py-2 text-left"
                  : "flex flex-col gap-1 border border-olive-700/70 bg-olive-950/40 px-3 py-2 text-left transition-colors hover:border-phosphor/50"
              }
              key={channel.id}
              onClick={() => setSelectedId(channel.id)}
              type="button"
            >
              <span className="flex flex-wrap items-center gap-2">
                <span className="text-sm text-paper">{channel.name ?? "Без названия"}</span>
                <Badge tone={channel.type === "CHANNEL" ? "info" : "muted"}>
                  {channel.type === "CHANNEL" ? "канал" : "группа"}
                </Badge>
                {channel.isPrivate ? <Badge tone="muted">приватный</Badge> : null}
                {channel.archivedAt ? <Badge tone="error">архив</Badge> : null}
              </span>
              <span className="font-mono text-[10px] text-paper-dim">
                {channel.memberCount} уч. · {channel.messageCount} сообщ. · slowmode{" "}
                {channel.slowmode}s
              </span>
            </button>
          ))}
          {channels.data?.length === 0 ? (
            <p className="text-xs text-paper-dim">Каналов и групп пока нет.</p>
          ) : null}
        </div>
      </Panel>

      {selected ? (
        <ChannelEditor
          channel={selected}
          key={`${selected.id}:${selected.updatedAt}:${selected.overrides.length}`}
          roles={roles.data ?? []}
        />
      ) : (
        <Panel title="Редактор канала">
          <p className="text-xs text-paper-dim">
            Выберите канал или группу слева, чтобы изменить параметры, архивировать или настроить
            права ролей.
          </p>
        </Panel>
      )}
    </div>
  );
}

function ChannelEditor({ channel, roles }: { channel: AdminChannel; roles: Role[] }) {
  const utils = trpc.useUtils();
  const [name, setName] = useState(channel.name ?? "");
  const [topic, setTopic] = useState(channel.topic ?? "");
  const [slowmode, setSlowmode] = useState(channel.slowmode);
  const [message, setMessage] = useState<string | null>(null);

  const update = trpc.chats.update.useMutation({
    onSuccess: async () => {
      setMessage("Параметры сохранены.");
      await utils.admin.channels.invalidate();
    },
  });
  const archive = trpc.admin.setChannelArchived.useMutation({
    onSuccess: async () => {
      setMessage("Статус архива обновлён.");
      await utils.admin.channels.invalidate();
      await utils.chats.list.invalidate();
    },
  });
  const removeOverride = trpc.admin.removeChannelOverride.useMutation({
    onSuccess: async () => {
      setMessage("Ограничение удалено.");
      await utils.admin.channels.invalidate();
    },
  });

  const error = update.error ?? archive.error ?? removeOverride.error;
  const pending = update.isPending || archive.isPending;

  return (
    <div className="flex flex-col gap-4">
      <Panel
        action={
          <Badge tone={channel.archivedAt ? "error" : "ok"}>
            {channel.archivedAt ? "в архиве" : "активен"}
          </Badge>
        }
        description="Права на канал действуют вместе с правами ролей workspace: deny приоритетнее allow."
        title={`Редактор · ${channel.name ?? "Без названия"}`}
      >
        <div className="flex flex-col gap-3">
          <Field htmlFor="channel-name" label="Название">
            <input
              className={inputClass}
              id="channel-name"
              maxLength={64}
              onChange={(event) => setName(event.target.value)}
              value={name}
            />
          </Field>
          <Field htmlFor="channel-topic" label="Тема">
            <textarea
              className={`${inputClass} min-h-16 resize-y`}
              id="channel-topic"
              maxLength={250}
              onChange={(event) => setTopic(event.target.value)}
              value={topic}
            />
          </Field>
          <Field
            hint="0 — без ограничения; максимум 21600 секунд (6 часов)."
            htmlFor="channel-slowmode"
            label="Медленный режим, секунд"
          >
            <input
              className={inputClass}
              id="channel-slowmode"
              max={21600}
              min={0}
              onChange={(event) => setSlowmode(Math.max(0, Number(event.target.value)))}
              type="number"
              value={slowmode}
            />
          </Field>

          {message ? <Alert tone="ok">{message}</Alert> : null}
          {error ? <Alert>{error.message}</Alert> : null}

          <div className="flex flex-wrap gap-2 border-t border-olive-700/70 pt-3">
            <Button
              disabled={pending || name.trim().length === 0}
              onClick={() => {
                setMessage(null);
                update.mutate({
                  chatId: channel.id,
                  name: name.trim(),
                  topic: topic.trim() ? topic.trim() : null,
                  slowmode,
                });
              }}
              variant="primary"
            >
              {update.isPending ? "Сохраняем…" : "Сохранить"}
            </Button>
            <Button
              disabled={pending}
              onClick={() => {
                setMessage(null);
                archive.mutate({ chatId: channel.id, archived: !channel.archivedAt });
              }}
              variant={channel.archivedAt ? "ghost" : "danger"}
            >
              {channel.archivedAt ? "Восстановить из архива" : "В архив"}
            </Button>
          </div>
        </div>
      </Panel>

      <OverrideEditor channel={channel} roles={roles} onMessage={setMessage} />
    </div>
  );
}

function OverrideEditor({
  channel,
  roles,
  onMessage,
}: {
  channel: AdminChannel;
  roles: Role[];
  onMessage: (message: string | null) => void;
}) {
  const utils = trpc.useUtils();
  const [roleId, setRoleId] = useState("");
  const [allow, setAllow] = useState<Permission[]>([]);
  const [deny, setDeny] = useState<Permission[]>([]);
  const save = trpc.admin.setChannelOverride.useMutation({
    onSuccess: async () => {
      onMessage("Ограничение сохранено.");
      setRoleId("");
      setAllow([]);
      setDeny([]);
      await utils.admin.channels.invalidate();
    },
  });
  const remove = trpc.admin.removeChannelOverride.useMutation({
    onSuccess: async () => {
      onMessage("Ограничение удалено.");
      await utils.admin.channels.invalidate();
    },
  });
  const assignable = roles.filter((role) => !role.isProtected);

  function toggle(
    list: Permission[],
    setList: (next: Permission[]) => void,
    permission: Permission,
    checked: boolean,
  ) {
    setList(
      checked ? [...new Set([...list, permission])] : list.filter((value) => value !== permission),
    );
  }

  return (
    <Panel
      description="Allow добавляет право роли только в этом канале, deny отнимает его. Противоречивые комбинации отклоняются."
      title="Права ролей в канале"
    >
      <div className="flex flex-col gap-2">
        {channel.overrides.map((override) => (
          <div
            className="flex flex-col gap-2 border border-olive-700/70 bg-olive-950/40 px-3 py-2"
            key={override.role.id}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm text-paper">{override.role.name}</span>
              <Button
                disabled={remove.isPending}
                onClick={() => remove.mutate({ chatId: channel.id, roleId: override.role.id })}
                size="sm"
                variant="danger"
              >
                Убрать
              </Button>
            </div>
            <p className="font-mono text-[10px] text-patina">
              allow: {override.allow.length ? override.allow.join(", ") : "—"}
            </p>
            <p className="font-mono text-[10px] text-rust">
              deny: {override.deny.length ? override.deny.join(", ") : "—"}
            </p>
          </div>
        ))}
        {channel.overrides.length === 0 ? (
          <p className="text-xs text-paper-dim">Ограничений нет — действуют права ролей.</p>
        ) : null}
      </div>

      <div className="flex flex-col gap-3 border-t border-olive-700/70 pt-3">
        <Field htmlFor="override-role" label="Роль">
          <Select
            id="override-role"
            onChange={(event) => setRoleId(event.target.value)}
            value={roleId}
          >
            <option value="">Выберите роль</option>
            {assignable.map((role) => (
              <option key={role.id} value={role.id}>
                {role.name}
              </option>
            ))}
          </Select>
        </Field>

        <div className="grid gap-3 sm:grid-cols-2">
          <PermissionList
            idPrefix="override-allow"
            label="Allow"
            onChange={(permission, checked) => toggle(allow, setAllow, permission, checked)}
            selected={allow}
            tone="text-patina"
          />
          <PermissionList
            idPrefix="override-deny"
            label="Deny"
            onChange={(permission, checked) => toggle(deny, setDeny, permission, checked)}
            selected={deny}
            tone="text-rust"
          />
        </div>

        {save.error ? <Alert>{save.error.message}</Alert> : null}

        <div>
          <Button
            disabled={save.isPending || !roleId}
            onClick={() => {
              onMessage(null);
              save.mutate({ chatId: channel.id, roleId, allow, deny });
            }}
            variant="primary"
          >
            {save.isPending ? "Сохраняем…" : "Добавить ограничение"}
          </Button>
        </div>
      </div>
    </Panel>
  );
}

function PermissionList({
  idPrefix,
  label,
  selected,
  onChange,
  tone,
}: {
  idPrefix: string;
  label: string;
  selected: Permission[];
  onChange: (permission: Permission, checked: boolean) => void;
  tone: string;
}) {
  return (
    <fieldset className="border border-olive-700/60 bg-olive-950/30 p-2">
      <legend className={`px-1 font-mono text-[10px] uppercase tracking-[0.18em] ${tone}`}>
        {label}
      </legend>
      <div className="flex flex-wrap gap-1.5">
        {PERMISSIONS.map((permission) => (
          <label
            className="flex cursor-pointer items-center gap-1 border border-olive-700/60 px-1.5 py-0.5 font-mono text-[9px] text-paper-dim"
            key={permission}
          >
            <input
              checked={selected.includes(permission)}
              className="size-3 accent-[#ffb000]"
              id={`${idPrefix}-${permission}`}
              onChange={(event) => onChange(permission, event.target.checked)}
              type="checkbox"
            />
            {permission}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
