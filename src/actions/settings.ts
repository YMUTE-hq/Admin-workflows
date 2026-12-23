"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth";
import { canManageWorkspaceSettings } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import {
  workspaceSettingsSchema,
  type WorkspaceSettingsInput,
} from "@/lib/validations/settings";

export async function updateWorkspaceSettingsAction(
  input: WorkspaceSettingsInput,
): Promise<{ success: boolean; error?: string }> {
  const user = await getCurrentUser();
  if (!user) {
    return { success: false, error: "Authentication required." };
  }

  if (!canManageWorkspaceSettings(user)) {
    return { success: false, error: "Only the Founder can update workspace settings." };
  }

  const parsed = workspaceSettingsSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid settings." };
  }

  const uniqueDays = Array.from(new Set(parsed.data.workingDays)).sort((a, b) => a - b);

  await prisma.$transaction(async (tx) => {
    await tx.workspaceSettings.upsert({
      where: { id: "default" },
      update: {
        companyName: parsed.data.companyName,
        workingDays: uniqueDays,
        timezone: parsed.data.timezone,
        dateFormat: parsed.data.dateFormat,
        timeFormat: parsed.data.timeFormat,
        dailyReportCutoff: parsed.data.dailyReportCutoff,
        updatedById: user.id,
      },
      create: {
        id: "default",
        companyName: parsed.data.companyName,
        workingDays: uniqueDays,
        timezone: parsed.data.timezone,
        dateFormat: parsed.data.dateFormat,
        timeFormat: parsed.data.timeFormat,
        dailyReportCutoff: parsed.data.dailyReportCutoff,
        updatedById: user.id,
      },
    });

    await tx.auditLog.create({
      data: {
        entityType: "WORKSPACE_SETTINGS",
        entityId: "default",
        actorId: user.id,
        action: "WORKSPACE_SETTINGS_UPDATED",
        metadata: {
          companyName: parsed.data.companyName,
          workingDays: uniqueDays,
          timezone: parsed.data.timezone,
          dateFormat: parsed.data.dateFormat,
          timeFormat: parsed.data.timeFormat,
          dailyReportCutoff: parsed.data.dailyReportCutoff,
        },
      },
    });
  });

  revalidatePath("/settings");
  revalidatePath("/");
  return { success: true };
}
