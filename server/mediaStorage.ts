import fs from "fs";
import path from "path";
import crypto from "crypto";
import type { UploadedApkFile, UploadedAsset } from "../src/types";

const IS_SERVERLESS = Boolean(
  process.env.VERCEL ||
    process.env.VERCEL_ENV ||
    process.env.NETLIFY ||
    process.env.LAMBDA_TASK_ROOT ||
    process.env.AWS_LAMBDA_FUNCTION_NAME ||
    process.env.FUNCTIONS_SIGNATURE
);
const BUNDLED_UPLOADS_DIR = path.resolve(process.cwd(), "server-data", "uploads");
const UPLOADS_DIR = IS_SERVERLESS
  ? path.resolve("/tmp", "vilo-data", "uploads")
  : BUNDLED_UPLOADS_DIR;
const MAX_UPLOAD_BYTES = 2 * 1024 * 1024; // 2 MB
const MAX_APK_UPLOAD_BYTES = 150 * 1024 * 1024; // 150 MB
export const APK_CHUNK_SIZE = 512 * 1024; // 512 KB chunks (safe under 1 MB proxy limits)

const ALLOWED_MIME_TO_EXT: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/webp": "webp",
  "image/svg+xml": "svg",
  "image/x-icon": "ico",
  "image/vnd.microsoft.icon": "ico",
};

const EXT_TO_MIME: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  svg: "image/svg+xml",
  ico: "image/x-icon",
};

function ensureUploadsDir() {
  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }
}

function verifyMagicBytes(buf: Buffer, mime: string): boolean {
  if (buf.length < 4) return false;
  if (mime === "image/png") {
    return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  }
  if (mime === "image/jpeg" || mime === "image/jpg") {
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (mime === "image/webp") {
    return (
      buf.length >= 12 &&
      buf.subarray(0, 4).toString("ascii") === "RIFF" &&
      buf.subarray(8, 12).toString("ascii") === "WEBP"
    );
  }
  if (mime === "image/x-icon" || mime === "image/vnd.microsoft.icon") {
    return (buf[0] === 0x00 && buf[1] === 0x00 && (buf[2] === 0x01 || buf[2] === 0x02) && buf[3] === 0x00) ||
      (buf[0] === 0x89 && buf[1] === 0x50); // Some favicons are PNG-backed .ico
  }
  if (mime === "image/svg+xml") {
    const text = buf.toString("utf8").trim().toLowerCase();
    return text.includes("<svg");
  }
  return false;
}

export function sanitizeSvg(rawSvg: string): string | null {
  let clean = rawSvg.trim();
  if (!/<svg[\s>]/i.test(clean)) return null;

  // Strip dangerous script/foreignObject/event constructs
  clean = clean
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, "")
    .replace(/<script[\s\S]*?\/>/gi, "")
    .replace(/<foreignObject[\s\S]*?>[\s\S]*?<\/foreignObject>/gi, "")
    .replace(/<iframe[\s\S]*?>[\s\S]*?<\/iframe>/gi, "")
    .replace(/<object[\s\S]*?>[\s\S]*?<\/object>/gi, "")
    .replace(/<embed[\s\S]*?>/gi, "")
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/javascript\s*:/gi, "")
    .replace(/vbscript\s*:/gi, "")
    .replace(/data\s*:\s*text\/html/gi, "");

  return clean;
}

