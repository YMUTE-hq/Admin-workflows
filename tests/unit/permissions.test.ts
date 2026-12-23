import { describe, expect, it } from "vitest";
import {
  canAccessAnalytics,
  canApproveTask,
  canAssignOrReassignTask,
  canCreateTask,
  canDeleteOrArchiveTask,
  canEditTaskWorkFields,
  canManageProjects,
  canManageTeam,
  canManageWorkspaceSettings,
  canManageWorkstreams,
  canRejectTask,
  canRequestTask,
  canTransitionTaskStatus,
  type AuthActor,
  type TaskPermissionContext,
} from "@/lib/permissions";

const founder: AuthActor = {
  id: "user-founder",
  role: "FOUNDER",
  accountStatus: "ACTIVE",
};

const memberA: AuthActor = {
  id: "user-member-a",
  role: "MEMBER",
  accountStatus: "ACTIVE",
};

const memberB: AuthActor = {
  id: "user-member-b",
  role: "MEMBER",
  accountStatus: "ACTIVE",
};

const suspendedMember: AuthActor = {
  id: "user-suspended",
  role: "MEMBER",
  accountStatus: "SUSPENDED",
};

describe("RBAC & Security Permission Matrix", () => {
  it("restricts task creation, assignment, reassignment, and deletion strictly to Founder", () => {
    expect(canCreateTask(founder)).toBe(true);
    expect(canAssignOrReassignTask(founder)).toBe(true);
    expect(canDeleteOrArchiveTask(founder)).toBe(true);

    expect(canCreateTask(memberA)).toBe(false);
    expect(canAssignOrReassignTask(memberA)).toBe(false);
    expect(canDeleteOrArchiveTask(memberA)).toBe(false);
    expect(canCreateTask(suspendedMember)).toBe(false);
  });

  it("keeps extensible task-request hook disabled for Members by default and activatable via flag", () => {
    expect(canRequestTask(memberA)).toBe(false);
    expect(canRequestTask(memberA, { taskRequestsEnabled: true })).toBe(true);
    expect(canRequestTask(suspendedMember, { taskRequestsEnabled: true })).toBe(false);
  });

  it("allows Founder to mark Founder's own assigned tasks Done directly", () => {
    const founderTask: TaskPermissionContext = {
      id: "t-founder",
      status: "IN_PROGRESS",
      assigneeId: founder.id,
      reviewerId: null,
    };

    expect(canApproveTask(founder, founderTask).allowed).toBe(true);
    expect(canTransitionTaskStatus(founder, founderTask, "DONE").allowed).toBe(true);
  });

  it("strictly blocks Team Members from self-approving their own tasks", () => {
    const memberTaskInProgress: TaskPermissionContext = {
      id: "t-1",
      status: "IN_PROGRESS",
      assigneeId: memberA.id,
      reviewerId: founder.id,
    };
    const memberTaskInReview: TaskPermissionContext = {
      id: "t-2",
      status: "IN_REVIEW",
      assigneeId: memberA.id,
      reviewerId: memberA.id, // Even if misconfigured as own reviewer!
    };

    expect(canTransitionTaskStatus(memberA, memberTaskInProgress, "DONE").allowed).toBe(false);
    expect(canApproveTask(memberA, memberTaskInReview).allowed).toBe(false);
    expect(canTransitionTaskStatus(memberA, memberTaskInReview, "DONE").allowed).toBe(false);
  });

  it("allows Team Members to submit assigned tasks for review, and allows Founder or designated reviewer to approve", () => {
    const task: TaskPermissionContext = {
      id: "t-3",
      status: "IN_PROGRESS",
      assigneeId: memberA.id,
      reviewerId: memberB.id,
    };

    // Member A submits for review
    expect(canTransitionTaskStatus(memberA, task, "IN_REVIEW").allowed).toBe(true);

    const submittedTask: TaskPermissionContext = { ...task, status: "IN_REVIEW" };
    // Designated reviewer (Member B) and Founder can approve
    expect(canApproveTask(memberB, submittedTask).allowed).toBe(true);
    expect(canApproveTask(founder, submittedTask).allowed).toBe(true);
    // Assignee cannot approve
    expect(canApproveTask(memberA, submittedTask).allowed).toBe(false);
  });

  it("requires non-empty feedback when rejecting submitted work back to In Progress", () => {
    const submittedTask: TaskPermissionContext = {
      id: "t-4",
      status: "IN_REVIEW",
      assigneeId: memberA.id,
      reviewerId: memberB.id,
    };

    expect(canRejectTask(founder, submittedTask, "").allowed).toBe(false);
    expect(canRejectTask(founder, submittedTask, "  ").allowed).toBe(false);
    expect(canRejectTask(founder, submittedTask, "Missing acceptance criteria proof").allowed).toBe(
      true,
    );
    expect(
      canTransitionTaskStatus(memberB, submittedTask, "IN_PROGRESS", {
        feedback: "Please add responsive test screenshot",
      }).allowed,
    ).toBe(true);
    expect(
      canTransitionTaskStatus(memberA, submittedTask, "IN_PROGRESS", {
        feedback: "Self reject attempt",
      }).allowed,
    ).toBe(false);
  });

  it("blocks Team Members from editing other members' tasks unless explicitly delegated via TaskEditor", () => {
    const taskOwnedByA: TaskPermissionContext = {
      id: "t-5",
      status: "IN_PROGRESS",
      assigneeId: memberA.id,
      reviewerId: founder.id,
      authorizedEditorIds: [],
    };

    expect(canEditTaskWorkFields(memberB, taskOwnedByA)).toBe(false);
    expect(canTransitionTaskStatus(memberB, taskOwnedByA, "BLOCKED").allowed).toBe(false);

    const delegatedTask: TaskPermissionContext = {
      ...taskOwnedByA,
      authorizedEditorIds: [memberB.id],
    };
    expect(canEditTaskWorkFields(memberB, delegatedTask)).toBe(true);
    expect(canTransitionTaskStatus(memberB, delegatedTask, "BLOCKED").allowed).toBe(true);
  });

  it("restricts admin modules (Analytics, Team, Workstreams, Projects, Settings) to Founder", () => {
    expect(canAccessAnalytics(founder)).toBe(true);
    expect(canManageTeam(founder)).toBe(true);
    expect(canManageWorkstreams(founder)).toBe(true);
    expect(canManageProjects(founder)).toBe(true);
    expect(canManageWorkspaceSettings(founder)).toBe(true);

    expect(canAccessAnalytics(memberA)).toBe(false);
    expect(canManageTeam(memberA)).toBe(false);
    expect(canManageWorkstreams(memberA)).toBe(false);
    expect(canManageProjects(memberA)).toBe(false);
    expect(canManageWorkspaceSettings(memberA)).toBe(false);
  });
});
