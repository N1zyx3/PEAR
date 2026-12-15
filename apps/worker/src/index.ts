import { createServer } from "node:http";
import path from "node:path";

import { getServerEnv } from "@pear/shared";
import { config as loadEnv } from "dotenv";

loadEnv({ path: path.resolve(process.cwd(), "../../.env"), quiet: true });
loadEnv({ quiet: true });

const env = getServerEnv();
const intervalMs = env.WORKER_INTERVAL_SECONDS * 1000;

interface MaintenanceResult {
  scheduled: number;
  reminders: number;
  linkPreviews: number;
  push: { sent: number; skipped: number; expired: number };
}

let running = false;
let timer: NodeJS.Timeout | null = null;
let stopping = false;

async function tick(): Promise<void> {
  if (running || stopping) {
    return;
  }

  if (!env.MAINTENANCE_SECRET) {
    console.warn("[worker] MAINTENANCE_SECRET is not configured; skipping tick");
    return;
  }

  running = true;

  try {
    const response = await fetch(`${env.APP_URL}/api/maintenance/run`, {
      method: "POST",
      headers: { authorization: `Bearer ${env.MAINTENANCE_SECRET}` },
    });

    if (!response.ok) {
      console.error(`[worker] maintenance responded HTTP ${response.status}`);
      return;
    }

    const result = (await response.json()) as MaintenanceResult;
    if (result.scheduled || result.reminders || result.linkPreviews || result.push.sent) {
      console.log(
        `[worker] scheduled=${result.scheduled} reminders=${result.reminders}` +
          ` linkPreviews=${result.linkPreviews} push=${result.push.sent}` +
          (result.push.expired ? ` expired=${result.push.expired}` : ""),
      );
    }
  } catch (error) {
    console.error("[worker] tick failed", error instanceof Error ? error.message : error);
  } finally {
    running = false;
  }
}

const healthServer = createServer((request, response) => {
  if (request.url === "/health") {
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({ ok: !stopping, service: "worker" }));
    return;
  }

  response.writeHead(404, { "content-type": "text/plain" });
  response.end("Not found");
});

healthServer.listen(env.WORKER_PORT, () => {
  console.log(
    `[worker] listening on :${env.WORKER_PORT}, tick every ${env.WORKER_INTERVAL_SECONDS}s`,
  );
  void tick();
  timer = setInterval(() => void tick(), intervalMs);
});

function shutdown(signal: string): void {
  if (stopping) {
    return;
  }

  stopping = true;
  console.log(`[worker] ${signal} received, shutting down`);
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
  healthServer.close(() => process.exit(0));
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
