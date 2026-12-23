import { describe, expect, it } from "vitest";
import { canUpdateOperationalRecord, type AuthActor } from "@/lib/permissions";
import { createOperationalRecordSchema } from "@/lib/validations/blockers-decisions";
import { saveDailyUpdateSchema } from "@/lib/validations/daily-updates";
import { createInviteSchema, createWorkstreamSchema } from "@/lib/validations/team";

const founder: AuthActor = { id: "f1", role: "FOUNDER", accountStatus: "ACTIVE" };
const owner: AuthActor = { id: "m1", role: "MEMBER", accountStatus: "ACTIVE" };
const reporter: AuthActor = { id: "m2", role: "MEMBER", accountStatus: "ACTIVE" };
const bystander: AuthActor = { id: "m3", role: "MEMBER", accountStatus: "ACTIVE" };

describe("Phase 3 — Daily Updates Validation", () => {
  it("allows partial content when saving as DRAFT", () => {
    const res = saveDailyUpdateSchema.safeParse({
      reportDate: "2026-12-22",
      submissionState: "DRAFT",
      overallStatus: "ON_TRACK",
      completedWork: "",
      currentWork: "Working on API",
      nextDayPlan: "",
    });
    expect(res.success).toBe(true);
  });

  it("requires completedWork, currentWork, and nextDayPlan when SUBMITTING", () => {
    const incomplete = saveDailyUpdateSchema.safeParse({
      reportDate: "2026-12-22",
      submissionState: "SUBMITTED",
      overallStatus: "ON_TRACK",
      completedWork: "",
      currentWork: "In progress",
      nextDayPlan: "Finish tests",
    });
    expect(incomplete.success).toBe(false);

    const complete = saveDailyUpdateSchema.safeParse({
      reportDate: "2026-12-22",
      submissionState: "SUBMITTED",
      overallStatus: "AT_RISK",
      completedWork: "Finished daily updates API and Prisma schema",
      currentWork: "Testing notification flows",
      nextDayPlan: "Complete analytics charts",
      deliverableLinks: [{ label: "PR #12", url: "https://github.com/ymute/hq/pull/12" }],
    });
    expect(complete.success).toBe(true);
  });

  it("rejects malicious non-http(s) deliverable links inside daily updates", () => {
    const bad = saveDailyUpdateSchema.safeParse({
      reportDate: "2026-12-22",
      submissionState: "SUBMITTED",
      overallStatus: "ON_TRACK",
      completedWork: "Done",
      currentWork: "Working",
      nextDayPlan: "Tomorrow",
      deliverableLinks: [{ label: "XSS", url: "javascript:alert(1)" }],
    });
    expect(bad.success).toBe(false);
  });
});

describe("Phase 3 — Team, Invites & Workstreams Validation", () => {
  it("validates invitation emails and workstream hex colors", () => {
    expect(
      createInviteSchema.safeParse({ email: "member@ymute.com", role: "MEMBER" }).success,
    ).toBe(true);
    expect(createInviteSchema.safeParse({ email: "not-an-email" }).success).toBe(false);

    expect(
      createWorkstreamSchema.safeParse({ name: "Operations", color: "#FFD600" }).success,
    ).toBe(true);
    expect(
      createWorkstreamSchema.safeParse({ name: "Operations", color: "yellow" }).success,
    ).toBe(false);
  });
});

describe("Phase 3 — Blockers, Risks, Dependencies & Decisions", () => {
  it("validates all 4 operational record types", () => {
    for (const recordType of ["BLOCKER", "RISK", "DEPENDENCY", "DECISION"] as const) {
      expect(
        createOperationalRecordSchema.safeParse({
          recordType,
          title: `Sample ${recordType}`,
          description: "Detailed context and impact",
          ownerId: "m1",
          impact: "HIGH",
        }).success,
      ).toBe(true);
    }
  });

  it("enforces record update authorization (Founder, Owner, Reporter only)", () => {
    const record = { ownerId: owner.id, reporterId: reporter.id };
    expect(canUpdateOperationalRecord(founder, record)).toBe(true);
    expect(canUpdateOperationalRecord(owner, record)).toBe(true);
    expect(canUpdateOperationalRecord(reporter, record)).toBe(true);
    expect(canUpdateOperationalRecord(bystander, record)).toBe(false);
  });
});
