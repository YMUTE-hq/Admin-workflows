import { describe, expect, it } from "vitest";
import { checkRateLimit, clearRateLimitBuckets } from "@/lib/rate-limit";
import {
  DEFAULT_WORKSPACE_PREFS,
  formatEntityCode,
  formatWorkspaceDate,
  formatWorkspaceTime,
  isWorkingDay,
} from "@/lib/utils";

describe("Workspace Date/Time Defaults (Asia/Kolkata, DD MMM YYYY, 12h, Mon–Fri)", () => {
  it("formats dates in DD MMM YYYY and 12-hour time in Asia/Kolkata by default", () => {
    // 2026-12-22T12:30:00Z == 22 Dec 2026, 06:00 PM IST
    const sample = new Date("2026-12-22T12:30:00.000Z");

    expect(DEFAULT_WORKSPACE_PREFS.timezone).toBe("Asia/Kolkata");
    expect(DEFAULT_WORKSPACE_PREFS.workingDays).toEqual([1, 2, 3, 4, 5]);
    expect(formatWorkspaceDate(sample)).toBe("22 Dec 2026");
    expect(formatWorkspaceTime(sample)).toBe("06:00 PM");
  });

  it("identifies Monday–Friday as working days and Saturday–Sunday as non-working days", () => {
    const tuesday = new Date("2026-12-22T06:00:00.000Z");
    const saturday = new Date("2026-12-26T06:00:00.000Z");
    const sunday = new Date("2026-12-27T06:00:00.000Z");

    expect(isWorkingDay(tuesday)).toBe(true);
    expect(isWorkingDay(saturday)).toBe(false);
    expect(isWorkingDay(sunday)).toBe(false);
  });

  it("formats sequential entity codes and enforces rate limits", () => {
    expect(formatEntityCode("YMT", 1)).toBe("YMT-001");
    expect(formatEntityCode("PRJ", 42)).toBe("PRJ-042");

    clearRateLimitBuckets();
    expect(checkRateLimit("test:key", 2, 60_000).allowed).toBe(true);
    expect(checkRateLimit("test:key", 2, 60_000).allowed).toBe(true);
    expect(checkRateLimit("test:key", 2, 60_000).allowed).toBe(false);
  });
});
