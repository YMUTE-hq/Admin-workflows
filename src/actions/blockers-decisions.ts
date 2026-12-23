"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth";
import {
  canReportBlocker,
  canUpdateOperationalRecord,
  isFounder,
} from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { formatEntityCode } from "@/lib/utils";
import {
  createOperationalRecordSchema,
  updateOperationalRecordSchema,
  type CreateOperationalRecordInput,
  type UpdateOperationalRecordInput,
} from "@/lib/validations/blockers-decisions";

export interface OperationalActionResult {
  success: boolean;
  error?: string;
}

function parseDateOrNull(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  return new Date(`${iso}T00:00:00.000Z`);
}

export async function createOperationalRecordAction(
  input: CreateOperationalRecordInput,
): Promise<OperationalActionResult> {
  const user = await getCurrentUser();
  if (!user || !canReportBlocker(user)) {
    return { success: false, error: "Authentication required." };
  }

  const parsed = createOperationalRecordSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Invalid record details.",
    };
  }

  const data = parsed.data;

  if (data.recordType === "DECISION") {
    await prisma.$transaction(async (tx) => {
      const tmp = `DEC-TMP-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const created = await tx.decision.create({
        data: {
          code: tmp,
          title: data.title,
          description: data.description,
          ownerId: data.ownerId,
          reporterId: user.id,
          projectId: data.projectId,
          taskId: data.taskId,
          impact: data.impact,
          impactNotes: data.impactNotes || null,
          requiredAction: data.requiredAction || null,
          followUpDate: parseDateOrNull(data.followUpDate),
        },
        select: { id: true, sequenceNumber: true },
      });

      const code = formatEntityCode("DEC", created.sequenceNumber);
      await tx.decision.update({ where: { id: created.id }, data: { code } });

      await tx.auditLog.create({
        data: {
          entityType: "DECISION",
          entityId: created.id,
          actorId: user.id,
          action: "DECISION_LOGGED",
          metadata: { code, title: data.title, impact: data.impact },
        },
      });

      if (data.ownerId !== user.id) {
        await tx.notification.create({
          data: {
            recipientId: data.ownerId,
            actorId: user.id,
            type: "DECISION_ASSIGNED",
            title: `Decision assigned: ${code}`,
            message: `${user.name} assigned decision "${data.title}" to you.`,
            entityType: "DECISION",
            entityId: created.id,
            linkUrl: "/blockers",
          },
        });
      }
    });
  } else {
    const issueKind = data.recordType;
    const prefix =
      issueKind === "BLOCKER"
        ? "BLK"
        : issueKind === "RISK"
          ? "RSK"
          : "DEP";

    await prisma.$transaction(async (tx) => {
      const tmp = `${prefix}-TMP-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const created = await tx.blocker.create({
        data: {
          code: tmp,
          kind: issueKind,
          title: data.title,
          description: data.description,
          ownerId: data.ownerId,
          reporterId: user.id,
          projectId: data.projectId,
          taskId: data.taskId,
          impact: data.impact,
          impactNotes: data.impactNotes || null,
          requiredAction: data.requiredAction || null,
          followUpDate: parseDateOrNull(data.followUpDate),
        },
        select: { id: true, sequenceNumber: true },
      });

      const code = formatEntityCode(prefix, created.sequenceNumber);
      await tx.blocker.update({ where: { id: created.id }, data: { code } });

      await tx.auditLog.create({
        data: {
          entityType: "BLOCKER",
          entityId: created.id,
          actorId: user.id,
          action: `${issueKind}_REPORTED`,
          metadata: { code, title: data.title, impact: data.impact },
        },
      });

      // Notify owner + active Founders (deduplicated)
      const founders = await tx.user.findMany({
        where: { role: "FOUNDER", accountStatus: "ACTIVE" },
        select: { id: true },
      });
      const recipientIds = Array.from(
        new Set([data.ownerId, ...founders.map((f) => f.id)]),
      ).filter((id) => id !== user.id);

      if (recipientIds.length > 0) {
        await tx.notification.createMany({
          data: recipientIds.map((recipientId) => ({
            recipientId,
            actorId: user.id,
            type: "BLOCKER_REPORTED",
            title: `${issueKind} reported: ${code}`,
            message: `${user.name} reported "${data.title}" (${data.impact} impact).`,
            entityType: "BLOCKER",
            entityId: created.id,
            linkUrl: "/blockers",
          })),
        });
      }
    });
  }

  revalidatePath("/blockers");
  revalidatePath("/");
  return { success: true };
}

