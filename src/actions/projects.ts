"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth";
import { canManageMilestones, canManageProjects } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { formatEntityCode } from "@/lib/utils";
import {
  createMilestoneSchema,
  createProjectSchema,
  updateMilestoneSchema,
  updateProjectSchema,
  type CreateMilestoneInput,
  type CreateProjectInput,
  type UpdateMilestoneInput,
  type UpdateProjectInput,
} from "@/lib/validations/projects";

export interface ActionResponse<T = undefined> {
  success: boolean;
  data?: T;
  error?: string;
}

function parseDateOrNull(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  return new Date(`${iso}T00:00:00.000Z`);
}

export async function createProjectAction(
  input: CreateProjectInput,
): Promise<ActionResponse<{ id: string; code: string }>> {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: "Authentication required." };
  if (!canManageProjects(user)) {
    return { success: false, error: "Only the Founder can create projects." };
  }

  const parsed = createProjectSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid project data." };
  }

  const data = parsed.data;

  try {
    const project = await prisma.$transaction(async (tx) => {
      const tempCode = `PRJ-TMP-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const created = await tx.project.create({
        data: {
          code: tempCode,
          name: data.name,
          description: data.description || null,
          leadId: data.leadId,
          departmentId: data.departmentId,
          status: data.status,
          startDate: parseDateOrNull(data.startDate),
          targetDate: parseDateOrNull(data.targetDate),
          completedAt: data.status === "COMPLETED" ? new Date() : null,
          successCriteria: data.successCriteria || null,
          notes: data.notes || null,
          createdById: user.id,
        },
        select: { id: true, sequenceNumber: true },
      });

      const finalCode = formatEntityCode("PRJ", created.sequenceNumber);
      const updated = await tx.project.update({
        where: { id: created.id },
        data: { code: finalCode },
        select: { id: true, code: true },
      });

      await tx.auditLog.create({
        data: {
          entityType: "PROJECT",
          entityId: updated.id,
          actorId: user.id,
          action: "PROJECT_CREATED",
          metadata: { code: updated.code, name: data.name, status: data.status },
        },
      });

      return updated;
    });

    revalidatePath("/projects");
    revalidatePath("/");
    return { success: true, data: project };
  } catch (error) {
    console.error("[createProjectAction]", error);
    return { success: false, error: "Failed to create project." };
  }
}

export async function updateProjectAction(
  input: UpdateProjectInput,
): Promise<ActionResponse> {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: "Authentication required." };
  if (!canManageProjects(user)) {
    return { success: false, error: "Only the Founder can edit projects." };
  }

  const parsed = updateProjectSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid project data." };
  }

  const data = parsed.data;
  const existing = await prisma.project.findUnique({ where: { id: data.projectId } });
  if (!existing || existing.isArchived) {
    return { success: false, error: "Project not found." };
  }

  await prisma.$transaction(async (tx) => {
    await tx.project.update({
      where: { id: existing.id },
      data: {
        name: data.name,
        description: data.description || null,
        leadId: data.leadId,
        departmentId: data.departmentId,
        status: data.status,
        startDate: parseDateOrNull(data.startDate),
        targetDate: parseDateOrNull(data.targetDate),
        completedAt:
          data.status === "COMPLETED"
            ? existing.completedAt ?? new Date()
            : null,
        successCriteria: data.successCriteria || null,
        notes: data.notes || null,
      },
    });

    await tx.auditLog.create({
      data: {
        entityType: "PROJECT",
        entityId: existing.id,
        actorId: user.id,
        action: "PROJECT_UPDATED",
        metadata: {
          fromStatus: existing.status,
          toStatus: data.status,
          name: data.name,
        },
      },
    });
  });

  revalidatePath("/projects");
  revalidatePath(`/projects/${existing.id}`);
  revalidatePath("/");
  return { success: true };
}

export async function archiveProjectAction(projectId: string): Promise<ActionResponse> {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: "Authentication required." };
  if (!canManageProjects(user)) {
    return { success: false, error: "Only the Founder can archive projects." };
  }

  const existing = await prisma.project.findUnique({ where: { id: projectId } });
  if (!existing) return { success: false, error: "Project not found." };

  await prisma.$transaction(async (tx) => {
    await tx.project.update({
      where: { id: existing.id },
      data: { isArchived: true, archivedAt: new Date() },
    });

    await tx.auditLog.create({
      data: {
        entityType: "PROJECT",
        entityId: existing.id,
        actorId: user.id,
        action: "PROJECT_ARCHIVED",
        metadata: { code: existing.code, name: existing.name },
      },
    });
  });

  revalidatePath("/projects");
  revalidatePath("/");
  return { success: true };
}

export async function createMilestoneAction(
  input: CreateMilestoneInput,
): Promise<ActionResponse<{ id: string }>> {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: "Authentication required." };
  if (!canManageMilestones(user)) {
    return { success: false, error: "Only the Founder can create milestones." };
  }

  const parsed = createMilestoneSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid milestone." };
  }

  const data = parsed.data;
  const project = await prisma.project.findUnique({ where: { id: data.projectId } });
  if (!project || project.isArchived) {
    return { success: false, error: "Project not found." };
  }

  const count = await prisma.milestone.count({ where: { projectId: project.id } });

  const milestone = await prisma.$transaction(async (tx) => {
    const created = await tx.milestone.create({
      data: {
        projectId: project.id,
        title: data.title,
        description: data.description || null,
        targetDate: parseDateOrNull(data.targetDate),
        status: data.status,
        completedAt: data.status === "COMPLETED" ? new Date() : null,
        sortOrder: count + 1,
      },
      select: { id: true },
    });

    await tx.auditLog.create({
      data: {
        entityType: "PROJECT",
        entityId: project.id,
        actorId: user.id,
        action: "MILESTONE_CREATED",
        metadata: { milestoneId: created.id, title: data.title },
      },
    });

    return created;
  });

  revalidatePath(`/projects/${project.id}`);
  revalidatePath("/projects");
  return { success: true, data: milestone };
}

export async function updateMilestoneAction(
  input: UpdateMilestoneInput,
): Promise<ActionResponse> {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: "Authentication required." };
  if (!canManageMilestones(user)) {
    return { success: false, error: "Only the Founder can update milestones." };
  }

  const parsed = updateMilestoneSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid milestone." };
  }

  const data = parsed.data;
  const existing = await prisma.milestone.findUnique({ where: { id: data.milestoneId } });
  if (!existing) return { success: false, error: "Milestone not found." };

  const nextStatus = data.status ?? existing.status;

  await prisma.$transaction(async (tx) => {
    await tx.milestone.update({
      where: { id: existing.id },
      data: {
        title: data.title ?? existing.title,
        description:
          data.description !== undefined ? data.description || null : existing.description,
        targetDate:
          data.targetDate !== undefined ? parseDateOrNull(data.targetDate) : existing.targetDate,
        status: nextStatus,
        completedAt:
          nextStatus === "COMPLETED"
            ? existing.completedAt ?? new Date()
            : null,
      },
    });

    await tx.auditLog.create({
      data: {
        entityType: "PROJECT",
        entityId: existing.projectId,
        actorId: user.id,
        action: "MILESTONE_UPDATED",
        metadata: {
          milestoneId: existing.id,
          title: data.title ?? existing.title,
          fromStatus: existing.status,
          toStatus: nextStatus,
        },
      },
    });
  });

  revalidatePath(`/projects/${existing.projectId}`);
  revalidatePath("/projects");
  return { success: true };
}

export async function deleteMilestoneAction(milestoneId: string): Promise<ActionResponse> {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: "Authentication required." };
  if (!canManageMilestones(user)) {
    return { success: false, error: "Only the Founder can delete milestones." };
  }

  const existing = await prisma.milestone.findUnique({ where: { id: milestoneId } });
  if (!existing) return { success: false, error: "Milestone not found." };

  await prisma.$transaction(async (tx) => {
    await tx.milestone.delete({ where: { id: existing.id } });
    await tx.auditLog.create({
      data: {
        entityType: "PROJECT",
        entityId: existing.projectId,
        actorId: user.id,
        action: "MILESTONE_DELETED",
        metadata: { milestoneId: existing.id, title: existing.title },
      },
    });
  });

  revalidatePath(`/projects/${existing.projectId}`);
  return { success: true };
}
