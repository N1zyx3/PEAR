export function isNetworkError(error: unknown): boolean {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return true;
  }

  const message =
    error instanceof Error
      ? `${error.name} ${error.message}`
      : typeof error === "string"
        ? error
        : "";

  return /failed to fetch|fetch failed|network ?error|networkerror|load failed|offline/i.test(
    message,
  );
}

/**
 * Whether a failed send can wait in the outbox. Media, polls and slides hold
 * attachment ids that may be cancelled later, so only plain messages queue.
 */
export function isQueueableMessage(input: {
  attachmentIds?: readonly string[];
  poll?: unknown;
  slideDeck?: unknown;
}): boolean {
  return !input.poll && !input.slideDeck && (input.attachmentIds?.length ?? 0) === 0;
}
