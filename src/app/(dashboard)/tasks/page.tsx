import { TasksWorkspace, type TaskViewKey } from "@/components/tasks/tasks-workspace";
import { requirePageAuth } from "@/lib/auth";
import { getTasksWorkspaceData } from "@/lib/services/task-queries";

export const dynamic = "force-dynamic";

const ALLOWED_VIEWS: TaskViewKey[] = [
  "all",
  "kanban",
  "mine",
  "calendar",
  "overdue",
  "in-review",
  "blocked",
];

export default async function AllTasksPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; projectId?: string; newTask?: string }>;
}) {
  const user = await requirePageAuth();
  const params = await searchParams;
  const data = await getTasksWorkspaceData();

  const initialView: TaskViewKey = ALLOWED_VIEWS.includes(params.view as TaskViewKey)
    ? (params.view as TaskViewKey)
    : "all";

  return (
    <TasksWorkspace
      title="All Tasks"
      subtitle="Company-wide task tracking with Kanban, Calendar, Review Queue, and server-enforced approvals."
      initialView={initialView}
      initialProjectId={params.projectId ?? null}
      openCreateInitially={params.newTask === "1"}
      tasks={data.tasks}
      departments={data.departments}
      members={data.members}
      projects={data.projects}
      actor={{ id: user.id, role: user.role }}
      prefs={data.prefs}
    />
  );
}
