"use client";

import { useRouter } from "next/navigation";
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
import { io, type Socket } from "socket.io-client";

import { clientEnv } from "@/env/client";
import { trpc } from "@/lib/trpc";

interface RealtimeContextValue {
  socket: Socket | null;
  connected: boolean;
  onlineUserIds: ReadonlySet<string>;
  subscribeChat: (chatId: string) => void;
}

const RealtimeContext = createContext<RealtimeContextValue>({
  socket: null,
  connected: false,
  onlineUserIds: new Set(),
  subscribeChat: () => undefined,
});

export function useRealtime(): RealtimeContextValue {
  return useContext(RealtimeContext);
}

export function RealtimeProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [socket, setSocket] = useState<Socket | null>(null);
  const [connected, setConnected] = useState(false);
  const [onlineUserIds, setOnlineUserIds] = useState<ReadonlySet<string>>(new Set());
  const tokenMutation = trpc.realtime.token.useMutation();
  const tokenRef = useRef(tokenMutation.mutateAsync);

  useEffect(() => {
    tokenRef.current = tokenMutation.mutateAsync;
  }, [tokenMutation.mutateAsync]);

  useEffect(() => {
    const client = io(clientEnv.NEXT_PUBLIC_REALTIME_URL, {
      path: "/socket.io",
      autoConnect: false,
      withCredentials: true,
      transports: ["websocket", "polling"],
      reconnectionAttempts: Infinity,
      reconnectionDelayMax: 10_000,
      auth: { token: "" },
    });

    let disposed = false;
    let refreshing = false;

    async function authenticate(): Promise<boolean> {
      try {
        const { token } = await tokenRef.current();
        client.auth = { token };
        return true;
      } catch {
        return false;
      }
    }

    client.on("connect", () => {
      setConnected(true);
    });

    client.on("disconnect", () => {
      setConnected(false);
    });

    client.on("connect_error", async () => {
      if (disposed || refreshing) {
        return;
      }

      refreshing = true;
      const ok = await authenticate();
      refreshing = false;

      if (!ok) {
        return;
      }

      if (disposed) {
        return;
      }

      client.connect();
    });

    client.on("presence:update", (payload: { userIds?: string[] }) => {
      if (payload?.userIds) {
        setOnlineUserIds(new Set(payload.userIds));
      }
    });

    client.on("member:banned", () => {
      router.replace("/login");
      router.refresh();
    });

    setSocket(client);

    void authenticate().then((ok) => {
      if (ok && !disposed) {
        client.connect();
      }
    });

    return () => {
      disposed = true;
      client.removeAllListeners();
      client.disconnect();
      setSocket(null);
      setConnected(false);
    };
  }, [router]);

  const subscribeChat = useCallback(
    (chatId: string) => {
      socket?.emit("chat:subscribe", { chatId });
    },
    [socket],
  );

  const value = useMemo<RealtimeContextValue>(
    () => ({ socket, connected, onlineUserIds, subscribeChat }),
    [socket, connected, onlineUserIds, subscribeChat],
  );

  return <RealtimeContext.Provider value={value}>{children}</RealtimeContext.Provider>;
}
