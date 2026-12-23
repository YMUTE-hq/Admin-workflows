"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth";
import { canManageResource, isFounder } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import {
  createResourceSchema,
  updateResourceSchema,
  type CreateResourceInput,
  type UpdateResourceInput,
} from "@/lib/validations/resources";

export interface ResourceActionResult {
  success: boolean;
  error?: string;
}

export async function createResourceAction(
  input: CreateResourceInput,
): Promise<ResourceActionResult> {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: "Authentication required." };

  const parsed = createResourceSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Invalid resource details.",
    };
  }

  const data = parsed.data;
  // Non-founders create resources owned by themselves; Founder can assign any owner
  const ownerId = isFounder(user) ? data.ownerId : user.id;

  await prisma.$transaction(async (tx) => {
    const created = await tx.resource.create({
      data: {
        title: data.title,
        category: data.category,
        description: data.description || null,
        externalUrl: data.externalUrl,
        ownerId,
        reviewDate: data.reviewDate ? new Date(`${data.reviewDate}T00:00:00.000Z`) : null,
      },
      select: { id: true },
    });

    await tx.auditLog.create({
      data: {
        entityType: "RESOURCE",
        entityId: created.id,
        actorId: user.id,
        action: "RESOURCE_CREATED",
        metadata: { title: data.title, category: data.category },
      },
    });
  });

  revalidatePath("/resources");
  return { success: true };
}

export async function updateResourceAction(
  input: UpdateResourceInput,
): Promise<ResourceActionResult> {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: "Authentication required." };

  const parsed = updateResourceSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Invalid resource details.",
    };
  }

  const existing = await prisma.resource.findUnique({
    where: { id: parsed.data.resourceId },
  });
  if (!existing || existing.isArchived) {
    return { success: false, error: "Resource not found." };
  }

  if (!canManageResource(user, existing.ownerId)) {
    return { success: false, error: "Only the Founder or resource owner can edit this item." };
  }

  const data = parsed.data;
  await prisma.$transaction(async (tx) => {
    await tx.resource.update({
      where: { id: existing.id },
      data: {
        title: data.title,
        category: data.category,
        description: data.description || null,
        externalUrl: data.externalUrl,
        ownerId: isFounder(user) ? data.ownerId : existing.ownerId,
        reviewDate: data.reviewDate ? new Date(`${data.reviewDate}T00:00:00.000Z`) : null,
      },
    });

    await tx.auditLog.create({
      data: {
        entityType: "RESOURCE",
        entityId: existing.id,
        actorId: user.id,
        action: "RESOURCE_UPDATED",
        metadata: { title: data.title, category: data.category },
      },
    });
  });

  revalidatePath("/resources");
  return { success: true };
}

export async function archiveResourceAction(
  resourceId: string,
): Promise<ResourceActionResult> {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: "Authentication required." };

  const existing = await prisma.resource.findUnique({ where: { id: resourceId } });
  if (!existing) return { success: false, error: "Resource not found." };
  if (!canManageResource(user, existing.ownerId)) {
    return { success: false, error: "Not authorized to archive this resource." };
  }

  await prisma.$transaction(async (tx) => {
    await tx.resource.update({
      where: { id: existing.id },
      data: { isArchived: true, archivedAt: new Date() },
    });
    await tx.auditLog.create({
      data: {
        entityType: "RESOURCE",
        entityId: existing.id,
        actorId: user.id,
        action: "RESOURCE_ARCHIVED",
        metadata: { title: existing.title },
      },
    });
  });

  revalidatePath("/resources");
  return { success: true };
}
