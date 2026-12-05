import express, { Request, Response } from "express";
import fs from "fs";
import path from "path";
import dotenv from "dotenv";
import https from "https";
import http from "http";
import { store } from "./server/store";
import {
  AuthenticatedRequest,
  clearAdminSessionCookie,
  createAdminSessionToken,
  createRateLimiter,
  extractAdminTokenFromRequest,
  getClientIp,
  hashPassword,
  hashVisitorKey,
  maskIp,
  needsAdminBootstrap,
  requireAdmin,
  revokeAdminSessionToken,
  setAdminSessionCookie,
  verifyAdminCredentials,
  verifyFirebaseAdminIdToken,
  verifyPassword,
} from "./server/auth";
import {
  extractVideoMetadata,
  isSafeRemoteMediaUrl,
  validateAndDetectUrl,
} from "./server/extractor";
import {
  abortApkUpload,
  appendApkUploadChunk,
  finalizeApkUpload,
  initApkUploadSession,
  isSafeHttpUrl,
  isSafeImageUrl,
  isValidHexColor,
  readUploadedFile,
  removeUploadedFile,
  resolveApkFilePath,
  sanitizeAdHtml,
  saveUploadedImage,
} from "./server/mediaStorage";
import type {
  AdPlacementId,
  AdPlacementSettings,
  AdSizePreset,
  AdType,
  Advertisement,
  AnalyticsReport,
  ApkDownloadSource,
  BrandingConfig,
  ContentSettings,
  HomepageBuilderConfig,
  HomepageSectionId,
  PlatformConfig,
  PlatformId,
  SectionBackgroundStyle,
  SeoConfig,
  ThemeConfig,
  UploadedAsset,
  WebsiteSettings,
} from "./src/types";

dotenv.config();

const app = express();
const PORT = 3000;

app.set("trust proxy", 1);

// Normalize Netlify Functions basePath prefix if forwarded directly
app.use((req, _res, next) => {
  if (req.url.startsWith("/.netlify/functions/api")) {
    req.url = req.url.slice("/.netlify/functions/api".length) || "/";
  }
  next();
});

// Allow up to 4mb for authenticated admin image uploads & cloud state sync; 2mb for cloud-restore; 1mb elsewhere
app.use("/api/admin/upload", express.json({ limit: "4mb" }));
app.use("/api/admin/cloud-state", express.json({ limit: "4mb" }));
app.use("/api/public/cloud-restore", express.json({ limit: "2mb" }));
app.use(express.json({ limit: "1mb" }));

// Basic security headers on API responses
app.use("/api", (_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  next();
});

// Rate limiters
const extractRateLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  getMaxRequests: () => store.getSettings().rateLimitPerMinute || 30,
  message: "Too many extraction requests. Please wait a minute and try again.",
});

const authRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  getMaxRequests: () => 10,
  message: "Too many failed authentication attempts. Please wait 15 minutes before trying again.",
  skipSuccessfulRequests: true,
});

const contactRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  getMaxRequests: () => 6,
  message: "Too many messages submitted. Please try again later.",
});

const adEventRateLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  getMaxRequests: () => 120,
  message: "Too many ad telemetry events.",
});

const AD_TYPES = new Set<AdType>([
  "image_banner",
  "html",
  "custom_code",
  "adsense",
  "responsive_display",
  "text",
  "social_bar",
]);

const AD_PLACEMENTS = new Set<AdPlacementId>([
  "header",
  "below_nav",
  "hero_bottom",
  "between_sections",
  "above_downloader",
  "below_downloader",
  "sidebar",
  "above_footer",
  "footer",
  "social_bar",
]);

const AD_SIZE_PRESETS = new Set<AdSizePreset>([
  "auto",
  "compact",
  "medium",
  "large",
  "mobile_320x50",
  "banner_728x90",
  "rectangle_300x250",
  "skyscraper_160x600",
  "custom",
]);

function isAdActiveNow(ad: Advertisement, todayStr: string): boolean {
  if (!ad || !ad.enabled) return false;
  if (ad.startDate && typeof ad.startDate === "string" && ad.startDate.length >= 10 && ad.startDate > todayStr) return false;
  if (ad.endDate && typeof ad.endDate === "string" && ad.endDate.length >= 10 && ad.endDate < todayStr) return false;
  return true;
}

function isAdExpired(ad: Advertisement, todayStr: string): boolean {
  return Boolean(ad && ad.endDate && typeof ad.endDate === "string" && ad.endDate.length >= 10 && ad.endDate < todayStr);
}

// -----------------------------------------------------------------------------
// PUBLIC ROUTES
// -----------------------------------------------------------------------------

function buildPublicConfigPayload() {
  const todayStr = new Date().toISOString().slice(0, 10);
  const placements = store.getAdPlacements() || {};
  const adsList = store.getAds();
  const activeAds = Array.isArray(adsList)
    ? adsList
        .filter((ad) => ad && isAdActiveNow(ad, todayStr) && placements[ad.placement] !== false)
        .sort((a, b) => (b.priority || 0) - (a.priority || 0))
    : [];

  return {
    settings: store.getSettings(),
    branding: store.getBranding(),
    ads: activeAds,
    adPlacements: placements,
    homepage: store.getHomepage(),
    theme: store.getTheme(),
    seo: store.getSeo(),
    platforms: store.getPlatforms(),
    content: store.getContent(),
    updatedAt: store.getSnapshot().configUpdatedAt || 0,
  };
}

app.use("/api/admin", (_req, res, next) => {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Expires", "0");
  next();
});

app.get("/api/public/config", (_req: Request, res: Response) => {
  try {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");
    res.json(buildPublicConfigPayload());
  } catch (err: any) {
    console.error("[API] Error in /api/public/config:", err);
    res.status(500).json({ error: "Failed to load configuration", details: err?.message || String(err) });
  }
});

app.post("/api/public/cloud-restore", async (req: Request, res: Response) => {
  try {
    const publicConfig = req.body?.publicConfig;
    if (!publicConfig || typeof publicConfig !== "object" || Array.isArray(publicConfig)) {
      res.status(400).json({ error: "Invalid publicConfig payload." });
      return;
    }

    const result = await store.mergeCloudState({
      publicConfig,
      forceRestore: false,
    });

    res.json({
      ok: true,
      restored: result.restoredConfig,
      config: buildPublicConfigPayload(),
    });
  } catch (err: any) {
    console.error("[API] Error in /api/public/cloud-restore:", err);
    res.status(500).json({ error: "Failed to restore cloud configuration", details: err?.message || String(err) });
  }
});

app.get("/api/assets/:filename", (req: Request, res: Response) => {
  const file = readUploadedFile(req.params.filename || "");
  if (!file) {
    res.status(404).send("Asset not found.");
    return;
  }
  res.setHeader("Content-Type", file.mimeType);
  res.setHeader("Cache-Control", "public, max-age=604800");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (file.isSvg) {
    res.setHeader("Content-Security-Policy", "sandbox");
  }
  res.send(file.buffer);
});

app.post("/api/ads/:id/impression", adEventRateLimiter, async (req: Request, res: Response) => {
  const ok = await store.recordAdEvent(req.params.id, "impression");
  res.status(ok ? 200 : 404).json({ ok });
});

app.post("/api/ads/:id/click", adEventRateLimiter, async (req: Request, res: Response) => {
  const ok = await store.recordAdEvent(req.params.id, "click");
  res.status(ok ? 200 : 404).json({ ok });
});

// Neutral telemetry aliases to avoid Chrome filter lists blocking /api/ads/ endpoints
app.post("/api/promo/:id/view", adEventRateLimiter, async (req: Request, res: Response) => {
  const ok = await store.recordAdEvent(req.params.id, "impression");
  res.status(ok ? 200 : 404).json({ ok });
});

app.post("/api/promo/:id/tap", adEventRateLimiter, async (req: Request, res: Response) => {
  const ok = await store.recordAdEvent(req.params.id, "click");
  res.status(ok ? 200 : 404).json({ ok });
});

app.get("/robots.txt", (req: Request, res: Response) => {
  const seo = store.getSeo();
  const settings = store.getSettings();
  const baseUrl =
    settings.siteUrl && isSafeHttpUrl(settings.siteUrl)
      ? settings.siteUrl.replace(/\/+$/, "")
      : `${req.protocol}://${req.get("host")}`;

  const lines = [
    "User-agent: *",
    seo.robotsIndex ? "Allow: /" : "Disallow: /",
    "Disallow: /admin",
    "Disallow: /api/",
  ];
  if (seo.sitemapEnabled) {
    lines.push(`Sitemap: ${baseUrl}/sitemap.xml`);
  }
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.send(lines.join("\n"));
});

