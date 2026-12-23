"use server";

import crypto from "node:crypto";
import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth";
import { canManageTeam, canManageWorkstreams } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import {
  createInviteSchema,
  createWorkstreamSchema,
  updateMemberAdminSchema,
  updateOwnProfileSchema,
  updateWorkstreamSchema,
  type CreateInviteInput,
  type CreateWorkstreamInput,
  type UpdateMemberAdminInput,
  type UpdateOwnProfileInput,
  type UpdateWorkstreamInput,
} from "@/lib/validations/team";

export interface TeamActionResult<T = undefined> {
  success: boolean;
  data?: T;
  error?: string;
}

function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

export async function createInvitationAction(
  input: CreateInviteInput,
): Promise<TeamActionResult<{ id: string; token: string; invitePath: string }>> {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: "Authentication required." };
  if (!canManageTeam(user)) {
    return { success: false, error: "Only the Founder can invite team members." };
  }

  const parsed = createInviteSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid invite." };
  }

  const existingUser = await prisma.user.findUnique({
    where: { email: parsed.data.email },
    select: { id: true },
  });
  if (existingUser) {
    return { success: false, error: "A user with this email already exists in YMUTE HQ." };
  }

  const token = crypto.randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000); // 72 hours

  const invite = await prisma.$transaction(async (tx) => {
    // Revoke any older unaccepted invites for the same email
    await tx.invitation.updateMany({
      where: {
        email: parsed.data.email,
        acceptedAt: null,
        revokedAt: null,
      },
      data: { revokedAt: new Date() },
    });

    const created = await tx.invitation.create({
      data: {
        email: parsed.data.email,
        role: parsed.data.role,
        departmentId: parsed.data.departmentId,
        token,
        expiresAt,
        invitedById: user.id,
      },
      select: { id: true, token: true },
    });

    await tx.auditLog.create({
      data: {
        entityType: "INVITATION",
        entityId: created.id,
        actorId: user.id,
        action: "INVITATION_CREATED",
        metadata: { email: parsed.data.email, role: parsed.data.role },
      },
    });

    return created;
  });

  revalidatePath("/team");
  return {
    success: true,
    data: {
      id: invite.id,
      token: invite.token,
      invitePath: `/invite/${invite.token}`,
    },
  };
}

export async function revokeInvitationAction(
  invitationId: string,
): Promise<TeamActionResult> {
  const user = await getCurrentUser();
  if (!user || !canManageTeam(user)) {
    return { success: false, error: "Only the Founder can revoke invitations." };
  }

  await prisma.$transaction(async (tx) => {
    await tx.invitation.update({
      where: { id: invitationId },
      data: { revokedAt: new Date() },
    });
    await tx.auditLog.create({
      data: {
        entityType: "INVITATION",
        entityId: invitationId,
        actorId: user.id,
        action: "INVITATION_REVOKED",
      },
    });
  });

  revalidatePath("/team");
  return { success: true };
}

export async function updateMemberAdminAction(
  input: UpdateMemberAdminInput,
): Promise<TeamActionResult> {
  const user = await getCurrentUser();
  if (!user || !canManageTeam(user)) {
    return { success: false, error: "Only the Founder can manage team members." };
  }

  const parsed = updateMemberAdminSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid member data." };
  }

  const data = parsed.data;
  const target = await prisma.user.findUnique({ where: { id: data.userId } });
  if (!target) return { success: false, error: "Member not found." };

  // Prevent founder from accidentally locking themselves out
  if (target.id === user.id && (data.role !== "FOUNDER" || data.accountStatus !== "ACTIVE")) {
    return {
      success: false,
      error: "You cannot demote or suspend your own active Founder account.",
    };
  }

  const securityChanged =
    target.role !== data.role || target.accountStatus !== data.accountStatus;

  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: target.id },
      data: {
        role: data.role,
        accountStatus: data.accountStatus,
        ...(securityChanged ? { tokenVersion: { increment: 1 } } : {}),
      },
    });

    await tx.teamProfile.upsert({
      where: { userId: target.id },
      update: {
        departmentId: data.departmentId,
        jobTitle: data.jobTitle || null,
        responsibilities: data.responsibilities || null,
        availability: data.availability,
        joiningDate: data.joiningDate ? new Date(`${data.joiningDate}T00:00:00.000Z`) : null,
      },
      create: {
        userId: target.id,
        departmentId: data.departmentId,
        jobTitle: data.jobTitle || null,
        responsibilities: data.responsibilities || null,
        availability: data.availability,
        joiningDate: data.joiningDate ? new Date(`${data.joiningDate}T00:00:00.000Z`) : null,
      },
    });

    await tx.auditLog.create({
      data: {
        entityType: "USER",
        entityId: target.id,
        actorId: user.id,
        action: "MEMBER_UPDATED",
        metadata: {
          role: data.role,
          accountStatus: data.accountStatus,
          departmentId: data.departmentId,
        },
      },
    });
  });

  revalidatePath("/team");
  revalidatePath(`/team/${target.id}`);
  return { success: true };
}

