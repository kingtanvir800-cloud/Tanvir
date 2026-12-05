import { execFile } from "child_process";
import { promisify } from "util";
import net from "net";
import type { ExtractedVideo, PlatformId, QualityOption } from "../src/types";

const execFilePromise = promisify(execFile);

const REQUEST_TIMEOUT_MS = 12000;

const PLATFORM_HOSTS: Record<PlatformId, string[]> = {
  tiktok: ["tiktok.com", "vm.tiktok.com", "vt.tiktok.com", "m.tiktok.com"],
  instagram: ["instagram.com", "instagr.am"],
  youtube: ["youtube.com", "youtu.be", "music.youtube.com"],
  facebook: ["facebook.com", "fb.watch", "fb.com"],
  twitter: ["twitter.com", "x.com"],
  vimeo: ["vimeo.com", "player.vimeo.com"],
};

export function isPrivateOrLoopbackHost(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    lower === "localhost" ||
    lower === "0.0.0.0" ||
    lower === "::1" ||
    lower === "metadata.google.internal" ||
    lower.endsWith(".local") ||
    lower.endsWith(".internal")
  ) {
    return true;
  }

  if (net.isIPv4(lower)) {
    const octets = lower.split(".").map((n) => Number(n));
    if (octets[0] === 10) return true;
    if (octets[0] === 127) return true;
    if (octets[0] === 0) return true;
    if (octets[0] === 169 && octets[1] === 254) return true;
    if (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) return true;
    if (octets[0] === 192 && octets[1] === 168) return true;
    if (octets[0] === 100 && octets[1] >= 64 && octets[1] <= 127) return true;
  }

  if (net.isIPv6(lower)) {
    if (
      lower === "::1" ||
      lower.startsWith("fc") ||
      lower.startsWith("fd") ||
      lower.startsWith("fe80") ||
      lower.startsWith("::ffff:127.") ||
      lower.startsWith("::ffff:10.") ||
      lower.startsWith("::ffff:192.168.") ||
      lower.startsWith("::ffff:169.254.")
    ) {
      return true;
    }
  }

  return false;
}

export function validateAndDetectUrl(rawUrl: string): {
  valid: boolean;
  normalizedUrl?: string;
  platform?: PlatformId;
  hostname?: string;
  error?: string;
} {
  const trimmed = (rawUrl || "").trim();
  if (!trimmed || trimmed.length > 2048) {
    return { valid: false, error: "Please enter a valid video URL." };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, error: "The provided link is not a valid URL. Include https:// at the beginning." };
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { valid: false, error: "Only http and https URLs are supported." };
  }

  if (isPrivateOrLoopbackHost(parsed.hostname)) {
    return { valid: false, error: "Private or local network URLs are not permitted." };
  }

  const host = parsed.hostname
    .toLowerCase()
    .replace(/^www\./, "")
    .replace(/^m\./, "")
    .replace(/^mbasic\./, "")
    .replace(/^touch\./, "")
    .replace(/^mobile\./, "")
    .replace(/^web\./, "")
    .replace(/^lm\./, "")
    .replace(/^l\./, "");

  for (const [platformId, hosts] of Object.entries(PLATFORM_HOSTS) as Array<[PlatformId, string[]]>) {
    if (hosts.some((allowed) => host === allowed || host.endsWith(`.${allowed}`))) {
      return {
        valid: true,
        normalizedUrl: parsed.toString(),
        platform: platformId,
        hostname: parsed.hostname,
      };
    }
  }

  return {
    valid: false,
    error: "Unsupported platform URL. Supported platforms: Facebook, Instagram, TikTok, YouTube, X (Twitter), and Vimeo.",
  };
}

export function isSafeRemoteMediaUrl(rawUrl: string): { valid: boolean; parsed?: URL } {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return { valid: false };
    }
    if (isPrivateOrLoopbackHost(parsed.hostname)) {
      return { valid: false };
    }
    return { valid: true, parsed };
  } catch {
    return { valid: false };
  }
}

async function fetchWithTimeout(url: string, init: RequestInit = {}, timeoutMs = REQUEST_TIMEOUT_MS): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function formatDuration(seconds: unknown): string | undefined {
  const num = Number(seconds);
  if (!Number.isFinite(num) || num <= 0) return undefined;
  const hrs = Math.floor(num / 3600);
  const mins = Math.floor((num % 3600) / 60);
  const secs = Math.round(num % 60);
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

function formatBytes(bytes: unknown): string | undefined {
  const num = Number(bytes);
  if (!Number.isFinite(num) || num <= 0) return undefined;
  if (num >= 1024 * 1024) {
    return `${(num / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${Math.round(num / 1024)} KB`;
}

// -----------------------------------------------------------------------------
// 1. X (Twitter) Extraction via public FxTwitter API
// -----------------------------------------------------------------------------
async function extractTwitter(url: string): Promise<ExtractedVideo> {
  const parsed = new URL(url);
  const match = parsed.pathname.match(/\/([^/]+)\/status\/(\d+)/i);
  if (!match) {
    throw new Error("Could not locate a valid X (Twitter) status ID in this URL.");
  }
  const [, handle, statusId] = match;
  const apiUrl = `https://api.fxtwitter.com/${encodeURIComponent(handle)}/status/${encodeURIComponent(statusId)}`;

  const res = await fetchWithTimeout(apiUrl, {
    headers: { "User-Agent": "VILO-Media-Extractor/1.0" },
  });

  if (res.status === 404) {
    throw new Error("This post was not found or may have been deleted or set to private.");
  }
  if (!res.ok) {
    throw new Error(`Upstream X service responded with status ${res.status}.`);
  }

  const json = (await res.json()) as any;
  const tweet = json?.tweet;
  if (!tweet) {
    throw new Error("Post details could not be retrieved.");
  }

  const videos = tweet?.media?.videos;
  if (!Array.isArray(videos) || videos.length === 0) {
    throw new Error("This X post does not contain a downloadable video.");
  }

  const primaryVideo = videos[0];
  const variants: any[] = Array.isArray(primaryVideo.variants) ? primaryVideo.variants : [];
  const mp4Variants = variants
    .filter((v) => v?.url && (v.content_type === "video/mp4" || String(v.url).includes(".mp4")))
    .sort((a, b) => (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0));

  const qualityOptions: QualityOption[] = [];
  const seenUrls = new Set<string>();

  if (mp4Variants.length > 0) {
    for (let i = 0; i < mp4Variants.length; i++) {
      const v = mp4Variants[i];
      if (!seenUrls.has(v.url)) {
        seenUrls.add(v.url);
        const resMatch = String(v.url).match(/\/(\d+x\d+)\//);
        const resolution = resMatch ? resMatch[1] : `Variant ${i + 1}`;
        const kbps = v.bitrate ? `${Math.round(Number(v.bitrate) / 1000)} kbps` : undefined;
        qualityOptions.push({
          id: `tw_${i}`,
          label: `MP4 · ${resolution}`,
          format: "MP4",
          quality: resolution,
          size: kbps,
          hasAudio: true,
          hasVideo: true,
          url: v.url,
        });
      }
    }
  } else if (primaryVideo.url) {
    qualityOptions.push({
      id: "tw_0",
      label: "MP4 · Standard",
      format: "MP4",
      quality: "Standard",
      hasAudio: true,
      hasVideo: true,
      url: primaryVideo.url,
    });
  }

  if (qualityOptions.length === 0) {
    throw new Error("No downloadable MP4 streams were provided for this X post.");
  }

  return {
    platform: "twitter",
    platformName: "X (Twitter)",
    title: (tweet.text || `Post by @${tweet.author?.screen_name || handle}`).slice(0, 180),
    creator: tweet.author?.screen_name ? `@${tweet.author.screen_name}` : `@${handle}`,
    duration: formatDuration(primaryVideo.duration),
    thumbnail: primaryVideo.thumbnail_url || undefined,
    sourceUrl: url,
    qualityOptions,
  };
}

// -----------------------------------------------------------------------------
// 2. Vimeo Extraction via Vimeo Player Config & oEmbed
// -----------------------------------------------------------------------------
async function extractVimeo(url: string): Promise<ExtractedVideo> {
  const parsed = new URL(url);
  const idMatch = parsed.pathname.match(/\/(\d+)(?:\/|$)/);
  if (!idMatch) {
    throw new Error("Could not find a valid Vimeo video ID in this URL.");
  }
  const videoId = idMatch[1];

  const [oembedRes, configRes] = await Promise.allSettled([
    fetchWithTimeout(`https://vimeo.com/api/oembed.json?url=${encodeURIComponent(url)}`),
    fetchWithTimeout(`https://player.vimeo.com/video/${videoId}/config`, {
      headers: {
        "User-Agent": "Mozilla/5.0",
        Referer: "https://vimeo.com/",
      },
    }),
  ]);

  let title = `Vimeo Video #${videoId}`;
  let creator: string | undefined;
  let thumbnail: string | undefined;
  let duration: string | undefined;

  if (oembedRes.status === "fulfilled" && oembedRes.value.ok) {
    const oembed = (await oembedRes.value.json()) as any;
    if (oembed.title) title = oembed.title;
    if (oembed.author_name) creator = oembed.author_name;
    if (oembed.thumbnail_url) thumbnail = oembed.thumbnail_url;
    if (oembed.duration) duration = formatDuration(oembed.duration);
  }

  const qualityOptions: QualityOption[] = [];

  if (configRes.status === "fulfilled" && configRes.value.ok) {
    const cfg = (await configRes.value.json()) as any;
    if (cfg?.video?.title) title = cfg.video.title;
    if (cfg?.video?.owner?.name) creator = cfg.video.owner.name;
    if (cfg?.video?.thumbs?.base) thumbnail = cfg.video.thumbs.base;
    if (cfg?.video?.duration) duration = formatDuration(cfg.video.duration);

    const progressive = cfg?.request?.files?.progressive;
    if (Array.isArray(progressive)) {
      const sorted = [...progressive].sort((a, b) => (Number(b.height) || 0) - (Number(a.height) || 0));
      sorted.forEach((p, idx) => {
        if (p?.url) {
          const q = p.quality || (p.height ? `${p.height}p` : `Stream ${idx + 1}`);
          qualityOptions.push({
            id: `vimeo_${idx}`,
            label: `MP4 · ${q}`,
            format: "MP4",
            quality: q,
            hasAudio: true,
            hasVideo: true,
            url: p.url,
          });
        }
      });
    }
  }

  if (qualityOptions.length === 0) {
    throw new Error("This Vimeo video does not provide direct downloadable progressive MP4 streams (it may be private, domain-restricted, or HLS-only).");
  }

  return {
    platform: "vimeo",
    platformName: "Vimeo",
    title,
    creator,
    duration,
    thumbnail,
    sourceUrl: url,
    qualityOptions,
  };
}

// -----------------------------------------------------------------------------
// 2B. Direct Facebook Public Video Extraction (No API Key Required)
// -----------------------------------------------------------------------------
const FB_BROWSER_HEADERS: Record<string, string> = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
  "Sec-Fetch-Dest": "document",
  "Sec-Fetch-Mode": "navigate",
  "Sec-Fetch-Site": "none",
  "Sec-Fetch-User": "?1",
  "Upgrade-Insecure-Requests": "1",
};

function decodeFbJsonString(raw: string): string {
  if (!raw) return "";
  try {
    return JSON.parse(`"${raw}"`);
  } catch {
    return raw
      .replace(/\\\//g, "/")
      .replace(/\\u([0-9a-fA-F]{4})/g, (_m, hex) => String.fromCharCode(parseInt(hex, 16)))
      .replace(/&amp;/g, "&");
  }
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&#x([0-9a-fA-F]+);/gi, (_m, hex) => {
      const cp = parseInt(hex, 16);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : "";
    })
    .replace(/&#(\d+);/g, (_m, dec) => {
      const cp = parseInt(dec, 10);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : "";
    })
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#039;/g, "'");
}

function normalizeFacebookTargetUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase();
    // Unwrap l.facebook.com/l.php?u=...
    if ((host === "l.facebook.com" || host === "lm.facebook.com") && parsed.searchParams.get("u")) {
      const inner = parsed.searchParams.get("u")!;
      try {
        const innerParsed = new URL(inner);
        if (innerParsed.hostname.toLowerCase().includes("facebook.com") || innerParsed.hostname.toLowerCase().includes("fb.watch")) {
          return normalizeFacebookTargetUrl(innerParsed.toString());
        }
      } catch {
        // Ignore invalid inner url
      }
    }
    if (
      host === "m.facebook.com" ||
      host === "mbasic.facebook.com" ||
      host === "touch.facebook.com" ||
      host === "mobile.facebook.com" ||
      host === "web.facebook.com"
    ) {
      parsed.hostname = "www.facebook.com";
      return parsed.toString();
    }
    return parsed.toString();
  } catch {
    return rawUrl;
  }
}

function parseFacebookHtmlStreams(html: string, sourceUrl: string): {
  title: string;
  creator?: string;
  duration?: string;
  thumbnail?: string;
  qualityOptions: QualityOption[];
  isLoginGate: boolean;
} {
  const hdKeys = [
    "browser_native_hd_url",
    "playable_url_quality_hd",
    "hd_src_no_ratelimit",
    "hd_src",
  ];
  const sdKeys = [
    "browser_native_sd_url",
    "playable_url",
    "sd_src_no_ratelimit",
    "sd_src",
  ];

  const qualityOptions: QualityOption[] = [];
  const seenUrls = new Set<string>();

  const addMediaOption = (rawCandidate: string, label: string, quality: string, hasAudio = true) => {
    const decoded = decodeFbJsonString(rawCandidate).replace(/&amp;/g, "&").trim();
    if (!decoded || !decoded.startsWith("http")) return;
    const check = isSafeRemoteMediaUrl(decoded);
    if (!check.valid) return;
    if (seenUrls.has(decoded)) return;
    seenUrls.add(decoded);
    qualityOptions.push({
      id: `fb_${qualityOptions.length}`,
      label,
      format: "MP4",
      quality,
      hasAudio,
      hasVideo: true,
      url: decoded,
    });
  };

  for (const key of hdKeys) {
    const regex = new RegExp(`"${key}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)+)"`, "g");
    let m: RegExpExecArray | null;
    while ((m = regex.exec(html)) !== null) {
      if (m[1]) {
        addMediaOption(m[1], "MP4 · HD", "HD", true);
        break;
      }
    }
    if (qualityOptions.length > 0) break;
  }

  for (const key of sdKeys) {
    const regex = new RegExp(`"${key}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)+)"`, "g");
    let m: RegExpExecArray | null;
    while ((m = regex.exec(html)) !== null) {
      if (m[1]) {
        addMediaOption(m[1], "MP4 · Standard (SD)", "SD", true);
        break;
      }
    }
    if (qualityOptions.some((q) => q.quality === "SD")) break;
  }

  // Fallback to progressive/base URL inside dash representations only if no progressive HD/SD found
  if (qualityOptions.length === 0) {
    const baseUrlRegex = /<BaseURL>([^<]+)<\/BaseURL>/gi;
    const escapedDashRegex = /\\u003CBaseURL>([^<\\]+)\\u003C\/BaseURL>/gi;
    let m: RegExpExecArray | null;
    while ((m = baseUrlRegex.exec(html)) !== null) {
      const candidate = decodeHtmlEntities(m[1]).trim();
      if (candidate.includes(".mp4") && !candidate.includes("audio")) {
        addMediaOption(candidate, "MP4 · Video Only (DASH)", "DASH", false);
        break;
      }
    }
    if (qualityOptions.length === 0) {
      while ((m = escapedDashRegex.exec(html)) !== null) {
        const candidate = decodeFbJsonString(m[1]).replace(/&amp;/g, "&").trim();
        if (candidate.includes(".mp4") && !candidate.includes("audio")) {
          addMediaOption(candidate, "MP4 · Video Only (DASH)", "DASH", false);
          break;
        }
      }
    }
  }

  // Extract title
  const ogTitleMatch =
    html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i) ||
    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i);
  const titleTagMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
  const messageTextMatch = html.match(/"message"\s*:\s*\{\s*"text"\s*:\s*"((?:[^"\\]|\\.)+)"/);

  let rawTitle =
    (ogTitleMatch?.[1] && decodeHtmlEntities(ogTitleMatch[1])) ||
    (messageTextMatch?.[1] && decodeFbJsonString(messageTextMatch[1])) ||
    (titleTagMatch?.[1] && decodeHtmlEntities(titleTagMatch[1])) ||
    "";

  rawTitle = rawTitle
    .replace(/\s*\|\s*Facebook\s*$/i, "")
    .replace(/^[\d.,]+[KMB]?\s+views\s*[·•]\s*[\d.,]+[KMB]?\s+reactions\s*\|\s*/i, "")
    .trim();

  if (!rawTitle || /^facebook$/i.test(rawTitle) || /log in or sign up/i.test(rawTitle)) {
    rawTitle = "Facebook Video";
  }

  // Creator
  const ownerMatch =
    html.match(/"owner"\s*:\s*\{[^}]{0,220}"name"\s*:\s*"((?:[^"\\]|\\.)+)"/) ||
    html.match(/"actors"\s*:\s*\[\s*\{[^}]{0,220}"name"\s*:\s*"((?:[^"\\]|\\.)+)"/);
  const creator = ownerMatch?.[1] ? decodeFbJsonString(ownerMatch[1]).trim() : undefined;

  // Duration
  const durMsMatch = html.match(/"(?:playable_duration_in_ms|duration_ms)"\s*:\s*(\d+)/);
  const durSecMatch = html.match(/"length_in_second"\s*:\s*(\d+)/);
  const duration = durMsMatch
    ? formatDuration(Number(durMsMatch[1]) / 1000)
    : durSecMatch
    ? formatDuration(Number(durSecMatch[1]))
    : undefined;

  // Thumbnail
  const thumbMatch =
    html.match(/"preferred_thumbnail"\s*:\s*\{\s*"image"\s*:\s*\{\s*"uri"\s*:\s*"((?:[^"\\]|\\.)+)"/) ||
    html.match(/"thumbnailImage"\s*:\s*\{\s*"uri"\s*:\s*"((?:[^"\\]|\\.)+)"/) ||
    html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) ||
    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i);
  const thumbnail = thumbMatch?.[1]
    ? decodeHtmlEntities(decodeFbJsonString(thumbMatch[1])).trim()
    : undefined;

  const isLoginGate =
    /id="login_form"|Log in to Facebook|You must log in to continue/i.test(html) &&
    qualityOptions.length === 0;

  return {
    title: rawTitle.slice(0, 180) || `Facebook Video (${new URL(sourceUrl).pathname})`,
    creator: creator && !/^facebook$/i.test(creator) ? creator.slice(0, 100) : undefined,
    duration,
    thumbnail: thumbnail && thumbnail.startsWith("http") ? thumbnail : undefined,
    qualityOptions,
    isLoginGate,
  };
}

