import { DateDisplayFormat, TimeDisplayFormat } from "@prisma/client";
import { WorkspaceSettingsForm } from "@/components/settings/workspace-settings-form";
import { Badge } from "@/components/ui/badge";
import { Panel, PanelBody, PanelHeader } from "@/components/ui/panel";
import { requirePageAuth } from "@/lib/auth";
import { canManageWorkspaceSettings } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const user = await requirePageAuth();
  const canEdit = canManageWorkspaceSettings(user);

  const settings = await prisma.workspaceSettings.findUnique({
    where: { id: "default" },
  });

  const initialSettings = {
    companyName: settings?.companyName ?? "YMUTE",
    workingDays: settings?.workingDays ?? [1, 2, 3, 4, 5],
    timezone: settings?.timezone ?? "Asia/Kolkata",
    dateFormat: settings?.dateFormat ?? DateDisplayFormat.DD_MMM_YYYY,
    timeFormat: settings?.timeFormat ?? TimeDisplayFormat.H12,
    dailyReportCutoff: settings?.dailyReportCutoff ?? "18:00",
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-ink">Settings</h1>
          <p className="mt-1 text-sm text-muted-ink">
            Workspace operating defaults and account details.
          </p>
        </div>
        <Badge tone={canEdit ? "brand" : "neutral"}>
          {canEdit ? "Founder Controls Active" : "Read-Only Workspace Defaults"}
        </Badge>
      </div>

      <WorkspaceSettingsForm initialSettings={initialSettings} canEdit={canEdit} />

      <Panel id="notifications">
        <PanelHeader>
          <h2 className="text-sm font-semibold text-ink">Account & Security</h2>
        </PanelHeader>
        <PanelBody className="grid gap-3 text-xs sm:grid-cols-2">
          <div>
            <p className="text-muted-ink">Name</p>
            <p className="mt-0.5 font-medium text-ink">{user.name}</p>
          </div>
          <div>
            <p className="text-muted-ink">Email</p>
            <p className="mt-0.5 font-medium text-ink">{user.email}</p>
          </div>
          <div>
            <p className="text-muted-ink">Role</p>
            <p className="mt-0.5 font-medium text-ink">
              {user.role === "FOUNDER" ? "Founder / Administrator" : "Team Member"}
            </p>
          </div>
          <div>
            <p className="text-muted-ink">Status</p>
            <p className="mt-0.5 font-medium text-success">{user.accountStatus}</p>
          </div>
        </PanelBody>
      </Panel>
    </div>
  );
}
