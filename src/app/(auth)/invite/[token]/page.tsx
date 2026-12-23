import Link from "next/link";
import { InviteForm } from "@/components/auth/invite-form";
import { Button } from "@/components/ui/button";
import { Panel, PanelBody } from "@/components/ui/panel";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export default async function InvitePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;

  const invite = await prisma.invitation.findUnique({
    where: { token },
    include: { department: { select: { name: true } } },
  });

  const isInvalid =
    !invite ||
    Boolean(invite.revokedAt) ||
    Boolean(invite.acceptedAt) ||
    invite.expiresAt < new Date();

  if (isInvalid) {
    return (
      <Panel>
        <PanelBody className="space-y-3 text-center">
          <p className="text-sm font-semibold text-ink">Invitation unavailable</p>
          <p className="text-xs text-muted-ink">
            This invitation link is invalid, expired, or has already been used. Ask the
            Founder to send a fresh invite.
          </p>
          <Button asChild variant="secondary" size="sm">
            <Link href="/login">Go to Sign in</Link>
          </Button>
        </PanelBody>
      </Panel>
    );
  }

  return (
    <InviteForm
      token={token}
      email={invite.email}
      departmentName={invite.department?.name}
    />
  );
}
