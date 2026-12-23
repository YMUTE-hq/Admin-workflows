import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  assertSafeStorageKey,
  generateSafeStorageKey,
  isValidExternalUrl,
  LocalStorageProvider,
  sanitizeDownloadFilename,
  validateAttachmentUpload,
} from "@/lib/storage";

const createdDirs: string[] = [];

afterEach(async () => {
  while (createdDirs.length > 0) {
    const dir = createdDirs.pop()!;
    await fs.rm(dir, { recursive: true, force: true });
  }
});

describe("Attachment Storage Security & Abstraction", () => {
  it("validates allowed MIME types and rejects dangerous or oversized files", () => {
    expect(
      validateAttachmentUpload({
        fileName: "spec.pdf",
        mimeType: "application/pdf",
        sizeBytes: 1024,
      }).valid,
    ).toBe(true);

    expect(
      validateAttachmentUpload({
        fileName: "payload.html",
        mimeType: "text/html",
        sizeBytes: 512,
      }).valid,
    ).toBe(false);

    expect(
      validateAttachmentUpload({
        fileName: "huge.pdf",
        mimeType: "application/pdf",
        sizeBytes: 20 * 1024 * 1024,
        maxBytes: 10 * 1024 * 1024,
      }).valid,
    ).toBe(false);
  });

  it("generates randomized storage keys and blocks path traversal", () => {
    const key1 = generateSafeStorageKey("application/pdf");
    const key2 = generateSafeStorageKey("application/pdf");

    expect(key1).not.toEqual(key2);
    expect(() => assertSafeStorageKey(key1)).not.toThrow();
    expect(() => assertSafeStorageKey("../secret.env")).toThrow();
    expect(() => assertSafeStorageKey("2026-12/../../etc/passwd")).toThrow();
  });

  it("permits only http/https external URLs and sanitizes download filenames", () => {
    expect(isValidExternalUrl("https://www.figma.com/file/abc")).toBe(true);
    expect(isValidExternalUrl("http://localhost:3000/doc")).toBe(true);
    expect(isValidExternalUrl("javascript:alert(1)")).toBe(false);
    expect(isValidExternalUrl("data:text/html,<script>alert(1)</script>")).toBe(false);

    expect(sanitizeDownloadFilename("../../evil;name.pdf")).toBe("evil_name.pdf");
  });

  it("stores, reads, and deletes files cleanly via LocalStorageProvider", async () => {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "ymute-storage-"));
    createdDirs.push(tempDir);

    const storage = new LocalStorageProvider(tempDir);
    const key = generateSafeStorageKey("text/plain");
    const payload = Buffer.from("YMUTE HQ attachment verification", "utf-8");

    await storage.putObject({ storageKey: key, buffer: payload, mimeType: "text/plain" });
    const retrieved = await storage.getObject(key);
    expect(retrieved.toString("utf-8")).toBe("YMUTE HQ attachment verification");

    await storage.deleteObject(key);
    await expect(storage.getObject(key)).rejects.toThrow();
  });
});