app.get("/sitemap.xml", (req: Request, res: Response) => {
  const seo = store.getSeo();
  if (!seo.sitemapEnabled) {
    res.status(404).send("Sitemap disabled.");
    return;
  }
  const settings = store.getSettings();
  const baseUrl =
    settings.siteUrl && isSafeHttpUrl(settings.siteUrl)
      ? settings.siteUrl.replace(/\/+$/, "")
      : `${req.protocol}://${req.get("host")}`;
  const lastmod = new Date().toISOString().slice(0, 10);
  const freq = seo.sitemapChangeFreq || "weekly";

  const safeLoc = `${baseUrl}/`
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>${safeLoc}</loc>
    <lastmod>${lastmod}</lastmod>
    <changefreq>${freq}</changefreq>
    <priority>1.0</priority>
  </url>
</urlset>`;
  res.setHeader("Content-Type", "application/xml; charset=utf-8");
  res.send(xml);
});

app.get("/google17e0fe472661881a.html", (_req: Request, res: Response) => {
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
  res.send("google-site-verification: google17e0fe472661881a.html\n");
});

app.post("/api/visit", express.text({ type: ["text/plain", "application/json"], limit: "8kb" }), async (req: Request, res: Response) => {
  let bodyData: any = req.body;
  if (typeof bodyData === "string") {
    try {
      bodyData = JSON.parse(bodyData);
    } catch {
      bodyData = {};
    }
  }
  const rawVisitorId =
    typeof bodyData?.visitorId === "string" ? bodyData.visitorId.trim().slice(0, 128) : "";
  const rawType = typeof bodyData?.type === "string" ? bodyData.type.trim() : "pageview";
  const eventType: "pageview" | "heartbeat" | "leave" =
    rawType === "heartbeat" || rawType === "leave" ? rawType : "pageview";

  const ip = getClientIp(req);
  const ua = String(req.headers["user-agent"] || "unknown");
  const visitorHash = rawVisitorId && /^[a-zA-Z0-9_\-.]{8,128}$/.test(rawVisitorId)
    ? hashVisitorKey(rawVisitorId, "vilo-client")
    : hashVisitorKey(ip, ua);

  await store.recordVisit(visitorHash, eventType);
  res.json({ ok: true });
});

const VALID_PLATFORMS = new Set<PlatformId>([
  "facebook",
  "instagram",
  "tiktok",
  "youtube",
  "twitter",
  "vimeo",
]);

const VALID_CONTACT_TYPES = new Set(["general", "copyright", "bug", "feedback"]);

function sanitizeCloudUsers(users: any[]) {
  return users
    .slice(0, 1000)
    .filter((u: any) => u && typeof u.uid === "string" && typeof u.email === "string")
    .map((u: any) => ({
      uid: String(u.uid).trim().slice(0, 128),
      email: String(u.email).trim().toLowerCase().slice(0, 160),
      displayName: String(u.displayName || "VILO User").trim().slice(0, 120),
      createdAt: Number(u.createdAt) || Date.now(),
      lastLoginAt: Number(u.lastLoginAt || u.lastLogin) || Date.now(),
      status: (u.blocked === true || u.status === "suspended" ? "suspended" : "active") as
        | "active"
        | "suspended",
    }));
}

function sanitizeCloudDownloads(downloads: any[]) {
  return downloads
    .slice(0, 2000)
    .filter((d: any) => d && typeof d.id === "string" && typeof d.platform === "string")
    .map((d: any) => {
      const rawPlat = String(d.platform).trim().toLowerCase() as PlatformId;
      const platform: PlatformId = VALID_PLATFORMS.has(rawPlat) ? rawPlat : "youtube";
      return {
        id: String(d.id).trim().slice(0, 128),
        platform,
        platformName: String(d.platformName || d.platform).trim().slice(0, 64),
        urlDomain: String(d.urlDomain || "").trim().slice(0, 128),
        title: String(d.title || d.label || "Video Download").trim().slice(0, 140),
        status: (d.status === "failed" ? "failed" : "success") as "success" | "failed",
        format: typeof d.format === "string" ? d.format.slice(0, 16) : "MP4",
        quality: typeof d.quality === "string" ? d.quality.slice(0, 32) : "Standard",
        userId: typeof d.userId === "string" ? d.userId.trim().slice(0, 128) : undefined,
        maskedIp: String(d.maskedIp || "cloud-sync").slice(0, 48),
        timestamp: Number(d.timestamp) || Date.now(),
      };
    });
}

function sanitizeCloudContacts(contacts: any[]) {
  return contacts
    .slice(0, 500)
    .filter((c: any) => c && typeof c.id === "string" && typeof c.email === "string")
    .map((c: any) => ({
      id: String(c.id).trim().slice(0, 128),
      name: String(c.name || c.username || "Visitor").trim().slice(0, 120),
      email: String(c.email).trim().slice(0, 160),
      subject: String(c.subject || "Support Inquiry").trim().slice(0, 160),
      message: String(c.message || "").trim().slice(0, 2500),
      type: (VALID_CONTACT_TYPES.has(c.type) ? c.type : "general") as
        | "general"
        | "copyright"
        | "bug"
        | "feedback",
      status: (c.status === "resolved" ? "resolved" : "open") as "open" | "resolved",
      timestamp: Number(c.timestamp) || Date.now(),
    }));
}

function sanitizeCloudApkEvents(apkEvents: any[]) {
  return apkEvents
    .slice(0, 500)
    .filter((e: any) => e && typeof e.id === "string" && typeof e.apkUrl === "string")
    .map((e: any) => {
      const rawSource = typeof e.source === "string" ? e.source.trim() : "direct";
      const source: ApkDownloadSource = APK_DOWNLOAD_SOURCES.has(rawSource as ApkDownloadSource)
        ? (rawSource as ApkDownloadSource)
        : "direct";
      return {
        id: String(e.id).trim().slice(0, 128),
        source,
        apkUrl: String(e.apkUrl).trim().slice(0, 512),
        timestamp: Number(e.timestamp) || Date.now(),
      };
    });
}

function sanitizeCloudSiteVisits(siteVisits: any[]) {
  return siteVisits
    .slice(0, 2000)
    .filter(
      (v: any) =>
        v &&
        typeof v.id === "string" &&
        typeof v.day === "string" &&
        /^\d{4}-\d{2}-\d{2}$/.test(v.day)
    )
    .map((v: any) => ({
      id: String(v.id).trim().slice(0, 128),
      day: String(v.day).trim(),
      visitorId: typeof v.visitorId === "string" ? v.visitorId.trim().slice(0, 128) : undefined,
      eventType: typeof v.eventType === "string" ? v.eventType.trim().slice(0, 16) : undefined,
      timestamp: Number(v.timestamp) || Date.now(),
    }));
}

app.post("/api/admin/sync-cloud", requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  const { users, downloads, contacts } = req.body || {};

  let syncedUsers = 0;
  let syncedDownloads = 0;
  let syncedContacts = 0;

  if (Array.isArray(users) && users.length > 0) {
    syncedUsers = await store.syncUsersBatch(sanitizeCloudUsers(users));
  }

  if (Array.isArray(downloads) && downloads.length > 0) {
    syncedDownloads = await store.syncDownloadsBatch(sanitizeCloudDownloads(downloads));
  }

  if (Array.isArray(contacts) && contacts.length > 0) {
    syncedContacts = await store.syncContactsBatch(sanitizeCloudContacts(contacts));
  }

  res.json({
    ok: true,
    syncedUsers,
    syncedDownloads,
    syncedContacts,
  });
});

app.get("/api/admin/cloud-state", requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
  res.json(store.exportCloudState());
});

app.post("/api/admin/cloud-state", requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  const { publicConfig, adminState, users, downloads, contacts, apkEvents, siteVisits, forceRestore } =
    req.body || {};

  let syncedUsers = 0;
  let syncedDownloads = 0;
  let syncedContacts = 0;

  if (Array.isArray(users) && users.length > 0) {
    syncedUsers = await store.syncUsersBatch(sanitizeCloudUsers(users));
  }
  if (Array.isArray(downloads) && downloads.length > 0) {
    syncedDownloads = await store.syncDownloadsBatch(sanitizeCloudDownloads(downloads));
  }
  if (Array.isArray(contacts) && contacts.length > 0) {
    syncedContacts = await store.syncContactsBatch(sanitizeCloudContacts(contacts));
  }

  const cleanApkEvents = Array.isArray(apkEvents) ? sanitizeCloudApkEvents(apkEvents) : undefined;
  const cleanSiteVisits = Array.isArray(siteVisits) ? sanitizeCloudSiteVisits(siteVisits) : undefined;

  const merged = await store.mergeCloudState({
    publicConfig: publicConfig && typeof publicConfig === "object" ? publicConfig : undefined,
    adminState: adminState && typeof adminState === "object" ? adminState : undefined,
    apkEvents: cleanApkEvents,
    siteVisits: cleanSiteVisits,
    forceRestore: Boolean(forceRestore),
  });

  res.json({
    ok: true,
    restoredConfig: merged.restoredConfig,
    mergedEvents: merged.mergedEvents,
    syncedUsers,
    syncedDownloads,
    syncedContacts,
    cloudState: store.exportCloudState(),
  });
});

const APK_DOWNLOAD_SOURCES = new Set<ApkDownloadSource>([
  "header",
  "drawer",
  "hero",
  "guide_modal",
  "direct",
]);

app.post("/api/apk/download", adEventRateLimiter, async (req: Request, res: Response) => {
  const apkUrl = (store.getSettings().apkDownloadUrl || "").trim();
  if (!apkUrl || !isSafeHttpUrl(apkUrl)) {
    res.json({ ok: true, recorded: false });
    return;
  }

  const rawSource = typeof req.body?.source === "string" ? req.body.source.trim() : "direct";
  const source: ApkDownloadSource = APK_DOWNLOAD_SOURCES.has(rawSource as ApkDownloadSource)
    ? (rawSource as ApkDownloadSource)
    : "direct";

  const ip = getClientIp(req);
  const ua = String(req.headers["user-agent"] || "unknown");
  const visitorHash = hashVisitorKey(ip, ua);

  await store.recordApkDownload({
    visitorHash,
    source,
    apkUrl,
    maskedIp: maskIp(ip),
  });

  res.json({ ok: true, recorded: true });
});

app.get("/api/apk/file/:filename", (req: Request, res: Response) => {
  const resolved = resolveApkFilePath(req.params.filename || "");
  if (!resolved) {
    res.status(404).send("APK file not found.");
    return;
  }

  const uploadedMeta = store.getUploadedApk();
  const downloadFilename =
    uploadedMeta && uploadedMeta.filename === path.basename(resolved.filePath)
      ? uploadedMeta.originalName
      : "VILO.apk";
  const safeDispositionName = downloadFilename.replace(/[^a-zA-Z0-9._-]/g, "_") || "VILO.apk";

  const totalSize = resolved.size;
  res.setHeader("Content-Type", "application/vnd.android.package-archive");
  res.setHeader("Content-Disposition", `attachment; filename="${safeDispositionName}"`);
  res.setHeader("Accept-Ranges", "bytes");
  res.setHeader("Cache-Control", "public, max-age=3600");
  res.setHeader("X-Content-Type-Options", "nosniff");

  const rangeHeader = req.headers.range;
  if (typeof rangeHeader === "string" && rangeHeader.startsWith("bytes=")) {
    const parts = rangeHeader.replace(/bytes=/, "").split("-");
    const start = parseInt(parts[0], 10);
    const end = parts[1] ? parseInt(parts[1], 10) : totalSize - 1;
    if (
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      start < 0 ||
      end >= totalSize ||
      start > end
    ) {
      res.status(416).setHeader("Content-Range", `bytes */${totalSize}`).end();
      return;
    }
    const chunkSize = end - start + 1;
    res.status(206);
    res.setHeader("Content-Range", `bytes ${start}-${end}/${totalSize}`);
    res.setHeader("Content-Length", String(chunkSize));
    fs.createReadStream(resolved.filePath, { start, end }).pipe(res);
    return;
  }

  res.setHeader("Content-Length", String(totalSize));
  fs.createReadStream(resolved.filePath).pipe(res);
});

app.post("/api/users/sync", async (req: Request, res: Response) => {
  const { uid, email, displayName, createdAt, lastLoginAt } = req.body || {};
  if (
    typeof uid !== "string" ||
    !uid.trim() ||
    uid.length > 128 ||
    typeof email !== "string" ||
    !email.includes("@") ||
    email.length > 160
  ) {
    res.status(400).json({ error: "Invalid user profile payload." });
    return;
  }

  const safeName =
    typeof displayName === "string" && displayName.trim()
      ? displayName.trim().slice(0, 120)
      : "VILO User";

  const user = await store.upsertUser({
    uid: uid.trim(),
    email: email.trim().toLowerCase(),
    displayName: safeName,
    createdAt: typeof createdAt === "number" ? createdAt : undefined,
    lastLoginAt: typeof lastLoginAt === "number" ? lastLoginAt : undefined,
  });

  res.json({ user });
});

async function handleExtractRequest(req: Request, res: Response) {
  const settings = store.getSettings();
  if (settings.maintenanceMode) {
    res.status(503).json({
      error: "VILO is currently undergoing scheduled maintenance. Please try again shortly.",
    });
    return;
  }

  const { url, userId } = req.body || {};
  const clientIp = getClientIp(req);
  const maskedIp = maskIp(clientIp);

  if (typeof userId === "string" && userId.trim()) {
    const userRecord = store.getUserById(userId.trim());
    if (userRecord && userRecord.status === "suspended") {
      res.status(403).json({
        error: "Your account is currently suspended. Contact support for assistance.",
      });
      return;
    }
  }

  const validation = validateAndDetectUrl(typeof url === "string" ? url : "");
  if (!validation.valid || !validation.platform || !validation.normalizedUrl) {
    res.status(400).json({ error: validation.error || "Invalid video URL." });
    return;
  }

  const platformConfig = store.getPlatform(validation.platform);
  if (!platformConfig || !platformConfig.enabled) {
    await store.addDownloadRecord({
      id: `dl_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      platform: validation.platform,
      platformName: platformConfig?.displayName || validation.platform,
      urlDomain: validation.hostname || "",
      title: "Platform disabled",
      status: "failed",
      errorMessage: "Platform disabled by administrator",
      userId: typeof userId === "string" ? userId.trim() : undefined,
      maskedIp,
      timestamp: Date.now(),
    });
    res.status(403).json({
      error: `${platformConfig?.displayName || validation.platform} downloads are currently disabled by the administrator.`,
    });
    return;
  }

  try {
    const extracted = await extractVideoMetadata(
      validation.normalizedUrl,
      validation.platform,
      platformConfig.displayName
    );

    const primaryOpt = extracted.qualityOptions[0];
    await store.addDownloadRecord({
      id: `dl_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      platform: extracted.platform,
      platformName: extracted.platformName,
      urlDomain: validation.hostname || "",
      title: extracted.title.slice(0, 140),
      status: "success",
      format: primaryOpt?.format || "MP4",
      quality: primaryOpt?.quality || "Standard",
      userId: typeof userId === "string" ? userId.trim() : undefined,
      maskedIp,
      timestamp: Date.now(),
    });

    res.json(extracted);
  } catch (err: any) {
    const safeMsg =
      err instanceof Error && err.name === "AbortError"
        ? "Upstream video request timed out. Please try again."
        : String(err?.message || "Unable to process this video URL.").slice(0, 240);

    await store.addDownloadRecord({
      id: `dl_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      platform: validation.platform,
      platformName: platformConfig.displayName,
      urlDomain: validation.hostname || "",
      title: "Extraction failed",
      status: "failed",
      errorMessage: safeMsg,
      userId: typeof userId === "string" ? userId.trim() : undefined,
      maskedIp,
      timestamp: Date.now(),
    });

    res.status(422).json({ error: safeMsg });
  }
}

