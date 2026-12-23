"use server";

import bcrypt from "bcryptjs";
import { AuthError } from "next-auth";
import { revalidatePath } from "next/cache";
import { signIn, signOut } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { checkRateLimit } from "@/lib/rate-limit";
import {
  acceptInviteSchema,
  founderBootstrapSchema,
  loginSchema,
} from "@/lib/validations/auth";

export interface ActionResult {
  success: boolean;
  error?: string;
}

export async function loginAction(formData: {
  email: string;
  password: string;
}): Promise<ActionResult> {
  const parsed = loginSchema.safeParse(formData);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid input." };
  }

  try {
    await signIn("credentials", {
      email: parsed.data.email,
      password: parsed.data.password,
      redirect: false,
    });
    return { success: true };
  } catch (error) {
    if (error instanceof AuthError) {
      return {
        success: false,
        error: "Invalid email or password, or account is not active.",
      };
    }
    throw error;
  }
}

export async function logoutAction() {
  await signOut({ redirectTo: "/login" });
}

/**
 * One-time Founder account bootstrap. Permanently locked once any user exists.
 */
export async function bootstrapFounderAction(input: {
  name: string;
  email: string;
  password: string;
  confirmPassword: string;
  jobTitle?: string;
}): Promise<ActionResult> {
  const limit = checkRateLimit("auth:bootstrap", 5, 15 * 60 * 1000);
  if (!limit.allowed) {
    return { success: false, error: "Too many setup attempts. Please wait and try again." };
  }

  const parsed = founderBootstrapSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid input." };
  }

  const passwordHash = await bcrypt.hash(parsed.data.password, 12);

  try {
    await prisma.$transaction(async (tx) => {
      const existingUsers = await tx.user.count();
      if (existingUsers > 0) {
        throw new Error("BOOTSTRAP_LOCKED");
      }

      const defaultDept = await tx.department.findUnique({
        where: { slug: "product-operations" },
        select: { id: true },
      });

      const founder = await tx.user.create({
        data: {
          name: parsed.data.name,
          email: parsed.data.email,
          passwordHash,
          role: "FOUNDER",
          accountStatus: "ACTIVE",
          teamProfile: {
            create: {
              jobTitle: parsed.data.jobTitle || "Founder & Administrator",
              departmentId: defaultDept?.id ?? null,
              timezone: "Asia/Kolkata",
              joiningDate: new Date(),
            },
          },
        },
      });

      await tx.auditLog.create({
        data: {
          entityType: "AUTH",
          entityId: founder.id,
          actorId: founder.id,
          action: "FOUNDER_BOOTSTRAPPED",
          metadata: { email: founder.email },
        },
      });
    });

    revalidatePath("/setup");
    revalidatePath("/login");
    return { success: true };
  } catch (error) {
    if (error instanceof Error && error.message === "BOOTSTRAP_LOCKED") {
      return {
        success: false,
        error: "Workspace setup is already complete. Please sign in instead.",
      };
    }
    console.error("[bootstrapFounderAction] error:", error);
    return { success: false, error: "Unable to complete founder setup." };
  }
}

export async function acceptInvitationAction(input: {
  token: string;
  name: string;
  password: string;
  confirmPassword: string;
  jobTitle?: string;
}): Promise<ActionResult> {
  const limit = checkRateLimit(`auth:invite:${input.token.slice(0, 12)}`, 10, 15 * 60 * 1000);
  if (!limit.allowed) {
    return { success: false, error: "Too many attempts. Please wait and try again." };
  }

  const parsed = acceptInviteSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid input." };
  }

  const passwordHash = await bcrypt.hash(parsed.data.password, 12);

  try {
    await prisma.$transaction(async (tx) => {
      const invite = await tx.invitation.findUnique({
        where: { token: parsed.data.token },
      });

      if (!invite || invite.revokedAt || invite.acceptedAt || invite.expiresAt < new Date()) {
        throw new Error("INVALID_INVITE");
      }

      const existingUser = await tx.user.findUnique({
        where: { email: invite.email.toLowerCase() },
      });
      if (existingUser) {
        throw new Error("EMAIL_EXISTS");
      }

      const member = await tx.user.create({
        data: {
          name: parsed.data.name,
          email: invite.email.toLowerCase(),
          passwordHash,
          role: invite.role,
          accountStatus: "ACTIVE",
          teamProfile: {
            create: {
              jobTitle: parsed.data.jobTitle || null,
              departmentId: invite.departmentId,
              timezone: "Asia/Kolkata",
              joiningDate: new Date(),
            },
          },
        },
      });

      await tx.invitation.update({
        where: { id: invite.id },
        data: { acceptedAt: new Date() },
      });

      await tx.auditLog.create({
        data: {
          entityType: "INVITATION",
          entityId: invite.id,
          actorId: member.id,
          action: "INVITATION_ACCEPTED",
          metadata: { email: member.email, role: member.role },
        },
      });
    });

    return { success: true };
  } catch (error) {
    if (error instanceof Error) {
      if (error.message === "INVALID_INVITE") {
        return { success: false, error: "This invitation link is invalid or has expired." };
      }
      if (error.message === "EMAIL_EXISTS") {
        return { success: false, error: "An account already exists for this email." };
      }
    }
    console.error("[acceptInvitationAction] error:", error);
    return { success: false, error: "Unable to accept invitation." };
  }
}