async function extractFacebookDirect(url: string): Promise<ExtractedVideo> {
  const targetUrl = normalizeFacebookTargetUrl(url);

  const primaryRes = await fetchWithTimeout(targetUrl, {
    method: "GET",
    redirect: "follow",
    headers: FB_BROWSER_HEADERS,
  });

  if (primaryRes.status === 404) {
    throw new Error("This Facebook video was not found or may have been deleted.");
  }

  const resolvedUrl = primaryRes.url ? normalizeFacebookTargetUrl(primaryRes.url) : targetUrl;
  const primaryHtml = primaryRes.ok ? await primaryRes.text() : "";
  let parsed = primaryHtml
    ? parseFacebookHtmlStreams(primaryHtml, resolvedUrl)
    : { title: "Facebook Video", qualityOptions: [], isLoginGate: false };

  // Fallback 1: Facebook Video Plugin embed endpoint (lightweight & works on many Watch/Reel/Post links)
  if (parsed.qualityOptions.length === 0) {
    const pluginUrl = `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(resolvedUrl)}&show_text=0`;
    try {
      const pluginRes = await fetchWithTimeout(pluginUrl, {
        method: "GET",
        redirect: "follow",
        headers: {
          ...FB_BROWSER_HEADERS,
          Referer: "https://www.facebook.com/",
        },
      });
      if (pluginRes.ok) {
        const pluginHtml = await pluginRes.text();
        const pluginParsed = parseFacebookHtmlStreams(pluginHtml, resolvedUrl);
        if (pluginParsed.qualityOptions.length > 0) {
          parsed = {
            ...pluginParsed,
            title:
              parsed.title !== "Facebook Video"
                ? parsed.title
                : pluginParsed.title,
            creator: parsed.creator || pluginParsed.creator,
            duration: parsed.duration || pluginParsed.duration,
            thumbnail: parsed.thumbnail || pluginParsed.thumbnail,
          };
        }
      }
    } catch {
      // Ignore plugin fallback error and continue error reporting
    }
  }

  if (parsed.qualityOptions.length === 0) {
    if (parsed.isLoginGate) {
      throw new Error(
        "This Facebook video is private, age-restricted, or requires logging in to Facebook."
      );
    }
    throw new Error(
      "Could not extract a downloadable video stream from this Facebook link. Make sure the post is public and contains a video."
    );
  }

  return {
    platform: "facebook",
    platformName: "Facebook",
    title: parsed.title,
    creator: parsed.creator,
    duration: parsed.duration,
    thumbnail: parsed.thumbnail,
    sourceUrl: url,
    qualityOptions: parsed.qualityOptions,
  };
}

// -----------------------------------------------------------------------------
// 3. yt-dlp Safe Binary Pipeline (if installed in runtime environment)
// -----------------------------------------------------------------------------
async function extractWithYtDlp(url: string, platform: PlatformId, platformName: string): Promise<ExtractedVideo> {
  const { stdout } = await execFilePromise(
    "yt-dlp",
    ["-j", "--no-playlist", "--no-warnings", url],
    { timeout: 15000, maxBuffer: 5 * 1024 * 1024 }
  );

  const meta = JSON.parse(stdout);
  const qualityOptions: QualityOption[] = [];
  const seen = new Set<string>();

  if (Array.isArray(meta.formats)) {
    const validFormats = meta.formats
      .filter((f: any) => f?.url && typeof f.url === "string" && (f.ext === "mp4" || f.ext === "m4a" || f.ext === "mp3"))
      .reverse();

    for (const f of validFormats) {
      if (qualityOptions.length >= 6) break;
      const hasVideo = Boolean(f.vcodec && f.vcodec !== "none");
      const hasAudio = Boolean(f.acodec && f.acodec !== "none");
      if (!hasVideo && !hasAudio) continue;

      const formatName = f.ext === "m4a" ? "M4A" : String(f.ext || "MP4").toUpperCase();
      const qualityLabel = hasVideo
        ? `${f.height ? `${f.height}p` : f.format_note || "Standard"}${!hasAudio ? " (Video Only)" : ""}`
        : `Audio (${f.abr ? `${Math.round(f.abr)}kbps` : "Standard"})`;

      const key = `${formatName}_${qualityLabel}`;
      if (seen.has(key)) continue;
      seen.add(key);

      qualityOptions.push({
        id: `ytdlp_${qualityOptions.length}`,
        label: `${formatName} · ${qualityLabel}`,
        format: formatName,
        quality: qualityLabel,
        size: formatBytes(f.filesize || f.filesize_approx),
        hasAudio,
        hasVideo,
        url: f.url,
      });
    }
  }

  if (qualityOptions.length === 0 && meta.url) {
    qualityOptions.push({
      id: "ytdlp_direct",
      label: `MP4 · ${meta.height ? `${meta.height}p` : "Source"}`,
      format: "MP4",
      quality: meta.height ? `${meta.height}p` : "Source",
      size: formatBytes(meta.filesize || meta.filesize_approx),
      hasAudio: true,
      hasVideo: true,
      url: meta.url,
    });
  }

  if (qualityOptions.length === 0) {
    throw new Error("No downloadable media formats were found for this link.");
  }

  return {
    platform,
    platformName,
    title: meta.title || `${platformName} Video`,
    creator: meta.uploader ? `@${meta.uploader}` : meta.channel || undefined,
    duration: formatDuration(meta.duration),
    thumbnail: meta.thumbnail || undefined,
    sourceUrl: url,
    qualityOptions,
  };
}

// -----------------------------------------------------------------------------
// 4. Image & Carousel Helpers + TikTok (RapidAPI + Keyless Direct/TikWM)
// -----------------------------------------------------------------------------
function inferImageExtension(urlStr: string): "JPG" | "PNG" | "WEBP" {
  try {
    const pathname = new URL(urlStr).pathname.toLowerCase();
    if (pathname.endsWith(".png")) return "PNG";
    if (pathname.endsWith(".webp")) return "WEBP";
  } catch {
    // Ignore parse error
  }
  return "JPG";
}

function pickBestTikTokImageUrl(urlList: unknown): string | null {
  if (typeof urlList === "string" && urlList.startsWith("http")) {
    return urlList;
  }
  if (!Array.isArray(urlList)) return null;
  const candidates = urlList.filter(
    (u): u is string => typeof u === "string" && u.startsWith("http") && isSafeRemoteMediaUrl(u).valid
  );
  if (candidates.length === 0) return null;
  const jpgOrPng = candidates.find((u) => /\.(jpe?g|png)(?:$|\?)/i.test(u) && !/\.heic/i.test(u));
  if (jpgOrPng) return jpgOrPng;
  const webp = candidates.find((u) => /\.webp(?:$|\?)/i.test(u));
  if (webp) return webp;
  const nonHeic = candidates.find((u) => !/\.heic/i.test(u));
  return nonHeic || candidates[0];
}

function normalizeTikTokMediaItems(params: {
  imagesRaw?: unknown[];
  videoOptions?: QualityOption[];
  audioUrl?: unknown;
  title: string;
  creator?: string;
  duration?: string;
  thumbnail?: string;
  sourceUrl: string;
}): ExtractedVideo {
  const qualityOptions: QualityOption[] = [];
  const seenImg = new Set<string>();
  let photoCount = 0;

  if (Array.isArray(params.imagesRaw)) {
    for (const rawItem of params.imagesRaw) {
      let candidate: string | null = null;
      if (typeof rawItem === "string") {
        candidate = rawItem.startsWith("http") && isSafeRemoteMediaUrl(rawItem).valid ? rawItem : null;
      } else if (rawItem && typeof rawItem === "object") {
        const obj = rawItem as any;
        candidate =
          pickBestTikTokImageUrl(obj.imageURL?.urlList) ||
          pickBestTikTokImageUrl(obj.displayImage?.urlList) ||
          pickBestTikTokImageUrl(obj.urlList) ||
          (typeof obj.url === "string" && isSafeRemoteMediaUrl(obj.url).valid ? obj.url : null);
      }

      if (candidate && !seenImg.has(candidate)) {
        seenImg.add(candidate);
        photoCount += 1;
        const fmt = inferImageExtension(candidate);
        qualityOptions.push({
          id: `tt_img_${photoCount}`,
          label: `Photo ${photoCount} · High Res`,
          format: fmt,
          quality: `Photo ${photoCount}`,
          hasAudio: false,
          hasVideo: false,
          isImage: true,
          previewUrl: candidate,
          url: candidate,
        });
      }
    }
  }

  // Only include video options if it is NOT a pure photo slideshow (or if distinct video stream exists)
  if (photoCount === 0 && Array.isArray(params.videoOptions)) {
    for (const opt of params.videoOptions) {
      if (opt.url && isSafeRemoteMediaUrl(opt.url).valid) {
        qualityOptions.push(opt);
      }
    }
  }

  const audioCandidate = Array.isArray(params.audioUrl) ? params.audioUrl[0] : params.audioUrl;
  if (
    typeof audioCandidate === "string" &&
    audioCandidate.startsWith("http") &&
    isSafeRemoteMediaUrl(audioCandidate).valid
  ) {
    qualityOptions.push({
      id: "tt_audio",
      label: "MP3 · Audio Track",
      format: "MP3",
      quality: "Audio",
      hasAudio: true,
      hasVideo: false,
      url: audioCandidate,
    });
  }

  if (qualityOptions.length === 0) {
    throw new Error("Could not extract downloadable photos or video streams for this TikTok post.");
  }

  const mediaType: ExtractedVideo["mediaType"] =
    photoCount > 1 ? "carousel" : photoCount === 1 ? "photo" : "video";

  const firstPhoto = qualityOptions.find((o) => o.isImage)?.previewUrl;

  return {
    platform: "tiktok",
    platformName: "TikTok",
    mediaType,
    title: (params.title || (photoCount > 0 ? "TikTok Photo Post" : "TikTok Video")).slice(0, 180),
    creator: params.creator,
    duration: photoCount > 0 ? undefined : params.duration,
    thumbnail: params.thumbnail || firstPhoto || undefined,
    sourceUrl: params.sourceUrl,
    qualityOptions,
  };
}

