import { TeamWorkspace } from "@/components/team/team-workspace";
import { requirePageAuth } from "@/lib/auth";
import { canManageTeam } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { toDateOnlyIso } from "@/lib/services/project-progress";
import { getWorkspacePrefs } from "@/lib/services/workspace";

export const dynamic = "force-dynamic";

export default async function TeamPage() {
  const user = await requirePageAuth();
  const isFounder = canManageTeam(user);

  const [rawMembers, rawWorkstreams, rawInvites, prefs] = await Promise.all([
    prisma.user.findMany({
      orderBy: [{ role: "asc" }, { name: "asc" }],
      include: {
        teamProfile: {
          include: { department: { select: { id: true, name: true, color: true } } },
        },
        _count: {
          select: {
            assignedTasks: {
              where: {
                isArchived: false,
                status: { in: ["NOT_STARTED", "IN_PROGRESS", "BLOCKED", "IN_REVIEW"] },
              },
            },
          },
        },
      },
    }),
    prisma.department.findMany({
      where: { isArchived: false },
      orderBy: { sortOrder: "asc" },
      include: {
        lead: { select: { id: true, name: true } },
        _count: {
          select: {
            members: true,
            projects: { where: { isArchived: false } },
            tasks: { where: { isArchived: false } },
          },
        },
      },
    }),
    isFounder
      ? prisma.invitation.findMany({
          where: {
            acceptedAt: null,
            revokedAt: null,
            expiresAt: { gt: new Date() },
          },
          orderBy: { createdAt: "desc" },
          include: { department: { select: { name: true } } },
        })
      : Promise.resolve([]),
    getWorkspacePrefs(),
  ]);

  const members = rawMembers.map((m) => ({
    id: m.id,
    name: m.name,
    email: m.email,
    role: m.role,
    accountStatus: m.accountStatus,
    jobTitle: m.teamProfile?.jobTitle ?? null,
    responsibilities: m.teamProfile?.responsibilities ?? null,
    availability: m.teamProfile?.availability ?? ("AVAILABLE" as const),
    joiningDate: toDateOnlyIso(m.teamProfile?.joiningDate),
    departmentId: m.teamProfile?.department?.id ?? null,
    departmentName: m.teamProfile?.department?.name ?? null,
    departmentColor: m.teamProfile?.department?.color ?? null,
    openTaskCount: m._count.assignedTasks,
  }));

  const workstreams = rawWorkstreams.map((ws) => ({
    id: ws.id,
    name: ws.name,
    slug: ws.slug,
    description: ws.description,
    color: ws.color,
    leadId: ws.lead?.id ?? null,
    leadName: ws.lead?.name ?? null,
    memberCount: ws._count.members,
    projectCount: ws._count.projects,
    taskCount: ws._count.tasks,
  }));

  const pendingInvites = rawInvites.map((inv) => ({
    id: inv.id,
    email: inv.email,
    role: inv.role,
    departmentName: inv.department?.name ?? null,
    token: inv.token,
    expiresAt: inv.expiresAt.toISOString(),
  }));

  return (
    <TeamWorkspace
      currentUserId={user.id}
      isFounder={isFounder}
      members={members}
      workstreams={workstreams}
      pendingInvites={pendingInvites}
      prefs={prefs}
    />
  );
}
