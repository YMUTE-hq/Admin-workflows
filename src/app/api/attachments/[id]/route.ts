import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { canDeleteAttachment, canViewCompanyWorkspace } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { getStorageProvider, sanitizeDownloadFilename } from "@/lib/storage";

export const runtime = "nodejs";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const user = await getCurrentUser();
  if (!user || !canViewCompanyWorkspace(user)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  const attachment = await prisma.attachment.findUnique({
    where: { id },
  });

  if (!attachment) {
    return NextResponse.json({ error: "Attachment not found." }, { status: 404 });
  }

  try {
    const storage = getStorageProvider();
    const buffer = await storage.getObject(attachment.storageKey);
    const safeName = sanitizeDownloadFilename(attachment.originalName);

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": attachment.mimeType,
        "Content-Length": String(buffer.length),
        "Content-Disposition": `attachment; filename="${safeName}"`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    console.error("[attachments] Failed to read object:", error);
    return NextResponse.json({ error: "File unavailable." }, { status: 404 });
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  const attachment = await prisma.attachment.findUnique({ where: { id } });

  if (!attachment) {
    return NextResponse.json({ error: "Attachment not found." }, { status: 404 });
  }

  if (!canDeleteAttachment(user, attachment.uploadedById)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const storage = getStorageProvider();
  await prisma.attachment.delete({ where: { id } });
  await storage.deleteObject(attachment.storageKey).catch(() => {});

  return NextResponse.json({ deleted: true });
}
