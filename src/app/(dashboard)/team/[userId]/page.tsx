import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CalendarCheck2, ListTodo, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Panel, PanelBody, PanelHeader } from "@/components/ui/panel";
import { requirePageAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  TASK_PRIORITY_META,
  TASK_STATUS_META,
  toDateOnlyIso,
} from "@/lib/services/project-progress";
import { getWorkspacePrefs } from "@/lib/services/workspace";
import { formatWorkspaceDate, getInitials } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function TeamMemberDetailPage({
  params,
}: {
  params: Promise<{ userId: string }>;
}) {
  await requirePageAuth();
  const { userId } = await params;

  const [member, prefs] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      include: {
        teamProfile: { include: { department: true } },
        assignedTasks: {
          where: { isArchived: false },
          orderBy: [{ dueDate: "asc" }, { updatedAt: "desc" }],
          take: 25,
          include: { project: { select: { code: true, name: true } } },
        },
        dailyUpdates: {
          where: { submissionState: "SUBMITTED" },
          orderBy: { reportDate: "desc" },
          take: 7,
        },
      },
    }),
    getWorkspacePrefs(),
  ]);

  if (!member) notFound();

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <Link
        href="/team"
        className="inline-flex items-center gap-1.5 text-xs text-muted-ink hover:text-ink"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to Team Directory
      </Link>

      <Panel>
        <PanelBody className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="flex h-14 w-14 items-center justify-center rounded-xl bg-brand/20 text-base font-bold text-brand">
              {getInitials(member.name)}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg font-semibold text-ink">{member.name}</h1>
                <Badge tone={member.role === "FOUNDER" ? "brand" : "neutral"}>
                  <ShieldCheck className="h-3 w-3" />
                  {member.role === "FOUNDER" ? "Founder / Admin" : "Team Member"}
                </Badge>
              </div>
              <p className="mt-0.5 text-xs text-muted-ink">
                {member.teamProfile?.jobTitle || "Team Member"} · {member.email}
              </p>
              {member.teamProfile?.department && (
                <p className="mt-1 text-xs text-muted-ink">
                  Workstream: <span className="text-ink">{member.teamProfile.department.name}</span>
                </p>
              )}
            </div>
          </div>

          <div className="text-right text-xs text-muted-ink">
            <p>
              Joined:{" "}
              <span className="text-ink">
                {formatWorkspaceDate(toDateOnlyIso(member.teamProfile?.joiningDate), prefs)}
              </span>
            </p>
            <p className="mt-1">
              Status: <span className="text-ink">{member.accountStatus}</span>
            </p>
          </div>
        </PanelBody>
      </Panel>

      {member.teamProfile?.responsibilities && (
        <Panel>
          <PanelHeader>
            <h2 className="text-sm font-semibold text-ink">Responsibilities</h2>
          </PanelHeader>
          <PanelBody className="text-xs leading-relaxed whitespace-pre-wrap text-ink">
            {member.teamProfile.responsibilities}
          </PanelBody>
        </Panel>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel>
          <PanelHeader>
            <div className="flex items-center gap-2">
              <ListTodo className="h-4 w-4 text-brand" />
              <h2 className="text-sm font-semibold text-ink">Assigned Tasks</h2>
            </div>
            <Badge tone="neutral">{member.assignedTasks.length}</Badge>
          </PanelHeader>
          <PanelBody>
            {member.assignedTasks.length === 0 ? (
              <p className="text-xs text-muted-ink">No tasks assigned.</p>
            ) : (
              <ul className="space-y-2 text-xs">
                {member.assignedTasks.map((t) => (
                  <li
                    key={t.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-line bg-elevated/35 px-3 py-2"
                  >
                    <Link
                      href={`/tasks/${t.id}`}
                      className="truncate font-medium text-ink hover:text-brand"
                    >
                      <span className="mr-1.5 font-mono text-[10px] text-muted-ink">
                        {t.code}
                      </span>
                      {t.title}
                    </Link>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <Badge tone={TASK_PRIORITY_META[t.priority].tone}>
                        {TASK_PRIORITY_META[t.priority].label}
                      </Badge>
                      <Badge tone={TASK_STATUS_META[t.status].tone}>
                        {TASK_STATUS_META[t.status].label}
                      </Badge>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </PanelBody>
        </Panel>

        <Panel>
          <PanelHeader>
            <div className="flex items-center gap-2">
              <CalendarCheck2 className="h-4 w-4 text-brand" />
              <h2 className="text-sm font-semibold text-ink">Recent Daily Updates</h2>
            </div>
          </PanelHeader>
          <PanelBody>
            {member.dailyUpdates.length === 0 ? (
              <p className="text-xs text-muted-ink">No submitted daily updates yet.</p>
            ) : (
              <ul className="space-y-2.5 text-xs">
                {member.dailyUpdates.map((u) => (
                  <li
                    key={u.id}
                    className="rounded-lg border border-line bg-elevated/35 p-3 space-y-1"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-[11px] font-medium text-ink">
                        {formatWorkspaceDate(toDateOnlyIso(u.reportDate), prefs)}
                      </span>
                      <Badge
                        tone={
                          u.overallStatus === "ON_TRACK"
                            ? "success"
                            : u.overallStatus === "AT_RISK"
                              ? "warning"
                              : "danger"
                        }
                      >
                        {u.overallStatus.replaceAll("_", " ")}
                      </Badge>
                    </div>
                    <p className="line-clamp-2 text-muted-ink">{u.completedWork}</p>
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
