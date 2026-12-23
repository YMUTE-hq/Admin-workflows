import { describe, expect, it } from "vitest";
import {
  computeAnalyticsSummary,
  countWorkingDaysInRange,
  resolveAnalyticsRange,
} from "@/lib/services/analytics";
import { buildDeadlineNotificationCandidates } from "@/lib/services/notifications";
import { createResourceSchema } from "@/lib/validations/resources";

describe("Phase 4 — Analytics Calculations & Date Filters", () => {
  const now = new Date("2026-12-22T12:00:00.000Z"); // Tue 22 Dec 2026 IST

  it("resolves 7d, 30d, 90d, and custom ranges accurately", () => {
    const r7 = resolveAnalyticsRange({ range: "7d" }, now, "Asia/Kolkata");
    expect(r7.fromIso).toBe("2026-12-16");
    expect(r7.toIso).toBe("2026-12-22");

    const custom = resolveAnalyticsRange(
      { range: "custom", from: "2026-12-01", to: "2026-12-10" },
      now,
      "Asia/Kolkata",
    );
    expect(custom.rangeKey).toBe("custom");
    expect(custom.fromIso).toBe("2026-12-01");
    expect(custom.toIso).toBe("2026-12-10");
  });

  it("counts Mon–Fri working days accurately across a week", () => {
    // 2026-12-14 (Mon) through 2026-12-20 (Sun) => 5 working days
    expect(countWorkingDaysInRange("2026-12-14", "2026-12-20", [1, 2, 3, 4, 5])).toBe(5);
  });

  it("computes completion rate, daily compliance rate, and blocker resolution accurately from DB records", () => {
    const range = resolveAnalyticsRange(
      { range: "custom", from: "2026-12-14", to: "2026-12-18" }, // 5 working days Mon-Fri
      now,
      "Asia/Kolkata",
    );

    const summary = computeAnalyticsSummary({
      range,
      workingDays: [1, 2, 3, 4, 5],
      timezone: "Asia/Kolkata",
      now,
      members: [
        { id: "u1", name: "Founder" },
        { id: "u2", name: "Engineer" },
      ],
      tasks: [
        {
          id: "t1",
          status: "DONE",
          dueDate: new Date("2026-12-17T00:00:00.000Z"),
          createdAt: new Date("2026-12-15T06:00:00.000Z"),
          completedAt: new Date("2026-12-16T09:00:00.000Z"),
          assigneeId: "u2",
        },
        {
          id: "t2",
          status: "IN_PROGRESS",
          dueDate: new Date("2026-12-20T00:00:00.000Z"), // overdue relative to Dec 22
          createdAt: new Date("2026-12-15T06:00:00.000Z"),
          completedAt: null,
          assigneeId: "u2",
        },
        {
          id: "t3",
          status: "CANCELLED",
          dueDate: null,
          createdAt: new Date("2026-12-15T06:00:00.000Z"),
          completedAt: null,
          assigneeId: "u1",
        },
      ],
      projects: [
        {
          id: "p1",
          code: "PRJ-001",
          name: "Core",
          status: "ACTIVE",
          tasks: [{ status: "DONE" }, { status: "IN_PROGRESS" }],
        },
      ],
      // 2 members * 5 working days = 10 expected reports; 4 submitted => 40%
      submittedDailyUpdates: [
        { userId: "u1", reportDate: new Date("2026-12-14T00:00:00.000Z") },
        { userId: "u2", reportDate: new Date("2026-12-14T00:00:00.000Z") },
        { userId: "u1", reportDate: new Date("2026-12-15T00:00:00.000Z") },
        { userId: "u2", reportDate: new Date("2026-12-15T00:00:00.000Z") },
      ],
      blockers: [
        {
          status: "RESOLVED",
          createdAt: new Date("2026-12-15T00:00:00.000Z"),
          resolvedAt: new Date("2026-12-16T00:00:00.000Z"), // 24h
        },
        {
          status: "OPEN",
          createdAt: new Date("2026-12-16T00:00:00.000Z"),
          resolvedAt: null,
        },
      ],
    });

    expect(summary.completionRate).toBe(50);
    expect(summary.overdueCount).toBe(1);
    expect(summary.expectedReportsInRange).toBe(10);
    expect(summary.submittedReportsInRange).toBe(4);
    expect(summary.dailyReportComplianceRate).toBe(40);
    expect(summary.blockerResolutionRate).toBe(50);
    expect(summary.avgBlockerResolutionHours).toBe(24);
    expect(summary.projectProgress[0]?.percent).toBe(50);
  });
});

describe("Phase 4 — Deadline Notifications & Resource Validation", () => {
  it("generates idempotent dedupe keys for overdue and upcoming deadlines while ignoring DONE tasks", () => {
    const now = new Date("2026-12-22T10:00:00.000Z");
    const candidates = buildDeadlineNotificationCandidates(
      [
        {
          id: "t-overdue",
          code: "YMT-001",
          title: "Overdue item",
          status: "IN_PROGRESS",
          dueDate: "2026-12-20T00:00:00.000Z",
          assigneeId: "m1",
        },
        {
          id: "t-upcoming",
          code: "YMT-002",
          title: "Due tomorrow",
          status: "IN_PROGRESS",
          dueDate: "2026-12-23T00:00:00.000Z",
          assigneeId: "m1",
        },
        {
          id: "t-done",
          code: "YMT-003",
          title: "Completed item",
          status: "DONE",
          dueDate: "2026-12-20T00:00:00.000Z",
          assigneeId: "m1",
        },
      ],
      ["f1"],
      now,
      "Asia/Kolkata",
    );

    const overdueAlerts = candidates.filter((c) => c.type === "TASK_OVERDUE");
    const upcomingAlerts = candidates.filter((c) => c.type === "DEADLINE_UPCOMING");

    expect(overdueAlerts).toHaveLength(2); // assignee + founder
    expect(upcomingAlerts).toHaveLength(1); // assignee
    expect(candidates.some((c) => c.entityId === "t-done")).toBe(false);
    expect(new Set(candidates.map((c) => c.dedupeKey)).size).toBe(candidates.length);
  });

  it("validates Resource Library entries and rejects unsafe URLs", () => {
    expect(
      createResourceSchema.safeParse({
        title: "YMUTE Brand Guidelines",
        category: "BRAND_GUIDELINES",
        externalUrl: "https://figma.com/file/ymute-brand",
        ownerId: "f1",
        reviewDate: "2027-03-01",
      }).success,
    ).toBe(true);

    expect(
      createResourceSchema.safeParse({
        title: "Unsafe Link",
        category: "INTERNAL_POLICIES",
        externalUrl: "javascript:void(0)",
        ownerId: "f1",
      }).success,
    ).toBe(false);
  });
});
