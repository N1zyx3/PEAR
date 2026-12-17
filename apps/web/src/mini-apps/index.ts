import { digestMiniAppHtml } from "./digest";
import { dutyMiniAppHtml } from "./duty";
import { notesMiniAppHtml } from "./notes";

/**
 * Server-side bundle of built-in app documents. Documents are rendered into
 * `iframe.srcdoc`, so there is no public URL and no way to navigate directly
 * to an app outside the host shell.
 */
const MINI_APP_SOURCES: Record<string, string> = {
  notes: notesMiniAppHtml,
  duty: dutyMiniAppHtml,
  digest: digestMiniAppHtml,
};

export function getMiniAppSource(slug: string): string | null {
  return MINI_APP_SOURCES[slug] ?? null;
}