app.post("/api/extract", extractRateLimiter, handleExtractRequest);
app.post("/api/analyze", extractRateLimiter, handleExtractRequest);
app.post("/download", extractRateLimiter, handleExtractRequest);

// -----------------------------------------------------------------------------
// SAFE MEDIA DOWNLOAD & THUMBNAIL PROXIES
// -----------------------------------------------------------------------------

app.get("/api/download", (req: Request, res: Response) => {
  const rawUrl = typeof req.query.url === "string" ? req.query.url.trim() : "";
  const rawFilename = typeof req.query.filename === "string" ? req.query.filename.trim() : "vilo_video.mp4";
  const isStream = req.query.stream === "true";

  const initialCheck = isSafeRemoteMediaUrl(rawUrl);
  if (!initialCheck.valid) {
    res.status(400).json({ error: "Invalid or disallowed media URL." });
    return;
  }

  const safeFilename =
    rawFilename.replace(/[^a-zA-Z0-9.\-_]/g, "_").slice(0, 120) || "vilo_video.mp4";

  const streamRemote = (targetUrl: string, redirectDepth = 0, skipRange = false) => {
    if (redirectDepth > 5) {
      if (!res.headersSent) res.status(502).send("Too many redirects from media host.");
      return;
    }

    const check = isSafeRemoteMediaUrl(targetUrl);
    if (!check.valid || !check.parsed) {
      if (!res.headersSent) res.status(400).send("Disallowed redirect target.");
      return;
    }

    const parsedTarget = check.parsed;
    const client = parsedTarget.protocol === "https:" ? https : http;

    const headers: Record<string, string> = {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
      Accept: "*/*",
      "Accept-Encoding": "identity",
      Connection: "keep-alive",
    };

    if (req.headers.range && !skipRange) {
      headers["Range"] = String(req.headers.range);
    }

    const dlHost = parsedTarget.hostname.toLowerCase();
    if (
      ["tiktok", "tiktokcdn", "tiktokv", "ibytedtos", "byteoversea", "muscdn", "ttwstatic"].some((h) =>
        dlHost.includes(h)
      )
    ) {
      headers["Referer"] = "https://www.tiktok.com/";
    } else if (dlHost.includes("googlevideo.com") || dlHost.includes("youtube.com")) {
      headers["Referer"] = "https://www.youtube.com/";
    } else if (dlHost.includes("instagram.com") || dlHost.includes("cdninstagram.com")) {
      headers["Referer"] = "https://www.instagram.com/";
    } else if (dlHost.includes("vimeo")) {
      headers["Referer"] = "https://vimeo.com/";
    } else if (dlHost.includes("fbcdn.net") || dlHost.includes("facebook.com")) {
      headers["Referer"] = "https://www.facebook.com/";
    } else {
      headers["Referer"] = parsedTarget.origin;
    }

    const remoteReq = client.get(
      targetUrl,
      { method: "GET", headers, timeout: 20000 },
      (remoteRes) => {
        const statusCode = remoteRes.statusCode || 200;

        if (statusCode >= 300 && statusCode < 400 && remoteRes.headers.location) {
          remoteRes.resume();
          const nextUrl = remoteRes.headers.location.startsWith("http")
            ? remoteRes.headers.location
            : new URL(remoteRes.headers.location, targetUrl).toString();
          streamRemote(nextUrl, redirectDepth + 1, skipRange);
          return;
        }

        if (statusCode >= 400) {
          remoteRes.resume();
          if (req.headers.range && !skipRange) {
            streamRemote(targetUrl, redirectDepth, true);
            return;
          }
          if (!res.headersSent) {
            res.status(502).send(`Media host returned error status ${statusCode}. The link may have expired.`);
          }
          return;
        }

        const contentType = String(remoteRes.headers["content-type"] || "").toLowerCase();
        if (
          contentType.includes("text/html") ||
          contentType.includes("application/json") ||
          contentType.includes("text/plain") ||
          contentType.includes("application/xml")
        ) {
          remoteRes.resume();
          if (!res.headersSent) {
            res.status(502).send("Media host returned a non-media response. Please re-analyze the video URL.");
          }
          return;
        }

        res.status(statusCode);
        res.setHeader(
          "Content-Disposition",
          isStream ? "inline" : `attachment; filename="${safeFilename}"`
        );
        res.setHeader(
          "Content-Type",
          remoteRes.headers["content-type"] || "application/octet-stream"
        );
        if (remoteRes.headers["content-length"]) {
          res.setHeader("Content-Length", remoteRes.headers["content-length"]);
        }
        if (remoteRes.headers["content-range"]) {
          res.setHeader("Content-Range", remoteRes.headers["content-range"]);
        }
        if (remoteRes.headers["accept-ranges"]) {
          res.setHeader("Accept-Ranges", remoteRes.headers["accept-ranges"]);
        }

        remoteRes.pipe(res);
      }
    );

    remoteReq.on("timeout", () => {
      remoteReq.destroy();
      if (!res.headersSent) {
        res.status(504).send("Media download timed out.");
      }
    });

    remoteReq.on("error", () => {
      if (req.headers.range && !skipRange && !res.headersSent) {
        streamRemote(targetUrl, redirectDepth, true);
        return;
      }
      if (!res.headersSent) {
        res.status(502).send("Failed connecting to remote media server.");
      }
    });
  };

  streamRemote(rawUrl);
});

app.get("/api/thumbnail", (req: Request, res: Response) => {
  const rawUrl = typeof req.query.url === "string" ? req.query.url.trim() : "";
  const initialCheck = isSafeRemoteMediaUrl(rawUrl);
  if (!initialCheck.valid) {
    res.status(400).end();
    return;
  }

  const fetchThumb = (targetUrl: string, depth = 0) => {
    if (depth > 4) {
      if (!res.headersSent) res.status(502).end();
      return;
    }
    const check = isSafeRemoteMediaUrl(targetUrl);
    if (!check.valid || !check.parsed) {
      if (!res.headersSent) res.status(400).end();
      return;
    }

    const host = check.parsed.hostname.toLowerCase();
    const headers: Record<string, string> = {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
      Accept: "image/*,*/*;q=0.8",
    };
    if (
      ["tiktok", "tiktokcdn", "tiktokv", "ibytedtos", "byteoversea", "muscdn", "ttwstatic"].some((h) =>
        host.includes(h)
      )
    ) {
      headers["Referer"] = "https://www.tiktok.com/";
    } else if (host.includes("instagram") || host.includes("cdninstagram")) {
      headers["Referer"] = "https://www.instagram.com/";
    } else if (host.includes("fbcdn") || host.includes("facebook")) {
      headers["Referer"] = "https://www.facebook.com/";
    } else if (host.includes("ytimg") || host.includes("youtube")) {
      headers["Referer"] = "https://www.youtube.com/";
    }

    const client = check.parsed.protocol === "https:" ? https : http;
    const imgReq = client.get(targetUrl, { headers, timeout: 10000 }, (imgRes) => {
      const status = imgRes.statusCode || 200;
      if (status >= 300 && status < 400 && imgRes.headers.location) {
        imgRes.resume();
        const nextUrl = imgRes.headers.location.startsWith("http")
          ? imgRes.headers.location
          : new URL(imgRes.headers.location, targetUrl).toString();
        fetchThumb(nextUrl, depth + 1);
        return;
      }

      const contentType = String(imgRes.headers["content-type"] || "").toLowerCase();
      if (status >= 400 || !contentType.startsWith("image/")) {
        imgRes.resume();
        if (!res.headersSent) res.status(404).end();
        return;
      }
      res.setHeader("Content-Type", contentType);
      res.setHeader("Cache-Control", "public, max-age=300");
      imgRes.pipe(res);
    });

    imgReq.on("timeout", () => {
      imgReq.destroy();
      if (!res.headersSent) res.status(504).end();
    });

    imgReq.on("error", () => {
      if (!res.headersSent) res.status(502).end();
    });
  };

  fetchThumb(rawUrl);
});

// -----------------------------------------------------------------------------
// CONTACT FORM ROUTE
// -----------------------------------------------------------------------------

app.post("/api/contact", contactRateLimiter, async (req: Request, res: Response) => {
  const { name, email, subject, message, type } = req.body || {};

  const cleanName = typeof name === "string" ? name.trim().slice(0, 120) : "";
  const cleanEmail = typeof email === "string" ? email.trim().slice(0, 160) : "";
  const cleanSubject = typeof subject === "string" ? subject.trim().slice(0, 160) : "";
  const cleanMessage = typeof message === "string" ? message.trim().slice(0, 2500) : "";
  const validTypes = new Set(["general", "copyright", "bug", "feedback"]);
  const cleanType = validTypes.has(type) ? type : "general";

  if (!cleanName || !cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || cleanMessage.length < 5) {
    res.status(400).json({ error: "Please provide a valid name, email address, and message (at least 5 characters)." });
    return;
  }

  await store.addContact({
    id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: cleanName,
    email: cleanEmail,
    subject: cleanSubject || "Support Inquiry",
    message: cleanMessage,
    type: cleanType,
    status: "open",
    timestamp: Date.now(),
  });

  res.json({ ok: true, message: "Your message has been received. Our team will review it shortly." });
});

// -----------------------------------------------------------------------------
// ADMIN AUTHENTICATION ROUTES
// -----------------------------------------------------------------------------

app.get("/api/admin/status", (_req: Request, res: Response) => {
  res.json({
    needsSetup: needsAdminBootstrap(),
  });
});

app.post("/api/admin/bootstrap", authRateLimiter, async (req: Request, res: Response) => {
  if (!needsAdminBootstrap()) {
    res.status(403).json({ error: "Administrator account is already configured." });
    return;
  }

  const { email, password } = req.body || {};
  const cleanEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
  const cleanPass = typeof password === "string" ? password : "";

  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    res.status(400).json({ error: "Please provide a valid administrator email address." });
    return;
  }
  if (cleanPass.length < 8 || cleanPass.length > 128) {
    res.status(400).json({ error: "Password must be between 8 and 128 characters." });
    return;
  }

  const now = Date.now();
  await store.setAdminAuth({
    email: cleanEmail,
    passwordHash: hashPassword(cleanPass),
    createdAt: now,
    updatedAt: now,
  });

  const token = createAdminSessionToken(cleanEmail);
  setAdminSessionCookie(req, res, token);

  await store.addAuditLog({
    adminEmail: cleanEmail,
    action: "ADMIN_BOOTSTRAP",
    target: cleanEmail,
    details: "Initial administrator credentials configured.",
    maskedIp: maskIp(getClientIp(req)),
  });

  res.json({
    authenticated: true,
    email: cleanEmail,
    token,
  });
});

