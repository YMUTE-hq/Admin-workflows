import { DailyUpdatesWorkspace } from "@/components/daily-updates/daily-updates-workspace";
import { requirePageAuth } from "@/lib/auth";
import { canViewMissingReportTracker } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import {
  getWorkspaceTodayIso,
  toDateOnlyIso,
} from "@/lib/services/project-progress";
import { getWorkspacePrefs, parseDeliverableLinks } from "@/lib/services/workspace";
import { isWorkingDay } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function DailyUpdatesPage() {
  const user = await requirePageAuth();
  const prefs = await getWorkspacePrefs();
  const now = new Date();
  const todayIso = getWorkspaceTodayIso(now, prefs.timezone);
  const todayIsWorkingDay = isWorkingDay(now, prefs.workingDays, prefs.timezone);

  const [rawReports, activeMembers, availableTasks] = await Promise.all([
    prisma.dailyUpdate.findMany({
      orderBy: [{ reportDate: "desc" }, { updatedAt: "desc" }],
      take: 100,
      include: {
        user: { select: { id: true, name: true } },
        tasksWorked: {
          include: { task: { select: { id: true, code: true, title: true } } },
        },
      },
    }),
    prisma.user.findMany({
      where: { accountStatus: "ACTIVE" },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    prisma.task.findMany({
      where: {
        isArchived: false,
        status: { in: ["NOT_STARTED", "IN_PROGRESS", "BLOCKED", "IN_REVIEW"] },
      },
      orderBy: { updatedAt: "desc" },
      take: 60,
      select: { id: true, code: true, title: true, assigneeId: true },
    }),
  ]);

  const reports = rawReports.map((r) => ({
    id: r.id,
    userId: r.user.id,
    userName: r.user.name,
    reportDate: toDateOnlyIso(r.reportDate) ?? todayIso,
    submissionState: r.submissionState,
    overallStatus: r.overallStatus,
    completedWork: r.completedWork,
    currentWork: r.currentWork,
    blockersSummary: r.blockersSummary,
    supportRequired: r.supportRequired,
    nextDayPlan: r.nextDayPlan,
    deliverableLinks: parseDeliverableLinks(r.deliverableLinks),
    submittedAt: r.submittedAt?.toISOString() ?? null,
    tasks: r.tasksWorked.map((tw) => tw.task),
  }));

  const myTodayReport =
    reports.find((r) => r.userId === user.id && r.reportDate === todayIso) ?? null;

  return (
    <DailyUpdatesWorkspace
      todayIso={todayIso}
      todayIsWorkingDay={todayIsWorkingDay}
      isFounder={canViewMissingReportTracker(user)}
      currentUserId={user.id}
      myTodayReport={myTodayReport}
      reports={reports}
      activeMembers={activeMembers}
      availableTasks={availableTasks}
      prefs={prefs}
    />
  );
}
