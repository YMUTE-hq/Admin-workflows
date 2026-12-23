import Link from "next/link";
import type { TaskStatus } from "@prisma/client";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Ban,
  CalendarCheck2,
  CheckCircle2,
  Clock,
  FolderKanban,
  History,
  ListTodo,
  Plus,
  Scale,
  Users,
} from "lucide-react";
import {
  StatusDistributionChart,
  type StatusChartDatum,
} from "@/components/dashboard/status-distribution-chart";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Panel, PanelBody, PanelHeader } from "@/components/ui/panel";
import { requirePageAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  calculateProjectProgress,
  getWorkspaceTodayIso,
  isTaskOverdue,
  PROJECT_STATUS_META,
  TASK_PRIORITY_META,
  TASK_STATUS_META,
  toDateOnlyIso,
} from "@/lib/services/project-progress";
import { getWorkspacePrefs } from "@/lib/services/workspace";
import {
  formatWorkspaceDate,
  formatWorkspaceDateTime,
  isWorkingDay,
} from "@/lib/utils";

export const dynamic = "force-dynamic";

const CHART_STATUSES: TaskStatus[] = [
  "NOT_STARTED",
  "IN_PROGRESS",
  "BLOCKED",
  "IN_REVIEW",
  "DONE",
  "CANCELLED",
];