app.post("/api/admin/login", authRateLimiter, async (req: Request, res: Response) => {
  if (needsAdminBootstrap()) {
    res.status(400).json({ error: "Administrator setup required before signing in." });
    return;
  }

  const { email, password } = req.body || {};
  const cleanEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
  const cleanPass = typeof password === "string" ? password : "";

  if (!cleanEmail || !cleanPass) {
    res.status(400).json({ error: "Email and password are required." });
    return;
  }

  const maskedIp = maskIp(getClientIp(req));
  const valid = verifyAdminCredentials(cleanEmail, cleanPass);

  if (!valid) {
    await store.addAuditLog({
      adminEmail: cleanEmail || "unknown",
      action: "LOGIN_FAILED",
      target: "admin_panel",
      details: "Invalid administrator email or password attempt.",
      maskedIp,
    });
    res.status(401).json({ error: "Invalid email or password." });
    return;
  }

  const token = createAdminSessionToken(cleanEmail);
  setAdminSessionCookie(req, res, token);

  await store.addAuditLog({
    adminEmail: cleanEmail,
    action: "LOGIN_SUCCESS",
    target: "admin_panel",
    details: "Administrator signed in.",
    maskedIp,
  });

  res.json({
    authenticated: true,
    email: cleanEmail,
    token,
  });
});

app.post("/api/admin/login/google", authRateLimiter, async (req: Request, res: Response) => {
  const { idToken } = req.body || {};
  if (typeof idToken !== "string" || idToken.trim().length < 20) {
    res.status(400).json({ error: "Missing Google ID token." });
    return;
  }

  const maskedIp = maskIp(getClientIp(req));
  const verified = await verifyFirebaseAdminIdToken(idToken.trim());
  if (!verified) {
    await store.addAuditLog({
      adminEmail: "google-oauth",
      action: "LOGIN_GOOGLE_FAILED",
      target: "admin_panel",
      details: "Unauthorized Google account or invalid ID token attempt.",
      maskedIp,
    });
    res.status(401).json({
      error: "This Google account is not authorized as administrator.",
    });
    return;
  }

  const token = createAdminSessionToken(verified.email);
  setAdminSessionCookie(req, res, token);

  await store.addAuditLog({
    adminEmail: verified.email,
    action: "LOGIN_GOOGLE_SUCCESS",
    target: "admin_panel",
    details: "Administrator signed in via Google SSO.",
    maskedIp,
  });

  res.json({
    authenticated: true,
    email: verified.email,
    token,
  });
});

app.post("/api/admin/logout", async (req: Request, res: Response) => {
  const { token } = extractAdminTokenFromRequest(req);
  if (token) {
    revokeAdminSessionToken(token);
  }
  clearAdminSessionCookie(req, res);
  res.json({ ok: true });
});

app.get("/api/admin/session", requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  res.json({
    authenticated: true,
    email: req.adminEmail,
  });
});

app.post("/api/admin/change-password", requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  if ((process.env.ADMIN_PASSWORD || "").trim().length > 0) {
    res.status(400).json({
      error: "Admin password is managed by the server ADMIN_PASSWORD environment secret.",
    });
    return;
  }

  const { currentPassword, newPassword } = req.body || {};
  if (typeof currentPassword !== "string" || typeof newPassword !== "string") {
    res.status(400).json({ error: "Current and new passwords are required." });
    return;
  }
  if (newPassword.length < 8 || newPassword.length > 128) {
    res.status(400).json({ error: "New password must be between 8 and 128 characters." });
    return;
  }

  const stored = store.getAdminAuth();
  if (!stored || !verifyPassword(currentPassword, stored.passwordHash)) {
    res.status(400).json({ error: "Current password is incorrect." });
    return;
  }

  await store.setAdminAuth({
    ...stored,
    passwordHash: hashPassword(newPassword),
    updatedAt: Date.now(),
  });

  await store.addAuditLog({
    adminEmail: req.adminEmail || stored.email,
    action: "PASSWORD_CHANGED",
    target: stored.email,
    details: "Administrator password rotated.",
    maskedIp: maskIp(getClientIp(req)),
  });

  res.json({ ok: true });
});

// -----------------------------------------------------------------------------
// PROTECTED ADMIN DATA & MANAGEMENT ROUTES
// -----------------------------------------------------------------------------

app.get("/api/admin/overview", requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
  const snap = store.getSnapshot();
  const downloads = snap.downloads;

  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const todayMs = startOfToday.getTime();

  const startOfMonth = new Date();
  startOfMonth.setDate(1);
  startOfMonth.setHours(0, 0, 0, 0);
  const monthMs = startOfMonth.getTime();

  const totalDownloads = downloads.length;
  const successfulDownloads = downloads.filter((d) => d.status === "success").length;
  const failedDownloads = downloads.filter((d) => d.status === "failed").length;
  const todaysDownloads = downloads.filter((d) => d.timestamp >= todayMs).length;
  const monthlyDownloads = downloads.filter((d) => d.timestamp >= monthMs).length;

  const countsByPlatform = new Map<PlatformId, number>();
  for (const d of downloads) {
    countsByPlatform.set(d.platform, (countsByPlatform.get(d.platform) || 0) + 1);
  }

  const popularPlatforms = snap.platforms
    .map((p) => {
      const count = countsByPlatform.get(p.id) || 0;
      return {
        id: p.id,
        name: p.displayName,
        count,
        percentage: totalDownloads > 0 ? Math.round((count / totalDownloads) * 100) : 0,
      };
    })
    .sort((a, b) => b.count - a.count);

  const todayKey = new Date().toISOString().slice(0, 10);
  const visitorSummary = store.getVisitorAnalyticsSummary();

  let adImpressions = 0;
  let adClicks = 0;
  let activeAds = 0;
  let expiredAds = 0;
  for (const ad of snap.ads || []) {
    adImpressions += Number(ad.impressions || 0);
    adClicks += Number(ad.clicks || 0);
    if (isAdExpired(ad, todayKey)) expiredAds += 1;
    else if (ad.enabled) activeAds += 1;
  }

  res.json({
    activeVisitors: visitorSummary.activeVisitors,
    totalVisitors: visitorSummary.totalVisitors,
    uniqueVisitors: visitorSummary.uniqueVisitors,
    totalPageViews: visitorSummary.totalPageViews,
    dailyVisitors: visitorSummary.dailyVisitors,
    todayUniqueVisitors: visitorSummary.todayUniqueVisitors,
    todayPageViews: visitorSummary.todayPageViews,
    monthlyVisitors: visitorSummary.monthlyVisitors,
    last7DaysVisitors: visitorSummary.last7DaysVisitors,
    last7DaysUniqueVisitors: visitorSummary.last7DaysUniqueVisitors,
    last7DaysPageViews: visitorSummary.last7DaysPageViews,
    last30DaysVisitors: visitorSummary.last30DaysVisitors,
    last30DaysUniqueVisitors: visitorSummary.last30DaysUniqueVisitors,
    last30DaysPageViews: visitorSummary.last30DaysPageViews,
    totalDownloads,
    successfulDownloads,
    failedDownloads,
    totalRegisteredUsers: (snap.users || []).length,
    todaysDownloads,
    monthlyDownloads,
    apkDownloads: Number(snap.apkStats?.totalDownloads || 0),
    uniqueApkDownloaders: Array.isArray(snap.apkStats?.uniqueDownloaders)
      ? snap.apkStats.uniqueDownloaders.length
      : 0,
    adImpressions,
    adClicks,
    activeAds,
    expiredAds,
    popularPlatforms,
    recentDownloads: downloads.slice(0, 10),
    recentAuditLogs: (snap.auditLogs || []).slice(0, 8),
  });
});

function buildAdminApkStatsPayload() {
  const settings = store.getSettings();
  const stats = store.getApkStats();

  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const todayMs = startOfToday.getTime();

  const startOfMonth = new Date();
  startOfMonth.setDate(1);
  startOfMonth.setHours(0, 0, 0, 0);
  const monthMs = startOfMonth.getTime();

  const todaysDownloads = stats.recentDownloads.filter((r) => r.timestamp >= todayMs).length;
  const monthlyDownloads = stats.recentDownloads.filter((r) => r.timestamp >= monthMs).length;

  return {
    apkDownloadUrl: settings.apkDownloadUrl || "",
    uploadedApk: store.getUploadedApk(),
    totalDownloads: stats.totalDownloads,
    uniqueDownloaders: stats.uniqueDownloaders.length,
    todaysDownloads,
    monthlyDownloads,
    recentDownloads: stats.recentDownloads.slice(0, 100),
  };
}

app.get("/api/admin/apk", requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
  res.json(buildAdminApkStatsPayload());
});

app.put("/api/admin/apk", requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  const rawUrl = req.body?.apkDownloadUrl;
  if (typeof rawUrl !== "string") {
    res.status(400).json({ error: "APK download URL must be a string." });
    return;
  }

  const trimmed = rawUrl.trim();
  if (trimmed.length > 500) {
    res.status(400).json({ error: "APK download URL must be 500 characters or less." });
    return;
  }

  if (trimmed && !isSafeHttpUrl(trimmed)) {
    res.status(400).json({ error: "Please enter a valid http:// or https:// APK download link." });
    return;
  }

  await store.updateApkDownloadUrl(trimmed);

  await store.addAuditLog({
    adminEmail: req.adminEmail || "admin",
    action: "APK_LINK_UPDATED",
    target: "apk_download_url",
    details: trimmed ? `Updated Android APK link to ${trimmed}.` : "Cleared Android APK link.",
    maskedIp: maskIp(getClientIp(req)),
  });

  res.json(buildAdminApkStatsPayload());
});

app.post("/api/admin/apk/upload/init", requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const { filename, size } = req.body || {};
  try {
    const session = initApkUploadSession({
      filename: typeof filename === "string" ? filename : "",
      size: Number(size),
    });
    res.json(session);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || "Failed to start APK upload." });
  }
});

app.post(
  "/api/admin/apk/upload/chunk",
  express.raw({
    type: [
      "application/octet-stream",
      "application/vnd.android.package-archive",
      "application/zip",
    ],
    limit: "2mb",
  }),
  requireAdmin,
  (req: AuthenticatedRequest, res: Response) => {
    const uploadId = typeof req.query.uploadId === "string" ? req.query.uploadId.trim() : "";
    const index = Number(req.query.index);
    if (!uploadId || !Number.isInteger(index)) {
      res.status(400).json({ error: "Missing uploadId or chunk index." });
      return;
    }

    let chunkBuffer: Buffer = Buffer.alloc(0);
    if (Buffer.isBuffer(req.body)) {
      chunkBuffer = req.body;
    } else if (req.body instanceof Uint8Array) {
      chunkBuffer = Buffer.from(req.body);
    } else if (typeof req.body === "string" && req.body.length > 0) {
      chunkBuffer = Buffer.from(req.body, "base64");
    }

    try {
      const progress = appendApkUploadChunk({
        uploadId,
        index,
        chunkBuffer,
      });
      res.json({ ok: true, ...progress });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || "Failed to upload APK chunk." });
    }
  }
);

app.post("/api/admin/apk/upload/complete", requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  const uploadId = typeof req.body?.uploadId === "string" ? req.body.uploadId.trim() : "";
  if (!uploadId) {
    res.status(400).json({ error: "Missing uploadId." });
    return;
  }

  try {
    const uploaded = finalizeApkUpload(uploadId);
    const previous = store.getUploadedApk();
    if (previous && previous.filename && previous.filename !== uploaded.filename) {
      removeUploadedFile(previous.filename);
    }

    await store.setUploadedApk(uploaded);
    await store.updateApkDownloadUrl(uploaded.url);

    await store.addAuditLog({
      adminEmail: req.adminEmail || "admin",
      action: "APK_FILE_UPLOADED",
      target: uploaded.originalName,
      details: `Uploaded Android APK ${uploaded.originalName} (${(uploaded.size / (1024 * 1024)).toFixed(2)} MB).`,
      maskedIp: maskIp(getClientIp(req)),
    });

    res.json(buildAdminApkStatsPayload());
  } catch (err: any) {
    abortApkUpload(uploadId);
    res.status(400).json({ error: err?.message || "Failed to finalize APK upload." });
  }
});

