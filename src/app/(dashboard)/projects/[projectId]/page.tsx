import { notFound } from "next/navigation";
import { ProjectDetailClient } from "@/components/projects/project-detail-client";
import { requirePageAuth } from "@/lib/auth";
import { canManageProjects } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import {
  calculateProjectProgress,
  toDateOnlyIso,
} from "@/lib/services/project-progress";
import { getWorkspacePrefs } from "@/lib/services/workspace";

export const dynamic = "force-dynamic";

export default async function ProjectDetailPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const user = await requirePageAuth();
  const { projectId } = await params;

  const [project, departments, members, activities, prefs] = await Promise.all([
    prisma.project.findFirst({
      where: { id: projectId, isArchived: false },
      include: {
        lead: { select: { id: true, name: true } },
        department: { select: { id: true, name: true, color: true } },
        milestones: {
          orderBy: [{ sortOrder: "asc" }, { targetDate: "asc" }],
          include: {
            _count: { select: { tasks: { where: { isArchived: false } } } },
          },
        },
        tasks: {
          where: { isArchived: false },
          orderBy: [{ dueDate: "asc" }, { createdAt: "desc" }],
          include: {
            assignee: { select: { name: true } },
            milestone: { select: { title: true } },
          },
        },
      },
    }),
    prisma.department.findMany({
      where: { isArchived: false },
      orderBy: { sortOrder: "asc" },
      select: { id: true, name: true },
    }),
    prisma.user.findMany({
      where: { accountStatus: "ACTIVE" },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    prisma.auditLog.findMany({
      where: { entityType: "PROJECT", entityId: projectId },
      orderBy: { createdAt: "desc" },
      take: 25,
      include: { actor: { select: { name: true } } },
    }),
    getWorkspacePrefs(),
  ]);

  if (!project) notFound();

  const detail = {
    id: project.id,
    code: project.code,
    name: project.name,
    description: project.description,
    status: project.status,
    startDate: toDateOnlyIso(project.startDate),
    targetDate: toDateOnlyIso(project.targetDate),
    successCriteria: project.successCriteria,
    notes: project.notes,
    lead: project.lead,
    department: project.department,
    progress: calculateProjectProgress(project.tasks),
    milestones: project.milestones.map((m) => ({
      id: m.id,
      title: m.title,
      description: m.description,
      targetDate: toDateOnlyIso(m.targetDate),
      status: m.status,
      taskCount: m._count.tasks,
    })),
    tasks: project.tasks.map((t) => ({
      id: t.id,
      code: t.code,
      title: t.title,
      status: t.status,
      priority: t.priority,
      dueDate: toDateOnlyIso(t.dueDate),
      assigneeName: t.assignee?.name ?? null,
      milestoneTitle: t.milestone?.title ?? null,
    })),
    activities: activities.map((a) => ({
      id: a.id,
      action: a.action,
      actorName: a.actor?.name ?? "System",
      createdAt: a.createdAt.toISOString(),
    })),
  };

  return (
    <ProjectDetailClient
      project={detail}
      departments={departments}
      members={members}
      canManage={canManageProjects(user)}
      prefs={prefs}
    />
  );
}