export async function updateOwnProfileAction(
  input: UpdateOwnProfileInput,
): Promise<TeamActionResult> {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: "Authentication required." };

  const parsed = updateOwnProfileSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid profile data." };
  }

  await prisma.teamProfile.upsert({
    where: { userId: user.id },
    update: {
      jobTitle: parsed.data.jobTitle || null,
      responsibilities: parsed.data.responsibilities || null,
      availability: parsed.data.availability,
    },
    create: {
      userId: user.id,
      jobTitle: parsed.data.jobTitle || null,
      responsibilities: parsed.data.responsibilities || null,
      availability: parsed.data.availability,
    },
  });

  revalidatePath("/team");
  revalidatePath(`/team/${user.id}`);
  return { success: true };
}

export async function createWorkstreamAction(
  input: CreateWorkstreamInput,
): Promise<TeamActionResult> {
  const user = await getCurrentUser();
  if (!user || !canManageWorkstreams(user)) {
    return { success: false, error: "Only the Founder can create workstreams." };
  }

  const parsed = createWorkstreamSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid workstream." };
  }

  const slug = slugify(parsed.data.name);
  const existing = await prisma.department.findFirst({
    where: { OR: [{ slug }, { name: parsed.data.name }] },
  });
  if (existing) {
    return { success: false, error: "A workstream with this name already exists." };
  }

  const count = await prisma.department.count();

  await prisma.$transaction(async (tx) => {
    const dept = await tx.department.create({
      data: {
        name: parsed.data.name,
        slug,
        description: parsed.data.description || null,
        color: parsed.data.color,
        leadId: parsed.data.leadId,
        sortOrder: count + 1,
      },
    });

    await tx.auditLog.create({
      data: {
        entityType: "DEPARTMENT",
        entityId: dept.id,
        actorId: user.id,
        action: "WORKSTREAM_CREATED",
        metadata: { name: dept.name },
      },
    });
  });

  revalidatePath("/team");
  revalidatePath("/tasks");
  revalidatePath("/projects");
  return { success: true };
}

export async function updateWorkstreamAction(
  input: UpdateWorkstreamInput,
): Promise<TeamActionResult> {
  const user = await getCurrentUser();
  if (!user || !canManageWorkstreams(user)) {
    return { success: false, error: "Only the Founder can edit workstreams." };
  }

  const parsed = updateWorkstreamSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid workstream." };
  }

  await prisma.$transaction(async (tx) => {
    await tx.department.update({
      where: { id: parsed.data.departmentId },
      data: {
        name: parsed.data.name,
        description: parsed.data.description || null,
        color: parsed.data.color,
        leadId: parsed.data.leadId,
      },
    });

    await tx.auditLog.create({
      data: {
        entityType: "DEPARTMENT",
        entityId: parsed.data.departmentId,
        actorId: user.id,
        action: "WORKSTREAM_UPDATED",
        metadata: { name: parsed.data.name },
      },
    });
  });

  revalidatePath("/team");
  revalidatePath("/tasks");
  revalidatePath("/projects");
  return { success: true };
}

export async function archiveWorkstreamAction(
  departmentId: string,
): Promise<TeamActionResult> {
  const user = await getCurrentUser();
  if (!user || !canManageWorkstreams(user)) {
    return { success: false, error: "Only the Founder can archive workstreams." };
  }

  await prisma.$transaction(async (tx) => {
    await tx.department.update({
      where: { id: departmentId },
      data: { isArchived: true, archivedAt: new Date() },
    });
    await tx.auditLog.create({
      data: {
        entityType: "DEPARTMENT",
        entityId: departmentId,
        actorId: user.id,
        action: "WORKSTREAM_ARCHIVED",
      },
    });
  });

  revalidatePath("/team");
  return { success: true };
}