app.delete("/api/admin/apk/file", requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  const current = store.getUploadedApk();
  if (!current) {
    res.json(buildAdminApkStatsPayload());
    return;
  }

  removeUploadedFile(current.filename);
  await store.setUploadedApk(null);

  if (store.getSettings().apkDownloadUrl === current.url) {
    await store.updateApkDownloadUrl("");
  }

  await store.addAuditLog({
    adminEmail: req.adminEmail || "admin",
    action: "APK_FILE_DELETED",
    target: current.originalName,
    details: `Removed uploaded Android APK ${current.originalName}.`,
    maskedIp: maskIp(getClientIp(req)),
  });

  res.json(buildAdminApkStatsPayload());
});

app.get("/api/admin/downloads", requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 15));
  const search = String(req.query.search || "").trim().toLowerCase();
  const platform = String(req.query.platform || "all").trim().toLowerCase();
  const status = String(req.query.status || "all").trim().toLowerCase();
  const dateFrom = req.query.dateFrom ? new Date(String(req.query.dateFrom)).getTime() : 0;
  const dateTo = req.query.dateTo ? new Date(String(req.query.dateTo)).getTime() + 86400000 - 1 : Infinity;

  let filtered = store.getDownloads();

  if (platform !== "all") {
    filtered = filtered.filter((d) => d.platform === platform);
  }
  if (status === "success" || status === "failed") {
    filtered = filtered.filter((d) => d.status === status);
  }
  if (search) {
    filtered = filtered.filter(
      (d) =>
        (d.title || "").toLowerCase().includes(search) ||
        (d.platformName || "").toLowerCase().includes(search) ||
        (d.urlDomain || "").toLowerCase().includes(search) ||
        (d.errorMessage || "").toLowerCase().includes(search)
    );
  }
  if (Number.isFinite(dateFrom) && dateFrom > 0) {
    filtered = filtered.filter((d) => Number(d.timestamp || 0) >= dateFrom);
  }
  if (Number.isFinite(dateTo)) {
    filtered = filtered.filter((d) => Number(d.timestamp || 0) <= dateTo);
  }

  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const safePage = Math.min(page, totalPages);
  const start = (safePage - 1) * limit;

  res.json({
    items: filtered.slice(start, start + limit),
    total,
    page: safePage,
    limit,
    totalPages,
  });
});

app.get("/api/admin/users", requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 15));
  const search = String(req.query.search || "").trim().toLowerCase();
  const status = String(req.query.status || "all").trim().toLowerCase();

  const allUsers = store.getUsers();
  const activeUsers = allUsers.filter((u) => u.status === "active").length;
  const suspendedUsers = allUsers.filter((u) => u.status === "suspended").length;

  let filtered = allUsers;
  if (status === "active" || status === "suspended") {
    filtered = filtered.filter((u) => u.status === status);
  }
  if (search) {
    filtered = filtered.filter(
      (u) =>
        u.displayName.toLowerCase().includes(search) ||
        u.email.toLowerCase().includes(search)
    );
  }

  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const safePage = Math.min(page, totalPages);
  const start = (safePage - 1) * limit;

  res.json({
    items: filtered.slice(start, start + limit),
    total,
    page: safePage,
    limit,
    totalPages,
    summary: {
      totalUsers: allUsers.length,
      activeUsers,
      suspendedUsers,
    },
  });
});

app.patch("/api/admin/users/:uid/status", requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  const { uid } = req.params;
  const { status } = req.body || {};

  if (status !== "active" && status !== "suspended") {
    res.status(400).json({ error: "Status must be 'active' or 'suspended'." });
    return;
  }

  const updated = await store.setUserStatus(uid, status);
  if (!updated) {
    res.status(404).json({ error: "User record not found." });
    return;
  }

  await store.addAuditLog({
    adminEmail: req.adminEmail || "admin",
    action: status === "suspended" ? "USER_SUSPENDED" : "USER_ACTIVATED",
    target: updated.email,
    details: `Changed user status to ${status}.`,
    maskedIp: maskIp(getClientIp(req)),
  });

  res.json({ user: updated });
});

app.delete("/api/admin/users/:uid", requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  const { uid } = req.params;
  const removed = await store.deleteUser(uid);
  if (!removed) {
    res.status(404).json({ error: "User record not found." });
    return;
  }

  await store.addAuditLog({
    adminEmail: req.adminEmail || "admin",
    action: "USER_DELETED",
    target: removed.email,
    details: `Deleted user account ${removed.displayName} (${removed.uid}).`,
    maskedIp: maskIp(getClientIp(req)),
  });

  res.json({ ok: true });
});

app.get("/api/admin/platforms", requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
  res.json({ platforms: store.getPlatforms() });
});

app.put("/api/admin/platforms", requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  const incoming = req.body?.platforms;
  if (!Array.isArray(incoming) || incoming.length === 0) {
    res.status(400).json({ error: "Invalid platforms array." });
    return;
  }

  const existing = store.getPlatforms();
  const allowedIds = new Set(existing.map((p) => p.id));

  const nextPlatforms: PlatformConfig[] = existing.map((orig) => {
    const match = incoming.find((item: any) => item && item.id === orig.id);
    if (!match || !allowedIds.has(orig.id)) return orig;
    return {
      ...orig,
      displayName:
        typeof match.displayName === "string" && match.displayName.trim()
          ? match.displayName.trim().slice(0, 40)
          : orig.displayName,
      icon:
        typeof match.icon === "string" && match.icon.trim()
          ? match.icon.trim().slice(0, 32)
          : orig.icon,
      description:
        typeof match.description === "string"
          ? match.description.trim().slice(0, 200)
          : orig.description,
      enabled: typeof match.enabled === "boolean" ? match.enabled : orig.enabled,
      updatedAt: Date.now(),
    };
  });

  await store.updatePlatforms(nextPlatforms);

  await store.addAuditLog({
    adminEmail: req.adminEmail || "admin",
    action: "PLATFORMS_UPDATED",
    target: "platforms",
    details: nextPlatforms.map((p) => `${p.displayName}:${p.enabled ? "on" : "off"}`).join(", "),
    maskedIp: maskIp(getClientIp(req)),
  });

  res.json({ platforms: nextPlatforms });
});

app.get("/api/admin/settings", requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
  res.json({ settings: store.getSettings() });
});

app.put("/api/admin/settings", requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  const body = req.body?.settings || req.body;
  if (!body || typeof body !== "object") {
    res.status(400).json({ error: "Invalid settings payload." });
    return;
  }

  const current = store.getSettings();
  const langAllowed = new Set(["en", "bn", "es", "fr"]);
  const next: WebsiteSettings = {
    siteName: typeof body.siteName === "string" && body.siteName.trim() ? body.siteName.trim().slice(0, 48) : current.siteName,
    siteTitle: typeof body.siteTitle === "string" && body.siteTitle.trim() ? body.siteTitle.trim().slice(0, 120) : current.siteTitle,
    siteUrl: typeof body.siteUrl === "string" && (!body.siteUrl.trim() || isSafeHttpUrl(body.siteUrl)) ? body.siteUrl.trim().slice(0, 240) : current.siteUrl,
    logoUrl: typeof body.logoUrl === "string" && body.logoUrl.trim() && isSafeImageUrl(body.logoUrl) ? body.logoUrl.trim().slice(0, 360000) : current.logoUrl,
    faviconUrl: typeof body.faviconUrl === "string" && body.faviconUrl.trim() && isSafeImageUrl(body.faviconUrl) ? body.faviconUrl.trim().slice(0, 360000) : current.faviconUrl,
    siteDescription: typeof body.siteDescription === "string" ? body.siteDescription.trim().slice(0, 400) : current.siteDescription,
    heroHeadline: typeof body.heroHeadline === "string" && body.heroHeadline.trim() ? body.heroHeadline.trim().slice(0, 120) : current.heroHeadline,
    heroSubtitle: typeof body.heroSubtitle === "string" ? body.heroSubtitle.trim().slice(0, 300) : current.heroSubtitle,
    contactEmail: typeof body.contactEmail === "string" ? body.contactEmail.trim().slice(0, 140) : current.contactEmail,
    socialLinks: {
      twitter: typeof body.socialLinks?.twitter === "string" ? body.socialLinks.twitter.trim().slice(0, 240) : current.socialLinks.twitter,
      github: typeof body.socialLinks?.github === "string" ? body.socialLinks.github.trim().slice(0, 240) : current.socialLinks.github,
      instagram: typeof body.socialLinks?.instagram === "string" ? body.socialLinks.instagram.trim().slice(0, 240) : current.socialLinks.instagram,
      facebook: typeof body.socialLinks?.facebook === "string" ? body.socialLinks.facebook.trim().slice(0, 240) : (current.socialLinks.facebook || ""),
      youtube: typeof body.socialLinks?.youtube === "string" ? body.socialLinks.youtube.trim().slice(0, 240) : (current.socialLinks.youtube || ""),
    },
    footerText: typeof body.footerText === "string" ? body.footerText.trim().slice(0, 200) : current.footerText,
    footerDescription: typeof body.footerDescription === "string" ? body.footerDescription.trim().slice(0, 400) : current.footerDescription,
    defaultLanguage: typeof body.defaultLanguage === "string" && langAllowed.has(body.defaultLanguage) ? body.defaultLanguage : current.defaultLanguage,
    defaultTheme: body.defaultTheme === "light" || body.defaultTheme === "dark" ? body.defaultTheme : current.defaultTheme,
    maintenanceMode: typeof body.maintenanceMode === "boolean" ? body.maintenanceMode : current.maintenanceMode,
    announcement: {
      enabled: typeof body.announcement?.enabled === "boolean" ? body.announcement.enabled : current.announcement.enabled,
      title: typeof body.announcement?.title === "string" ? body.announcement.title.trim().slice(0, 80) : current.announcement.title,
      message: typeof body.announcement?.message === "string" ? body.announcement.message.trim().slice(0, 300) : current.announcement.message,
      style:
        body.announcement?.style === "info" || body.announcement?.style === "warning" || body.announcement?.style === "promo"
          ? body.announcement.style
          : current.announcement.style || "info",
      startDate: typeof body.announcement?.startDate === "string" ? body.announcement.startDate.trim().slice(0, 16) : (current.announcement.startDate || ""),
      endDate: typeof body.announcement?.endDate === "string" ? body.announcement.endDate.trim().slice(0, 16) : (current.announcement.endDate || ""),
    },
    rateLimitPerMinute:
      typeof body.rateLimitPerMinute === "number" && body.rateLimitPerMinute >= 5 && body.rateLimitPerMinute <= 300
        ? Math.round(body.rateLimitPerMinute)
        : current.rateLimitPerMinute,
    apkDownloadUrl:
      typeof body.apkDownloadUrl === "string" && (!body.apkDownloadUrl.trim() || isSafeHttpUrl(body.apkDownloadUrl))
        ? body.apkDownloadUrl.trim().slice(0, 500)
        : (current.apkDownloadUrl || ""),
  };

  await store.updateSettings(next);

  await store.addAuditLog({
    adminEmail: req.adminEmail || "admin",
    action: "SETTINGS_UPDATED",
    target: "website_settings",
    details: `Updated website settings (maintenanceMode=${next.maintenanceMode}).`,
    maskedIp: maskIp(getClientIp(req)),
  });

  res.json({ settings: next });
});

// -----------------------------------------------------------------------------
// BRANDING, ASSET UPLOADS, ADS, HOMEPAGE BUILDER, THEME & SEO ADMIN ROUTES
// -----------------------------------------------------------------------------

