import {
  BlockersWorkspace,
  type UnifiedOperationalRecord,
} from "@/components/blockers/blockers-workspace";
import { requirePageAuth } from "@/lib/auth";
import { isFounder } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { toDateOnlyIso } from "@/lib/services/project-progress";
import { getWorkspacePrefs } from "@/lib/services/workspace";

export const dynamic = "force-dynamic";

export default async function BlockersPage() {
  const user = await requirePageAuth();

  const [blockers, decisions, members, projects, tasks, prefs] = await Promise.all([
    prisma.blocker.findMany({
      where: { isArchived: false },
      orderBy: [{ createdAt: "desc" }],
      include: {
        owner: { select: { id: true, name: true } },
        reporter: { select: { id: true, name: true } },
        project: { select: { id: true, code: true, name: true } },
        task: { select: { id: true, code: true, title: true } },
      },
    }),
    prisma.decision.findMany({
      where: { isArchived: false },
      orderBy: [{ createdAt: "desc" }],
      include: {
        owner: { select: { id: true, name: true } },
        reporter: { select: { id: true, name: true } },
        project: { select: { id: true, code: true, name: true } },
        task: { select: { id: true, code: true, title: true } },
      },
    }),
    prisma.user.findMany({
      where: { accountStatus: "ACTIVE" },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    prisma.project.findMany({
      where: { isArchived: false },
      orderBy: { name: "asc" },
      select: { id: true, code: true, name: true },
    }),
    prisma.task.findMany({
      where: { isArchived: false },
      orderBy: { createdAt: "desc" },
      take: 100,
      select: { id: true, code: true, title: true },
    }),
    getWorkspacePrefs(),
  ]);

  const unified: UnifiedOperationalRecord[] = [
    ...blockers.map((b) => ({
      id: b.id,
      store: "BLOCKER" as const,
      recordType: b.kind,
      code: b.code,
      title: b.title,
      description: b.description,
      ownerId: b.owner.id,
      ownerName: b.owner.name,
      reporterId: b.reporter.id,
      reporterName: b.reporter.name,
      projectId: b.project?.id ?? null,
      projectLabel: b.project ? `${b.project.code}` : null,
      taskId: b.task?.id ?? null,
      taskLabel: b.task ? `${b.task.code}` : null,
      impact: b.impact,
      impactNotes: b.impactNotes,
      requiredAction: b.requiredAction,
      followUpDate: toDateOnlyIso(b.followUpDate),
      status: b.status,
      resolution: b.resolution,
      createdAt: b.createdAt.toISOString(),
    })),
    ...decisions.map((d) => ({
      id: d.id,
      store: "DECISION" as const,
      recordType: "DECISION" as const,
      code: d.code,
      title: d.title,
      description: d.description,
      ownerId: d.owner.id,
      ownerName: d.owner.name,
      reporterId: d.reporter.id,
      reporterName: d.reporter.name,
      projectId: d.project?.id ?? null,
      projectLabel: d.project ? `${d.project.code}` : null,
      taskId: d.task?.id ?? null,
      taskLabel: d.task ? `${d.task.code}` : null,
      impact: d.impact,
      impactNotes: d.impactNotes,
      requiredAction: d.requiredAction,
      followUpDate: toDateOnlyIso(d.followUpDate),
      status: d.status,
      resolution: d.resolution,
      createdAt: d.createdAt.toISOString(),
    })),
  ].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return (
    <BlockersWorkspace
      records={unified}
      members={members}
      projects={projects}
      tasks={tasks}
      currentUserId={user.id}
      isFounder={isFounder(user)}
      prefs={prefs}
    />
  );
}
