import { getServerEnv } from "@pear/shared";
import { sendNotification, setVapidDetails } from "web-push";

export interface PushTarget {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface PushConfig {
  publicKey: string;
  privateKey: string;
  subject: string;
}

let cached: PushConfig | null | undefined;

/** Returns VAPID config or null when push is not configured. */
export function getPushConfig(): PushConfig | null {
  if (cached !== undefined) {
    return cached;
  }

  const env = getServerEnv();
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) {
    cached = null;
    return cached;
  }

  cached = {
    publicKey: env.VAPID_PUBLIC_KEY,
    privateKey: env.VAPID_PRIVATE_KEY,
    subject: env.VAPID_SUBJECT,
  };
  setVapidDetails(cached.subject, cached.publicKey, cached.privateKey);
  return cached;
}

export function isPushConfigured(): boolean {
  return getPushConfig() !== null;
}

export function publicVapidKey(): string | null {
  return getPushConfig()?.publicKey ?? null;
}

export interface PushSendResult {
  sent: number;
  /** Endpoints the push service reported as gone (404/410). */
  expired: string[];
  failed: number;
}

/** Sends the same JSON payload to every subscription of one user. */
export async function sendPushToTargets(
  targets: readonly PushTarget[],
  payload: unknown,
): Promise<PushSendResult> {
  if (!getPushConfig() || targets.length === 0) {
    return { sent: 0, expired: [], failed: 0 };
  }

  const body = JSON.stringify(payload);
  const result: PushSendResult = { sent: 0, expired: [], failed: 0 };

  await Promise.all(
    targets.map(async (target) => {
      try {
        await sendNotification(
          { endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } },
          body,
          { TTL: 3_600, urgency: "normal" },
        );
        result.sent += 1;
      } catch (error) {
        const status =
          error && typeof error === "object" && "statusCode" in error
            ? Number((error as { statusCode?: number }).statusCode)
            : 0;

        if (status === 404 || status === 410) {
          result.expired.push(target.endpoint);
        } else {
          result.failed += 1;
          console.error("[push] send failed", status, (error as Error)?.message);
        }
      }
    }),
  );

  return result;
}