export function parseTikTokHtmlPayload(html: string, sourceUrl: string): ExtractedVideo | null {
  const universalMatch = html.match(
    /<script[^>]+id=["']__UNIVERSAL_DATA_FOR_REHYDRATION__["'][^>]*>([\s\S]*?)<\/script>/i
  );
  const sigiMatch = html.match(/<script[^>]+id=["']SIGI_STATE["'][^>]*>([\s\S]*?)<\/script>/i);

  let item: any = null;
  if (universalMatch?.[1]) {
    try {
      const parsed = JSON.parse(universalMatch[1]);
      item =
        parsed?.__DEFAULT_SCOPE__?.["webapp.video-detail"]?.itemInfo?.itemStruct ||
        parsed?.__DEFAULT_SCOPE__?.["webapp.reflow.video.detail"]?.itemInfo?.itemStruct ||
        null;
    } catch {
      // Ignore parse failure
    }
  }

  if (!item && sigiMatch?.[1]) {
    try {
      const sigi = JSON.parse(sigiMatch[1]);
      const modules = sigi?.ItemModule;
      if (modules && typeof modules === "object") {
        const firstKey = Object.keys(modules)[0];
        if (firstKey) item = modules[firstKey];
      }
    } catch {
      // Ignore parse failure
    }
  }

  if (!item || typeof item !== "object") return null;

  const imagesRaw: unknown[] = Array.isArray(item?.imagePost?.images) ? item.imagePost.images : [];
  const videoOptions: QualityOption[] = [];

  if (imagesRaw.length === 0 && item?.video) {
    const bitrates: any[] = Array.isArray(item.video.bitrateInfo) ? item.video.bitrateInfo : [];
    const sortedRates = [...bitrates].sort((a, b) => (Number(b?.Bitrate) || 0) - (Number(a?.Bitrate) || 0));
    const seenVideoUrls = new Set<string>();

    for (const b of sortedRates) {
      const urlList: string[] = Array.isArray(b?.PlayAddr?.UrlList) ? b.PlayAddr.UrlList : [];
      const candidate = urlList.find((u) => typeof u === "string" && u.startsWith("http"));
      if (candidate && !seenVideoUrls.has(candidate) && videoOptions.length < 3) {
        seenVideoUrls.add(candidate);
        const q = b?.PlayAddr?.Height ? `${b.PlayAddr.Height}p` : b?.GearName || "HD";
        videoOptions.push({
          id: `tt_v_${videoOptions.length}`,
          label: `MP4 · ${q}`,
          format: "MP4",
          quality: String(q),
          size: formatBytes(b?.PlayAddr?.DataSize),
          hasAudio: true,
          hasVideo: true,
          url: candidate,
        });
      }
    }

    if (videoOptions.length === 0) {
      const fallbackPlay = item.video.playAddr || item.video.downloadAddr;
      if (typeof fallbackPlay === "string" && fallbackPlay.startsWith("http")) {
        videoOptions.push({
          id: "tt_v_0",
          label: "MP4 · Standard",
          format: "MP4",
          quality: "Standard",
          hasAudio: true,
          hasVideo: true,
          url: fallbackPlay,
        });
      }
    }
  }

  const creator = item.author?.uniqueId
    ? `@${item.author.uniqueId}`
    : item.author?.nickname || undefined;
  const cover =
    item.imagePost?.cover?.imageURL?.urlList?.[0] ||
    item.video?.originCover ||
    item.video?.cover ||
    undefined;

  try {
    return normalizeTikTokMediaItems({
      imagesRaw,
      videoOptions,
      audioUrl: item.music?.playUrl,
      title: String(item.desc || "").trim(),
      creator,
      duration: formatDuration(item.video?.duration),
      thumbnail: typeof cover === "string" ? cover : undefined,
      sourceUrl,
    });
  } catch {
    return null;
  }
}

async function extractTikTokDirect(url: string): Promise<ExtractedVideo> {
  let resolvedUrl = url;

  // 1. Direct SSR parse (handles vm.tiktok.com / vt.tiktok.com redirects + Photo Mode)
  try {
    const pageRes = await fetchWithTimeout(url, {
      method: "GET",
      redirect: "follow",
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
        Referer: "https://www.tiktok.com/",
      },
    });
    if (pageRes.url && pageRes.url.startsWith("http")) {
      resolvedUrl = pageRes.url;
    }
    if (pageRes.ok) {
      const html = await pageRes.text();
      const ssrExtracted = parseTikTokHtmlPayload(html, url);
      if (ssrExtracted && ssrExtracted.qualityOptions.some((o) => o.isImage)) {
        return ssrExtracted;
      }
      // Note: Direct TikTok MP4 CDN URLs inside SSR sometimes require tt_chain_token cookies;
      // prefer TikWM keyless API for clean watermark-free streams & fallback photos.
    }
  } catch {
    // Proceed to TikWM keyless API fallback
  }

  // 2. Keyless public TikWM endpoint (supports TikTok Videos, Photo Slideshows, and Music)
  const tikwmRes = await fetchWithTimeout(
    `https://www.tikwm.com/api/?url=${encodeURIComponent(resolvedUrl)}&hd=1`,
    {
      method: "GET",
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36",
        Accept: "application/json",
      },
    }
  );

  if (!tikwmRes.ok) {
    throw new Error(`TikTok service returned HTTP ${tikwmRes.status}.`);
  }

  const twJson = (await tikwmRes.json()) as any;
  const d = twJson?.data;
  if (!d || typeof d !== "object") {
    throw new Error(twJson?.msg || "This TikTok post is unavailable, private, or has been deleted.");
  }

  const videoOptions: QualityOption[] = [];
  if (d.hdplay) {
    videoOptions.push({
      id: "tt_hd",
      label: "MP4 · HD (No Watermark)",
      format: "MP4",
      quality: "HD",
      size: formatBytes(d.hd_size),
      hasAudio: true,
      hasVideo: true,
      watermarkNote: "No watermark",
      url: d.hdplay,
    });
  }
  if (d.play) {
    videoOptions.push({
      id: "tt_sd",
      label: "MP4 · Standard (No Watermark)",
      format: "MP4",
      quality: "Standard",
      size: formatBytes(d.size),
      hasAudio: true,
      hasVideo: true,
      watermarkNote: "No watermark",
      url: d.play,
    });
  }
  if (d.wmplay) {
    videoOptions.push({
      id: "tt_wm",
      label: "MP4 · Original (Watermarked)",
      format: "MP4",
      quality: "Original",
      size: formatBytes(d.wm_size),
      hasAudio: true,
      hasVideo: true,
      watermarkNote: "Includes platform watermark",
      url: d.wmplay,
    });
  }

  return normalizeTikTokMediaItems({
    imagesRaw: Array.isArray(d.images) ? d.images : [],
    videoOptions,
    audioUrl: d.music || d.music_info?.play,
    title: String(d.title || "").trim(),
    creator: d.author?.unique_id ? `@${d.author.unique_id}` : d.author?.nickname || undefined,
    duration: formatDuration(d.duration),
    thumbnail: d.cover || d.origin_cover || undefined,
    sourceUrl: url,
  });
}

async function extractTikTokRapidAPI(url: string): Promise<ExtractedVideo> {
  const apiKey = (process.env.RAPIDAPI_KEY || "").trim();
  if (!apiKey) {
    throw new Error("TikTok extraction service is not configured on the server (RAPIDAPI_KEY missing).");
  }
  const apiHost = (process.env.RAPIDAPI_HOST || "tiktok-downloader-download-tiktok-videos-without-watermark.p.rapidapi.com").trim();
  const targetUrl = `https://${apiHost}/rich_response/index?url=${encodeURIComponent(url)}`;

  const response = await fetchWithTimeout(targetUrl, {
    method: "GET",
    headers: {
      "Content-Type": "application/json",
      "x-rapidapi-host": apiHost,
      "x-rapidapi-key": apiKey,
    },
  });

  if (!response.ok) {
    throw new Error(`Upstream TikTok service returned HTTP ${response.status}.`);
  }

  const json = (await response.json()) as any;
  const videoOptions: QualityOption[] = [];
  let imagesRaw: unknown[] = [];
  let audioUrl: unknown;
  let title = "";
  let creator: string | undefined;
  let duration: string | undefined;
  let thumbnail: string | undefined;

  if (json.video || json.music || json.cover || json.images || json.image) {
    imagesRaw = Array.isArray(json.images)
      ? json.images
      : Array.isArray(json.image)
      ? json.image
      : [];
    const playUrl = Array.isArray(json.video) ? json.video[0] : json.video;
    const wmUrl = Array.isArray(json.OriginalWatermarkedVideo)
      ? json.OriginalWatermarkedVideo[0]
      : json.OriginalWatermarkedVideo;
    audioUrl = json.music;

    if (playUrl) {
      videoOptions.push({
        id: "tt_clean",
        label: "MP4 · Source Stream",
        format: "MP4",
        quality: "Source",
        hasAudio: true,
        hasVideo: true,
        watermarkNote: "Source clean stream",
        url: playUrl,
      });
    }
    if (wmUrl) {
      videoOptions.push({
        id: "tt_wm",
        label: "MP4 · Standard (Original)",
        format: "MP4",
        quality: "Standard",
        hasAudio: true,
        hasVideo: true,
        watermarkNote: "Includes platform watermark",
        url: wmUrl,
      });
    }

    title = (Array.isArray(json.description) ? json.description[0] : json.description) || "";
    const authorVal = Array.isArray(json.author) ? json.author[0] : json.author;
    if (authorVal) creator = `@${authorVal}`;
    const dynCover = Array.isArray(json.dynamic_cover) ? json.dynamic_cover[0] : json.dynamic_cover;
    const coverVal = Array.isArray(json.cover) ? json.cover[0] : json.cover;
    thumbnail = dynCover || coverVal || undefined;
  } else if (json.data) {
    const d = json.data;
    imagesRaw = Array.isArray(d.images)
      ? d.images
      : Array.isArray(d.imagePost?.images)
      ? d.imagePost.images
      : [];
    if (d.hdplay) {
      videoOptions.push({
        id: "tt_hd",
        label: "MP4 · HD",
        format: "MP4",
        quality: "HD",
        size: formatBytes(d.hd_size),
        hasAudio: true,
        hasVideo: true,
        watermarkNote: "Source clean stream",
        url: d.hdplay,
      });
    }
    if (d.play) {
      videoOptions.push({
        id: "tt_sd",
        label: "MP4 · Standard",
        format: "MP4",
        quality: "Standard",
        size: formatBytes(d.size),
        hasAudio: true,
        hasVideo: true,
        watermarkNote: "Source clean stream",
        url: d.play,
      });
    }
    if (d.wmplay) {
      videoOptions.push({
        id: "tt_wm",
        label: "MP4 · Original (Watermarked)",
        format: "MP4",
        quality: "Standard",
        size: formatBytes(d.wm_size),
        hasAudio: true,
        hasVideo: true,
        watermarkNote: "Includes platform watermark",
        url: d.wmplay,
      });
    }
    audioUrl = d.music || d.music_info?.play;
    title = d.title || "";
    creator = d.author?.unique_id ? `@${d.author.unique_id}` : d.author?.nickname || undefined;
    duration = formatDuration(d.duration);
    thumbnail = d.cover || undefined;
  }

  return normalizeTikTokMediaItems({
    imagesRaw,
    videoOptions,
    audioUrl,
    title,
    creator,
    duration,
    thumbnail,
    sourceUrl: url,
  });
}

function extractYouTubeVideoId(url: string): string | null {
  const regExp = /^.*(youtu\.be\/|v\/|u\/\w\/|embed\/|watch\?v=|&v=|shorts\/|live\/)([^#&?]*).*/;
  const match = url.match(regExp);
  return match && match[2].length === 11 ? match[2] : null;
}

async function extractYouTubeRapidAPI(url: string): Promise<ExtractedVideo> {
  const apiKey = (process.env.RAPIDAPI_KEY || "").trim();
  if (!apiKey) {
    throw new Error("YouTube extraction service is not configured on the server (RAPIDAPI_KEY missing).");
  }

  const videoId = extractYouTubeVideoId(url);
  if (!videoId) {
    throw new Error("Could not locate a valid 11-character YouTube video ID in this URL.");
  }

  const apiHost = "social-media-video-downloader.p.rapidapi.com";
  const targetUrl = `https://${apiHost}/youtube/v3/video/details?videoId=${encodeURIComponent(
    videoId
  )}&urlAccess=proxied&renderableFormats=720p%2Chighres&getTranscript=false`;

  const response = await fetchWithTimeout(targetUrl, {
    method: "GET",
    headers: {
      "Content-Type": "application/json",
      "x-rapidapi-host": apiHost,
      "x-rapidapi-key": apiKey,
    },
  });

  if (!response.ok) {
    throw new Error(`Upstream YouTube service returned HTTP ${response.status}.`);
  }

  const json = (await response.json()) as any;
  if (json.error || !json.metadata) {
    throw new Error(json.error || "This YouTube video may be private, age-restricted, or unavailable.");
  }

  const metadata = json.metadata;
  const contents = json.contents?.["0"] || {};
  const videos: any[] = Array.isArray(contents.videos) ? contents.videos : [];
  const audios: any[] = Array.isArray(contents.audios) ? contents.audios : [];
  const qualityOptions: QualityOption[] = [];
  const addedLabels = new Set<string>();
  const videoOpts: QualityOption[] = [];

  for (const v of videos) {
    if (v?.url && v?.label && !addedLabels.has(v.label)) {
      addedLabels.add(v.label);
      const hasAudio = Boolean(v.metadata?.audioChannels || String(v.label).includes("360p"));
      const mime = String(v.metadata?.mimeType || "").toLowerCase();
      const fmt = mime.includes("webm") ? "WEBM" : "MP4";
      videoOpts.push({
        id: `yt_v_${videoOpts.length}`,
        label: `${fmt} · ${v.label}${hasAudio ? " (With Audio)" : " (Video Only)"}`,
        format: fmt,
        quality: v.label,
        size: v.metadata?.content_length_text || undefined,
        hasAudio,
        hasVideo: true,
        url: v.url,
      });
    }
  }

  // Put muxed (video + audio) streams first so default / auto-downloads include audio
  videoOpts.sort((a, b) => Number(b.hasAudio) - Number(a.hasAudio));
  qualityOptions.push(...videoOpts);

  const seenAudio = new Set<string>();
  for (const a of audios) {
    if (a?.url && seenAudio.size < 3) {
      const q = a.label || "Audio";
      if (seenAudio.has(q)) continue;
      seenAudio.add(q);
      const mime = String(a.metadata?.mimeType || "").toLowerCase();
      const fmt = mime.includes("webm") ? "WEBM" : "M4A";
      qualityOptions.push({
        id: `yt_a_${qualityOptions.length}`,
        label: `${fmt} · ${q}`,
        format: fmt,
        quality: q,
        size: a.metadata?.content_length_text || undefined,
        hasAudio: true,
        hasVideo: false,
        url: a.url,
      });
    }
  }

  if (qualityOptions.length === 0) {
    throw new Error("No downloadable formats were returned for this YouTube video.");
  }

  return {
    platform: "youtube",
    platformName: "YouTube",
    title: metadata.title || "YouTube Video",
    creator: metadata.author?.name || undefined,
    duration: formatDuration(metadata.additionalData?.duration),
    thumbnail: metadata.thumbnailUrl || undefined,
    sourceUrl: url,
    qualityOptions,
  };
}

async function extractSocialAutolinkRapidAPI(
  url: string,
  platform: PlatformId,
  platformName: string
): Promise<ExtractedVideo> {
  const apiKey = (process.env.RAPIDAPI_KEY || "").trim();
  if (!apiKey) {
    throw new Error(`${platformName} extraction service is not configured on the server (RAPIDAPI_KEY missing).`);
  }

  const apiHost = "social-media-video-downloader.p.rapidapi.com";
  const targetUrl = `https://${apiHost}/v1/social/autolink?url=${encodeURIComponent(url)}`;

  const response = await fetchWithTimeout(targetUrl, {
    method: "GET",
    headers: {
      "Content-Type": "application/json",
      "x-rapidapi-host": apiHost,
      "x-rapidapi-key": apiKey,
    },
  });

  if (!response.ok) {
    throw new Error(`Upstream ${platformName} service returned HTTP ${response.status}.`);
  }

  const json = (await response.json()) as any;
  if (json.error) {
    throw new Error(json.error);
  }

  const medias: any[] = Array.isArray(json.medias) ? json.medias : [];
  const qualityOptions: QualityOption[] = [];
  let photoCount = 0;

  for (const m of medias) {
    if (!m?.url || !isSafeRemoteMediaUrl(String(m.url)).valid) continue;
    const ext = String(m.extension || (m.type === "audio" ? "mp3" : m.type === "image" ? "jpg" : "mp4")).toUpperCase();
    const isImage = m.type === "image" || ext === "JPG" || ext === "JPEG" || ext === "PNG" || ext === "WEBP";
    if (isImage) {
      photoCount += 1;
      const fmt = inferImageExtension(String(m.url));
      qualityOptions.push({
        id: `${platform}_img_${photoCount}`,
        label: `Photo ${photoCount} · High Res`,
        format: fmt,
        quality: `Photo ${photoCount}`,
        size: m.formattedSize || formatBytes(m.size),
        hasAudio: false,
        hasVideo: false,
        isImage: true,
        previewUrl: m.url,
        url: m.url,
      });
    } else {
      const q = m.quality || (m.type === "audio" ? "Audio" : "Standard");
      const isAudio = m.type === "audio" || ext === "MP3" || ext === "M4A";
      qualityOptions.push({
        id: `${platform}_${qualityOptions.length}`,
        label: `${ext} · ${q}`,
        format: ext,
        quality: q,
        size: m.formattedSize || formatBytes(m.size),
        hasAudio: true,
        hasVideo: !isAudio,
        url: m.url,
      });
    }
  }

  if (qualityOptions.length === 0) {
    throw new Error(`No downloadable photos or video streams were found for this ${platformName} URL. The post may be private.`);
  }

  const mediaType: ExtractedVideo["mediaType"] =
    photoCount > 1 ? "carousel" : photoCount === 1 ? "photo" : "video";
  const firstImg = qualityOptions.find((q) => q.isImage)?.previewUrl;

  return {
    platform,
    platformName,
    mediaType,
    title: json.title || `${platformName} ${photoCount > 0 ? "Photo Post" : "Video"}`,
    creator: json.author || undefined,
    duration: photoCount > 0 ? undefined : formatDuration(json.duration),
    thumbnail: json.thumbnail || firstImg || undefined,
    sourceUrl: url,
    qualityOptions,
  };
}

// -----------------------------------------------------------------------------
// 4B. Direct Instagram Public Post/Reel/Photo Extraction (No API Key Required)
// -----------------------------------------------------------------------------
function normalizeInstagramUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.hostname.toLowerCase() === "instagr.am") {
      parsed.hostname = "www.instagram.com";
    } else if (parsed.hostname.toLowerCase() === "instagram.com" || parsed.hostname.toLowerCase() === "m.instagram.com") {
      parsed.hostname = "www.instagram.com";
    }
    return parsed.toString();
  } catch {
    return rawUrl;
  }
}

