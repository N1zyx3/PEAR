"use client";

import type { MessageSendInput } from "@pear/shared";

/**
 * Small IndexedDB layer for the PWA:
 *
 * - `messages` keeps the newest ~50 messages per chat so the conversation
 *   still renders during a cold offline start;
 * - `outbox` holds sends that failed because the network was gone. The
 *   server deduplicates by `(authorId, clientId)`, so replaying is safe.
 *
 * Every function degrades to a no-op when IndexedDB is unavailable.
 */
const DB_NAME = "pear-offline";
const DB_VERSION = 1;
const MESSAGES_STORE = "messages";
const OUTBOX_STORE = "outbox";
const MESSAGES_PER_CHAT = 50;

export interface CacheableMessage {
  id: string;
  chatId: string;
  createdAt: string;
}

interface StoredMessage extends CacheableMessage {
  key: string;
  cachedAt: number;
}

export interface OutboxItem {
  clientId: string;
  chatId: string;
  queuedAt: number;
  payload: MessageSendInput;
}

let databasePromise: Promise<IDBDatabase | null> | null = null;

function openDatabase(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") {
    return Promise.resolve(null);
  }

  if (databasePromise) {
    return databasePromise;
  }

  databasePromise = new Promise<IDBDatabase | null>((resolve) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(MESSAGES_STORE)) {
        const store = database.createObjectStore(MESSAGES_STORE, { keyPath: "key" });
        store.createIndex("chatId", "chatId", { unique: false });
      }
      if (!database.objectStoreNames.contains(OUTBOX_STORE)) {
        const store = database.createObjectStore(OUTBOX_STORE, { keyPath: "clientId" });
        store.createIndex("chatId", "chatId", { unique: false });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
    request.onblocked = () => resolve(null);
  });

  return databasePromise;
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T | null> {
  return new Promise((resolve) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => resolve();
    transaction.onabort = () => resolve();
  });
}

export async function cacheMessages<T extends CacheableMessage>(
  messages: readonly T[],
): Promise<void> {
  if (messages.length === 0) {
    return;
  }

  const database = await openDatabase();
  if (!database) {
    return;
  }

  try {
    const transaction = database.transaction(MESSAGES_STORE, "readwrite");
    const store = transaction.objectStore(MESSAGES_STORE);
    const now = Date.now();
    const touchedChats = new Set<string>();

    for (const message of messages) {
      store.put({
        ...message,
        key: `${message.chatId}:${message.id}`,
        cachedAt: now,
      } satisfies StoredMessage);
      touchedChats.add(message.chatId);
    }

    for (const chatId of touchedChats) {
      const existing = await requestToPromise(
        store.index("chatId").getAll(chatId) as IDBRequest<StoredMessage[]>,
      );
      if (!existing || existing.length <= MESSAGES_PER_CHAT) {
        continue;
      }

      const overflow = [...existing]
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
        .slice(0, existing.length - MESSAGES_PER_CHAT);

      for (const message of overflow) {
        store.delete(message.key);
      }
    }

    await transactionDone(transaction);
  } catch {
    // A failed cache write must never break messaging.
  }
}

export async function readCachedMessages<T extends CacheableMessage>(chatId: string): Promise<T[]> {
  const database = await openDatabase();
  if (!database) {
    return [];
  }

  try {
    const transaction = database.transaction(MESSAGES_STORE, "readonly");
    const rows = await requestToPromise(
      transaction.objectStore(MESSAGES_STORE).index("chatId").getAll(chatId) as IDBRequest<
        (T & StoredMessage)[]
      >,
    );
    await transactionDone(transaction);
    if (!rows) {
      return [];
    }

    return rows
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .slice(-MESSAGES_PER_CHAT)
      .map(({ key: _key, cachedAt: _cachedAt, ...message }) => message as T);
  } catch {
    return [];
  }
}

export async function enqueueOutbox(item: OutboxItem): Promise<void> {
  const database = await openDatabase();
  if (!database) {
    return;
  }

  try {
    const transaction = database.transaction(OUTBOX_STORE, "readwrite");
    transaction.objectStore(OUTBOX_STORE).put(item);
    await transactionDone(transaction);
  } catch {
    // Ignore — the message will simply show a normal send error.
  }
}

export async function listOutbox(): Promise<OutboxItem[]> {
  const database = await openDatabase();
  if (!database) {
    return [];
  }

  try {
    const transaction = database.transaction(OUTBOX_STORE, "readonly");
    const rows = await requestToPromise(
      transaction.objectStore(OUTBOX_STORE).getAll() as IDBRequest<OutboxItem[]>,
    );
    await transactionDone(transaction);
    return (rows ?? []).sort((a, b) => a.queuedAt - b.queuedAt);
  } catch {
    return [];
  }
}

export async function removeOutbox(clientId: string): Promise<void> {
  const database = await openDatabase();
  if (!database) {
    return;
  }

  try {
    const transaction = database.transaction(OUTBOX_STORE, "readwrite");
    transaction.objectStore(OUTBOX_STORE).delete(clientId);
    await transactionDone(transaction);
  } catch {
    // Ignore.
  }
}

export async function countOutbox(): Promise<number> {
  const database = await openDatabase();
  if (!database) {
    return 0;
  }

  try {
    const transaction = database.transaction(OUTBOX_STORE, "readonly");
    const count = await requestToPromise(
      transaction.objectStore(OUTBOX_STORE).count() as IDBRequest<number>,
    );
    await transactionDone(transaction);
    return count ?? 0;
  } catch {
    return 0;
  }
}
