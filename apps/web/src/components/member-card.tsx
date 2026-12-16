"use client";

import type { inferRouterOutputs } from "@trpc/server";
import { useState } from "react";

import { Alert, Badge, Button, Dialog } from "@/components/ui/primitives";
import { trpc } from "@/lib/trpc";
import type { AppRouter } from "@/server/trpc/routers";

type RouterOutputs = inferRouterOutputs<AppRouter>;
type Member = RouterOutputs["chats"]["get"]["chat"]["members"][number];

function relativeLastSeen(value: string | null): string {
  if (!value) {
    return "активность неизвестна";
  }

  const minutes = Math.round((new Date(value).getTime() - Date.now()) / 60_000);
  const formatter = new Intl.RelativeTimeFormat("ru-RU", { numeric: "auto" });
  if (Math.abs(minutes) < 60) {
    return `был(а) ${formatter.format(minutes, "minute")}`;
  }

  const hours = Math.round(minutes / 60);
  if (Math.abs(hours) < 24) {
    return `был(а) ${formatter.format(hours, "hour")}`;
  }

  return `был(а) ${formatter.format(Math.round(hours / 24), "day")}`;
}

/** Profile card shown when a member is clicked in the chat header/member list. */
export function MemberCard({
  member,
  online,
  currentUserId,
  onClose,
  onOpenChat,
}: {
  member: Member | null;
  online: boolean;
  currentUserId: string;
  onClose: () => void;
  onOpenChat: (chatId: string) => void;
}) {
  const utils = trpc.useUtils();
  const members = trpc.members.list.useQuery(undefined, { enabled: Boolean(member) });
  const [error, setError] = useState<string | null>(null);
  const openDm = trpc.chats.openDm.useMutation({
    onSuccess: async (chat) => {
      await utils.chats.list.invalidate();
      onClose();
      onOpenChat(chat.id);
    },
    onError: (mutationError) => setError(mutationError.message),
  });

  const roles = member
    ? (members.data?.find((item) => item.userId === member.userId)?.roles ?? [])
    : [];

  const name = member
    ? (member.user.displayName ?? member.user.name ?? member.user.username ?? "Участник")
    : "";
  const localTime = member
    ? new Intl.DateTimeFormat("ru-RU", {
        hour: "2-digit",
        minute: "2-digit",
        timeZone: member.user.timezone,
      }).format(new Date())
    : "";

  return (
    <Dialog
      description={member ? `@${member.user.username ?? "без username"}` : undefined}
      onClose={onClose}
      open={Boolean(member)}
      title={name || "Участник"}
    >
      {member ? (
        <div className="flex flex-col gap-4">
          <div className="flex items-start gap-3">
            {member.user.image ? (
              // eslint-disable-next-line @next/next/no-img-element -- avatars are external URLs
              <img
                alt=""
                className="size-16 border border-olive-700 object-cover"
                src={member.user.image}
              />
            ) : (
              <span className="grid size-16 place-items-center border border-olive-700 bg-olive-900 font-display text-2xl text-phosphor">
                {name.slice(0, 1).toUpperCase()}
              </span>
            )}
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-2">
                <span className="font-display text-lg tracking-wide text-paper">{name}</span>
                {member.role === "OWNER" ? <Badge tone="info">владелец чата</Badge> : null}
                {member.role === "ADMIN" ? <Badge tone="ok">админ чата</Badge> : null}
              </p>
              <p className="mt-1 flex flex-wrap items-center gap-2 font-mono text-[10px] uppercase tracking-[0.16em] text-paper-dim">
                <span className="inline-flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className={
                      online
                        ? "status-lamp size-1.5 rounded-full bg-patina"
                        : "size-1.5 rounded-full bg-olive-600"
                    }
                  />
                  {online ? "в сети" : relativeLastSeen(member.user.lastSeenAt)}
                </span>
                <span>· локально {localTime}</span>
                <span>· {member.user.timezone}</span>
              </p>
            </div>
          </div>

          {member.user.bio ? (
            <p className="border-l-2 border-olive-700 pl-3 text-sm leading-relaxed text-paper-dim">
              {member.user.bio}
            </p>
          ) : null}

          {roles.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-mono text-[9px] uppercase tracking-[0.18em] text-paper-dim">
                Роли пространства:
              </span>
              {roles.map((role) => (
                <span
                  className="border px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.12em]"
                  key={role.id}
                  style={{
                    borderColor: `${role.color ?? "#78a26f"}66`,
                    color: role.color ?? "#78a26f",
                    backgroundColor: `${role.color ?? "#78a26f"}12`,
                  }}
                >
                  {role.name}
                </span>
              ))}
            </div>
          ) : null}

          <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-paper-dim/70">
            В чате с{" "}
            {new Intl.DateTimeFormat("ru-RU", { dateStyle: "medium" }).format(
              new Date(member.joinedAt),
            )}
            {member.notificationLevel === "MUTE" ? " · уведомления отключены" : ""}
          </p>

          {error ? <Alert>{error}</Alert> : null}

          {member.userId !== currentUserId ? (
            <div className="flex flex-wrap gap-2 border-t border-olive-700/70 pt-3">
              <Button
                disabled={openDm.isPending}
                onClick={() => openDm.mutate({ userId: member.userId })}
                variant="primary"
              >
                {openDm.isPending ? "Открываем…" : "Написать в личку"}
              </Button>
              {member.user.username ? (
                <Button
                  onClick={() => {
                    void navigator.clipboard
                      ?.writeText(`@${member.user.username}`)
                      .catch(() => undefined);
                  }}
                  variant="ghost"
                >
                  Скопировать @{member.user.username}
                </Button>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </Dialog>
  );
}
