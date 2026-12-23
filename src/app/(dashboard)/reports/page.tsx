import { AnalyticsDashboard } from "@/components/analytics/analytics-dashboard";
import { requireFounderPageAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  computeAnalyticsSummary,
  resolveAnalyticsRange,
} from "@/lib/services/analytics";
import { getWorkspacePrefs } from "@/lib/services/workspace";

export const dynamic = "force-dynamic";

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ range?: string; from?: string; to?: string }>;
}) {
  await requireFounderPageAuth();
  const params = await searchParams;
  const prefs = await getWorkspacePrefs();
  const now = new Date();
  const range = resolveAnalyticsRange(params, now, prefs.timezone);

  const [tasks, projects, members, submittedDailyUpdates, blockers] =
    await Promise.all([
      prisma.task.findMany({
        where: { isArchived: false },
        select: {
          id: true,
          status: true,
          dueDate: true,
          createdAt: true,
          completedAt: true,
          assigneeId: true,
        },
      }),
      prisma.project.findMany({
        where: { isArchived: false },
        orderBy: { updatedAt: "desc" },
        select: {
          id: true,
          code: true,
          name: true,
          status: true,
          tasks: {
            where: { isArchived: false },
            select: { status: true },
          },
        },
      }),
      prisma.user.findMany({
        where: { accountStatus: "ACTIVE" },
        orderBy: { name: "asc" },
        select: { id: true, name: true },
      }),
      prisma.dailyUpdate.findMany({
        where: {
          submissionState: "SUBMITTED",
          reportDate: { gte: range.fromDate, lte: range.toDateEnd },
        },
        select: { userId: true, reportDate: true },
      }),
      prisma.blocker.findMany({
        where: { isArchived: false },
        select: { status: true, createdAt: true, resolvedAt: true },
      }),
    ]);

  const summary = computeAnalyticsSummary({
    range,
    workingDays: prefs.workingDays,
    timezone: prefs.timezone,
    now,
    tasks,
    projects,
    members,
    submittedDailyUpdates,
    blockers,
  });

  return (
    <AnalyticsDashboard
      rangeKey={range.rangeKey}
      fromIso={range.fromIso}
      toIso={range.toIso}
      summary={summary}
      prefs={prefs}
    />
  );
}