function extractInstagramShortcode(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    const match = parsed.pathname.match(/\/(?:p|reel|reels|tv)\/([A-Za-z0-9_-]+)/i);
    return match?.[1] || null;
  } catch {
    return null;
  }
}

function extractBalancedJsonArray(source: string, openBracketIdx: number, maxLen = 500_000): any[] | null {
  if (openBracketIdx < 0 || source[openBracketIdx] !== "[") return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  const endLimit = Math.min(source.length, openBracketIdx + maxLen);

  for (let i = openBracketIdx; i < endLimit; i++) {
    const ch = source[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (inString) {
      if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === "[") {
      depth += 1;
    } else if (ch === "]") {
      depth -= 1;
      if (depth === 0) {
        const snippet = source.slice(openBracketIdx, i + 1);
        try {
          const parsed = JSON.parse(snippet);
          return Array.isArray(parsed) ? parsed : null;
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

function isInstagramNoiseImage(urlStr: string): boolean {
  const lower = urlStr.toLowerCase();
  return (
    lower.includes("static.cdninstagram.com") ||
    lower.includes("/rsrc.php") ||
    lower.includes("t51.2885-19") || // Profile avatar
    lower.includes("/s150x150/") ||
    lower.includes("s150x150")
  );
}

function getInstagramAssetDedupeKey(urlStr: string): string {
  try {
    const parsed = new URL(urlStr);
    const segments = parsed.pathname.split("/").filter(Boolean);
    const lastSeg = segments[segments.length - 1] || parsed.pathname;
    if (lastSeg.length >= 10) {
      return lastSeg.toLowerCase();
    }
    return parsed.pathname.toLowerCase();
  } catch {
    return urlStr;
  }
}

function parseInstagramEfgMetadata(videoUrl: string): { resolution?: string; duration?: number } {
  try {
    const parsed = new URL(videoUrl);
    const efg = parsed.searchParams.get("efg");
    if (!efg) return {};
    const decoded = JSON.parse(Buffer.from(efg, "base64").toString("utf8"));
    const tag = String(decoded?.vencode_tag || "");
    const resMatch = tag.match(/\.(\d{3,4})\./);
    const duration = typeof decoded?.duration_s === "number" ? decoded.duration_s : undefined;
    return {
      resolution: resMatch ? `${resMatch[1]}p` : undefined,
      duration,
    };
  } catch {
    return {};
  }
}

export function parseInstagramHtmlMedia(html: string): {
  qualityOptions: QualityOption[];
  structuredFound: boolean;
  title: string;
  creator?: string;
  duration?: string;
  thumbnail?: string;
  isLoginGate: boolean;
} {
  const qualityOptions: QualityOption[] = [];
  const seenUrls = new Set<string>();
  const seenImageKeys = new Set<string>();
  let inferredDuration: number | undefined;
  let structuredFound = false;
  let photoIndex = 0;

  const cleanCandidateUrl = (raw: string): string | null => {
    const cleaned = decodeHtmlEntities(decodeFbJsonString(raw)).replace(/&amp;/g, "&").trim();
    if (!cleaned || !cleaned.startsWith("http")) return null;
    if (!isSafeRemoteMediaUrl(cleaned).valid) return null;
    return cleaned;
  };

  const pushVideoOption = (rawCandidate: string, width?: number, height?: number, slideIdx?: number) => {
    const cleanUrl = cleanCandidateUrl(rawCandidate);
    if (!cleanUrl || seenUrls.has(cleanUrl)) return;
    seenUrls.add(cleanUrl);

    const efgMeta = parseInstagramEfgMetadata(cleanUrl);
    if (!inferredDuration && efgMeta.duration) {
      inferredDuration = efgMeta.duration;
    }

    const resLabel =
      height && width
        ? `${Math.min(width, height)}p`
        : efgMeta.resolution || (qualityOptions.length === 0 ? "HD" : `Stream ${qualityOptions.length + 1}`);

    const prefix = typeof slideIdx === "number" ? `Slide ${slideIdx + 1} · ` : "";
    qualityOptions.push({
      id: `ig_v_${qualityOptions.length}`,
      label: `MP4 · ${prefix}${resLabel}`,
      format: "MP4",
      quality: typeof slideIdx === "number" ? `Slide ${slideIdx + 1} (${resLabel})` : resLabel,
      hasAudio: true,
      hasVideo: true,
      url: cleanUrl,
    });
  };

  const pushPhotoOption = (rawCandidate: string, labelOverride?: string) => {
    const cleanUrl = cleanCandidateUrl(rawCandidate);
    if (!cleanUrl || isInstagramNoiseImage(cleanUrl)) return false;
    const dedupeKey = getInstagramAssetDedupeKey(cleanUrl);
    if (seenUrls.has(cleanUrl) || seenImageKeys.has(dedupeKey)) return false;
    seenUrls.add(cleanUrl);
    seenImageKeys.add(dedupeKey);

    photoIndex += 1;
    const fmt = inferImageExtension(cleanUrl);
    qualityOptions.push({
      id: `ig_img_${photoIndex}`,
      label: labelOverride || `Photo ${photoIndex} · High Res`,
      format: fmt,
      quality: `Photo ${photoIndex}`,
      hasAudio: false,
      hasVideo: false,
      isImage: true,
      previewUrl: cleanUrl,
      url: cleanUrl,
    });
    return true;
  };

  const pickLargestImageUrl = (candidates: any[]): string | null => {
    if (!Array.isArray(candidates) || candidates.length === 0) return null;
    const sorted = [...candidates]
      .filter((c) => typeof (c?.url || c?.src) === "string")
      .sort((a, b) => {
        const areaA = (Number(a.width || a.config_width) || 0) * (Number(a.height || a.config_height) || 0);
        const areaB = (Number(b.width || b.config_width) || 0) * (Number(b.height || b.config_height) || 0);
        return areaB - areaA;
      });
    return sorted[0]?.url || sorted[0]?.src || null;
  };

  // 1. Carousel media array ("carousel_media": [...]) — preserves exact slide order & handles mixed photo/video
  const carouselRegex = /"carousel_media"\s*:\s*\[/g;
  let cmMatch: RegExpExecArray | null;
  while ((cmMatch = carouselRegex.exec(html)) !== null) {
    const openIdx = html.indexOf("[", cmMatch.index);
    const slides = extractBalancedJsonArray(html, openIdx);
    if (slides && slides.length > 0) {
      structuredFound = true;
      slides.forEach((slide: any, idx: number) => {
        if (Array.isArray(slide?.video_versions) && slide.video_versions.length > 0) {
          const sortedV = [...slide.video_versions].sort(
            (a: any, b: any) => (Number(b?.height) || 0) - (Number(a?.height) || 0)
          );
          if (sortedV[0]?.url) {
            pushVideoOption(sortedV[0].url, sortedV[0].width, sortedV[0].height, idx);
          }
        } else if (Array.isArray(slide?.image_versions2?.candidates)) {
          const bestImg = pickLargestImageUrl(slide.image_versions2.candidates);
          if (bestImg) pushPhotoOption(bestImg);
        }
      });
      if (qualityOptions.length > 0) break;
    }
  }

  // 2. GraphQL Sidecar Carousel ("edge_sidecar_to_children": {"edges": [...]})
  if (qualityOptions.length === 0) {
    const sidecarRegex = /"edge_sidecar_to_children"\s*:\s*\{\s*"edges"\s*:\s*\[/g;
    let scMatch: RegExpExecArray | null;
    while ((scMatch = sidecarRegex.exec(html)) !== null) {
      const openIdx = html.indexOf("[", scMatch.index);
      const edges = extractBalancedJsonArray(html, openIdx);
      if (edges && edges.length > 0) {
        structuredFound = true;
        edges.forEach((edge: any, idx: number) => {
          const node = edge?.node || edge;
          if (node?.is_video && node?.video_url) {
            pushVideoOption(node.video_url, node.dimensions?.width, node.dimensions?.height, idx);
          } else {
            const bestImg =
              pickLargestImageUrl(node?.display_resources) ||
              node?.display_url ||
              null;
            if (bestImg) pushPhotoOption(bestImg);
          }
        });
        if (qualityOptions.length > 0) break;
      }
    }
  }

  // 3. Single video post: parse video_versions JSON arrays embedded in SSR payload
  if (qualityOptions.length === 0) {
    const vvRegex = /"video_versions"\s*:\s*\[/g;
    let vvMatch: RegExpExecArray | null;
    while ((vvMatch = vvRegex.exec(html)) !== null) {
      const openIdx = html.indexOf("[", vvMatch.index);
      const items = extractBalancedJsonArray(html, openIdx);
      if (Array.isArray(items) && items.length > 0) {
        structuredFound = true;
        const sorted = [...items].sort((a: any, b: any) => (Number(b?.height) || 0) - (Number(a?.height) || 0));
        for (const item of sorted) {
          if (item?.url) {
            pushVideoOption(item.url, item.width, item.height);
          }
        }
      }
    }
  }

  // 4. Secondary video check: video_url keys
  if (qualityOptions.length === 0) {
    const vuRegex = /"video_url"\s*:\s*"((?:[^"\\]|\\.)+)"/g;
    let vuMatch: RegExpExecArray | null;
    while ((vuMatch = vuRegex.exec(html)) !== null) {
      if (vuMatch[1]) {
        structuredFound = true;
        pushVideoOption(vuMatch[1]);
      }
    }
  }

  // 5. Tertiary video check: og:video meta tag
  if (qualityOptions.length === 0) {
    const ogVideo =
      html.match(/<meta[^>]+property=["']og:video(?::secure_url)?["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
      html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:video(?::secure_url)?["']/i)?.[1];
    if (ogVideo) {
      structuredFound = true;
      pushVideoOption(decodeHtmlEntities(ogVideo));
    }
  }

  // 6. Single photo post: image_versions2.candidates / display_resources / display_url
  if (qualityOptions.length === 0) {
    const ivRegex = /"image_versions2"\s*:\s*\{\s*"candidates"\s*:\s*\[/g;
    let ivMatch: RegExpExecArray | null;
    while ((ivMatch = ivRegex.exec(html)) !== null) {
      const openIdx = html.indexOf("[", ivMatch.index);
      const candidates = extractBalancedJsonArray(html, openIdx);
      const best = candidates ? pickLargestImageUrl(candidates) : null;
      if (best && pushPhotoOption(best)) {
        structuredFound = true;
        break;
      }
    }
  }

  if (qualityOptions.length === 0) {
    const drRegex = /"display_resources"\s*:\s*\[/g;
    let drMatch: RegExpExecArray | null;
    while ((drMatch = drRegex.exec(html)) !== null) {
      const openIdx = html.indexOf("[", drMatch.index);
      const resources = extractBalancedJsonArray(html, openIdx);
      const best = resources ? pickLargestImageUrl(resources) : null;
      if (best && pushPhotoOption(best)) {
        structuredFound = true;
        break;
      }
    }
  }

  if (qualityOptions.length === 0) {
    const duRegex = /"display_url"\s*:\s*"((?:[^"\\]|\\.)+)"/g;
    let duMatch: RegExpExecArray | null;
    while ((duMatch = duRegex.exec(html)) !== null) {
      if (duMatch[1] && pushPhotoOption(duMatch[1])) {
        structuredFound = true;
        break;
      }
    }
  }

  // 7. Embed HTML image tag fallback (EmbeddedMediaImage)
  if (qualityOptions.length === 0) {
    const embedImgRegex = /<img[^>]+class=["'][^"']*EmbeddedMediaImage[^"']*["'][^>]*>/gi;
    let emMatch: RegExpExecArray | null;
    while ((emMatch = embedImgRegex.exec(html)) !== null) {
      const tag = emMatch[0];
      const srcset = tag.match(/srcset=["']([^"']+)["']/i)?.[1];
      let chosenUrl = tag.match(/src=["']([^"']+)["']/i)?.[1];
      if (srcset) {
        const parts = srcset
          .split(",")
          .map((s) => s.trim().split(/\s+/))
          .filter((p) => p[0]?.startsWith("http"));
        if (parts.length > 0) {
          parts.sort((a, b) => (parseInt(b[1] || "0", 10) || 0) - (parseInt(a[1] || "0", 10) || 0));
          chosenUrl = parts[0][0];
        }
      }
      if (chosenUrl && pushPhotoOption(chosenUrl)) {
        structuredFound = true;
      }
    }
  }

  // 8. Final og:image fallback (only when not blocked/login wall)
  const ogTitle =
    html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i)?.[1];
  const ogImage =
    html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i)?.[1];

  const isLoginGate = /accounts\/login|Log in to Instagram/i.test(html) && !ogTitle;

  if (qualityOptions.length === 0 && !isLoginGate && ogImage) {
    pushPhotoOption(ogImage);
  }

  const hasPhotos = qualityOptions.some((o) => o.isImage);
  const defaultTitle = hasPhotos ? "Instagram Post" : "Instagram Video";
  let title = ogTitle ? decodeHtmlEntities(ogTitle).trim() : defaultTitle;
  let creator: string | undefined;

  const userFromTitle = title.match(/^([A-Za-z0-9._]+)\s+on Instagram:\s*["“]?([\s\S]*?)["”]?$/i);
  if (userFromTitle) {
    creator = `@${userFromTitle[1]}`;
    if (userFromTitle[2]?.trim()) {
      title = userFromTitle[2].trim();
    }
  } else {
    const userMatch =
      html.match(/"username"\s*:\s*"([A-Za-z0-9._]+)"/) ||
      html.match(/class=["'][^"']*UsernameText[^"']*["'][^>]*>([^<]+)</i);
    if (userMatch?.[1]) {
      creator = `@${userMatch[1].trim().replace(/^@/, "")}`;
    }
  }

  const durMatch = html.match(/"video_duration"\s*:\s*([\d.]+)/);
  const duration = hasPhotos && !qualityOptions.some((o) => o.hasVideo)
    ? undefined
    : formatDuration(durMatch ? Number(durMatch[1]) : inferredDuration);

  const firstImageOpt = qualityOptions.find((o) => o.isImage)?.previewUrl;
  const thumbnail = (ogImage ? decodeHtmlEntities(ogImage).trim() : undefined) || firstImageOpt;

  return {
    qualityOptions,
    structuredFound,
    title: title.slice(0, 180) || defaultTitle,
    creator,
    duration,
    thumbnail: thumbnail && thumbnail.startsWith("http") ? thumbnail : undefined,
    isLoginGate,
  };
}

async function extractInstagramDirect(url: string): Promise<ExtractedVideo> {
  const targetUrl = normalizeInstagramUrl(url);
  const shortcode = extractInstagramShortcode(targetUrl);

  let primaryParsed: ReturnType<typeof parseInstagramHtmlMedia> | null = null;
  let primaryStatus = 0;

  try {
    const response = await fetchWithTimeout(targetUrl, {
      method: "GET",
      redirect: "follow",
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
      },
    });
    primaryStatus = response.status;
    if (primaryStatus === 404) {
      throw new Error("This Instagram post or reel was not found or has been deleted.");
    }
    if (response.ok) {
      const html = await response.text();
      primaryParsed = parseInstagramHtmlMedia(html);
    }
  } catch (err: any) {
    if (err?.message?.includes("not found")) throw err;
  }

  // Fallback to /p/{shortcode}/embed/captioned/ if primary missed structured data (e.g. carousel/photo soft-gate)
  let best = primaryParsed;
  if (shortcode && (!best || !best.structuredFound || best.qualityOptions.length === 0)) {
    try {
      const embedUrl = `https://www.instagram.com/p/${encodeURIComponent(shortcode)}/embed/captioned/`;
      const embedRes = await fetchWithTimeout(embedUrl, {
        method: "GET",
        redirect: "follow",
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "en-US,en;q=0.9",
          Referer: "https://www.instagram.com/",
        },
      });
      if (embedRes.ok) {
        const embedHtml = await embedRes.text();
        const embedParsed = parseInstagramHtmlMedia(embedHtml);
        if (
          embedParsed.qualityOptions.length > (best?.qualityOptions.length || 0) ||
          (embedParsed.structuredFound && !best?.structuredFound && embedParsed.qualityOptions.length > 0)
        ) {
          best = {
            ...embedParsed,
            title:
              best?.title && !best.title.startsWith("Instagram ")
                ? best.title
                : embedParsed.title,
            creator: best?.creator || embedParsed.creator,
            thumbnail: embedParsed.thumbnail || best?.thumbnail,
          };
        }
      }
    } catch {
      // Ignore embed fallback failure and evaluate primary result
    }
  }

  if (!best || best.qualityOptions.length === 0) {
    if (best?.isLoginGate) {
      throw new Error("Instagram requires login for this link or temporarily blocked unauthenticated access.");
    }
    if (primaryStatus >= 400 && primaryStatus !== 404) {
      throw new Error(`Instagram returned HTTP ${primaryStatus}.`);
    }
    throw new Error("No downloadable photo or video was found for this Instagram link. It may be private or expired.");
  }

  const imageCount = best.qualityOptions.filter((o) => o.isImage).length;
  const mediaType: ExtractedVideo["mediaType"] =
    imageCount > 1 || (imageCount >= 1 && best.qualityOptions.length > 1)
      ? "carousel"
      : imageCount === 1
      ? "photo"
      : "video";

  return {
    platform: "instagram",
    platformName: "Instagram",
    mediaType,
    title: best.title,
    creator: best.creator,
    duration: best.duration,
    thumbnail: best.thumbnail,
    sourceUrl: url,
    qualityOptions: best.qualityOptions,
  };
}

// -----------------------------------------------------------------------------
// 4C. Direct YouTube Extraction (InnerTube + Optional Cookies / Cobalt Fallback)
// -----------------------------------------------------------------------------
async function extractYouTubeDirect(url: string): Promise<ExtractedVideo> {
  const videoId = extractYouTubeVideoId(url);
  if (!videoId) {
    throw new Error("Could not locate a valid 11-character YouTube video ID in this URL.");
  }

  const youtubeCookies = (process.env.YOUTUBE_COOKIES || "").trim();
  const clients = [
    {
      name: "ANDROID_VR",
      id: "28",
      version: "1.61.48",
      ua: "com.google.android.apps.youtube.vr.oculus/1.61.48 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip",
      clientExtra: {
        deviceMake: "Oculus",
        deviceModel: "Quest 3",
        osName: "Android",
        osVersion: "12L",
        androidSdkVersion: 32,
      },
    },
    {
      name: "IOS",
      id: "5",
      version: "20.10.4",
      ua: "com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)",
      clientExtra: {
        deviceMake: "Apple",
        deviceModel: "iPhone16,2",
        osName: "iPhone",
        osVersion: "18.3.2.22D82",
      },
    },
  ];

  let lastPlayabilityError = "";

  for (const client of clients) {
    try {
      const res = await fetchWithTimeout("https://www.youtube.com/youtubei/v1/player?prettyPrint=false", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "User-Agent": client.ua,
          "X-YouTube-Client-Name": client.id,
          "X-YouTube-Client-Version": client.version,
          ...(youtubeCookies ? { Cookie: youtubeCookies } : {}),
        },
        body: JSON.stringify({
          videoId,
          context: {
            client: {
              clientName: client.name,
              clientVersion: client.version,
              hl: "en",
              gl: "US",
              ...client.clientExtra,
            },
          },
          racyCheckOk: true,
          contentCheckOk: true,
        }),
      });

      if (!res.ok) continue;
      const json = (await res.json()) as any;
      const status = json?.playabilityStatus?.status;
      const reason = String(json?.playabilityStatus?.reason || "");

      if (status !== "OK") {
        if (reason) lastPlayabilityError = reason;
        continue;
      }

      const muxed: any[] = Array.isArray(json?.streamingData?.formats) ? json.streamingData.formats : [];
      const adaptive: any[] = Array.isArray(json?.streamingData?.adaptiveFormats) ? json.streamingData.adaptiveFormats : [];
      const qualityOptions: QualityOption[] = [];
      const seenQualities = new Set<string>();

      // 1. Muxed formats (video + audio together) first
      const sortedMuxed = [...muxed]
        .filter((f) => f?.url && String(f.mimeType || "").includes("mp4"))
        .sort((a, b) => (Number(b.height) || 0) - (Number(a.height) || 0));

      for (const f of sortedMuxed) {
        const q = f.qualityLabel || (f.height ? `${f.height}p` : "360p");
        const key = `muxed_${q}`;
        if (seenQualities.has(key)) continue;
        seenQualities.add(key);
        qualityOptions.push({
          id: `yt_m_${qualityOptions.length}`,
          label: `MP4 · ${q} (With Audio)`,
          format: "MP4",
          quality: q,
          size: formatBytes(f.contentLength),
          hasAudio: true,
          hasVideo: true,
          url: f.url,
        });
      }

      // 2. Adaptive MP4 video streams (higher resolutions)
      const sortedAdaptiveVideo = [...adaptive]
        .filter((f) => f?.url && String(f.mimeType || "").startsWith("video/mp4") && Number(f.height) >= 360)
        .sort((a, b) => (Number(b.height) || 0) - (Number(a.height) || 0));

      for (const f of sortedAdaptiveVideo) {
        const q = f.qualityLabel || (f.height ? `${f.height}p` : "HD");
        const key = `vid_${q}`;
        if (seenQualities.has(key) || qualityOptions.length >= 6) continue;
        seenQualities.add(key);
        qualityOptions.push({
          id: `yt_v_${qualityOptions.length}`,
          label: `MP4 · ${q} (Video Only)`,
          format: "MP4",
          quality: `${q} (Video Only)`,
          size: formatBytes(f.contentLength),
          hasAudio: false,
          hasVideo: true,
          url: f.url,
        });
      }

      // 3. Best M4A audio track
      const sortedAudio = [...adaptive]
        .filter((f) => f?.url && String(f.mimeType || "").startsWith("audio/mp4"))
        .sort((a, b) => (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0));

      if (sortedAudio[0]?.url) {
        const a = sortedAudio[0];
        const kbps = a.bitrate ? `${Math.round(Number(a.bitrate) / 1000)}kbps` : "Audio";
        qualityOptions.push({
          id: `yt_a_${qualityOptions.length}`,
          label: `M4A · Audio (${kbps})`,
          format: "M4A",
          quality: `Audio (${kbps})`,
          size: formatBytes(a.contentLength),
          hasAudio: true,
          hasVideo: false,
          url: a.url,
        });
      }

      if (qualityOptions.length === 0) continue;

      const details = json?.videoDetails || {};
      const thumbs: any[] = Array.isArray(details?.thumbnail?.thumbnails) ? details.thumbnail.thumbnails : [];
      const bestThumb = thumbs.length > 0 ? thumbs[thumbs.length - 1]?.url : `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

      return {
        platform: "youtube",
        platformName: "YouTube",
        title: details.title || "YouTube Video",
        creator: details.author || undefined,
        duration: formatDuration(details.lengthSeconds),
        thumbnail: bestThumb,
        sourceUrl: url,
        qualityOptions,
      };
    } catch {
      // Try next client
    }
  }

  // Optional self-hosted Cobalt API fallback if configured
  const cobaltApiUrl = (process.env.COBALT_API_URL || "").trim();
  if (cobaltApiUrl) {
    const cobaltHeaders: Record<string, string> = {
      Accept: "application/json",
      "Content-Type": "application/json",
    };
    const cobaltApiKey = (process.env.COBALT_API_KEY || "").trim();
    if (cobaltApiKey) {
      cobaltHeaders["Authorization"] = `Api-Key ${cobaltApiKey}`;
    }
    const cobaltRes = await fetchWithTimeout(cobaltApiUrl, {
      method: "POST",
      headers: cobaltHeaders,
      body: JSON.stringify({ url }),
    });
    if (cobaltRes.ok) {
      const cj = (await cobaltRes.json()) as any;
      if ((cj?.status === "tunnel" || cj?.status === "redirect") && cj?.url) {
        return {
          platform: "youtube",
          platformName: "YouTube",
          title: cj.filename || "YouTube Video",
          thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
          sourceUrl: url,
          qualityOptions: [
            {
              id: "yt_cobalt_0",
              label: "MP4 · Standard",
              format: "MP4",
              quality: "Standard",
              hasAudio: true,
              hasVideo: true,
              url: cj.url,
            },
          ],
        };
      }
    }
  }

  if (/not a bot|sign in|login/i.test(lastPlayabilityError)) {
    throw new Error(
      "YouTube requested bot verification for this server IP on this video. Configure RAPIDAPI_KEY, COBALT_API_URL, or YOUTUBE_COOKIES in server environment variables for reliable YouTube downloads."
    );
  }

  throw new Error(lastPlayabilityError || "Could not extract downloadable streams for this YouTube video.");
}

// -----------------------------------------------------------------------------
// Deduplication & Short-TTL Metadata Cache
// -----------------------------------------------------------------------------
const inFlightExtractions = new Map<string, Promise<ExtractedVideo>>();
const metadataCache = new Map<string, { data: ExtractedVideo; expiresAt: number }>();
const CACHE_TTL_MS = 60 * 1000;

export async function extractVideoMetadata(
  normalizedUrl: string,
  platform: PlatformId,
  platformName: string
): Promise<ExtractedVideo> {
  const cacheKey = `${platform}:${normalizedUrl}`;
  const cached = metadataCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  const existingPromise = inFlightExtractions.get(cacheKey);
  if (existingPromise) {
    return existingPromise;
  }

  const extractionPromise = (async (): Promise<ExtractedVideo> => {
    const errors: string[] = [];

    if (platform === "twitter") {
      try {
        return await extractTwitter(normalizedUrl);
      } catch (err: any) {
        errors.push(err?.message || "X extraction failed");
      }
    }

    if (platform === "vimeo") {
      try {
        return await extractVimeo(normalizedUrl);
      } catch (err: any) {
        errors.push(err?.message || "Vimeo extraction failed");
      }
    }

    if (platform === "tiktok") {
      if ((process.env.RAPIDAPI_KEY || "").trim()) {
        try {
          return await extractTikTokRapidAPI(normalizedUrl);
        } catch (err: any) {
          errors.push(err?.message || "TikTok API failed");
        }
      }
      try {
        return await extractTikTokDirect(normalizedUrl);
      } catch (err: any) {
        errors.push(err?.message || "TikTok extraction failed");
      }
    }

    if (platform === "youtube") {
      try {
        return await extractYouTubeDirect(normalizedUrl);
      } catch (err: any) {
        errors.push(err?.message || "YouTube direct extraction failed");
      }

      if ((process.env.RAPIDAPI_KEY || "").trim()) {
        try {
          return await extractYouTubeRapidAPI(normalizedUrl);
        } catch (err: any) {
          errors.push(err?.message || "YouTube API failed");
        }
      }
    }

    if (platform === "facebook") {
      try {
        return await extractFacebookDirect(normalizedUrl);
      } catch (err: any) {
        errors.push(err?.message || "Facebook extraction failed");
      }
    }

    if (platform === "instagram") {
      try {
        return await extractInstagramDirect(normalizedUrl);
      } catch (err: any) {
        errors.push(err?.message || "Instagram extraction failed");
      }
    }

    if (
      (platform === "instagram" || platform === "facebook" || platform === "twitter" || platform === "vimeo") &&
      (process.env.RAPIDAPI_KEY || "").trim()
    ) {
      try {
        return await extractSocialAutolinkRapidAPI(normalizedUrl, platform, platformName);
      } catch (err: any) {
        errors.push(err?.message || `${platformName} API failed`);
      }
    }

    try {
      return await extractWithYtDlp(normalizedUrl, platform, platformName);
    } catch (err: any) {
      // Only include yt-dlp note if it's not a missing binary error
      const msg = String(err?.message || "");
      if (!msg.includes("ENOENT")) {
        errors.push(msg);
      }
    }

    throw new Error(
      errors[0] ||
        `Unable to extract downloadable streams for this ${platformName} URL. The content may be private, deleted, or require extraction service configuration.`
    );
  })();

  inFlightExtractions.set(cacheKey, extractionPromise);

  try {
    const result = await extractionPromise;
    metadataCache.set(cacheKey, {
      data: result,
      expiresAt: Date.now() + CACHE_TTL_MS,
    });
    if (metadataCache.size > 200) {
      const oldestKey = metadataCache.keys().next().value;
      if (oldestKey) metadataCache.delete(oldestKey);
    }
    return result;
  } finally {
    inFlightExtractions.delete(cacheKey);
  }
}
