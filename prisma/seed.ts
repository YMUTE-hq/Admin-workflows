import { DateDisplayFormat, PrismaClient, TimeDisplayFormat } from "@prisma/client";

const prisma = new PrismaClient();

const INITIAL_WORKSTREAMS = [
  {
    name: "Product & Operations",
    slug: "product-operations",
    description: "Product strategy, roadmap coordination, and day-to-day company operations.",
    color: "#FFD600",
    sortOrder: 1,
  },
  {
    name: "Web Engineering",
    slug: "web-engineering",
    description: "Web platform architecture, frontend applications, and backend APIs.",
    color: "#38BDF8",
    sortOrder: 2,
  },
  {
    name: "Mobile Engineering",
    slug: "mobile-engineering",
    description: "Native and cross-platform mobile applications and release engineering.",
    color: "#A78BFA",
    sortOrder: 3,
  },
  {
    name: "Design & Content",
    slug: "design-content",
    description: "UI/UX design systems, brand identity, and editorial content production.",
    color: "#F472B6",
    sortOrder: 4,
  },
  {
    name: "Marketing & Community",
    slug: "marketing-community",
    description: "Growth campaigns, social channels, and community engagement.",
    color: "#34D399",
    sortOrder: 5,
  },
  {
    name: "Partnerships & Communications",
    slug: "partnerships-communications",
    description: "Strategic partnerships, external communications, and stakeholder relations.",
    color: "#FB923C",
    sortOrder: 6,
  },
] as const;

async function main() {
  console.log("Seeding YMUTE HQ baseline configuration...");

  for (const workstream of INITIAL_WORKSTREAMS) {
    await prisma.department.upsert({
      where: { slug: workstream.slug },
      update: {
        name: workstream.name,
        description: workstream.description,
        color: workstream.color,
        sortOrder: workstream.sortOrder,
      },
      create: {
        name: workstream.name,
        slug: workstream.slug,
        description: workstream.description,
        color: workstream.color,
        sortOrder: workstream.sortOrder,
      },
    });
  }

  await prisma.workspaceSettings.upsert({
    where: { id: "default" },
    update: {},
    create: {
      id: "default",
      companyName: "YMUTE",
      workingDays: [1, 2, 3, 4, 5], // Monday - Friday
      timezone: "Asia/Kolkata",
      dateFormat: DateDisplayFormat.DD_MMM_YYYY,
      timeFormat: TimeDisplayFormat.H12,
      dailyReportCutoff: "18:00",
    },
  });

  console.log(
    `Seed complete: ${INITIAL_WORKSTREAMS.length} workstreams + default WorkspaceSettings. (Zero fictional users, tasks, or projects created.)`,
  );
}

main()
  .catch((error) => {
    console.error("Seed failed:", error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
