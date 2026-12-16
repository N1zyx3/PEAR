import { ru } from "chrono-node";

/**
 * Result of locating a natural-language date inside a composer string.
 * The match is deliberately kept as an index/length so the UI can underline
 * the fragment without re-implementing the parser.
 */
export interface ParsedNaturalDate {
  index: number;
  length: number;
  text: string;
  date: Date;
  /** True when the fragment contained an explicit time (18:00, через 2 часа). */
  hasTime: boolean;
  /** True when the year was explicit; otherwise chrono picked the nearest one. */
  hasYear: boolean;
  source: "relative" | "chrono";
}

const RELATIVE_UNITS: Record<string, number> = {
  m: 60_000,
  h: 3_600_000,
  d: 86_400_000,
  w: 604_800_000,
};

const RELATIVE_PATTERN = /(?:^|\s)\+(\d{1,4})([mhdw])(?=\s|$|[.,;!?)])/i;

/**
 * Offset of an IANA timezone at a given instant, in minutes east of UTC.
 * chrono's ParsingReference accepts a numeric offset and shifts parsed
 * components accordingly; an IANA string alone does not move the result.
 */
export function timezoneOffsetMinutes(timezone: string, date: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);

  const value = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? "0");
  const asUtc = Date.UTC(
    value("year"),
    value("month") - 1,
    value("day"),
    value("hour"),
    value("minute"),
    value("second"),
  );

  return Math.round((asUtc - date.getTime()) / 60_000);
}

/**
 * Turns a `<input type="date">` value (YYYY-MM-DD) into a UTC instant that
 * represents the start or the end of that day *in the user's IANA zone*.
 * The offset is resolved twice so DST transitions land on the right side.
 */
export function zonedDateInputToInstant(
  value: string,
  timezone: string,
  edge: "start" | "end" = "start",
): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) {
    return null;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) {
    return null;
  }

  const wallClockAsUtc = Date.UTC(
    year,
    month - 1,
    day,
    edge === "end" ? 23 : 0,
    edge === "end" ? 59 : 0,
    edge === "end" ? 59 : 0,
  );

  let instant = wallClockAsUtc;
  for (let pass = 0; pass < 2; pass += 1) {
    instant = wallClockAsUtc - timezoneOffsetMinutes(timezone, new Date(instant)) * 60_000;
  }

  return new Date(instant).toISOString();
}

export interface ParseNaturalDateOptions {
  /** Moment the text was typed; defaults to now. */
  refDate?: Date;
  /** IANA timezone of the author; chrono accounts for the offset. */
  timezone?: string;
}

/**
 * Parses the first natural-language date in `text` using chrono with the
 * Russian locale. Supports the compact `+3d` / `+2h` / `+30m` / `+1w` presets
 * in addition to chrono's phrases ("завтра в 18:00", "12 декабря", …).
 */
export function parseNaturalDate(
  text: string,
  options: ParseNaturalDateOptions = {},
): ParsedNaturalDate | null {
  const refDate = options.refDate ?? new Date();
  const relative = RELATIVE_PATTERN.exec(text);

  if (relative) {
    const amount = Number(relative[1]);
    const unit = RELATIVE_UNITS[(relative[2] ?? "m").toLowerCase()] ?? RELATIVE_UNITS.m!;
    const raw = relative[0];
    const leadingSpace = raw.startsWith(" ") ? 1 : 0;

    return {
      index: relative.index + leadingSpace,
      length: raw.length - leadingSpace,
      text: raw.trim(),
      date: new Date(refDate.getTime() + amount * unit),
      hasTime: true,
      hasYear: true,
      source: "relative",
    };
  }

  const results = ru.casual.parse(
    text,
    options.timezone
      ? { instant: refDate, timezone: timezoneOffsetMinutes(options.timezone, refDate) }
      : refDate,
  );
  const first = results[0];

  if (!first) {
    return null;
  }

  return {
    index: first.index,
    length: first.text.length,
    text: first.text,
    date: first.date(),
    hasTime: first.start.isCertain("hour"),
    hasYear: first.start.isCertain("year"),
    source: "chrono",
  };
}

/** Human label for the date chip: local date/time in the author's IANA zone. */
export function formatDateTimeInZone(date: Date, timezone: string, locale = "ru-RU"): string {
  return new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: timezone,
  }).format(date);
}

/** Formats a number of minutes from midnight as `HH:MM`. */
export function formatMinuteOfDay(minute: number): string {
  const clamped = Math.max(0, Math.min(1439, Math.trunc(minute)));
  const hours = Math.floor(clamped / 60)
    .toString()
    .padStart(2, "0");
  const minutes = (clamped % 60).toString().padStart(2, "0");
  return `${hours}:${minutes}`;
}

/** Parses `HH:MM` into minutes from midnight; returns null for bad input. */
export function parseMinuteOfDay(value: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) {
    return null;
  }

  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) {
    return null;
  }

  return hours * 60 + minutes;
}

/** Local minutes-from-midnight for `date` in the given IANA timezone. */
export function minuteOfDayInZone(date: Date, timezone: string): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: timezone,
  }).formatToParts(date);

  const hour = Number(parts.find((part) => part.type === "hour")?.value ?? "0");
  const minute = Number(parts.find((part) => part.type === "minute")?.value ?? "0");
  return (hour % 24) * 60 + minute;
}

/** True when the instant is in the future relative to `now`. */
export function isFutureInstant(value: Date | string, now = new Date()): boolean {
  return new Date(value).getTime() > now.getTime();
}
