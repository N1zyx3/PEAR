"use client";

import type { MessageSendInput } from "@pear/shared";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { useRealtime } from "@/components/realtime-provider";
import { trpc } from "@/lib/trpc";
import { isNetworkError } from "@/lib/network";
import {
  countOutbox,
  enqueueOutbox,
  listOutbox,
  removeOutbox,
  type OutboxItem,
} from "@/lib/offline-store";
import { playSound } from "@/lib/sound";

interface OutboxContextValue {
  pendingCount: number;
  pendingClientIds: ReadonlySet<string>;
  enqueue: (payload: MessageSendInput) => Promise<void>;
  flush: () => Promise<void>;
}

const OutboxContext = createContext<OutboxContextValue>({
  pendingCount: 0,
  pendingClientIds: new Set(),
  enqueue: async () => undefined,
  flush: async () => undefined,
});

/** Replays messages that could not be sent while the device was offline. */
export function useOutbox(): OutboxContextValue {
  return useContext(OutboxContext);
}

export function OutboxProvider({ children }: { children: ReactNode }) {
  const utils = trpc.useUtils();
  const send = trpc.messages.send.useMutation();
  const { connected } = useRealtime();
  const [items, setItems] = useState<OutboxItem[]>([]);
  const flushing = useRef(false);
  const sendRef = useRef(send.mutateAsync);
  const utilsRef = useRef(utils);

  useEffect(() => {
    sendRef.current = send.mutateAsync;
    utilsRef.current = utils;
  }, [send.mutateAsync, utils]);

  const refresh = useCallback(async () => {
    setItems(await listOutbox());
  }, []);

  const flush = useCallback(async () => {
    if (flushing.current) {
      return;
    }
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      return;
    }

    flushing.current = true;
    try {
      const queued = await listOutbox();
      for (const item of queued) {
        try {
          await sendRef.current(item.payload);
          await removeOutbox(item.clientId);
          playSound("send");
          void utilsRef.current.chats.list.invalidate();
          void utilsRef.current.messages.list.invalidate({ chatId: item.chatId });
        } catch (error) {
          if (isNetworkError(error)) {
            break;
          }
          // A validation error will never succeed on retry: drop the item so
          // the queue does not get stuck in front of newer messages.
          await removeOutbox(item.clientId);
          playSound("error");
        }
        setItems(await listOutbox());
      }
    } finally {
      flushing.current = false;
      setItems(await listOutbox());
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event("pear:outbox"));
      }
    }
  }, []);

  const enqueue = useCallback(
    async (payload: MessageSendInput) => {
      await enqueueOutbox({
        clientId: payload.clientId,
        chatId: payload.chatId,
        queuedAt: Date.now(),
        payload,
      });
      await refresh();
      playSound("queued");
      if (typeof navigator === "undefined" || navigator.onLine) {
        void flush();
      }
    },
    [flush, refresh],
  );

  useEffect(() => {
    const timeout = window.setTimeout(() => void refresh(), 0);
    return () => window.clearTimeout(timeout);
  }, [refresh]);

  useEffect(() => {
    const onOnline = () => {
      void flush();
      void refresh();
    };
    const onRefresh = () => void refresh();

    window.addEventListener("online", onOnline);
    window.addEventListener("pear:outbox", onRefresh);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("pear:outbox", onRefresh);
    };
  }, [flush, refresh]);

  useEffect(() => {
    if (connected) {
      void flush();
    }
  }, [connected, flush]);

  useEffect(() => {
    if (items.length === 0) {
      return;
    }

    const interval = window.setInterval(() => {
      void flush();
    }, 20_000);

    return () => window.clearInterval(interval);
  }, [items.length, flush]);

  const pendingClientIds = useMemo(() => new Set(items.map((item) => item.clientId)), [items]);

  const value = useMemo<OutboxContextValue>(
    () => ({
      pendingCount: items.length,
      pendingClientIds,
      enqueue,
      flush,
    }),
    [items.length, pendingClientIds, enqueue, flush],
  );

  return <OutboxContext.Provider value={value}>{children}</OutboxContext.Provider>;
}

export async function outboxCount(): Promise<number> {
  return countOutbox();
}