export async function updateOperationalRecordAction(
  input: UpdateOperationalRecordInput,
): Promise<OperationalActionResult> {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: "Authentication required." };

  const parsed = updateOperationalRecordSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Invalid record update.",
    };
  }

  const data = parsed.data;
  const isResolving = data.status === "RESOLVED" || data.status === "CLOSED";

  if (isResolving && (!data.resolution || data.resolution.trim().length < 3)) {
    return {
      success: false,
      error: "Provide a resolution summary before marking this record Resolved or Closed.",
    };
  }

  if (data.store === "DECISION") {
    const existing = await prisma.decision.findUnique({ where: { id: data.id } });
    if (!existing || existing.isArchived) {
      return { success: false, error: "Decision record not found." };
    }
    if (!canUpdateOperationalRecord(user, existing)) {
      return { success: false, error: "Not authorized to update this decision." };
    }

    await prisma.$transaction(async (tx) => {
      await tx.decision.update({
        where: { id: existing.id },
        data: {
          title: data.title,
          description: data.description,
          ownerId: data.ownerId,
          projectId: data.projectId,
          taskId: data.taskId,
          impact: data.impact,
          impactNotes: data.impactNotes || null,
          requiredAction: data.requiredAction || null,
          followUpDate: parseDateOrNull(data.followUpDate),
          status: data.status,
          resolution: data.resolution || null,
          decidedAt: isResolving ? existing.decidedAt ?? new Date() : null,
          decidedById: isResolving ? existing.decidedById ?? user.id : null,
        },
      });

      await tx.auditLog.create({
        data: {
          entityType: "DECISION",
          entityId: existing.id,
          actorId: user.id,
          action: isResolving ? "DECISION_RESOLVED" : "DECISION_UPDATED",
          metadata: { fromStatus: existing.status, toStatus: data.status },
        },
      });
    });
  } else {
    const existing = await prisma.blocker.findUnique({ where: { id: data.id } });
    if (!existing || existing.isArchived) {
      return { success: false, error: "Record not found." };
    }
    if (!canUpdateOperationalRecord(user, existing)) {
      return { success: false, error: "Not authorized to update this record." };
    }

    await prisma.$transaction(async (tx) => {
      await tx.blocker.update({
        where: { id: existing.id },
        data: {
          title: data.title,
          description: data.description,
          ownerId: data.ownerId,
          projectId: data.projectId,
          taskId: data.taskId,
          impact: data.impact,
          impactNotes: data.impactNotes || null,
          requiredAction: data.requiredAction || null,
          followUpDate: parseDateOrNull(data.followUpDate),
          status: data.status,
          resolution: data.resolution || null,
          resolvedAt: isResolving ? existing.resolvedAt ?? new Date() : null,
        },
      });

      await tx.auditLog.create({
        data: {
          entityType: "BLOCKER",
          entityId: existing.id,
          actorId: user.id,
          action: isResolving ? `${existing.kind}_RESOLVED` : `${existing.kind}_UPDATED`,
          metadata: { fromStatus: existing.status, toStatus: data.status },
        },
      });
    });
  }

  revalidatePath("/blockers");
  revalidatePath("/");
  return { success: true };
}

export async function archiveOperationalRecordAction(input: {
  id: string;
  store: "BLOCKER" | "DECISION";
}): Promise<OperationalActionResult> {
  const user = await getCurrentUser();
  if (!user || !isFounder(user)) {
    return { success: false, error: "Only the Founder can archive records." };
  }

  if (input.store === "DECISION") {
    await prisma.decision.update({
      where: { id: input.id },
      data: { isArchived: true, archivedAt: new Date() },
    });
  } else {
    await prisma.blocker.update({
      where: { id: input.id },
      data: { isArchived: true, archivedAt: new Date() },
    });
  }

  revalidatePath("/blockers");
  revalidatePath("/");
  return { success: true };
}
