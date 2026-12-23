import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { canUploadAttachment } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { checkRateLimit } from "@/lib/rate-limit";
import {
  generateSafeStorageKey,
  getStorageProvider,
  validateAttachmentUpload,
} from "@/lib/storage";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user || !canUploadAttachment(user)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const limit = checkRateLimit(`upload:${user.id}`, 30, 10 * 60 * 1000);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Upload rate limit exceeded. Please try again shortly." },
      { status: 429 },
    );
  }

  const formData = await request.formData();
  const file = formData.get("file");

  if (!(file instanceof File)) {
    return NextResponse.json({ error: "No file uploaded." }, { status: 400 });
  }

  const validation = validateAttachmentUpload({
    fileName: file.name,
    mimeType: file.type,
    sizeBytes: file.size,
  });

  if (!validation.valid) {
    return NextResponse.json({ error: validation.error }, { status: 400 });
  }

  const storage = getStorageProvider();
  const storageKey = generateSafeStorageKey(file.type);
  const buffer = Buffer.from(await file.arrayBuffer());

  await storage.putObject({
    storageKey,
    buffer,
    mimeType: file.type,
  });

  const taskId = formData.get("taskId")?.toString() || null;
  const projectId = formData.get("projectId")?.toString() || null;
  const resourceId = formData.get("resourceId")?.toString() || null;
  const blockerId = formData.get("blockerId")?.toString() || null;
  const decisionId = formData.get("decisionId")?.toString() || null;

  try {
    const attachment = await prisma.attachment.create({
      data: {
        originalName: file.name.slice(0, 255),
        mimeType: file.type,
        sizeBytes: file.size,
        storageBackend: storage.backend,
        storageKey,
        uploadedById: user.id,
        taskId,
        projectId,
        resourceId,
        blockerId,
        decisionId,
      },
      select: {
        id: true,
        originalName: true,
        mimeType: true,
        sizeBytes: true,
        createdAt: true,
      },
    });

    return NextResponse.json({ attachment }, { status: 201 });
  } catch (error) {
    // Clean up orphaned object if DB write fails
    await storage.deleteObject(storageKey).catch(() => {});
    console.error("[attachments] DB write failed:", error);
    return NextResponse.json(
      { error: "Failed to save attachment metadata." },
      { status: 500 },
    );
  }
}
