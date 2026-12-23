import { redirect } from "next/navigation";
import { SetupForm } from "@/components/auth/setup-form";
import { Panel, PanelBody } from "@/components/ui/panel";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export default async function SetupPage() {
  try {
    const existingUsers = await prisma.user.count();
    if (existingUsers > 0) {
      redirect("/login");
    }
  } catch {
    return (
      <Panel>
        <PanelBody className="space-y-2 text-center">
          <p className="text-sm font-medium text-danger">Database connection required</p>
          <p className="text-xs text-muted-ink">
            Configure Neon PostgreSQL in <code>.env</code> and apply Prisma migrations before
            creating the Founder account.
          </p>
        </PanelBody>
      </Panel>
    );
  }

  return <SetupForm />;
}
