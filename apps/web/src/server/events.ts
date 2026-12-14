import { getServerEnv, REALTIME_CHANNEL, type RealtimeEnvelope } from "@pear/shared";
import Redis from "ioredis";

let publisher: Redis | null = null;

/**
 * One Redis publisher per web process. Realtime subscribes to the shared
 * channel and fans events out to Socket.IO rooms.
 */
function getPublisher(): Redis {
  if (publisher) {
    return publisher;
  }

  publisher = new Redis(getServerEnv().REDIS_URL, {
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
    lazyConnect: false,
  });

  publisher.on("error", (error) => {
    console.error("[realtime] redis publisher error", error.message);
  });

  return publisher;
}

/**
 * Publishing must never fail a database mutation. If Redis is down the
 * message is still stored; clients pick it up on the next refetch/reconnect.
 */
export async function publishRealtime<T>(envelope: RealtimeEnvelope<T>): Promise<void> {
  try {
    await getPublisher().publish(REALTIME_CHANNEL, JSON.stringify(envelope));
  } catch (error) {
    console.error("[realtime] failed to publish event", error);
  }
}

export function publishToRoom<T>(room: string, event: RealtimeEnvelope<T>["event"], payload: T) {
  return publishRealtime({ room, event, payload });
}

/**
 * Realtime keeps online users in a Redis set per workspace. The web process
 * reads it for `@here` fan-out; a Redis outage simply yields an empty set.
 */
export async function getOnlineUserIds(workspaceId: string): Promise<Set<string>> {
  try {
    const ids = await getPublisher().smembers(`presence:${workspaceId}`);
    return new Set(ids);
  } catch (error) {
    console.error("[presence] failed to read online users", error);
    return new Set();
  }
}

export async function isUserOnline(workspaceId: string, userId: string): Promise<boolean> {
  try {
    return (await getPublisher().sismember(`presence:${workspaceId}`, userId)) === 1;
  } catch {
    return false;
  }
}
