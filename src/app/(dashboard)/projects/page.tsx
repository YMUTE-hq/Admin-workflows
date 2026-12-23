import { ProjectsWorkspace } from "@/components/projects/projects-workspace";
import { requirePageAuth } from "@/lib/auth";
import { canManageProjects } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import {
  calculateProjectProgress,
  toDateOnlyIso,
} from "@/lib/services/project-progress";
import { getWorkspacePrefs } from "@/lib/services/workspace";

export const dynamic = "force-dynamic";

export default async function ProjectsPage() {
  const user = await requirePageAuth();

  const [rawProjects, departments, members, prefs] = await Promise.all([
    prisma.project.findMany({
      where: { isArchived: false },
      orderBy: [{ updatedAt: "desc" }],
      include: {
        department: { select: { id: true, name: true, color: true } },
        lead: { select: { id: true, name: true } },
        milestones: { select: { id: true, status: true } },
        tasks: {
          where: { isArchived: false },
          select: { status: true, isArchived: true },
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
    getWorkspacePrefs(),
  ]);

  const projects = rawProjects.map((p) => ({
    id: p.id,
    code: p.code,
    name: p.name,
    description: p.description,
    status: p.status,
    startDate: toDateOnlyIso(p.startDate),
    targetDate: toDateOnlyIso(p.targetDate),
    department: p.department,
    lead: p.lead,
    milestoneCount: p.milestones.length,
    completedMilestoneCount: p.milestones.filter((m) => m.status === "COMPLETED").length,
    progress: calculateProjectProgress(p.tasks),
  }));

  return (
    <ProjectsWorkspace
      projects={projects}
      departments={departments}
      members={members}
      canManage={canManageProjects(user)}
      prefs={prefs}
    />
  );
}
