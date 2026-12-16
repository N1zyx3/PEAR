import { describe, expect, it } from "vitest";

import {
  formatMinuteOfDay,
  isFutureInstant,
  minuteOfDayInZone,
  parseMinuteOfDay,
  parseNaturalDate,
  zonedDateInputToInstant,
} from "./datetimes";

const REF = new Date("2026-12-14T09:00:00.000Z");
const MOSCOW = "Europe/Moscow";

describe("parseNaturalDate", () => {
  it("parses Russian relative phrases in the author's timezone", () => {
    const parsed = parseNaturalDate("созвон завтра в 18:00", {
      refDate: REF,
      timezone: MOSCOW,
    });

    expect(parsed).not.toBeNull();
    expect(parsed?.hasTime).toBe(true);
    expect(parsed?.date.toISOString()).toBe("2026-12-15T15:00:00.000Z");
    expect(parsed?.text).toContain("завтра");
  });

  it("parses «через 2 часа»", () => {
    const parsed = parseNaturalDate("через 2 часа", { refDate: REF, timezone: MOSCOW });
    expect(parsed?.date.toISOString()).toBe("2026-12-14T11:00:00.000Z");
  });

  it("parses explicit dates", () => {
    const parsed = parseNaturalDate("12 декабря", { refDate: REF, timezone: MOSCOW });
    expect(parsed).not.toBeNull();
    // Check the calendar date in the author's timezone, not UTC.
    const localDate = new Intl.DateTimeFormat("en-CA", {
      timeZone: MOSCOW,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(parsed!.date);
    expect(localDate).toBe("2026-12-12");
  });

  it("supports the compact +Nd preset", () => {
    const parsed = parseNaturalDate("напомни +3d", { refDate: REF, timezone: MOSCOW });
    expect(parsed?.source).toBe("relative");
    expect(parsed?.date.toISOString()).toBe("2026-12-17T09:00:00.000Z");
    expect(parsed?.index).toBe(8);
    expect(parsed?.text).toBe("+3d");
  });

  it("supports +2h and +30m", () => {
    expect(parseNaturalDate("+2h", { refDate: REF })?.date.toISOString()).toBe(
      "2026-12-14T11:00:00.000Z",
    );
    expect(parseNaturalDate("+30m", { refDate: REF })?.date.toISOString()).toBe(
      "2026-12-14T09:30:00.000Z",
    );
  });

  it("returns null when there is no date", () => {
    expect(parseNaturalDate("обычное сообщение", { refDate: REF })).toBeNull();
  });
});

describe("minute helpers", () => {
  it("formats minutes from midnight", () => {
    expect(formatMinuteOfDay(0)).toBe("00:00");
    expect(formatMinuteOfDay(8 * 60 + 5)).toBe("08:05");
    expect(formatMinuteOfDay(23 * 60 + 59)).toBe("23:59");
  });

  it("parses HH:MM", () => {
    expect(parseMinuteOfDay("08:05")).toBe(485);
    expect(parseMinuteOfDay("24:00")).toBeNull();
    expect(parseMinuteOfDay("nope")).toBeNull();
  });

  it("computes the local minute of day", () => {
    // 09:00 UTC is 12:00 in Moscow.
    expect(minuteOfDayInZone(REF, MOSCOW)).toBe(720);
  });

  it("compares instants", () => {
    expect(isFutureInstant("2026-12-14T10:00:00.000Z", REF)).toBe(true);
    expect(isFutureInstant("2026-12-14T08:00:00.000Z", REF)).toBe(false);
  });
});

describe("zonedDateInputToInstant", () => {
  it("maps a local day to UTC in a fixed-offset zone", () => {
    expect(zonedDateInputToInstant("2026-12-01", MOSCOW, "start")).toBe("2026-11-30T21:00:00.000Z");
    expect(zonedDateInputToInstant("2026-12-01", MOSCOW, "end")).toBe("2026-12-01T20:59:59.000Z");
  });

  it("honours summer time", () => {
    expect(zonedDateInputToInstant("2026-07-01", "Europe/Berlin", "start")).toBe(
      "2026-06-30T22:00:00.000Z",
    );
  });

  it("rejects malformed input", () => {
    expect(zonedDateInputToInstant("01.12.2026", MOSCOW)).toBeNull();
  });
});
