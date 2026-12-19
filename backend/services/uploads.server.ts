import { mkdirSync, readFileSync, unlinkSync, writeFileSync, existsSync } from "node:fs";
import { extname, join, basename } from "node:path";
import {
  getConfidentialStorageDir,
  getUploadsDir,
  withB2BDb,
} from "@backend/config/database.server";
import { isProductionRuntime } from "@backend/config/env.server";
import {
  assertSupabaseConfiguredForProduction,
  isSupabaseConfigured,
} from "@backend/config/supabase.server";
import { recordAuditLog } from "@backend/middlewares/auth.middleware";
import {
  sbDownloadDocumentPayload,
  sbUploadComplianceDocument,
  sbUploadMediaFile,
} from "@backend/services/supabase-uploads.server";
import type { DocumentCategory, StaffPrincipal } from "@backend/models/types";

const IMAGE_MIMES: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
};

const DOC_MIMES: Record<string, string> = {
  "application/pdf": ".pdf",
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
};

const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_DOC_BYTES = 10 * 1024 * 1024; // 10 MB

function decodeBase64Payload(base64: string): Buffer {
  const cleaned = base64.includes(",") ? base64.split(",").pop()! : base64;
  return Buffer.from(cleaned, "base64");
}

function verifyMagicBytes(buf: Buffer, mimeType: string): boolean {
  if (buf.length < 4) return false;
  if (mimeType === "image/jpeg") return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  if (mimeType === "image/png")
    return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  if (mimeType === "image/webp")
    return (
      buf.length >= 12 &&
      buf.subarray(0, 4).toString("ascii") === "RIFF" &&
      buf.subarray(8, 12).toString("ascii") === "WEBP"
    );
  if (mimeType === "application/pdf") return buf.subarray(0, 4).toString("ascii") === "%PDF";
  return false;
}