app.post("/api/admin/upload", requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  const { filename, mimeType, dataBase64, category } = req.body || {};
  const allowedCategories = new Set<UploadedAsset["category"]>(["logo", "favicon", "banner", "section", "og"]);
  const safeCat: UploadedAsset["category"] = allowedCategories.has(category) ? category : "logo";

  if (typeof mimeType !== "string" || typeof dataBase64 !== "string") {
    res.status(400).json({ error: "Invalid image upload payload." });
    return;
  }

  try {
    const asset = saveUploadedImage({
      filename: typeof filename === "string" ? filename : "upload",
      mimeType,
      dataBase64,
      category: safeCat,
    });
    await store.addAsset(asset);
    await store.addAuditLog({
      adminEmail: req.adminEmail || "admin",
      action: "ASSET_UPLOADED",
      target: asset.filename,
      details: `Uploaded ${safeCat} image (${Math.round(asset.size / 1024)} KB).`,
      maskedIp: maskIp(getClientIp(req)),
    });
    res.json({ asset });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || "Failed to upload image." });
  }
});

app.get("/api/admin/assets", requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
  res.json({ assets: store.getAssets() });
});

app.delete("/api/admin/assets/:id", requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  const removed = await store.deleteAsset(req.params.id);
  if (!removed) {
    res.status(404).json({ error: "Asset not found." });
    return;
  }
  removeUploadedFile(removed.filename);
  await store.addAuditLog({
    adminEmail: req.adminEmail || "admin",
    action: "ASSET_DELETED",
    target: removed.filename,
    details: "Removed uploaded asset.",
    maskedIp: maskIp(getClientIp(req)),
  });
  res.json({ ok: true });
});

app.get("/api/admin/branding", requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
  res.json({ branding: store.getBranding() });
});

app.put("/api/admin/branding", requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  const body = req.body?.branding || req.body;
  if (!body || typeof body !== "object") {
    res.status(400).json({ error: "Invalid branding payload." });
    return;
  }
  const current = store.getBranding();
  const next: BrandingConfig = {
    logoUrl: typeof body.logoUrl === "string" && isSafeImageUrl(body.logoUrl) ? body.logoUrl.trim().slice(0, 360000) : current.logoUrl,
    mobileLogoUrl: typeof body.mobileLogoUrl === "string" && isSafeImageUrl(body.mobileLogoUrl) ? body.mobileLogoUrl.trim().slice(0, 360000) : current.mobileLogoUrl,
    faviconUrl: typeof body.faviconUrl === "string" && isSafeImageUrl(body.faviconUrl) ? body.faviconUrl.trim().slice(0, 360000) : current.faviconUrl,
    logoWidth: typeof body.logoWidth === "number" ? Math.min(200, Math.max(20, Math.round(body.logoWidth))) : current.logoWidth,
    logoHeight: typeof body.logoHeight === "number" ? Math.min(120, Math.max(20, Math.round(body.logoHeight))) : current.logoHeight,
    logoPlacement: body.logoPlacement === "center" ? "center" : "left",
    showSiteNameInHeader: typeof body.showSiteNameInHeader === "boolean" ? body.showSiteNameInHeader : current.showSiteNameInHeader,
    showSiteNameInFooter: typeof body.showSiteNameInFooter === "boolean" ? body.showSiteNameInFooter : current.showSiteNameInFooter,
    footerBrandNote: typeof body.footerBrandNote === "string" ? body.footerBrandNote.trim().slice(0, 120) : current.footerBrandNote,
  };
  await store.updateBranding(next);
  await store.addAuditLog({
    adminEmail: req.adminEmail || "admin",
    action: "BRANDING_UPDATED",
    target: "branding",
    details: `Updated branding (logo=${next.logoUrl}, ${next.logoWidth}x${next.logoHeight}px).`,
    maskedIp: maskIp(getClientIp(req)),
  });
  res.json({ branding: next });
});

app.get("/api/admin/ads", requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
  res.json({
    ads: store.getAds(),
    placements: store.getAdPlacements(),
  });
});

app.put("/api/admin/ad-placements", requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  const incoming = req.body?.placements || req.body;
  if (!incoming || typeof incoming !== "object") {
    res.status(400).json({ error: "Invalid placements payload." });
    return;
  }
  const current = store.getAdPlacements();
  const next: AdPlacementSettings = { ...current };
  for (const key of AD_PLACEMENTS) {
    if (typeof incoming[key] === "boolean") {
      next[key] = incoming[key];
    }
  }
  await store.updateAdPlacements(next);
  await store.addAuditLog({
    adminEmail: req.adminEmail || "admin",
    action: "AD_PLACEMENTS_UPDATED",
    target: "ad_placements",
    details: Object.entries(next).map(([k, v]) => `${k}:${v ? "on" : "off"}`).join(", "),
    maskedIp: maskIp(getClientIp(req)),
  });
  res.json({ placements: next, cloudState: store.exportCloudState() });
});

