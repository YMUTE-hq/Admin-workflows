import * as React from "react";
import { AppShell } from "@/components/layout/app-shell";
import { requirePageAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await requirePageAuth();

  const [settings, unreadNotifications] = await Promise.all([
    prisma.workspaceSettings.findUnique({
      where: { id: "default" },
      select: { companyName: true },
    }),
    prisma.notification.count({
      where: { recipientId: user.id, readAt: null },
    }),
  ]);

  return (
    <AppShell
      user={{
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
      }}
      companyName={settings?.companyName ?? "YMUTE"}
      unreadNotifications={unreadNotifications}
    >
      {children}
    </AppShell>
  );
}
