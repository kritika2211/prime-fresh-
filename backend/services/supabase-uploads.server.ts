import { basename, extname } from "node:path";
import { getSupabaseAdmin } from "@backend/config/supabase.server";
import { sbRecordAuditLog } from "@backend/services/supabase-auth.server";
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

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_DOC_BYTES = 10 * 1024 * 1024;

function decodeBase64(base64: string): Buffer {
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

export async function sbUploadMediaFile(
  actor: StaffPrincipal,
  input: {
    originalName: string;
    mimeType: string;
    base64Data: string;
    altText: string;
    folder: string;
  },
) {
  const allowedExt =
    IMAGE_MIMES[input.mimeType] ?? (input.mimeType === "application/pdf" ? ".pdf" : undefined);
  if (!allowedExt) {
    throw new Error("Unsupported file type. Only JPG, PNG, WebP images and PDF files are allowed.");
  }
  const buffer = decodeBase64(input.base64Data);
  const maxBytes = input.mimeType === "application/pdf" ? MAX_DOC_BYTES : MAX_IMAGE_BYTES;
  if (buffer.length === 0 || buffer.length > maxBytes) {
    throw new Error(
      `File size must be between 1 byte and ${Math.round(maxBytes / (1024 * 1024))} MB.`,
    );
  }
  if (!verifyMagicBytes(buffer, input.mimeType)) {
    throw new Error("File contents do not match the declared file type.");
  }

  const sb = getSupabaseAdmin();
  const safeFolder = input.folder.replace(/[^a-z0-9_-]/gi, "").toLowerCase() || "general";
  const fileName = `${crypto.randomUUID()}${allowedExt}`;
  const objectPath = `${safeFolder}/${fileName}`;

  const { error: upErr } = await sb.storage
    .from("public-media")
    .upload(objectPath, buffer, { contentType: input.mimeType, upsert: false });
  if (upErr) throw new Error(`Supabase Storage upload failed: ${upErr.message}`);

  const { data: pub } = sb.storage.from("public-media").getPublicUrl(objectPath);
  const url = pub.publicUrl;
  const safeOriginal = basename(input.originalName || fileName).slice(0, 180);

  const { data: inserted, error: dbErr } = await sb
    .from("media_assets")
    .insert({
      file_name: objectPath,
      original_name: safeOriginal,
      url,
      mime_type: input.mimeType,
      size_bytes: buffer.length,
      alt_text: input.altText.trim().slice(0, 200),
      folder: safeFolder,
      uploaded_by: actor.isOwnerKey ? null : actor.id,
    })
    .select("id")
    .single();
  if (dbErr || !inserted) throw new Error(dbErr?.message || "Failed to save media record.");

  await sbRecordAuditLog(actor, "upload_media", "media_asset", inserted.id, {
    originalName: safeOriginal,
    storagePath: objectPath,
  });

  return {
    id: inserted.id as string,
    url,
    fileName: objectPath,
    originalName: safeOriginal,
    sizeBytes: buffer.length,
  };
}

export async function sbUploadComplianceDocument(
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
  const allowedExt = DOC_MIMES[input.mimeType];
  if (!allowedExt) {
    throw new Error("Unsupported document format. Allowed: PDF, JPG, PNG, WebP.");
  }
  const buffer = decodeBase64(input.base64Data);
  if (buffer.length === 0 || buffer.length > MAX_DOC_BYTES) {
    throw new Error("Document size must be between 1 byte and 10 MB.");
  }
  if (!verifyMagicBytes(buffer, input.mimeType)) {
    throw new Error("Document contents do not match the declared file format.");
  }

  const sb = getSupabaseAdmin();
  const bucket = input.isConfidential ? "confidential-docs" : "public-media";
  const objectPath = `${input.category.toLowerCase()}/${crypto.randomUUID()}${allowedExt}`;

  const { error: upErr } = await sb.storage
    .from(bucket)
    .upload(objectPath, buffer, { contentType: input.mimeType, upsert: false });
  if (upErr) throw new Error(`Supabase Storage upload failed: ${upErr.message}`);

  const fileUrl = input.isConfidential
    ? `supabase://confidential-docs/${objectPath}`
    : sb.storage.from("public-media").getPublicUrl(objectPath).data.publicUrl;

  const safeOriginal = basename(input.originalName || objectPath).slice(0, 180);

  const { data: doc, error: dbErr } = await sb
    .from("documents")
    .insert({
      title: input.title.trim().slice(0, 180),
      category: input.category,
      file_url: fileUrl,
      file_name: safeOriginal,
      mime_type: input.mimeType,
      size_bytes: buffer.length,
      is_confidential: input.isConfidential,
      product_id: input.productId || null,
      notes: input.notes.trim().slice(0, 1000),
      uploaded_by: actor.isOwnerKey ? null : actor.id,
    })
    .select("id")
    .single();
  if (dbErr || !doc) throw new Error(dbErr?.message || "Failed to save document metadata.");

  if (input.category === "Datasheet" && input.productId && !input.isConfidential) {
    await sb
      .from("products")
      .update({ datasheet_url: fileUrl, updated_at: new Date().toISOString() })
      .eq("id", input.productId);
  }

  await sbRecordAuditLog(actor, "upload_document", "document", doc.id, {
    title: input.title.trim(),
    category: input.category,
    isConfidential: input.isConfidential,
  });

  return { id: doc.id as string, fileUrl, fileName: safeOriginal };
}

export async function sbDownloadDocumentPayload(actor: StaffPrincipal, documentId: string) {
  const sb = getSupabaseAdmin();
  const { data: doc, error } = await sb
    .from("documents")
    .select("id, title, file_url, file_name, mime_type, is_confidential")
    .eq("id", documentId)
    .single();
  if (error || !doc) throw new Error("Document not found.");

  await sbRecordAuditLog(actor, "download_document", "document", doc.id, {
    title: doc.title,
    confidential: Boolean(doc.is_confidential),
  });

  let bucket = "public-media";
  let objectPath = "";
  if (doc.file_url.startsWith("supabase://confidential-docs/")) {
    bucket = "confidential-docs";
    objectPath = doc.file_url.replace("supabase://confidential-docs/", "");
  } else {
    const marker = "/storage/v1/object/public/public-media/";
    const idx = doc.file_url.indexOf(marker);
    if (idx === -1) throw new Error("External document URL cannot be streamed directly.");
    objectPath = decodeURIComponent(doc.file_url.slice(idx + marker.length));
  }

  const { data: blob, error: dlErr } = await sb.storage.from(bucket).download(objectPath);
  if (dlErr || !blob) throw new Error(dlErr?.message || "Document missing from Supabase Storage.");
  const arr = Buffer.from(await blob.arrayBuffer());
  return {
    fileName: doc.file_name || `document${extname(objectPath)}`,
    mimeType: doc.mime_type,
    base64: arr.toString("base64"),
  };
}

export async function sbRemoveStorageObject(fileUrl: string, fileName?: string) {
  try {
    const sb = getSupabaseAdmin();
    if (fileUrl.startsWith("supabase://confidential-docs/")) {
      const p = fileUrl.replace("supabase://confidential-docs/", "");
      await sb.storage.from("confidential-docs").remove([p]);
    } else if (fileUrl.includes("/storage/v1/object/public/public-media/")) {
      const marker = "/storage/v1/object/public/public-media/";
      const p = decodeURIComponent(fileUrl.slice(fileUrl.indexOf(marker) + marker.length));
      await sb.storage.from("public-media").remove([p]);
    } else if (fileName && fileName.includes("/")) {
      await sb.storage.from("public-media").remove([fileName]);
    }
  } catch {
    // Non-fatal storage cleanup error.
  }
}