export default async function OverviewPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const user = await requirePageAuth();
  const params = await searchParams;
  const prefs = await getWorkspacePrefs();
  const now = new Date();
  const todayIso = getWorkspaceTodayIso(now, prefs.timezone);
  const todayDateObj = new Date(`${todayIso}T00:00:00.000Z`);
  const todayIsWorkingDay = isWorkingDay(now, prefs.workingDays, prefs.timezone);

  const [
    allTasks,
    projects,
    openBlockers,
    pendingDecisions,
    activeMembers,
    recentActivities,
    latestDailyUpdates,
    todaySubmittedUpdates,
  ] = await Promise.all([
    prisma.task.findMany({
      where: { isArchived: false },
      include: {
        assignee: { select: { id: true, name: true } },
        reviewer: { select: { id: true, name: true } },
        project: { select: { id: true, code: true, name: true } },
      },
      orderBy: [{ dueDate: "asc" }, { updatedAt: "desc" }],
    }),
    prisma.project.findMany({
      where: { isArchived: false },
      orderBy: [{ updatedAt: "desc" }],
      include: {
        lead: { select: { name: true } },
        tasks: {
          where: { isArchived: false },
          select: { status: true, isArchived: true },
        },
      },
    }),
    prisma.blocker.count({
      where: {
        isArchived: false,
        status: { in: ["OPEN", "BEING_ADDRESSED", "WAITING"] },
      },
    }),
    prisma.decision.findMany({
      where: {
        isArchived: false,
        status: { in: ["OPEN", "BEING_ADDRESSED", "WAITING"] },
      },
      orderBy: { followUpDate: "asc" },
      take: 6,
      include: { owner: { select: { name: true } } },
    }),
    prisma.user.findMany({
      where: { accountStatus: "ACTIVE" },
      orderBy: { name: "asc" },
      select: { id: true, name: true, role: true },
    }),
    prisma.taskActivity.findMany({
      orderBy: { createdAt: "desc" },
      take: 8,
      include: {
        actor: { select: { name: true } },
        task: { select: { id: true, code: true, title: true } },
      },
    }),
    prisma.dailyUpdate.findMany({
      where: { submissionState: "SUBMITTED" },
      orderBy: [{ reportDate: "desc" }, { submittedAt: "desc" }],
      take: 5,
      include: { user: { select: { name: true } } },
    }),
    prisma.dailyUpdate.findMany({
      where: { reportDate: todayDateObj, submissionState: "SUBMITTED" },
      select: { userId: true },
    }),
  ]);

  // Derived real metrics from PostgreSQL records
  const activeTasks = allTasks.filter((t) =>
    ["NOT_STARTED", "IN_PROGRESS", "BLOCKED", "IN_REVIEW"].includes(t.status),
  );
  const completedTasks = allTasks.filter((t) => t.status === "DONE");
  const overdueTasks = allTasks.filter((t) =>
    isTaskOverdue({ status: t.status, dueDate: t.dueDate }, now, prefs.timezone),
  );
  const inReviewTasks = allTasks.filter((t) => t.status === "IN_REVIEW");
  const blockedTasks = allTasks.filter((t) => t.status === "BLOCKED");
  const activeProjects = projects.filter((p) =>
    ["PLANNING", "ACTIVE", "AT_RISK", "BLOCKED"].includes(p.status),
  );
  const atRiskProjects = projects.filter(
    (p) => p.status === "AT_RISK" || p.status === "BLOCKED",
  );

  // Status Distribution Chart Data
  const statusChartData: StatusChartDatum[] = CHART_STATUSES.map((status) => ({
    status,
    label: TASK_STATUS_META[status].label,
    count: allTasks.filter((t) => t.status === status).length,
    color: TASK_STATUS_META[status].color,
  }));

  // Team Workload Distribution
  const workload = activeMembers.map((member) => {
    const memberTasks = allTasks.filter((t) => t.assigneeId === member.id);
    return {
      id: member.id,
      name: member.name,
      role: member.role,
      active: memberTasks.filter((t) =>
        ["NOT_STARTED", "IN_PROGRESS", "BLOCKED"].includes(t.status),
      ).length,
      inReview: memberTasks.filter((t) => t.status === "IN_REVIEW").length,
      overdue: memberTasks.filter((t) =>
        isTaskOverdue({ status: t.status, dueDate: t.dueDate }, now, prefs.timezone),
      ).length,
      done: memberTasks.filter((t) => t.status === "DONE").length,
    };
  });

  // Unsubmitted Daily Reports today (working days only)
  const submittedIds = new Set(todaySubmittedUpdates.map((u) => u.userId));
  const missingReportMembers = todayIsWorkingDay
    ? activeMembers.filter((m) => !submittedIds.has(m.id))
    : [];

  const kpis = [
    {
      label: "Active Tasks",
      value: activeTasks.length,
      href: "/tasks",
      icon: ListTodo,
      accent: false,
    },
    {
      label: "Completed Tasks",
      value: completedTasks.length,
      href: "/tasks",
      icon: CheckCircle2,
      accent: false,
    },
    {
      label: "Overdue Tasks",
      value: overdueTasks.length,
      href: "/tasks?view=overdue",
      icon: AlertCircle,
      accent: overdueTasks.length > 0,
    },
    {
      label: "Awaiting Review",
      value: inReviewTasks.length,
      href: "/tasks?view=in-review",
      icon: Clock,
      accent: inReviewTasks.length > 0,
    },
    {
      label: "Open Blockers",
      value: openBlockers,
      href: "/blockers",
      icon: AlertTriangle,
      accent: openBlockers > 0,
    },
    {
      label: "Active Projects",
      value: activeProjects.length,
      href: "/projects",
      icon: FolderKanban,
      accent: false,
    },
  ];

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      {params.error === "forbidden" && (
        <div
          role="alert"
          className="rounded-xl border border-danger/40 bg-danger/10 px-4 py-3 text-xs text-danger"
        >
          Access restricted: that section is available only to the Founder / Administrator.
        </div>
      )}

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-ink">
            {user.role === "FOUNDER" ? "Founder Dashboard" : "Company Overview"}
          </h1>
          <p className="mt-1 text-xs text-muted-ink">
            Live operational snapshot · {formatWorkspaceDateTime(now, prefs)} ({prefs.timezone})
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {user.role === "FOUNDER" && (
            <>
              <Button asChild size="sm" variant="primary">
                <Link href="/tasks?newTask=1">
                  <Plus className="h-3.5 w-3.5" />
                  New Task
                </Link>
              </Button>
              <Button asChild size="sm" variant="secondary">
                <Link href="/projects">Manage Projects</Link>
              </Button>
            </>
          )}
          <Button asChild size="sm" variant="outline">
            <Link href="/my-tasks">My Tasks</Link>
          </Button>
        </div>
      </div>

      {/* Key Metrics */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <Link key={kpi.label} href={kpi.href} className="group block">
              <Panel className="transition-colors group-hover:border-brand/50">
                <PanelBody className="p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium text-muted-ink">
                      {kpi.label}
                    </span>
                    <Icon
                      className={
                        kpi.accent ? "h-3.5 w-3.5 text-danger" : "h-3.5 w-3.5 text-brand"
                      }
                    />
                  </div>
                  <p className="mt-2 font-mono text-2xl font-semibold tracking-tight text-ink">
                    {kpi.value}
                  </p>
                </PanelBody>
              </Panel>
            </Link>
          );
        })}
      </div>

      {/* Attention Required Section */}
      <Panel className="border-brand/25">
        <PanelHeader>
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-brand" />
            <h2 className="text-sm font-semibold text-ink">Attention Required</h2>
          </div>
          <span className="text-[11px] text-muted-ink">
            Overdue, blocked, at-risk, and pending approval items
          </span>
        </PanelHeader>
        <PanelBody>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            {/* Pending Approvals */}
            <div className="space-y-2 rounded-lg border border-line bg-elevated/35 p-3">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                  <Clock className="h-3.5 w-3.5 text-brand" />
                  Pending Approvals
                </span>
                <Badge tone={inReviewTasks.length > 0 ? "warning" : "neutral"}>
                  {inReviewTasks.length}
                </Badge>
              </div>
              {inReviewTasks.length === 0 ? (
                <p className="text-[11px] text-muted-ink">No tasks awaiting approval.</p>
              ) : (
                <ul className="space-y-1.5 text-xs">
                  {inReviewTasks.slice(0, 4).map((t) => (
                    <li key={t.id}>
                      <Link
                        href={`/tasks/${t.id}`}
                        className="flex items-center justify-between gap-2 rounded px-1.5 py-1 hover:bg-surface"
                      >
                        <span className="truncate text-ink">
                          <span className="font-mono text-[10px] text-muted-ink mr-1">
                            {t.code}
                          </span>
                          {t.title}
                        </span>
                        <ArrowRight className="h-3 w-3 shrink-0 text-brand" />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Overdue Tasks */}
            <div className="space-y-2 rounded-lg border border-line bg-elevated/35 p-3">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                  <AlertCircle className="h-3.5 w-3.5 text-danger" />
                  Overdue Tasks
                </span>
                <Badge tone={overdueTasks.length > 0 ? "danger" : "neutral"}>
                  {overdueTasks.length}
                </Badge>
              </div>
              {overdueTasks.length === 0 ? (
                <p className="text-[11px] text-muted-ink">All active deadlines are on track.</p>
              ) : (
                <ul className="space-y-1.5 text-xs">
                  {overdueTasks.slice(0, 4).map((t) => (
                    <li key={t.id}>
                      <Link
                        href={`/tasks/${t.id}`}
                        className="flex items-center justify-between gap-2 rounded px-1.5 py-1 hover:bg-surface"
                      >
                        <span className="truncate text-ink">{t.title}</span>
                        <span className="font-mono text-[10px] text-danger shrink-0">
                          {formatWorkspaceDate(toDateOnlyIso(t.dueDate), prefs)}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Blocked Tasks */}
            <div className="space-y-2 rounded-lg border border-line bg-elevated/35 p-3">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                  <Ban className="h-3.5 w-3.5 text-danger" />
                  Blocked Tasks
                </span>
                <Badge tone={blockedTasks.length > 0 ? "danger" : "neutral"}>
                  {blockedTasks.length}
                </Badge>
              </div>
              {blockedTasks.length === 0 ? (
                <p className="text-[11px] text-muted-ink">No blocked tasks right now.</p>
              ) : (
                <ul className="space-y-1.5 text-xs">
                  {blockedTasks.slice(0, 4).map((t) => (
                    <li key={t.id}>
                      <Link
                        href={`/tasks/${t.id}`}
                        className="flex items-center justify-between gap-2 rounded px-1.5 py-1 hover:bg-surface"
                      >
                        <span className="truncate text-ink">{t.title}</span>
                        <Badge tone={TASK_PRIORITY_META[t.priority].tone}>
                          {TASK_PRIORITY_META[t.priority].label}
                        </Badge>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* At-Risk Projects & Pending Decisions */}
            <div className="space-y-2 rounded-lg border border-line bg-elevated/35 p-3">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                  <Scale className="h-3.5 w-3.5 text-warning" />
                  At-Risk & Decisions
                </span>
                <Badge
                  tone={
                    atRiskProjects.length + pendingDecisions.length > 0
                      ? "warning"
                      : "neutral"
                  }
                >
                  {atRiskProjects.length + pendingDecisions.length}
                </Badge>
              </div>
              {atRiskProjects.length === 0 && pendingDecisions.length === 0 ? (
                <p className="text-[11px] text-muted-ink">
                  No at-risk projects or open decisions.
                </p>
              ) : (
                <ul className="space-y-1.5 text-xs">
                  {atRiskProjects.slice(0, 2).map((p) => (
                    <li key={p.id}>
                      <Link
                        href={`/projects/${p.id}`}
                        className="flex items-center justify-between gap-2 rounded px-1.5 py-1 hover:bg-surface"
                      >
                        <span className="truncate text-ink">{p.name}</span>
                        <Badge tone={PROJECT_STATUS_META[p.status].tone}>
                          {PROJECT_STATUS_META[p.status].label}
                        </Badge>
                      </Link>
                    </li>
                  ))}
                  {pendingDecisions.slice(0, 2).map((d) => (
                    <li key={d.id} className="truncate px-1.5 py-1 text-muted-ink">
                      Decision: <span className="text-ink">{d.title}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </PanelBody>
      </Panel>

      {/* Operational Overview Grid */}
      <div className="grid gap-5 lg:grid-cols-3">
        {/* Status Distribution Chart */}
        <Panel className="lg:col-span-2">
          <PanelHeader>
            <h2 className="text-sm font-semibold text-ink">Task Status Distribution</h2>
            <Link href="/tasks?view=kanban" className="text-xs text-brand hover:underline">
              Open Kanban
            </Link>
          </PanelHeader>
          <PanelBody>
            <StatusDistributionChart data={statusChartData} />
          </PanelBody>
        </Panel>

        {/* Unsubmitted & Latest Daily Updates */}
        <Panel>
          <PanelHeader>
            <div className="flex items-center gap-2">
              <CalendarCheck2 className="h-4 w-4 text-brand" />
              <h2 className="text-sm font-semibold text-ink">Daily Updates</h2>
            </div>
            <Link href="/daily-updates" className="text-xs text-brand hover:underline">
              View All
            </Link>
          </PanelHeader>
          <PanelBody className="space-y-4 text-xs">
            {user.role === "FOUNDER" && (
              <div className="rounded-lg border border-line bg-elevated/40 p-3">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-ink">Unsubmitted Today</span>
                  <Badge tone={missingReportMembers.length > 0 ? "warning" : "success"}>
                    {todayIsWorkingDay ? missingReportMembers.length : "Off Day"}
                  </Badge>
                </div>
                {todayIsWorkingDay ? (
                  missingReportMembers.length === 0 ? (
                    <p className="mt-1.5 text-[11px] text-success">
                      All active team members have submitted today&apos;s report.
                    </p>
                  ) : (
                    <p className="mt-1.5 text-[11px] text-muted-ink">
                      Pending: {missingReportMembers.map((m) => m.name).join(", ")}
                    </p>
                  )
                ) : (
                  <p className="mt-1.5 text-[11px] text-muted-ink">
                    Non-working day based on Workspace Settings.
                  </p>
                )}
              </div>
            )}

            <div className="space-y-2">
              <p className="font-medium text-muted-ink">Latest Submitted Reports</p>
              {latestDailyUpdates.length === 0 ? (
                <p className="text-[11px] text-muted-ink">
                  No daily updates submitted yet. Full submission workflow activates in Phase 3.
                </p>
              ) : (
                <ul className="space-y-2">
                  {latestDailyUpdates.map((u) => (
                    <li
                      key={u.id}
                      className="flex items-center justify-between rounded-md border border-line px-2.5 py-2"
                    >
                      <span className="font-medium text-ink">{u.user.name}</span>
                      <span className="font-mono text-[10px] text-muted-ink">
                        {formatWorkspaceDate(toDateOnlyIso(u.reportDate), prefs)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </PanelBody>
        </Panel>
      </div>

      {/* Bottom Row: Project Progress, Team Workload, Recent Activity */}
      <div className="grid gap-5 lg:grid-cols-3">
        {/* Project Completion Progress */}
        <Panel>
          <PanelHeader>
            <div className="flex items-center gap-2">
              <FolderKanban className="h-4 w-4 text-brand" />
              <h2 className="text-sm font-semibold text-ink">Project Progress</h2>
            </div>
            <Link href="/projects" className="text-xs text-brand hover:underline">
              All Projects
            </Link>
          </PanelHeader>
          <PanelBody className="space-y-3.5">
            {projects.length === 0 ? (
              <p className="text-xs text-muted-ink">No projects created yet.</p>
            ) : (
              projects.slice(0, 6).map((p) => {
                const progress = calculateProjectProgress(p.tasks);
                const meta = PROJECT_STATUS_META[p.status];
                return (
                  <Link
                    key={p.id}
                    href={`/projects/${p.id}`}
                    className="block space-y-1.5 rounded-lg border border-line bg-elevated/30 p-3 hover:border-brand/50"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate font-medium text-ink">
                        <span className="mr-1.5 font-mono text-[10px] text-muted-ink">
                          {p.code}
                        </span>
                        {p.name}
                      </span>
                      <Badge tone={meta.tone}>{meta.label}</Badge>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-elevated">
                      <div
                        className="h-full rounded-full bg-brand"
                        style={{ width: `${progress.percent}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[10px] text-muted-ink">
                      <span>
                        {progress.completed}/{progress.activeTotal} done
                      </span>
                      <span className="font-mono font-semibold text-ink">
                        {progress.percent}%
                      </span>
                    </div>
                  </Link>
                );
              })
            )}
          </PanelBody>
        </Panel>

        {/* Team Workload */}
        <Panel>
          <PanelHeader>
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-brand" />
              <h2 className="text-sm font-semibold text-ink">Team Workload</h2>
            </div>
            <span className="text-[11px] text-muted-ink">
              {activeMembers.length} active
            </span>
          </PanelHeader>
          <PanelBody>
            {workload.length === 0 ? (
              <p className="text-xs text-muted-ink">No active members.</p>
            ) : (
              <ul className="space-y-2.5 text-xs">
                {workload.map((member) => (
                  <li
                    key={member.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-line bg-elevated/30 px-3 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-ink">{member.name}</p>
                      <p className="text-[10px] text-muted-ink">
                        {member.active} active · {member.inReview} in review · {member.done} done
                      </p>
                    </div>
                    {member.overdue > 0 ? (
                      <Badge tone="danger">{member.overdue} overdue</Badge>
                    ) : (
                      <Badge tone="neutral">{member.active + member.inReview} open</Badge>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </PanelBody>
        </Panel>

        {/* Recent Activity */}
        <Panel>
          <PanelHeader>
            <div className="flex items-center gap-2">
              <History className="h-4 w-4 text-brand" />
              <h2 className="text-sm font-semibold text-ink">Recent Activity</h2>
            </div>
          </PanelHeader>
          <PanelBody>
            {recentActivities.length === 0 ? (
              <p className="text-xs text-muted-ink">
                No task activity yet. Updates will appear here in real time.
              </p>
            ) : (
              <ul className="space-y-3 text-xs">
                {recentActivities.map((act) => (
                  <li key={act.id} className="border-l-2 border-line pl-3">
                    <p className="text-ink">
                      <span className="font-medium">{act.actor.name}</span>{" "}
                      <span className="text-muted-ink">
                        {act.action.toLowerCase().replaceAll("_", " ")}
                      </span>{" "}
                      <Link
                        href={`/tasks/${act.task.id}`}
                        className="font-mono text-[11px] text-brand hover:underline"
                      >
                        {act.task.code}
                      </Link>
                    </p>
                    <p className="text-[10px] text-muted-ink">
                      {formatWorkspaceDateTime(act.createdAt, prefs)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </PanelBody>
        </Panel>
      </div>
    </div>
  );
}
