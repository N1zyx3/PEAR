import { createServer } from "node:http";
import path from "node:path";

import { getPrisma, pingDatabase } from "@pear/db";
import {
  getServerEnv,
  REALTIME_CHANNEL,
  RealtimeEvent,
  chatRoom,
  userRoom,
  workspaceRoom,
  type RealtimeEnvelope,
  type TypingPayload,
} from "@pear/shared";
import { verifySocketToken } from "@pear/shared/socket-token";
import { config as loadEnv } from "dotenv";
import Redis from "ioredis";
import { Server } from "socket.io";

// The canonical .env lives at the repository root, but the process may be
// started from apps/realtime. Load both so production overrides still win.
loadEnv({ path: path.resolve(process.cwd(), "../../.env"), quiet: true });
loadEnv({ quiet: true });

const env = getServerEnv();
const db = getPrisma();

interface SocketUser {
  id: string;
  username: string | null;
  displayName: string | null;
  name: string;
  image: string | null;
}

interface SocketData {
  user: SocketUser;
  workspaceId: string;
  membershipId: string;
  lastTypingAt: number;
}

const httpServer = createServer(async (request, response) => {
  if (request.url === "/health") {
    try {
      await Promise.all([pingDatabase(), redis.ping()]);
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ ok: true, service: "realtime" }));
    } catch (error) {
      response.writeHead(503, { "content-type": "application/json" });
      response.end(
        JSON.stringify({
          ok: false,
          service: "realtime",
          error: error instanceof Error ? error.message : "unknown error",
        }),
      );
    }
    return;
  }

  response.writeHead(404, { "content-type": "text/plain" });
  response.end("Not found");
});

const io = new Server<
  Record<string, never>,
  Record<string, never>,
  Record<string, never>,
  SocketData
>(httpServer, {
  path: "/socket.io",
  serveClient: false,
  cors: {
    origin: [env.APP_URL],
    credentials: true,
  },
});

const redis = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
const subscriber = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });

redis.on("error", (error) => console.error("[realtime] redis error", error.message));
subscriber.on("error", (error) => console.error("[realtime] subscriber error", error.message));

/** Per-process reference count so one user can open several tabs. */
const connectionCounts = new Map<string, number>();

async function publishPresence(workspaceId: string): Promise<void> {
  const userIds = await redis.smembers(`presence:${workspaceId}`);
  io.to(workspaceRoom(workspaceId)).emit(RealtimeEvent.Presence, { userIds });
}

io.use(async (socket, next) => {
  const token = socket.handshake.auth?.token;
  const payload =
    typeof token === "string" ? verifySocketToken(token, env.BETTER_AUTH_SECRET) : null;

  if (!payload) {
    next(new Error("unauthorized"));
    return;
  }

  const membership = await db.membership.findUnique({
    where: { id: payload.membershipId },
    include: {
      user: {
        select: {
          id: true,
          username: true,
          displayName: true,
          name: true,
          image: true,
          bannedAt: true,
        },
      },
    },
  });

  if (
    !membership ||
    membership.userId !== payload.userId ||
    membership.workspaceId !== payload.workspaceId ||
    membership.user.bannedAt
  ) {
    next(new Error("forbidden"));
    return;
  }

  socket.data.user = {
    id: membership.user.id,
    username: membership.user.username,
    displayName: membership.user.displayName,
    name: membership.user.name,
    image: membership.user.image,
  };
  socket.data.workspaceId = membership.workspaceId;
  socket.data.membershipId = membership.id;
  socket.data.lastTypingAt = 0;

  next();
});

io.on("connection", async (socket) => {
  const { user, workspaceId } = socket.data;

  await socket.join([workspaceRoom(workspaceId), userRoom(user.id)]);

  const chatMemberships = await db.chatMember.findMany({
    where: { userId: user.id, chat: { workspaceId } },
    select: { chatId: true },
  });
  await Promise.all(chatMemberships.map(({ chatId }) => socket.join(chatRoom(chatId))));

  const count = (connectionCounts.get(user.id) ?? 0) + 1;
  connectionCounts.set(user.id, count);
  if (count === 1) {
    await redis.sadd(`presence:${workspaceId}`, user.id);
    await publishPresence(workspaceId);
  }

  socket.on("chat:subscribe", async (payload: { chatId?: unknown }) => {
    if (typeof payload?.chatId !== "string") {
      return;
    }

    const membership = await db.chatMember.findUnique({
      where: { chatId_userId: { chatId: payload.chatId, userId: user.id } },
      select: { chatId: true },
    });

    if (membership) {
      await socket.join(chatRoom(membership.chatId));
    }
  });

  socket.on("typing", (payload: { chatId?: unknown; isTyping?: unknown }) => {
    if (typeof payload?.chatId !== "string" || typeof payload.isTyping !== "boolean") {
      return;
    }

    if (!socket.rooms.has(chatRoom(payload.chatId))) {
      return;
    }

    const now = Date.now();
    if (payload.isTyping && now - socket.data.lastTypingAt < 700) {
      return;
    }
    socket.data.lastTypingAt = now;

    const typingPayload: TypingPayload = {
      chatId: payload.chatId,
      userId: user.id,
      author: user,
      isTyping: payload.isTyping,
    };

    socket.to(chatRoom(payload.chatId)).emit(RealtimeEvent.Typing, typingPayload);
  });

  socket.on("disconnect", async () => {
    const remaining = (connectionCounts.get(user.id) ?? 1) - 1;

    if (remaining > 0) {
      connectionCounts.set(user.id, remaining);
      return;
    }

    connectionCounts.delete(user.id);
    await redis.srem(`presence:${workspaceId}`, user.id);
    await publishPresence(workspaceId);
    await db.user
      .update({ where: { id: user.id }, data: { lastSeenAt: new Date() } })
      .catch(() => undefined);
  });
});

subscriber.subscribe(REALTIME_CHANNEL).catch((error: unknown) => {
  console.error("[realtime] failed to subscribe", error);
});

subscriber.on("message", (channel, raw) => {
  if (channel !== REALTIME_CHANNEL) {
    return;
  }

  try {
    const envelope = JSON.parse(raw) as RealtimeEnvelope;
    if (!envelope.room || !envelope.event) {
      return;
    }

    if (envelope.event === RealtimeEvent.MemberBanned) {
      const payload = envelope.payload as { userId?: unknown } | null;
      if (typeof payload?.userId === "string") {
        io.to(userRoom(payload.userId)).emit(envelope.event, envelope.payload);
        io.in(userRoom(payload.userId)).disconnectSockets(true);
      }
      return;
    }

    io.to(envelope.room).emit(envelope.event, envelope.payload);
  } catch (error) {
    console.error("[realtime] malformed event", error);
  }
});

httpServer.listen(env.REALTIME_PORT, () => {
  console.log(`[realtime] listening on :${env.REALTIME_PORT}`);
});

async function shutdown(signal: string): Promise<void> {
  console.log(`[realtime] ${signal} received, shutting down`);
  io.close();
  httpServer.close();
  await Promise.allSettled([redis.quit(), subscriber.quit()]);
  process.exit(0);
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
