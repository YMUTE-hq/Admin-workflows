import { describe, expect, it } from "vitest";
import {
  calculateProjectProgress,
  isTaskOverdue,
} from "@/lib/services/project-progress";
import { wouldCreateDependencyCycle } from "@/lib/services/task-dependencies";
import { createProjectSchema } from "@/lib/validations/projects";
import {
  createTaskSchema,
  deliverableLinkSchema,
  rejectTaskSchema,
} from "@/lib/validations/tasks";

describe("Phase 2 — Project Progress Calculation", () => {
  it("returns 0% and hasActiveTasks=false when no active tasks exist", () => {
    expect(calculateProjectProgress([])).toEqual({
      completed: 0,
      activeTotal: 0,
      cancelled: 0,
      percent: 0,
      hasActiveTasks: false,
    });
  });

  it("excludes CANCELLED and archived tasks from numerator and denominator", () => {
    const result = calculateProjectProgress([
      { status: "DONE" },
      { status: "DONE" },
      { status: "IN_PROGRESS" },
      { status: "CANCELLED" },
      { status: "NOT_STARTED", isArchived: true },
    ]);

    expect(result).toEqual({
      completed: 2,
      activeTotal: 3,
      cancelled: 1,
      percent: 67,
      hasActiveTasks: true,
    });
  });

  it("reports 100% when all non-cancelled active tasks are DONE", () => {
    const result = calculateProjectProgress([
      { status: "DONE" },
      { status: "DONE" },
      { status: "CANCELLED" },
    ]);
    expect(result.percent).toBe(100);
    expect(result.completed).toBe(2);
    expect(result.activeTotal).toBe(2);
  });
});

describe("Phase 2 — Overdue Detection (Asia/Kolkata)", () => {
  // 2026-12-22T12:00:00Z => 22 Dec 2026 05:30 PM IST
  const now = new Date("2026-12-22T12:00:00.000Z");

  it("flags active tasks with dueDate strictly before today as overdue", () => {
    expect(
      isTaskOverdue({ status: "IN_PROGRESS", dueDate: "2026-12-21T00:00:00.000Z" }, now),
    ).toBe(true);
    expect(
      isTaskOverdue({ status: "IN_REVIEW", dueDate: "2026-12-21T00:00:00.000Z" }, now),
    ).toBe(true);
  });

  it("does not flag DONE, CANCELLED, due-today, future, or undated tasks as overdue", () => {
    expect(
      isTaskOverdue({ status: "DONE", dueDate: "2026-12-20T00:00:00.000Z" }, now),
    ).toBe(false);
    expect(
      isTaskOverdue({ status: "CANCELLED", dueDate: "2026-12-20T00:00:00.000Z" }, now),
    ).toBe(false);
    expect(
      isTaskOverdue({ status: "IN_PROGRESS", dueDate: "2026-12-22T00:00:00.000Z" }, now),
    ).toBe(false);
    expect(
      isTaskOverdue({ status: "NOT_STARTED", dueDate: "2026-12-25T00:00:00.000Z" }, now),
    ).toBe(false);
    expect(isTaskOverdue({ status: "IN_PROGRESS", dueDate: null }, now)).toBe(false);
  });
});

describe("Phase 2 — Task Dependency Cycle Prevention", () => {
  it("blocks self-dependencies and direct or transitive circular chains", () => {
    const edges = [
      { taskId: "A", dependsOnTaskId: "B" },
      { taskId: "B", dependsOnTaskId: "C" },
    ];

    expect(wouldCreateDependencyCycle("A", "A", edges)).toBe(true);
    expect(wouldCreateDependencyCycle("B", "A", edges)).toBe(true);
    expect(wouldCreateDependencyCycle("C", "A", edges)).toBe(true);
    expect(wouldCreateDependencyCycle("A", "D", edges)).toBe(false);
    expect(wouldCreateDependencyCycle("D", "A", edges)).toBe(false);
  });
});

describe("Phase 2 — Zod Input Validation & XSS URL Protection", () => {
  it("rejects non-http(s) deliverable links and empty rejection feedback", () => {
    expect(
      deliverableLinkSchema.safeParse({
        label: "Malicious",
        url: "javascript:alert(1)",
      }).success,
    ).toBe(false);

    expect(
      deliverableLinkSchema.safeParse({
        label: "Pull Request",
        url: "https://github.com/ymute/hq/pull/1",
      }).success,
    ).toBe(true);

    expect(rejectTaskSchema.safeParse({ taskId: "t1", feedback: "no" }).success).toBe(false);
    expect(
      rejectTaskSchema.safeParse({
        taskId: "t1",
        feedback: "Missing acceptance criteria verification",
      }).success,
    ).toBe(true);
  });

  it("validates project and task creation inputs cleanly", () => {
    expect(
      createProjectSchema.safeParse({
        name: "YMUTE Core Launch",
        leadId: "u1",
        departmentId: "d1",
        status: "ACTIVE",
        startDate: "2026-12-22",
        targetDate: "2027-01-31",
      }).success,
    ).toBe(true);

    expect(
      createTaskSchema.safeParse({
        title: "Implement Kanban drag-and-drop",
        departmentId: "d1",
        priority: "HIGH",
        dueDate: "2026-12-30",
      }).success,
    ).toBe(true);
  });
});