function isSafeExternalHttpsScriptSrc(rawSrc: string): string | null {
  const trimmed = String(rawSrc || "").trim();
  const normalized = trimmed.startsWith("//") ? `https:${trimmed}` : trimmed;
  try {
    const parsed = new URL(normalized);
    if (parsed.protocol !== "https:") return null;
    const host = parsed.hostname.toLowerCase();
    if (
      !host ||
      host === "localhost" ||
      host === "::1" ||
      host.endsWith(".local") ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function sanitizeAdHtml(rawHtml: string): string {
  const allowedScriptTokens: string[] = [];
  const withTokenizedScripts = String(rawHtml || "").replace(
    /<script\b([^>]*)>([\s\S]*?)<\/script>/gi,
    (_full, attrs: string, inner: string) => {
      // Only preserve external HTTPS <script src="..."> tags with empty inline body
      if (String(inner || "").trim().length > 0) return "";
      const srcMatch = String(attrs || "").match(/\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i);
      const candidate = srcMatch ? srcMatch[1] || srcMatch[2] || srcMatch[3] || "" : "";
      const safeSrc = isSafeExternalHttpsScriptSrc(candidate);
      if (!safeSrc) return "";
      const escapedSrc = safeSrc.replace(/"/g, "&quot;");
      const token = `__VILO_SAFE_AD_SCRIPT_${allowedScriptTokens.length}__`;
      allowedScriptTokens.push(`<script src="${escapedSrc}" async></script>`);
      return token;
    }
  );

  let cleaned = withTokenizedScripts
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, "")
    .replace(/<script[\s\S]*?>/gi, "")
    .replace(/<\/script>/gi, "")
    .replace(/<object[\s\S]*?>[\s\S]*?<\/object>/gi, "")
    .replace(/<embed[\s\S]*?>/gi, "")
    .replace(/<applet[\s\S]*?>[\s\S]*?<\/applet>/gi, "")
    .replace(/<base[\s\S]*?>/gi, "")
    .replace(/<meta[\s\S]*?>/gi, "")
    .replace(/<link[\s\S]*?>/gi, "")
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/javascript\s*:/gi, "")
    .replace(/vbscript\s*:/gi, "")
    .replace(/data\s*:\s*text\/html/gi, "");

  for (let i = 0; i < allowedScriptTokens.length; i++) {
    cleaned = cleaned.replace(`__VILO_SAFE_AD_SCRIPT_${i}__`, allowedScriptTokens[i]);
  }

  return cleaned.trim().slice(0, 8000);
}

export function isSafeHttpUrl(rawUrl: string): boolean {
  if (!rawUrl || typeof rawUrl !== "string") return false;
  const trimmed = rawUrl.trim();
  if (trimmed.startsWith("/")) return !trimmed.startsWith("//");
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function isSafeImageUrl(rawUrl: string): boolean {
  if (!rawUrl || typeof rawUrl !== "string") return false;
  const trimmed = rawUrl.trim();
  if (isSafeHttpUrl(trimmed)) return true;
  // Allow only verified raster image data URIs (never svg+xml or text/html)
  if (trimmed.length <= 360_000) {
    return /^data:image\/(png|jpeg|jpg|webp|x-icon|vnd\.microsoft\.icon);base64,[A-Za-z0-9+/=]+$/.test(
      trimmed
    );
  }
  return false;
}

export function isValidHexColor(val: string): boolean {
  return typeof val === "string" && /^#[0-9a-fA-F]{6}$/.test(val.trim());
}

export function saveUploadedImage(params: {
  filename: string;
  mimeType: string;
  dataBase64: string;
  category: UploadedAsset["category"];
}): UploadedAsset {
  ensureUploadsDir();

  const normalizedMime = params.mimeType.trim().toLowerCase();
  const ext = ALLOWED_MIME_TO_EXT[normalizedMime];
  if (!ext) {
    throw new Error("Unsupported image format. Allowed formats: PNG, JPG, WebP, SVG, or ICO.");
  }

  // Strip optional data URI prefix if sent
  let b64 = params.dataBase64.trim();
  const commaIdx = b64.indexOf(",");
  if (b64.startsWith("data:") && commaIdx !== -1) {
    b64 = b64.slice(commaIdx + 1);
  }

  let buffer = Buffer.from(b64, "base64");
  if (buffer.length === 0) {
    throw new Error("Uploaded file is empty.");
  }
  if (buffer.length > MAX_UPLOAD_BYTES) {
    throw new Error("File size exceeds the 2 MB maximum limit.");
  }

  if (!verifyMagicBytes(buffer, normalizedMime)) {
    throw new Error("File contents do not match the declared image format.");
  }

  if (normalizedMime === "image/svg+xml") {
    const sanitized = sanitizeSvg(buffer.toString("utf8"));
    if (!sanitized) {
      throw new Error("Invalid SVG file content.");
    }
    buffer = Buffer.from(sanitized, "utf8");
  }

  const safeSlug = path
    .basename(params.filename || "asset", path.extname(params.filename || ""))
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "")
    .slice(0, 24) || "asset";

  const finalFilename = `${params.category}_${safeSlug}_${Date.now()}_${crypto.randomBytes(3).toString("hex")}.${ext}`;
  const targetPath = path.resolve(UPLOADS_DIR, finalFilename);

  if (!targetPath.startsWith(UPLOADS_DIR + path.sep)) {
    throw new Error("Invalid upload target path.");
  }

  fs.writeFileSync(targetPath, buffer);
  const canonicalMime = normalizedMime === "image/jpg" ? "image/jpeg" : normalizedMime;
  const persistentUrl =
    canonicalMime !== "image/svg+xml" && buffer.length <= 160 * 1024
      ? `data:${canonicalMime};base64,${buffer.toString("base64")}`
      : `/api/assets/${encodeURIComponent(finalFilename)}`;

  return {
    id: `asset_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`,
    filename: finalFilename,
    url: persistentUrl,
    mimeType: canonicalMime,
    size: buffer.length,
    category: params.category,
    createdAt: Date.now(),
  };
}

export function readUploadedFile(rawFilename: string): {
  buffer: Buffer;
  mimeType: string;
  isSvg: boolean;
} | null {
  ensureUploadsDir();
  const safeBase = path.basename(rawFilename);
  if (!safeBase || !/^[a-zA-Z0-9._-]+$/.test(safeBase)) {
    return null;
  }

  const resolved = path.resolve(UPLOADS_DIR, safeBase);
  const bundledResolved = path.resolve(BUNDLED_UPLOADS_DIR, safeBase);
  const targetFile =
    resolved.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(resolved)
      ? resolved
      : bundledResolved.startsWith(BUNDLED_UPLOADS_DIR + path.sep) && fs.existsSync(bundledResolved)
      ? bundledResolved
      : null;

  if (!targetFile) {
    return null;
  }

  const ext = path.extname(safeBase).slice(1).toLowerCase();
  const mimeType = EXT_TO_MIME[ext] || "application/octet-stream";
  const buffer = fs.readFileSync(targetFile);
  return {
    buffer,
    mimeType,
    isSvg: ext === "svg",
  };
}

export function removeUploadedFile(rawFilename: string) {
  ensureUploadsDir();
  const safeBase = path.basename(rawFilename);
  if (!safeBase || !/^[a-zA-Z0-9._-]+$/.test(safeBase)) return;
  const resolved = path.resolve(UPLOADS_DIR, safeBase);
  if (resolved.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(resolved)) {
    try {
      fs.unlinkSync(resolved);
    } catch {
      // Ignore cleanup errors
    }
  }
}

// -----------------------------------------------------------------------------
// ANDROID APK CHUNKED UPLOAD & STREAMING HELPERS
// -----------------------------------------------------------------------------

interface ApkUploadSession {
  uploadId: string;
  stagingPath: string;
  metaPath: string;
  originalName: string;
  expectedSize: number;
  receivedBytes: number;
  nextIndex: number;
  createdAt: number;
}

const apkUploadSessions = new Map<string, ApkUploadSession>();

function getApkMetaPath(uploadId: string): string | null {
  const safeId = path.basename(String(uploadId || "").trim());
  if (!safeId || !/^[a-zA-Z0-9_-]+$/.test(safeId)) return null;
  const metaPath = path.resolve(UPLOADS_DIR, `.tmp_apk_${safeId}.json`);
  if (!metaPath.startsWith(UPLOADS_DIR + path.sep)) return null;
  return metaPath;
}

function saveApkSessionMeta(session: ApkUploadSession) {
  const payload = {
    uploadId: session.uploadId,
    stagingPath: session.stagingPath,
    metaPath: session.metaPath,
    originalName: session.originalName,
    expectedSize: session.expectedSize,
    receivedBytes: session.receivedBytes,
    nextIndex: session.nextIndex,
    createdAt: session.createdAt,
  };
  fs.writeFileSync(session.metaPath, JSON.stringify(payload), "utf8");
}

function getApkSession(uploadId: string): ApkUploadSession | null {
  const existing = apkUploadSessions.get(uploadId);
  if (existing) return existing;

  const metaPath = getApkMetaPath(uploadId);
  if (!metaPath || !fs.existsSync(metaPath)) return null;

  try {
    const parsed = JSON.parse(fs.readFileSync(metaPath, "utf8")) as ApkUploadSession;
    if (!parsed || !parsed.stagingPath || !fs.existsSync(parsed.stagingPath)) {
      return null;
    }
    apkUploadSessions.set(uploadId, parsed);
    return parsed;
  } catch {
    return null;
  }
}

function cleanupStaleApkUploads() {
  const cutoff = Date.now() - 60 * 60 * 1000;
  for (const [id, session] of apkUploadSessions.entries()) {
    if (session.createdAt < cutoff) {
      apkUploadSessions.delete(id);
      try {
        if (fs.existsSync(session.stagingPath)) fs.unlinkSync(session.stagingPath);
        if (fs.existsSync(session.metaPath)) fs.unlinkSync(session.metaPath);
      } catch {
        // Ignore cleanup errors
      }
    }
  }
  try {
    ensureUploadsDir();
    for (const entry of fs.readdirSync(UPLOADS_DIR)) {
      if (entry.startsWith(".tmp_apk_")) {
        const full = path.join(UPLOADS_DIR, entry);
        const stat = fs.statSync(full);
        if (stat.mtimeMs < cutoff) {
          fs.unlinkSync(full);
        }
      }
    }
  } catch {
    // Ignore stale scan failures
  }
}

export function initApkUploadSession(params: {
  filename: string;
  size: number;
}): { uploadId: string; chunkSize: number } {
  ensureUploadsDir();
  cleanupStaleApkUploads();

  const rawName = path.basename(String(params.filename || "").trim());
  if (!rawName.toLowerCase().endsWith(".apk")) {
    throw new Error("Only .apk files are supported.");
  }
  const size = Number(params.size);
  if (!Number.isFinite(size) || size <= 0) {
    throw new Error("APK file appears to be empty.");
  }
  if (size > MAX_APK_UPLOAD_BYTES) {
    throw new Error("APK file exceeds the 150 MB maximum upload limit.");
  }

  const safeOriginal =
    rawName.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80) || "vilo-app.apk";
  const uploadId = `apkup_${Date.now()}_${crypto.randomBytes(6).toString("hex")}`;
  const stagingPath = path.resolve(UPLOADS_DIR, `.tmp_apk_${uploadId}`);
  const metaPath = path.resolve(UPLOADS_DIR, `.tmp_apk_${uploadId}.json`);
  if (!stagingPath.startsWith(UPLOADS_DIR + path.sep) || !metaPath.startsWith(UPLOADS_DIR + path.sep)) {
    throw new Error("Invalid APK upload path.");
  }

  fs.writeFileSync(stagingPath, Buffer.alloc(0));

  const session: ApkUploadSession = {
    uploadId,
    stagingPath,
    metaPath,
    originalName: safeOriginal,
    expectedSize: Math.round(size),
    receivedBytes: 0,
    nextIndex: 0,
    createdAt: Date.now(),
  };

  apkUploadSessions.set(uploadId, session);
  saveApkSessionMeta(session);

  return { uploadId, chunkSize: APK_CHUNK_SIZE };
}

export function abortApkUpload(uploadId: string) {
  const session = getApkSession(uploadId);
  apkUploadSessions.delete(uploadId);
  const metaPath = session?.metaPath || getApkMetaPath(uploadId);
  const stagingPath =
    session?.stagingPath ||
    (metaPath ? metaPath.replace(/\.json$/, "") : null);

  try {
    if (stagingPath && fs.existsSync(stagingPath)) {
      fs.unlinkSync(stagingPath);
    }
    if (metaPath && fs.existsSync(metaPath)) {
      fs.unlinkSync(metaPath);
    }
  } catch {
    // Ignore cleanup errors
  }
}

export function appendApkUploadChunk(params: {
  uploadId: string;
  index: number;
  chunkBuffer: Buffer;
}): { receivedBytes: number; expectedSize: number } {
  const session = getApkSession(params.uploadId);
  if (!session) {
    throw new Error("Upload session expired or not found. Please select the APK file again.");
  }
  if (!Number.isInteger(params.index) || params.index !== session.nextIndex) {
    abortApkUpload(params.uploadId);
    throw new Error("Upload chunk order mismatch. Please retry the APK upload.");
  }
  const buf = params.chunkBuffer;
  if (!Buffer.isBuffer(buf) || buf.length === 0) {
    abortApkUpload(params.uploadId);
    throw new Error("Received an empty upload chunk.");
  }
  if (session.receivedBytes + buf.length > session.expectedSize) {
    abortApkUpload(params.uploadId);
    throw new Error("Uploaded bytes exceed the declared APK file size.");
  }

  // APK files are ZIP packages and must begin with PK\x03\x04 signature
  if (session.nextIndex === 0) {
    if (
      buf.length < 4 ||
      buf[0] !== 0x50 ||
      buf[1] !== 0x4b ||
      buf[2] !== 0x03 ||
      buf[3] !== 0x04
    ) {
      abortApkUpload(params.uploadId);
      throw new Error("Invalid APK file signature. Please upload a valid Android .apk package.");
    }
  }

  fs.appendFileSync(session.stagingPath, buf);
  session.receivedBytes += buf.length;
  session.nextIndex += 1;
  saveApkSessionMeta(session);

  return {
    receivedBytes: session.receivedBytes,
    expectedSize: session.expectedSize,
  };
}

export function finalizeApkUpload(uploadId: string): UploadedApkFile {
  const session = getApkSession(uploadId);
  if (!session) {
    throw new Error("Upload session not found or already completed.");
  }
  if (session.receivedBytes !== session.expectedSize) {
    abortApkUpload(uploadId);
    throw new Error("APK upload is incomplete. Please try uploading again.");
  }

  const baseSlug =
    path
      .basename(session.originalName, ".apk")
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, "")
      .slice(0, 24) || "vilo";

  const finalFilename = `apk_${baseSlug}_${Date.now()}_${crypto.randomBytes(3).toString("hex")}.apk`;
  const targetPath = path.resolve(UPLOADS_DIR, finalFilename);
  if (!targetPath.startsWith(UPLOADS_DIR + path.sep)) {
    abortApkUpload(uploadId);
    throw new Error("Invalid APK target path.");
  }

  const fileHash = crypto.createHash("sha256");
  const fd = fs.openSync(session.stagingPath, "r");
  try {
    const chunk = Buffer.allocUnsafe(64 * 1024);
    let bytesRead = 0;
    while ((bytesRead = fs.readSync(fd, chunk, 0, chunk.length, null)) > 0) {
      fileHash.update(bytesRead === chunk.length ? chunk : chunk.subarray(0, bytesRead));
    }
  } finally {
    fs.closeSync(fd);
  }

  fs.renameSync(session.stagingPath, targetPath);
  apkUploadSessions.delete(uploadId);
  try {
    if (fs.existsSync(session.metaPath)) {
      fs.unlinkSync(session.metaPath);
    }
  } catch {
    // Ignore meta cleanup failure
  }

  return {
    filename: finalFilename,
    originalName: session.originalName,
    url: `/api/apk/file/${encodeURIComponent(finalFilename)}`,
    size: session.receivedBytes,
    sha256: fileHash.digest("hex"),
    uploadedAt: Date.now(),
  };
}

export function resolveApkFilePath(
  rawFilename: string
): { filePath: string; size: number } | null {
  ensureUploadsDir();
  const safeBase = path.basename(rawFilename);
  if (!safeBase || !/^[a-zA-Z0-9._-]+\.apk$/i.test(safeBase)) {
    return null;
  }

  const resolved = path.resolve(UPLOADS_DIR, safeBase);
  const bundledResolved = path.resolve(BUNDLED_UPLOADS_DIR, safeBase);
  const targetFile =
    resolved.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(resolved)
      ? resolved
      : bundledResolved.startsWith(BUNDLED_UPLOADS_DIR + path.sep) && fs.existsSync(bundledResolved)
      ? bundledResolved
      : null;

  if (!targetFile) {
    return null;
  }

  const stat = fs.statSync(targetFile);
  if (!stat.isFile()) return null;

  return { filePath: targetFile, size: stat.size };
}