export async function uploadMediaFile(
  actor: StaffPrincipal,
  input: {
    originalName: string;
    mimeType: string;
    base64Data: string;
    altText: string;
    folder: string;
  },
) {
  if (isSupabaseConfigured()) return sbUploadMediaFile(actor, input);
  if (!import.meta.env.DEV || isProductionRuntime()) {
    assertSupabaseConfiguredForProduction();
    throw new Error(
      "Local filesystem media uploads are disabled in production. Use Supabase Storage.",
    );
  }
  const allowedExt =
    IMAGE_MIMES[input.mimeType] ?? (input.mimeType === "application/pdf" ? ".pdf" : undefined);
  if (!allowedExt) {
    throw new Error("Unsupported file type. Only JPG, PNG, WebP images and PDF files are allowed.");
  }
  const buffer = decodeBase64Payload(input.base64Data);
  const maxBytes = input.mimeType === "application/pdf" ? MAX_DOC_BYTES : MAX_IMAGE_BYTES;
  if (buffer.length === 0 || buffer.length > maxBytes) {
    throw new Error(
      `File size must be between 1 byte and ${Math.round(maxBytes / (1024 * 1024))} MB.`,
    );
  }
  if (!verifyMagicBytes(buffer, input.mimeType)) {
    throw new Error("File contents do not match the declared file type.");
  }

  const safeFolder = input.folder.replace(/[^a-z0-9_-]/gi, "").toLowerCase() || "general";
  const fileName = `${crypto.randomUUID()}${allowedExt}`;
  const uploadsDir = getUploadsDir();
  mkdirSync(uploadsDir, { recursive: true });
  writeFileSync(join(uploadsDir, fileName), buffer);

  const url = `/uploads/${fileName}`;
  const id = crypto.randomUUID();
  const safeOriginal = basename(input.originalName || fileName).slice(0, 180);

  await withB2BDb(async (db) => {
    await db.run(
      `INSERT INTO media_assets (id, file_name, original_name, url, mime_type, size_bytes, alt_text, folder, uploaded_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        fileName,
        safeOriginal,
        url,
        input.mimeType,
        buffer.length,
        input.altText.trim().slice(0, 200),
        safeFolder,
        actor.isOwnerKey ? null : actor.id,
      ],
    );
    await recordAuditLog(db, actor, "upload_media", "media_asset", id, {
      originalName: safeOriginal,
      mimeType: input.mimeType,
      sizeBytes: buffer.length,
    });
  });

  return { id, url, fileName, originalName: safeOriginal, sizeBytes: buffer.length };
}

export async function uploadComplianceDocument(
  actor: StaffPrincipal,
  input: {
    title: string;
    category: DocumentCategory;
    originalName: string;
    mimeType: string;
    base64Data: string;
    isConfidential: boolean;
    productId?: string | undefined;
    notes: string;
  },
) {
  if (isSupabaseConfigured()) return sbUploadComplianceDocument(actor, input);
  if (!import.meta.env.DEV || isProductionRuntime()) {
    assertSupabaseConfiguredForProduction();
    throw new Error(
      "Local filesystem document storage is disabled in production. Use Supabase Storage.",
    );
  }
  const allowedExt = DOC_MIMES[input.mimeType];
  if (!allowedExt) {
    throw new Error("Unsupported document format. Allowed: PDF, JPG, PNG, WebP.");
  }
  const buffer = decodeBase64Payload(input.base64Data);
  if (buffer.length === 0 || buffer.length > MAX_DOC_BYTES) {
    throw new Error("Document size must be between 1 byte and 10 MB.");
  }
  if (!verifyMagicBytes(buffer, input.mimeType)) {
    throw new Error("Document contents do not match the declared file format.");
  }

  const id = crypto.randomUUID();
  const storedName = `${id}${allowedExt}`;
  let fileUrl: string;

  if (input.isConfidential) {
    const dir = getConfidentialStorageDir();
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    writeFileSync(join(dir, storedName), buffer, { mode: 0o600 });
    fileUrl = `confidential://${storedName}`;
  } else {
    const dir = join(getUploadsDir(), "docs");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, storedName), buffer);
    fileUrl = `/uploads/docs/${storedName}`;
  }

  const safeOriginal = basename(input.originalName || storedName).slice(0, 180);

  await withB2BDb(async (db) => {
    await db.run(
      `INSERT INTO documents (
        id, title, category, file_url, file_name, mime_type, size_bytes,
        is_confidential, product_id, notes, uploaded_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        input.title.trim().slice(0, 180),
        input.category,
        fileUrl,
        safeOriginal,
        input.mimeType,
        buffer.length,
        input.isConfidential ? 1 : 0,
        input.productId || null,
        input.notes.trim().slice(0, 1000),
        actor.isOwnerKey ? null : actor.id,
      ],
    );
    if (input.category === "Datasheet" && input.productId && !input.isConfidential) {
      await db.run(
        "UPDATE products SET datasheet_url = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
        [fileUrl, input.productId],
      );
    }
    await recordAuditLog(db, actor, "upload_document", "document", id, {
      title: input.title.trim(),
      category: input.category,
      isConfidential: input.isConfidential,
    });
  });

  return { id, fileUrl, fileName: safeOriginal };
}

export async function downloadDocumentPayload(actor: StaffPrincipal, documentId: string) {
  if (isSupabaseConfigured()) return sbDownloadDocumentPayload(actor, documentId);
  if (!import.meta.env.DEV || isProductionRuntime()) {
    assertSupabaseConfiguredForProduction();
    throw new Error(
      "Local filesystem document reads are disabled in production. Use Supabase Storage.",
    );
  }
  const doc = await withB2BDb(async (db) => {
    const row = await db.get<{
      id: string;
      title: string;
      file_url: string;
      file_name: string;
      mime_type: string;
      is_confidential: number;
    }>(
      "SELECT id, title, file_url, file_name, mime_type, is_confidential FROM documents WHERE id = ?",
      [documentId],
    );
    if (!row) throw new Error("Document not found.");
    await recordAuditLog(db, actor, "download_document", "document", row.id, {
      title: row.title,
      confidential: Boolean(row.is_confidential),
    });
    return row;
  });

  let diskPath: string;
  if (doc.file_url.startsWith("confidential://")) {
    const fname = basename(doc.file_url.replace("confidential://", ""));
    diskPath = join(getConfidentialStorageDir(), fname);
  } else if (doc.file_url.startsWith("/uploads/")) {
    const rel = doc.file_url.replace(/^\/uploads\//, "");
    diskPath = join(getUploadsDir(), rel);
  } else {
    throw new Error("External document URL cannot be streamed from local storage.");
  }

  if (!existsSync(diskPath)) {
    throw new Error("Document file is missing from storage.");
  }
  const bytes = readFileSync(diskPath);
  return {
    fileName: doc.file_name || `document${extname(diskPath)}`,
    mimeType: doc.mime_type,
    base64: bytes.toString("base64"),
  };
}

export function removeStoredFileIfLocal(fileUrl: string) {
  if (!import.meta.env.DEV || isProductionRuntime()) return;
  try {
    if (fileUrl.startsWith("confidential://")) {
      const target = join(
        getConfidentialStorageDir(),
        basename(fileUrl.replace("confidential://", "")),
      );
      if (existsSync(target)) unlinkSync(target);
    } else if (fileUrl.startsWith("/uploads/")) {
      const target = join(getUploadsDir(), fileUrl.replace(/^\/uploads\//, ""));
      if (existsSync(target)) unlinkSync(target);
    }
  } catch {
    // Non-fatal cleanup error.
  }
}
