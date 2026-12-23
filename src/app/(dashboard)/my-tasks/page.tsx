import { TasksWorkspace } from "@/components/tasks/tasks-workspace";
import { requirePageAuth } from "@/lib/auth";
import { getTasksWorkspaceData } from "@/lib/services/task-queries";

export const dynamic = "force-dynamic";

export default async function MyTasksPage() {
  const user = await requirePageAuth();
  const data = await getTasksWorkspaceData();

  return (
    <TasksWorkspace
      title="My Tasks"
      subtitle="Tasks assigned to you, active deadlines, and review submissions."
      initialView="mine"
      tasks={data.tasks}
      departments={data.departments}
      members={data.members}
      projects={data.projects}
      actor={{ id: user.id, role: user.role }}
      prefs={data.prefs}
    />
  );
}
