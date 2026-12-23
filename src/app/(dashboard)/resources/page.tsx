import { ResourcesWorkspace } from "@/components/resources/resources-workspace";
import { requirePageAuth } from "@/lib/auth";
import { isFounder } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import {
  getWorkspaceTodayIso,
  toDateOnlyIso,
} from "@/lib/services/project-progress";
import { getWorkspacePrefs } from "@/lib/services/workspace";

export const dynamic = "force-dynamic";

export default async function ResourcesPage() {
  const user = await requirePageAuth();
  const prefs = await getWorkspacePrefs();
  const todayIso = getWorkspaceTodayIso(new Date(), prefs.timezone);

  const [rawResources, members] = await Promise.all([
    prisma.resource.findMany({
      where: { isArchived: false },
      orderBy: [{ category: "asc" }, { title: "asc" }],
      include: {
        owner: { select: { id: true, name: true } },
        attachments: {
          orderBy: { createdAt: "desc" },
          select: { id: true, originalName: true, sizeBytes: true },
        },
      },
    }),
    prisma.user.findMany({
      where: { accountStatus: "ACTIVE" },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
  ]);

  const resources = rawResources.map((r) => {
    const reviewIso = toDateOnlyIso(r.reviewDate);
    return {
      id: r.id,
      title: r.title,
      category: r.category,
      description: r.description,
      externalUrl: r.externalUrl,
      ownerId: r.owner.id,
      ownerName: r.owner.name,
      reviewDate: reviewIso,
      isReviewDue: Boolean(reviewIso && reviewIso <= todayIso),
      attachments: r.attachments,
    };
  });

  return (
    <ResourcesWorkspace
      resources={resources}
      members={members}
      currentUserId={user.id}
      isFounder={isFounder(user)}
      prefs={prefs}
    />
  );
}
