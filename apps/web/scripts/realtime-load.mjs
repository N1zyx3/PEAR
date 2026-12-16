#!/usr/bin/env node
// Simple Socket.IO load probe: connects N clients, joins presence and emits
// typing on a timer for DURATION seconds. Requires a valid socket token.
//
// Run from apps/web:
//   LOAD_TOKEN=... node scripts/realtime-load.mjs
//   LOAD_USERNAME=user LOAD_PASSWORD=secret LOAD_COOKIE=... node scripts/realtime-load.mjs
// Optional: APP_URL, REALTIME_URL, SOCKETS (default 100), DURATION (seconds).

import { io } from "socket.io-client";

const APP_URL = (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
const REALTIME_URL = (process.env.REALTIME_URL ?? "http://localhost:3001").replace(/\/$/, "");
const SOCKETS = Number(process.env.SOCKETS ?? 100);
const DURATION_SECONDS = Number(process.env.DURATION ?? 30);
const CHAT_ID = process.env.LOAD_CHAT_ID ?? null;

async function mintToken() {
  if (process.env.LOAD_TOKEN) {
    return process.env.LOAD_TOKEN;
  }

  let cookie = process.env.LOAD_COOKIE ?? "";

  if (!cookie) {
    const username = process.env.LOAD_USERNAME;
    const password = process.env.LOAD_PASSWORD;
    if (!username || !password) {
      throw new Error("Set LOAD_TOKEN, LOAD_COOKIE, or LOAD_USERNAME + LOAD_PASSWORD");
    }

    const response = await fetch(`${APP_URL}/api/auth/sign-in/username`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: APP_URL },
      body: JSON.stringify({ username, password }),
    });

    if (!response.ok) {
      throw new Error(`Sign-in failed with HTTP ${response.status}: ${await response.text()}`);
    }

    const setCookies =
      typeof response.headers.getSetCookie === "function" ? response.headers.getSetCookie() : [];
    cookie = setCookies.map((value) => value.split(";")[0]).join("; ");
  }

  const response = await fetch(`${APP_URL}/api/trpc/realtime.token?batch=1`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie, origin: APP_URL },
    body: JSON.stringify({ 0: { json: null } }),
  });

  if (!response.ok) {
    throw new Error(`Token request failed with HTTP ${response.status}: ${await response.text()}`);
  }

  const payload = await response.json();
  const token = payload?.[0]?.result?.data?.json?.token;
  if (typeof token !== "string") {
    throw new Error(`Unexpected token response: ${JSON.stringify(payload).slice(0, 200)}`);
  }
  return token;
}

const token = await mintToken();
let connected = 0;
let errors = 0;
let typingEvents = 0;
const sockets = [];

for (let index = 0; index < SOCKETS; index += 1) {
  const socket = io(REALTIME_URL, {
    path: "/socket.io",
    transports: ["websocket"],
    auth: { token },
    reconnection: true,
    reconnectionDelayMax: 5000,
  });

  socket.on("connect", () => {
    connected += 1;
    if (CHAT_ID) {
      socket.emit("chat:subscribe", { chatId: CHAT_ID });
    }
  });
  socket.on("connect_error", () => {
    errors += 1;
  });
  socket.on("disconnect", () => {
    connected = Math.max(0, connected - 1);
  });
  sockets.push(socket);
}

const typingTimer = setInterval(() => {
  for (const socket of sockets) {
    if (socket.connected && CHAT_ID) {
      socket.emit("typing", {
        chatId: CHAT_ID,
        isTyping: Math.random() > 0.5,
      });
      typingEvents += 1;
    }
  }
}, 1000);

const report = setInterval(() => {
  console.log(`[load] connected=${connected}/${SOCKETS} errors=${errors} typing=${typingEvents}`);
}, 2000);

setTimeout(() => {
  clearInterval(typingTimer);
  clearInterval(report);
  console.log(
    JSON.stringify({
      sockets: SOCKETS,
      connected,
      errors,
      typingEvents,
      durationSeconds: DURATION_SECONDS,
    }),
  );
  for (const socket of sockets) {
    socket.disconnect();
  }
  process.exit(0);
}, DURATION_SECONDS * 1000);
