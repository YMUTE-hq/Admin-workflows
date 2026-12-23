"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  saveDailyUpdateSchema,
  type SaveDailyUpdateInput,
} from "@/lib/validations/daily-updates";

export interface DailyUpdateActionResult {
  success: boolean;
  error?: string;
}

/**
 * Creates or updates the authenticated member's single daily report for `reportDate`.
 * Database unique constraint `@@unique([userId, reportDate])` guarantees zero duplicates.
 */
export async function saveDailyUpdateAction(
  input: SaveDailyUpdateInput,
): Promise<DailyUpdateActionResult> {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: "Authentication required." };

  const parsed = saveDailyUpdateSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Invalid daily update.",
    };
  }

  const data = parsed.data;
  const reportDateObj = new Date(`${data.reportDate}T00:00:00.000Z`);
  const uniqueTaskIds = Array.from(new Set(data.taskIds));

  const existing = await prisma.dailyUpdate.findUnique({
    where: {
      userId_reportDate: {
        userId: user.id,
        reportDate: reportDateObj,
      },
    },
    select: { id: true, submissionState: true, submittedAt: true },
  });

  // Prevent reverting an already-submitted report back to DRAFT
  if (
    existing?.submissionState === "SUBMITTED" &&
    data.submissionState === "DRAFT"
  ) {
    return {
      success: false,
      error: "This daily report has already been submitted and cannot be reverted to a draft.",
    };
  }

  const newlySubmitted =
    data.submissionState === "SUBMITTED" &&
    existing?.submissionState !== "SUBMITTED";

  await prisma.$transaction(async (tx) => {
    const saved = await tx.dailyUpdate.upsert({
      where: {
        userId_reportDate: {
          userId: user.id,
          reportDate: reportDateObj,
        },
      },
      update: {
        submissionState: data.submissionState,
        overallStatus: data.overallStatus,
        completedWork: data.completedWork,
        currentWork: data.currentWork,
        blockersSummary: data.blockersSummary || null,
        supportRequired: data.supportRequired || null,
        nextDayPlan: data.nextDayPlan,
        deliverableLinks: data.deliverableLinks,
        submittedAt:
          data.submissionState === "SUBMITTED"
            ? existing?.submittedAt ?? new Date()
            : null,
      },
      create: {
        userId: user.id,
        reportDate: reportDateObj,
        submissionState: data.submissionState,
        overallStatus: data.overallStatus,
        completedWork: data.completedWork,
        currentWork: data.currentWork,
        blockersSummary: data.blockersSummary || null,
        supportRequired: data.supportRequired || null,
        nextDayPlan: data.nextDayPlan,
        deliverableLinks: data.deliverableLinks,
        submittedAt: data.submissionState === "SUBMITTED" ? new Date() : null,
      },
      select: { id: true },
    });

    await tx.dailyUpdateTask.deleteMany({ where: { dailyUpdateId: saved.id } });
    if (uniqueTaskIds.length > 0) {
      await tx.dailyUpdateTask.createMany({
        data: uniqueTaskIds.map((taskId) => ({
          dailyUpdateId: saved.id,
          taskId,
        })),
        skipDuplicates: true,
      });
    }

    if (newlySubmitted) {
      await tx.auditLog.create({
        data: {
          entityType: "DAILY_UPDATE",
          entityId: saved.id,
          actorId: user.id,
          action: "DAILY_REPORT_SUBMITTED",
          metadata: {
            reportDate: data.reportDate,
            overallStatus: data.overallStatus,
          },
        },
      });

      const founders = await tx.user.findMany({
        where: { role: "FOUNDER", accountStatus: "ACTIVE", id: { not: user.id } },
        select: { id: true },
      });

      if (founders.length > 0) {
        await tx.notification.createMany({
          data: founders.map((founder) => ({
            recipientId: founder.id,
            actorId: user.id,
            type: "DAILY_REPORT_SUBMITTED",
            title: `Daily update submitted by ${user.name}`,
            message: `${user.name} submitted their ${data.reportDate} report (${data.overallStatus.replaceAll("_", " ")}).`,
            entityType: "DAILY_UPDATE",
            entityId: saved.id,
            linkUrl: "/daily-updates",
          })),
        });
      }
    }
  });

  revalidatePath("/daily-updates");
  revalidatePath("/");
  return { success: true };
}