function sanitizeSocialBarScriptUrl(rawInput: string): string {
  const trimmed = String(rawInput || "").trim();
  if (!trimmed) return "";

  let candidate = trimmed;
  const srcMatch = trimmed.match(/<script[^>]+src\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i);
  if (srcMatch) {
    candidate = (srcMatch[1] || srcMatch[2] || srcMatch[3] || "").trim();
  }
  if (candidate.startsWith("//")) {
    candidate = `https:${candidate}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error("Social Bar script must be a valid https:// script URL or <script src=\"...\"> snippet.");
  }

  if (parsed.protocol !== "https:") {
    throw new Error("Social Bar script URL must use https://.");
  }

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
    throw new Error("Social Bar script URL must point to a public external domain.");
  }

  return parsed.toString().slice(0, 500);
}

function validateAndSanitizeAdPayload(body: any, existing?: Advertisement): Omit<Advertisement, "id" | "impressions" | "clicks" | "createdAt" | "updatedAt"> {
  const name = typeof body.name === "string" ? body.name.trim().slice(0, 120) : (existing?.name || "");
  if (!name) throw new Error("Advertisement name is required.");

  const type: AdType = AD_TYPES.has(body.type) ? body.type : (existing?.type || "image_banner");
  const placement: AdPlacementId = AD_PLACEMENTS.has(body.placement) ? body.placement : (existing?.placement || "below_downloader");
  const adSize: AdSizePreset = AD_SIZE_PRESETS.has(body.adSize) ? body.adSize : (existing?.adSize || "auto");

  const parsedCustomWidth =
    body.customWidth === undefined
      ? existing?.customWidth
      : Number(body.customWidth) > 0
      ? Math.min(1200, Math.max(120, Math.round(Number(body.customWidth))))
      : undefined;

  const parsedCustomHeight =
    body.customHeight === undefined
      ? existing?.customHeight
      : Number(body.customHeight) > 0
      ? Math.min(600, Math.max(40, Math.round(Number(body.customHeight))))
      : undefined;

  const imageUrl = typeof body.imageUrl === "string" ? body.imageUrl.trim().slice(0, 360000) : (existing?.imageUrl || "");
  if (imageUrl && !isSafeImageUrl(imageUrl)) {
    throw new Error("Banner image URL must be a safe http(s) URL or uploaded asset path.");
  }

  const destinationUrl = typeof body.destinationUrl === "string" ? body.destinationUrl.trim().slice(0, 500) : (existing?.destinationUrl || "");
  if (destinationUrl && !isSafeHttpUrl(destinationUrl)) {
    throw new Error("Destination URL must start with http:// or https://.");
  }

  const htmlCode = typeof body.htmlCode === "string" ? sanitizeAdHtml(body.htmlCode) : (existing?.htmlCode || "");
  const scriptUrl = typeof body.scriptUrl === "string"
    ? sanitizeSocialBarScriptUrl(body.scriptUrl)
    : (existing?.scriptUrl || "");

  const socialBarBadge = typeof body.socialBarBadge === "string"
    ? body.socialBarBadge.trim().slice(0, 24)
    : (existing?.socialBarBadge || "Sponsored");

  const rawPos = body.socialBarPosition;
  const socialBarPosition: "bottom_right" | "bottom_left" | "bottom_center" =
    rawPos === "bottom_left" || rawPos === "bottom_center" || rawPos === "bottom_right"
      ? rawPos
      : (existing?.socialBarPosition || "bottom_right");

  const adsenseClient = typeof body.adsenseClient === "string" ? body.adsenseClient.trim().slice(0, 40) : (existing?.adsenseClient || "");
  if (adsenseClient && !/^ca-pub-\d{8,22}$/.test(adsenseClient)) {
    throw new Error("AdSense Publisher ID must look like ca-pub-0000000000000000.");
  }

  const adsenseSlot = typeof body.adsenseSlot === "string" ? body.adsenseSlot.trim().slice(0, 24) : (existing?.adsenseSlot || "");
  if (adsenseSlot && !/^\d{5,18}$/.test(adsenseSlot)) {
    throw new Error("AdSense Slot ID must be numeric.");
  }

  return {
    name,
    type,
    placement,
    adSize,
    customWidth: parsedCustomWidth,
    customHeight: parsedCustomHeight,
    imageUrl,
    destinationUrl,
    htmlCode,
    scriptUrl,
    socialBarBadge,
    socialBarPosition,
    adsenseClient,
    adsenseSlot,
    textTitle: typeof body.textTitle === "string" ? body.textTitle.trim().slice(0, 120) : (existing?.textTitle || ""),
    textBody: typeof body.textBody === "string" ? body.textBody.trim().slice(0, 280) : (existing?.textBody || ""),
    textCta: typeof body.textCta === "string" ? body.textCta.trim().slice(0, 40) : (existing?.textCta || ""),
    desktopVisible: typeof body.desktopVisible === "boolean" ? body.desktopVisible : (existing?.desktopVisible ?? true),
    mobileVisible: typeof body.mobileVisible === "boolean" ? body.mobileVisible : (existing?.mobileVisible ?? true),
    startDate: typeof body.startDate === "string" ? body.startDate.trim().slice(0, 16) : (existing?.startDate || ""),
    endDate: typeof body.endDate === "string" ? body.endDate.trim().slice(0, 16) : (existing?.endDate || ""),
    enabled: typeof body.enabled === "boolean" ? body.enabled : (existing?.enabled ?? true),
    priority: typeof body.priority === "number" ? Math.min(100, Math.max(1, Math.round(body.priority))) : (existing?.priority ?? 10),
  };
}

app.post("/api/admin/ads", requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const clean = validateAndSanitizeAdPayload(req.body || {});
    const now = Date.now();
    const ad: Advertisement = {
      id: `ad_${now}_${Math.random().toString(36).slice(2, 7)}`,
      ...clean,
      impressions: 0,
      clicks: 0,
      createdAt: now,
      updatedAt: now,
    };
    await store.addAd(ad);
    await store.addAuditLog({
      adminEmail: req.adminEmail || "admin",
      action: "AD_CREATED",
      target: ad.name,
      details: `Created ${ad.type} ad at ${ad.placement}.`,
      maskedIp: maskIp(getClientIp(req)),
    });
    res.json({ ad, ads: store.getAds(), cloudState: store.exportCloudState() });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || "Invalid advertisement payload." });
  }
});

app.put("/api/admin/ads/:id", requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  const existing = store.getAds().find((a) => a.id === req.params.id);
  if (!existing) {
    res.status(404).json({ error: "Advertisement not found." });
    return;
  }
  try {
    const clean = validateAndSanitizeAdPayload(req.body || {}, existing);
    const updated = await store.updateAd(existing.id, clean);
    await store.addAuditLog({
      adminEmail: req.adminEmail || "admin",
      action: "AD_UPDATED",
      target: clean.name,
      details: `Updated ad (${clean.placement}, enabled=${clean.enabled}).`,
      maskedIp: maskIp(getClientIp(req)),
    });
    res.json({ ad: updated, ads: store.getAds(), cloudState: store.exportCloudState() });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || "Invalid advertisement payload." });
  }
});

app.delete("/api/admin/ads/:id", requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  const existing = store.getAds().find((a) => a.id === req.params.id);
  const ok = await store.deleteAd(req.params.id);
  if (!ok) {
    res.status(404).json({ error: "Advertisement not found." });
    return;
  }
  await store.addAuditLog({
    adminEmail: req.adminEmail || "admin",
    action: "AD_DELETED",
    target: existing?.name || req.params.id,
    details: "Deleted advertisement.",
    maskedIp: maskIp(getClientIp(req)),
  });
  res.json({ ok: true, deletedId: req.params.id, ads: store.getAds(), cloudState: store.exportCloudState() });
});

app.get("/api/admin/homepage", requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
  res.json({ homepage: store.getHomepage() });
});

app.put("/api/admin/homepage", requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  const body = req.body?.homepage || req.body;
  if (!body || typeof body !== "object") {
    res.status(400).json({ error: "Invalid homepage payload." });
    return;
  }
  const current = store.getHomepage();
  const validSections = new Set<HomepageSectionId>(["hero", "platforms", "howItWorks", "features", "faq", "aboutContact"]);
  const validBg = new Set<SectionBackgroundStyle>(["default", "grid", "subtle", "accent"]);

  let sectionOrder: HomepageSectionId[] = current.sectionOrder;
  if (Array.isArray(body.sectionOrder)) {
    const filtered: HomepageSectionId[] = body.sectionOrder.filter(
      (s: unknown): s is HomepageSectionId => typeof s === "string" && validSections.has(s as HomepageSectionId)
    );
    const unique: HomepageSectionId[] = Array.from(new Set<HomepageSectionId>(filtered));
    for (const s of validSections) {
      if (!unique.includes(s)) unique.push(s);
    }
    sectionOrder = unique;
  }

  const pickBg = (val: any, fallback: SectionBackgroundStyle): SectionBackgroundStyle =>
    validBg.has(val) ? val : fallback;

  const heroBgUrl =
    typeof body.hero?.backgroundImageUrl === "string"
      ? (body.hero.backgroundImageUrl.trim() === "" || isSafeImageUrl(body.hero.backgroundImageUrl)
          ? body.hero.backgroundImageUrl.trim().slice(0, 360000)
          : current.hero.backgroundImageUrl)
      : current.hero.backgroundImageUrl;

  const next: HomepageBuilderConfig = {
    sectionOrder,
    hero: {
      enabled: typeof body.hero?.enabled === "boolean" ? body.hero.enabled : current.hero.enabled,
      headline: typeof body.hero?.headline === "string" && body.hero.headline.trim() ? body.hero.headline.trim().slice(0, 120) : current.hero.headline,
      subtitle: typeof body.hero?.subtitle === "string" ? body.hero.subtitle.trim().slice(0, 300) : current.hero.subtitle,
      buttonText: typeof body.hero?.buttonText === "string" && body.hero.buttonText.trim() ? body.hero.buttonText.trim().slice(0, 32) : current.hero.buttonText,
      backgroundStyle: pickBg(body.hero?.backgroundStyle, current.hero.backgroundStyle),
      backgroundImageUrl: heroBgUrl,
    },
    downloader: {
      enabled: typeof body.downloader?.enabled === "boolean" ? body.downloader.enabled : current.downloader.enabled,
      placeholder: typeof body.downloader?.placeholder === "string" ? body.downloader.placeholder.trim().slice(0, 180) : current.downloader.placeholder,
      helperText: typeof body.downloader?.helperText === "string" ? body.downloader.helperText.trim().slice(0, 200) : current.downloader.helperText,
    },
    platforms: {
      enabled: typeof body.platforms?.enabled === "boolean" ? body.platforms.enabled : current.platforms.enabled,
      title: typeof body.platforms?.title === "string" && body.platforms.title.trim() ? body.platforms.title.trim().slice(0, 100) : current.platforms.title,
      subtitle: typeof body.platforms?.subtitle === "string" ? body.platforms.subtitle.trim().slice(0, 240) : current.platforms.subtitle,
      backgroundStyle: pickBg(body.platforms?.backgroundStyle, current.platforms.backgroundStyle),
    },
    howItWorks: {
      enabled: typeof body.howItWorks?.enabled === "boolean" ? body.howItWorks.enabled : current.howItWorks.enabled,
      title: typeof body.howItWorks?.title === "string" && body.howItWorks.title.trim() ? body.howItWorks.title.trim().slice(0, 100) : current.howItWorks.title,
      subtitle: typeof body.howItWorks?.subtitle === "string" ? body.howItWorks.subtitle.trim().slice(0, 240) : current.howItWorks.subtitle,
      backgroundStyle: pickBg(body.howItWorks?.backgroundStyle, current.howItWorks.backgroundStyle),
      steps: Array.isArray(body.howItWorks?.steps)
        ? body.howItWorks.steps.slice(0, 6).map((st: any) => ({
            title: String(st?.title || "").trim().slice(0, 80),
            description: String(st?.description || "").trim().slice(0, 240),
          }))
        : current.howItWorks.steps,
    },
    features: {
      enabled: typeof body.features?.enabled === "boolean" ? body.features.enabled : current.features.enabled,
      title: typeof body.features?.title === "string" && body.features.title.trim() ? body.features.title.trim().slice(0, 100) : current.features.title,
      subtitle: typeof body.features?.subtitle === "string" ? body.features.subtitle.trim().slice(0, 240) : current.features.subtitle,
      backgroundStyle: pickBg(body.features?.backgroundStyle, current.features.backgroundStyle),
      items: Array.isArray(body.features?.items)
        ? body.features.items.slice(0, 9).map((it: any) => ({
            title: String(it?.title || "").trim().slice(0, 80),
            description: String(it?.description || "").trim().slice(0, 240),
          }))
        : current.features.items,
    },
    faq: {
      enabled: typeof body.faq?.enabled === "boolean" ? body.faq.enabled : current.faq.enabled,
      title: typeof body.faq?.title === "string" && body.faq.title.trim() ? body.faq.title.trim().slice(0, 100) : current.faq.title,
      subtitle: typeof body.faq?.subtitle === "string" ? body.faq.subtitle.trim().slice(0, 240) : current.faq.subtitle,
      backgroundStyle: pickBg(body.faq?.backgroundStyle, current.faq.backgroundStyle),
    },
    aboutContact: {
      enabled: typeof body.aboutContact?.enabled === "boolean" ? body.aboutContact.enabled : current.aboutContact.enabled,
      title: typeof body.aboutContact?.title === "string" && body.aboutContact.title.trim() ? body.aboutContact.title.trim().slice(0, 100) : current.aboutContact.title,
      backgroundStyle: pickBg(body.aboutContact?.backgroundStyle, current.aboutContact.backgroundStyle),
    },
    footer: {
      enabled: typeof body.footer?.enabled === "boolean" ? body.footer.enabled : current.footer.enabled,
      backgroundStyle: pickBg(body.footer?.backgroundStyle, current.footer.backgroundStyle),
    },
  };

  await store.updateHomepage(next);
  await store.addAuditLog({
    adminEmail: req.adminEmail || "admin",
    action: "HOMEPAGE_UPDATED",
    target: "homepage_builder",
    details: `Updated homepage builder (${next.sectionOrder.join(" -> ")}).`,
    maskedIp: maskIp(getClientIp(req)),
  });
  res.json({ homepage: next });
});

app.get("/api/admin/theme", requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
  res.json({ theme: store.getTheme() });
});

app.put("/api/admin/theme", requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  const body = req.body?.theme || req.body;
  if (!body || typeof body !== "object") {
    res.status(400).json({ error: "Invalid theme payload." });
    return;
  }
  const current = store.getTheme();
  const allowedRadii = new Set(["none", "sm", "md", "lg", "xl", "2xl"]);
  const allowedFonts = new Set(["Plus Jakarta Sans", "DM Sans", "Manrope", "Outfit"]);
  const allowedBtnStyles = new Set(["solid", "outline", "soft"]);
  const allowedHeaderStyles = new Set(["glass", "solid", "minimal"]);
  const allowedFooterStyles = new Set(["standard", "compact", "minimal"]);

  const next: ThemeConfig = {
    primaryColor: isValidHexColor(body.primaryColor) ? body.primaryColor.trim() : current.primaryColor,
    secondaryColor: isValidHexColor(body.secondaryColor) ? body.secondaryColor.trim() : current.secondaryColor,
    backgroundColor: isValidHexColor(body.backgroundColor) ? body.backgroundColor.trim() : current.backgroundColor,
    cardColor: isValidHexColor(body.cardColor) ? body.cardColor.trim() : current.cardColor,
    textColor: isValidHexColor(body.textColor) ? body.textColor.trim() : current.textColor,
    buttonColor: isValidHexColor(body.buttonColor) ? body.buttonColor.trim() : current.buttonColor,
    borderRadius: allowedRadii.has(body.borderRadius) ? body.borderRadius : current.borderRadius,
    fontFamily: allowedFonts.has(body.fontFamily) ? body.fontFamily : current.fontFamily,
    buttonStyle: allowedBtnStyles.has(body.buttonStyle) ? body.buttonStyle : current.buttonStyle,
    headerAppearance: allowedHeaderStyles.has(body.headerAppearance) ? body.headerAppearance : current.headerAppearance,
    footerAppearance: allowedFooterStyles.has(body.footerAppearance) ? body.footerAppearance : current.footerAppearance,
    defaultMode: body.defaultMode === "light" || body.defaultMode === "dark" ? body.defaultMode : current.defaultMode,
  };

  await store.updateTheme(next);
  await store.addAuditLog({
    adminEmail: req.adminEmail || "admin",
    action: "THEME_UPDATED",
    target: "theme_customizer",
    details: `Updated theme (primary=${next.primaryColor}, font=${next.fontFamily}, mode=${next.defaultMode}).`,
    maskedIp: maskIp(getClientIp(req)),
  });
  res.json({ theme: next });
});

app.get("/api/admin/seo", requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
  res.json({ seo: store.getSeo() });
});

app.put("/api/admin/seo", requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  const body = req.body?.seo || req.body;
  if (!body || typeof body !== "object") {
    res.status(400).json({ error: "Invalid SEO payload." });
    return;
  }
  const current = store.getSeo();
  const allowedFreq = new Set(["daily", "weekly", "monthly"]);
  const next: SeoConfig = {
    metaTitle: typeof body.metaTitle === "string" && body.metaTitle.trim() ? body.metaTitle.trim().slice(0, 120) : current.metaTitle,
    metaDescription: typeof body.metaDescription === "string" ? body.metaDescription.trim().slice(0, 320) : current.metaDescription,
    keywords: typeof body.keywords === "string" ? body.keywords.trim().slice(0, 400) : current.keywords,
    ogTitle: typeof body.ogTitle === "string" ? body.ogTitle.trim().slice(0, 120) : current.ogTitle,
    ogDescription: typeof body.ogDescription === "string" ? body.ogDescription.trim().slice(0, 320) : current.ogDescription,
    ogImage: typeof body.ogImage === "string" && (body.ogImage.trim() === "" || isSafeImageUrl(body.ogImage)) ? body.ogImage.trim().slice(0, 360000) : current.ogImage,
    robotsIndex: typeof body.robotsIndex === "boolean" ? body.robotsIndex : current.robotsIndex,
    robotsFollow: typeof body.robotsFollow === "boolean" ? body.robotsFollow : current.robotsFollow,
    sitemapEnabled: typeof body.sitemapEnabled === "boolean" ? body.sitemapEnabled : current.sitemapEnabled,
    sitemapChangeFreq: allowedFreq.has(body.sitemapChangeFreq) ? body.sitemapChangeFreq : current.sitemapChangeFreq,
  };

  await store.updateSeo(next);
  await store.addAuditLog({
    adminEmail: req.adminEmail || "admin",
    action: "SEO_UPDATED",
    target: "seo_settings",
    details: `Updated SEO metadata (index=${next.robotsIndex}, sitemap=${next.sitemapEnabled}).`,
    maskedIp: maskIp(getClientIp(req)),
  });
  res.json({ seo: next });
});

app.get("/api/admin/content", requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
  res.json({ content: store.getContent() });
});

app.put("/api/admin/content", requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  const body = req.body?.content || req.body;
  if (!body || typeof body !== "object") {
    res.status(400).json({ error: "Invalid content payload." });
    return;
  }

  const current = store.getContent();
  const next: ContentSettings = {
    faqs: Array.isArray(body.faqs)
      ? body.faqs
          .filter((f: any) => f && typeof f.question === "string" && typeof f.answer === "string")
          .slice(0, 40)
          .map((f: any, idx: number) => ({
            id: typeof f.id === "string" && f.id.trim() ? f.id.trim().slice(0, 64) : `faq-${idx + 1}`,
            question: f.question.trim().slice(0, 240),
            answer: f.answer.trim().slice(0, 1500),
            order: idx + 1,
          }))
      : current.faqs,
    aboutUs: body.aboutUs
      ? {
          title: String(body.aboutUs.title || current.aboutUs.title).trim().slice(0, 160),
          summary: String(body.aboutUs.summary || current.aboutUs.summary).trim().slice(0, 1000),
          mission: String(body.aboutUs.mission || current.aboutUs.mission).trim().slice(0, 600),
          principles: Array.isArray(body.aboutUs.principles)
            ? body.aboutUs.principles.slice(0, 6).map((p: any) => ({
                title: String(p?.title || "").trim().slice(0, 100),
                description: String(p?.description || "").trim().slice(0, 400),
              }))
            : current.aboutUs.principles,
        }
      : current.aboutUs,
    privacyPolicy: body.privacyPolicy
      ? {
          updatedAt: String(body.privacyPolicy.updatedAt || current.privacyPolicy.updatedAt).slice(0, 32),
          sections: Array.isArray(body.privacyPolicy.sections)
            ? body.privacyPolicy.sections.slice(0, 20).map((s: any) => ({
                heading: String(s?.heading || "").trim().slice(0, 160),
                body: String(s?.body || "").trim().slice(0, 2000),
              }))
            : current.privacyPolicy.sections,
        }
      : current.privacyPolicy,
    termsOfService: body.termsOfService
      ? {
          updatedAt: String(body.termsOfService.updatedAt || current.termsOfService.updatedAt).slice(0, 32),
          sections: Array.isArray(body.termsOfService.sections)
            ? body.termsOfService.sections.slice(0, 20).map((s: any) => ({
                heading: String(s?.heading || "").trim().slice(0, 160),
                body: String(s?.body || "").trim().slice(0, 2000),
              }))
            : current.termsOfService.sections,
        }
      : current.termsOfService,
    contactInfo: body.contactInfo
      ? {
          email: String(body.contactInfo.email || current.contactInfo.email).trim().slice(0, 140),
          responseTime: String(body.contactInfo.responseTime || current.contactInfo.responseTime).trim().slice(0, 140),
          copyrightNotice: String(body.contactInfo.copyrightNotice || current.contactInfo.copyrightNotice).trim().slice(0, 400),
        }
      : current.contactInfo,
  };

  await store.updateContent(next);

  await store.addAuditLog({
    adminEmail: req.adminEmail || "admin",
    action: "CONTENT_UPDATED",
    target: "cms_content",
    details: `Updated CMS content (${next.faqs.length} FAQs, legal & about sections).`,
    maskedIp: maskIp(getClientIp(req)),
  });

  res.json({ content: next });
});

app.get("/api/admin/analytics", requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
  const downloads = store.getDownloads();
  const platforms = store.getPlatforms();

  // Daily (last 14 days)
  const dailyMap = new Map<string, { success: number; failed: number }>();
  const today = new Date();
  for (let i = 13; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(today.getDate() - i);
    const key = d.toISOString().slice(0, 10);
    dailyMap.set(key, { success: 0, failed: 0 });
  }

  for (const dl of downloads) {
    const ts = Number(dl.timestamp);
    if (!Number.isFinite(ts) || ts <= 0) continue;
    const key = new Date(ts).toISOString().slice(0, 10);
    const bucket = dailyMap.get(key);
    if (bucket) {
      if (dl.status === "success") bucket.success += 1;
      else bucket.failed += 1;
    }
  }

  const daily = Array.from(dailyMap.entries()).map(([key, counts]) => ({
    label: key.slice(5),
    success: counts.success,
    failed: counts.failed,
    total: counts.success + counts.failed,
  }));

  // Weekly (last 8 weeks)
  const weekly: AnalyticsReport["weekly"] = [];
  for (let w = 7; w >= 0; w--) {
    const end = new Date(today);
    end.setHours(23, 59, 59, 999);
    end.setDate(today.getDate() - w * 7);
    const start = new Date(end);
    start.setDate(end.getDate() - 6);
    start.setHours(0, 0, 0, 0);

    const startMs = start.getTime();
    const endMs = end.getTime();
    let success = 0;
    let failed = 0;
    for (const dl of downloads) {
      const ts = Number(dl.timestamp);
      if (Number.isFinite(ts) && ts >= startMs && ts <= endMs) {
        if (dl.status === "success") success += 1;
        else failed += 1;
      }
    }
    weekly.push({
      label: `${start.getMonth() + 1}/${start.getDate()}`,
      success,
      failed,
      total: success + failed,
    });
  }

  // Monthly (last 6 months)
  const monthly: AnalyticsReport["monthly"] = [];
  for (let m = 5; m >= 0; m--) {
    const ref = new Date(today.getFullYear(), today.getMonth() - m, 1);
    const year = ref.getFullYear();
    const month = ref.getMonth();
    const label = ref.toLocaleString("en-US", { month: "short" });
    let success = 0;
    let failed = 0;
    for (const dl of downloads) {
      const ts = Number(dl.timestamp);
      if (!Number.isFinite(ts) || ts <= 0) continue;
      const dt = new Date(ts);
      if (dt.getFullYear() === year && dt.getMonth() === month) {
        if (dl.status === "success") success += 1;
        else failed += 1;
      }
    }
    monthly.push({ label, success, failed, total: success + failed });
  }

  // Per-platform
  const platformStats = platforms.map((p) => {
    const matching = downloads.filter((d) => d.platform === p.id);
    const success = matching.filter((d) => d.status === "success").length;
    const failed = matching.filter((d) => d.status === "failed").length;
    return {
      id: p.id,
      name: p.displayName,
      success,
      failed,
      total: success + failed,
    };
  });

  const total = downloads.length;
  const successTotal = downloads.filter((d) => d.status === "success").length;
  const failedTotal = total - successTotal;

  const ads = store.getAds();
  const todayStr = new Date().toISOString().slice(0, 10);
  let totalAdImpressions = 0;
  let totalAdClicks = 0;
  const adPerformance = ads.map((ad) => {
    const impressions = Number(ad.impressions || 0);
    const clicks = Number(ad.clicks || 0);
    totalAdImpressions += impressions;
    totalAdClicks += clicks;
    return {
      id: ad.id,
      name: ad.name,
      placement: ad.placement,
      impressions,
      clicks,
      ctr: impressions > 0 ? Number(((clicks / impressions) * 100).toFixed(2)) : 0,
      enabled: ad.enabled,
      expired: isAdExpired(ad, todayStr),
    };
  });

  const visitorSummary = store.getVisitorAnalyticsSummary();

  const report: AnalyticsReport = {
    visitorStats: {
      activeVisitors: visitorSummary.activeVisitors,
      totalVisitors: visitorSummary.totalVisitors,
      uniqueVisitors: visitorSummary.uniqueVisitors,
      totalPageViews: visitorSummary.totalPageViews,
      today: {
        visitors: visitorSummary.dailyVisitors,
        uniqueVisitors: visitorSummary.todayUniqueVisitors,
        pageViews: visitorSummary.todayPageViews,
      },
      last7Days: {
        visitors: visitorSummary.last7DaysVisitors,
        uniqueVisitors: visitorSummary.last7DaysUniqueVisitors,
        pageViews: visitorSummary.last7DaysPageViews,
      },
      last30Days: {
        visitors: visitorSummary.last30DaysVisitors,
        uniqueVisitors: visitorSummary.last30DaysUniqueVisitors,
        pageViews: visitorSummary.last30DaysPageViews,
      },
    },
    visitorDaily30d: visitorSummary.timeline30d,
    daily,
    weekly,
    monthly,
    platforms: platformStats,
    summary: {
      total,
      success: successTotal,
      failed: failedTotal,
      successRate: total > 0 ? Math.round((successTotal / total) * 100) : 0,
    },
    adPerformance,
    totalAdImpressions,
    totalAdClicks,
  };

  res.json(report);
});

app.get("/api/admin/contacts", requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 15));
  const items = store.getContacts();
  const total = items.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const safePage = Math.min(page, totalPages);
  const start = (safePage - 1) * limit;

  res.json({
    items: items.slice(start, start + limit),
    total,
    page: safePage,
    totalPages,
  });
});

app.patch("/api/admin/contacts/:id", requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  const { id } = req.params;
  const { status } = req.body || {};
  if (status !== "open" && status !== "resolved") {
    res.status(400).json({ error: "Status must be 'open' or 'resolved'." });
    return;
  }
  const updated = await store.updateContactStatus(id, status);
  if (!updated) {
    res.status(404).json({ error: "Contact message not found." });
    return;
  }
  await store.addAuditLog({
    adminEmail: req.adminEmail || "admin",
    action: "CONTACT_STATUS_UPDATED",
    target: id,
    details: `Marked contact submission as ${status}.`,
    maskedIp: maskIp(getClientIp(req)),
  });
  res.json({ contact: updated });
});

app.delete("/api/admin/contacts/:id", requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  const { id } = req.params;
  const deleted = await store.deleteContact(id);
  if (!deleted) {
    res.status(404).json({ error: "Contact message not found." });
    return;
  }
  await store.addAuditLog({
    adminEmail: req.adminEmail || "admin",
    action: "CONTACT_DELETED",
    target: id,
    details: "Deleted contact submission.",
    maskedIp: maskIp(getClientIp(req)),
  });
  res.json({ ok: true });
});

app.get("/api/admin/audit-logs", requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
  const items = store.getAuditLogs();
  const total = items.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const safePage = Math.min(page, totalPages);
  const start = (safePage - 1) * limit;

  res.json({
    items: items.slice(start, start + limit),
    total,
    page: safePage,
    totalPages,
  });
});

app.all("/api/*", (_req: Request, res: Response) => {
  res.status(404).json({ error: "API endpoint not found." });
});

// -----------------------------------------------------------------------------
// VITE MIDDLEWARE / PRODUCTION SPA FALLBACK
// -----------------------------------------------------------------------------

async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(
      express.static(distPath, {
        setHeaders: (res, filePath) => {
          if (filePath.endsWith("index.html") || filePath.endsWith("sw.js")) {
            res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
          }
        },
      })
    );
    app.get("*", (_req, res) => {
      res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`VILO server running on port ${PORT}`);
  });
}

const IS_SERVERLESS_RUNTIME = Boolean(
  process.env.VERCEL ||
    process.env.VERCEL_ENV ||
    process.env.NETLIFY ||
    process.env.LAMBDA_TASK_ROOT ||
    process.env.AWS_LAMBDA_FUNCTION_NAME ||
    process.env.FUNCTIONS_SIGNATURE
);

if (!IS_SERVERLESS_RUNTIME) {
  startServer();
}

export { app };
