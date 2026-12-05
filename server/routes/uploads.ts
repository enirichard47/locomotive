import type { RequestHandler } from "express";
import { randomUUID } from "crypto";
import { supabaseServer } from "../supabase.js";

const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;

export const handleAdminFileUpload: RequestHandler = async (req, res) => {
  const { name, type, size } = req.body || {};
  if (typeof type !== "string" || !type.startsWith("image/")) {
    return res.status(400).json({ error: "Please upload an image file." });
  }
  if (!Number.isFinite(size) || size <= 0 || size > MAX_UPLOAD_BYTES) {
    return res.status(413).json({ error: "Uploaded file is too large (max 50MB)." });
  }

  const bucket = process.env.SUPABASE_UPLOADS_BUCKET || "uploads";
  const extension = typeof name === "string" && /\.[a-z0-9]{1,10}$/i.test(name)
    ? name.split(".").pop()!.toLowerCase()
    : "img";
  const path = `public/${randomUUID()}.${extension}`;

  const { data, error } = await supabaseServer.storage.from(bucket).createSignedUploadUrl(path);
  if (error || !data) {
    return res.status(500).json({ error: `Failed to prepare upload: ${error?.message || "unknown error"}` });
  }

  const { data: publicData } = supabaseServer.storage.from(bucket).getPublicUrl(path);
  return res.status(201).json({ bucket, path, token: data.token, url: publicData.publicUrl });
};

export default handleAdminFileUpload;
