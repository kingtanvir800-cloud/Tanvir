import React, { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  Check,
  ChevronDown,
  Clipboard,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  History,
  Image as ImageIcon,
  Layers,
  Loader2,
  LogOut,
  Menu,
  Moon,
  Share2,
  Shield,
  Smartphone,
  Sliders,
  Sun,
  Trash2,
  User as UserIcon,
  Video,
  X,
  Zap,
} from "lucide-react";
import { PWAInstallButton, triggerApkFileDownload } from "./PWAInstallButton";
import { AppInstallGuideModal } from "./AppInstallGuideModal";
import { usePWAInstall } from "../hooks/usePWAInstall";
import type { User } from "firebase/auth";
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
} from "firebase/auth";
import { collection, deleteDoc, doc, getDoc, limit, onSnapshot, orderBy, query, setDoc, updateDoc } from "firebase/firestore";
import { auth, db, googleProvider, handleFirestoreError, OperationType } from "../firebase";
import type {
  ExtractedVideo,
  HomepageSectionId,
  PlatformConfig,
  PlatformId,
  PublicSiteConfig,
  QualityOption,
  SectionBackgroundStyle,
} from "../types";
import PlatformIcon from "./PlatformIcon";
import AdSlot, { SocialBarAdOverlay } from "./AdSlot";
import BrandLogoImg, { VILO_BRAND_LOGO_PATH } from "./BrandLogoImg";
import heroPrismImg from "../assets/images/vilo_hero_prism_1796147885678.jpg";
import mediaStudioImg from "../assets/images/vilo_media_studio_1796147886551.jpg";

interface PublicHomeProps {
  siteConfig: PublicSiteConfig;
  theme: "dark" | "light";
  onToggleTheme: () => void;
  currentUser: User | null;
  userSuspended: boolean;
}

const FEATURE_ICONS = [Layers, Zap, Smartphone, Sliders, Download, Shield];

function getRadiusClass(radius?: string): string {
  switch (radius) {
    case "none":
      return "rounded-none";
    case "sm":
      return "rounded-sm";
    case "md":
      return "rounded-md";
    case "lg":
      return "rounded-lg";
    case "xl":
      return "rounded-xl";
    default:
      return "rounded-2xl";
  }
}

function getSectionBgClass(style?: SectionBackgroundStyle): string {
  switch (style) {
    case "grid":
      return "bg-vilo-grid border-b border-slate-200/70 dark:border-slate-800/70";
    case "subtle":
      return "border-y border-slate-200/80 dark:border-slate-800/80 bg-white/60 dark:bg-[#0B1426]/60";
    case "accent":
      return "border-y border-slate-200/80 dark:border-slate-800/80 bg-blue-50/50 dark:bg-[#0F1B33]";
    default:
      return "";
  }
}

const PLATFORM_URL_HINTS: Record<PlatformId, string> = {
  facebook: "https://www.facebook.com/watch/?v=...",
  instagram: "https://www.instagram.com/p/... or /reel/...",
  tiktok: "https://www.tiktok.com/@creator/video/... or /photo/...",
  youtube: "https://www.youtube.com/watch?v=...",
  twitter: "https://x.com/user/status/...",
  vimeo: "https://vimeo.com/...",
};

function detectPlatformClient(rawUrl: string): PlatformId | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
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

    if (host === "tiktok.com" || host.endsWith(".tiktok.com")) return "tiktok";
    if (host === "instagram.com" || host.endsWith(".instagram.com") || host === "instagr.am") return "instagram";
    if (host === "youtube.com" || host.endsWith(".youtube.com") || host === "youtu.be") return "youtube";
    if (host === "facebook.com" || host.endsWith(".facebook.com") || host === "fb.watch" || host === "fb.com") return "facebook";
    if (host === "twitter.com" || host.endsWith(".twitter.com") || host === "x.com" || host.endsWith(".x.com")) return "twitter";
    if (host === "vimeo.com" || host.endsWith(".vimeo.com")) return "vimeo";
    return null;
  } catch {
    return null;
  }
}

function extractSharedUrlFromLocation(): {
  sharedUrl: string | null;
  sharedTitle: string;
  isShareRoute: boolean;
} {
  if (typeof window === "undefined") {
    return { sharedUrl: null, sharedTitle: "", isShareRoute: false };
  }
  const cleanPath = window.location.pathname.replace(/\/+$/, "") || "/";
  const params = new URLSearchParams(window.location.search);
  const rawUrl = (params.get("url") || "").trim();
  const rawText = (params.get("text") || "").trim();
  const rawTitle = (params.get("title") || "").trim();
  const isShareRoute = cleanPath === "/share" || Boolean(rawUrl || rawText);

  if (!isShareRoute) {
    return { sharedUrl: null, sharedTitle: "", isShareRoute: false };
  }

  const candidates: string[] = [];
  const urlRegex = /https?:\/\/[^\s<>"'\])]+/gi;

  for (const field of [rawUrl, rawText, rawTitle]) {
    if (!field) continue;
    const matches = field.match(urlRegex);
    if (matches) {
      for (const match of matches) {
        const cleaned = match.replace(/[.,;!?)]+$/, "");
        try {
          const parsed = new URL(cleaned);
          if (parsed.protocol === "http:" || parsed.protocol === "https:") {
            candidates.push(parsed.toString());
          }
        } catch {
          // Ignore malformed candidate
        }
      }
    }
  }

  const supportedMatch = candidates.find((c) => detectPlatformClient(c) !== null);
  return {
    sharedUrl: supportedMatch || candidates[0] || null,
    sharedTitle: rawTitle,
    isShareRoute: true,
  };
}

function isImageOption(opt: QualityOption): boolean {
  const fmt = (opt.format || "").toUpperCase();
  return Boolean(opt.isImage || fmt === "JPG" || fmt === "JPEG" || fmt === "PNG" || fmt === "WEBP");
}

function pickBestQualityOption(options: QualityOption[]): QualityOption | null {
  if (!options || options.length === 0) return null;
  const fullMp4 = options.find(
    (o) => !isImageOption(o) && o.hasVideo && o.hasAudio && o.format.toUpperCase() === "MP4"
  );
  if (fullMp4) return fullMp4;
  const videoWithAudio = options.find((o) => !isImageOption(o) && o.hasVideo && o.hasAudio);
  if (videoWithAudio) return videoWithAudio;
  const anyVideo = options.find((o) => !isImageOption(o) && o.hasVideo);
  if (anyVideo) return anyVideo;
  const firstPhoto = options.find(isImageOption);
  if (firstPhoto) return firstPhoto;
  return options[0];
}

export default function PublicHome({
  siteConfig,
  theme,
  onToggleTheme,
  currentUser,
  userSuspended,
}: PublicHomeProps) {
  const {
    settings,
    branding,
    ads = [],
    adPlacements,
    homepage,
    theme: themeConfig,
    platforms,
    content,
  } = siteConfig;
  const activePlatforms = platforms.filter((p) => p.enabled);
  const desktopLogo = branding?.logoUrl || settings.logoUrl || VILO_BRAND_LOGO_PATH;
  const mobileLogo = branding?.mobileLogoUrl || desktopLogo;
  const isWordmarkLogo = desktopLogo === VILO_BRAND_LOGO_PATH;
  const isMobileWordmarkLogo = mobileLogo === VILO_BRAND_LOGO_PATH;
  const logoW = Math.min(200, Math.max(20, branding?.logoWidth || (isWordmarkLogo ? 112 : 32)));
  const logoH = Math.min(64, Math.max(20, branding?.logoHeight || (isWordmarkLogo ? 38 : 32)));
  const cardRadius = getRadiusClass(themeConfig?.borderRadius);
  const primaryColor = themeConfig?.primaryColor || "#2563EB";
  const buttonColor = themeConfig?.buttonColor || primaryColor;

  const getPrimaryBtnStyle = (): React.CSSProperties => {
    if (themeConfig?.buttonStyle === "outline") {
      return {
        borderColor: buttonColor,
        borderWidth: "2px",
        borderStyle: "solid",
        color: theme === "dark" ? "#FFFFFF" : buttonColor,
        backgroundColor: "transparent",
      };
    }
    if (themeConfig?.buttonStyle === "soft") {
      return {
        backgroundColor: `${buttonColor}26`,
        color: theme === "dark" ? "#FFFFFF" : buttonColor,
      };
    }
    return {
      backgroundColor: buttonColor,
      color: "#FFFFFF",
    };
  };

  const darkCardStyle: React.CSSProperties | undefined =
    theme === "dark" && themeConfig?.cardColor
      ? { backgroundColor: themeConfig.cardColor }
      : undefined;

  const darkBgStyle: React.CSSProperties | undefined =
    theme === "dark" && themeConfig?.backgroundColor
      ? { backgroundColor: themeConfig.backgroundColor }
      : undefined;

  const inputRef = useRef<HTMLInputElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const inFlightUrlRef = useRef<string>("");

  const [urlInput, setUrlInput] = useState("");
  const [urlPlaceholder, setUrlPlaceholder] = useState(
    homepage?.downloader?.placeholder ||
      "Paste a video URL from Facebook, Instagram, TikTok, YouTube, X, or Vimeo..."
  );
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [result, setResult] = useState<ExtractedVideo | null>(null);
  const [thumbFailed, setThumbFailed] = useState(false);
  const [studioImgFailed, setStudioImgFailed] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [startedDownloadId, setStartedDownloadId] = useState<string | null>(null);

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [openFaqId, setOpenFaqId] = useState<string | null>(content.faqs[0]?.id || null);
  const [legalModal, setLegalModal] = useState<"privacy" | "terms" | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);

  // User Sign Up / Sign In modal states
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authMode, setAuthMode] = useState<"signup" | "signin">("signup");
  const [authName, setAuthName] = useState("");
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Personal synced download history (for signed-in users)
  const [userHistory, setUserHistory] = useState<
    Array<{ id: string; platform: string; label: string; timestamp: number }>
  >([]);

  // Contact form states
  const [contactName, setContactName] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [contactSubject, setContactSubject] = useState("");
  const [contactType, setContactType] = useState<"general" | "copyright" | "bug" | "feedback">("general");
  const [contactMessage, setContactMessage] = useState("");
  const [contactSubmitting, setContactSubmitting] = useState(false);
  const [contactNotice, setContactNotice] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  // Share-target incoming state & PWA install status
  const {
    isInstalled: isPwaInstalled,
    isInstallable: isPwaInstallable,
    isIOS,
    install: installPwa,
  } = usePWAInstall();
  const [appGuideOpen, setAppGuideOpen] = useState(false);
  const [appGuideTab, setAppGuideTab] = useState<"chrome" | "apk">("chrome");
  const shareProcessedRef = useRef(false);
  const [sharedBanner, setSharedBanner] = useState<{
    title?: string;
    autoDownloading?: boolean;
    startedLabel?: string;
  } | null>(null);

  // Toast notification
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3600);
  };

  useEffect(() => {
    if (content.faqs.length > 0 && !openFaqId) {
      setOpenFaqId(content.faqs[0].id);
    }
  }, [content.faqs, openFaqId]);

  useEffect(() => {
    if (homepage?.downloader?.placeholder) {
      setUrlPlaceholder(homepage.downloader.placeholder);
    }
  }, [homepage?.downloader?.placeholder]);

  // Listen to authenticated user's Firestore download history
  useEffect(() => {
    if (!currentUser) {
      setUserHistory([]);
      return;
    }
    const colPath = `users/${currentUser.uid}/downloads`;
    const q = query(collection(db, colPath), orderBy("timestamp", "desc"), limit(15));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const items: Array<{ id: string; platform: string; label: string; timestamp: number }> = [];
        snap.forEach((d) => {
          const data = d.data();
          items.push({
            id: String(data.id || d.id),
            platform: String(data.platform || ""),
            label: String(data.label || ""),
            timestamp: Number(data.timestamp || 0),
          });
        });
        setUserHistory(items);
      },
      (err) => {
        console.warn("Unable to sync personal history:", err);
      }
    );
    return () => unsub();
  }, [currentUser]);

  const detectedPlatformId = detectPlatformClient(urlInput);
  const detectedPlatformObj: PlatformConfig | undefined = detectedPlatformId
    ? platforms.find((p) => p.id === detectedPlatformId)
    : undefined;

  const handlePaste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text && text.trim()) {
        setUrlInput(text.trim());
        setErrorMessage(null);
        showToast("URL pasted from clipboard.");
      } else {
        showToast("Clipboard is empty.");
      }
    } catch {
      showToast("Clipboard access unavailable. Paste manually into the input field.");
      inputRef.current?.focus();
    }
  };

  const handleClear = () => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
      inFlightUrlRef.current = "";
      setIsLoading(false);
    }
    setUrlInput("");
    setErrorMessage(null);
    setResult(null);
    inputRef.current?.focus();
  };

  const extractUrl = async (rawTargetUrl: string, options?: { autoDownload?: boolean; sharedTitle?: string }) => {
    const cleanUrl = rawTargetUrl.trim();
    const shouldAutoDownload = Boolean(options?.autoDownload);

    if (!cleanUrl) {
      setErrorMessage("Please enter or paste a video URL to continue.");
      return;
    }

    let parsed: URL;
    try {
      parsed = new URL(cleanUrl);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        setErrorMessage("Only http and https video URLs are supported.");
        return;
      }
    } catch {
      setErrorMessage("Invalid URL format. Please paste the complete link starting with https://");
      return;
    }

    const platform = detectPlatformClient(cleanUrl);
    if (!platform) {
      setErrorMessage(
        "This URL is not from a currently supported platform. Try Facebook, Instagram, TikTok, YouTube, X (Twitter), or Vimeo."
      );
      return;
    }

    const platformCfg = platforms.find((p) => p.id === platform);
    if (!platformCfg || !platformCfg.enabled) {
      setErrorMessage(`${platformCfg?.displayName || platform} downloads are currently disabled.`);
      return;
    }

    if (isLoading && inFlightUrlRef.current === cleanUrl) {
      return;
    }

    if (abortRef.current) {
      abortRef.current.abort();
    }

    const controller = new AbortController();
    abortRef.current = controller;
    inFlightUrlRef.current = cleanUrl;

    setIsLoading(true);
    setErrorMessage(null);
    setResult(null);
    setThumbFailed(false);

    try {
      const res = await fetch("/api/extract", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: cleanUrl,
          userId: currentUser?.uid || undefined,
        }),
        signal: controller.signal,
      });

      const payload = await res.json();
      if (!res.ok) {
        setErrorMessage(payload?.error || "Unable to fetch video information for this URL.");
        setSharedBanner(null);
        return;
      }

      const extracted = payload as ExtractedVideo;
      setResult(extracted);

      // Persist global download log to Firestore for cross-session admin durability
      const dlTs = Math.floor(Date.now());
      const globalDlId = `gdl_${dlTs}_${Math.random().toString(36).slice(2, 7)}`;
      const firstOpt = extracted.qualityOptions?.[0];
      const globalPayload: Record<string, any> = {
        id: globalDlId,
        platform: String(extracted.platform || "youtube").slice(0, 64),
        platformName: String(extracted.platformName || extracted.platform || "Video").slice(0, 64),
        label: String(extracted.title || extracted.platformName || "Video Download").slice(0, 128),
        status: "success",
        format: String(firstOpt?.format || "MP4").slice(0, 16),
        quality: String(firstOpt?.quality || "Standard").slice(0, 32),
        urlDomain: String(parsed.hostname || "").slice(0, 128),
        timestamp: dlTs,
      };
      if (currentUser?.uid) {
        globalPayload.userId = currentUser.uid.slice(0, 128);
      }
      setDoc(doc(db, "global_downloads", globalDlId), globalPayload).catch(() => {});

      if (shouldAutoDownload) {
        const bestOpt = pickBestQualityOption(extracted.qualityOptions);
        if (bestOpt) {
          triggerDownload(bestOpt, extracted);
          setSharedBanner({
            title: options?.sharedTitle || extracted.title,
            autoDownloading: true,
            startedLabel: bestOpt.label,
          });
        }
      }
    } catch (err: any) {
      if (err?.name === "AbortError") return;
      setErrorMessage("Network error while connecting to VILO extraction service. Please try again.");
      setSharedBanner(null);
    } finally {
      if (inFlightUrlRef.current === cleanUrl) {
        inFlightUrlRef.current = "";
        setIsLoading(false);
      }
    }
  };

  const handleExtract = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setSharedBanner(null);
    await extractUrl(urlInput, { autoDownload: false });
  };

  const buildSafeFilename = (opt: QualityOption, videoData?: ExtractedVideo | null): string => {
    const source = videoData ?? result;
    const base = (source?.title || "vilo_video")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 60);
    return `${base || "vilo_video"}_${opt.quality.toLowerCase().replace(/[^a-z0-9]+/g, "_")}.${opt.format.toLowerCase()}`;
  };

  const triggerDownload = (opt: QualityOption, videoData?: ExtractedVideo | null) => {
    if (!opt.url) {
      showToast("This stream URL is unavailable.");
      return;
    }
    const activeVideo = videoData ?? result;
    const filename = buildSafeFilename(opt, activeVideo);
    const downloadHref = `/api/download?url=${encodeURIComponent(opt.url)}&filename=${encodeURIComponent(filename)}`;

    const anchor = document.createElement("a");
    anchor.href = downloadHref;
    anchor.download = filename;
    anchor.rel = "noopener noreferrer";
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);

    setStartedDownloadId(opt.id);
    window.setTimeout(() => setStartedDownloadId((curr) => (curr === opt.id ? null : curr)), 3000);
    showToast(`Starting download: ${opt.label}`);

    // Persist to personal cloud history if signed in
    if (currentUser && activeVideo) {
      const ts = Date.now();
      const itemId = `dl_${ts}_${Math.random().toString(36).slice(2, 6)}`;
      const colPath = `users/${currentUser.uid}/downloads`;
      setDoc(doc(db, colPath, itemId), {
        id: itemId,
        userId: currentUser.uid,
        platform: activeVideo.platformName.slice(0, 64),
        label: `${activeVideo.title.slice(0, 80)} (${opt.label})`.slice(0, 128),
        timestamp: ts,
      }).catch((err) => {
        console.warn("Could not save personal history:", err);
      });
    }
  };

  const handleDownloadOption = (opt: QualityOption) => {
    triggerDownload(opt, result);
  };

  const handleDownloadAllPhotos = (photos: QualityOption[]) => {
    if (photos.length === 0) return;
    photos.forEach((photo, idx) => {
      window.setTimeout(() => {
        triggerDownload(photo, result);
      }, idx * 350);
    });
    showToast(`Starting download for ${photos.length} photo${photos.length > 1 ? "s" : ""}...`);
  };

  // Auto-handle incoming OS Share Target payload (/share?url=...&text=...&title=...)
  useEffect(() => {
    if (shareProcessedRef.current) return;
    if (!platforms || platforms.length === 0) return;

    const { sharedUrl, sharedTitle, isShareRoute } = extractSharedUrlFromLocation();
    if (!isShareRoute) return;

    shareProcessedRef.current = true;
    try {
      window.history.replaceState({}, "", "/");
    } catch {
      // Ignore history restrictions
    }

    if (!sharedUrl) {
      setErrorMessage(
        "No valid social media video URL was found in the shared item. Please share or paste a direct video link."
      );
      return;
    }

    setUrlInput(sharedUrl);
    setSharedBanner({
      title: sharedTitle || "Shared Video",
      autoDownloading: false,
    });
    showToast("Shared link received — preparing download...");
    void extractUrl(sharedUrl, { autoDownload: true, sharedTitle });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [platforms]);

  const handleCopyDownloadLink = async (opt: QualityOption) => {
    const filename = buildSafeFilename(opt);
    const fullUrl = `${window.location.origin}/api/download?url=${encodeURIComponent(opt.url)}&filename=${encodeURIComponent(filename)}`;
    try {
      await navigator.clipboard.writeText(fullUrl);
      setCopiedId(opt.id);
      showToast("Download link copied.");
      window.setTimeout(() => setCopiedId((curr) => (curr === opt.id ? null : curr)), 2000);
    } catch {
      showToast("Could not copy link automatically.");
    }
  };

  const handleSelectPlatform = (p: PlatformConfig) => {
    setUrlPlaceholder(`Paste a ${p.displayName} URL (e.g. ${PLATFORM_URL_HINTS[p.id]})`);
    const downloaderEl = document.getElementById("home");
    downloaderEl?.scrollIntoView({ behavior: "smooth" });
    window.setTimeout(() => inputRef.current?.focus(), 250);
  };

  const openAuthModal = (mode: "signup" | "signin" = "signup") => {
    setAuthMode(mode);
    setAuthError(null);
    setAuthPassword("");
    setShowPassword(false);
    setAuthModalOpen(true);
  };

  const mapAuthError = (err: any): string => {
    const code = String(err?.code || "");
    if (code === "auth/email-already-in-use") {
      return "An account with this email already exists. Try signing in instead.";
    }
    if (code === "auth/invalid-email") {
      return "Please enter a valid email address.";
    }
    if (code === "auth/weak-password") {
      return "Password must be at least 6 characters long.";
    }
    if (code === "auth/user-not-found" || code === "auth/wrong-password" || code === "auth/invalid-credential") {
      return "Invalid email or password.";
    }
    if (code === "auth/operation-not-allowed") {
      return "Email/Password sign-in is not yet enabled in Firebase Console -> Authentication -> Sign-in method.";
    }
    if (code === "auth/too-many-requests") {
      return "Too many attempts. Please wait a moment before trying again.";
    }
    return err?.message || "Authentication failed. Please try again.";
  };

  const handleEmailAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);

    const cleanName = authName.trim();
    const cleanEmail = authEmail.trim().toLowerCase();

    if (authMode === "signup" && (cleanName.length < 2 || cleanName.length > 120)) {
      setAuthError("Please enter your full name (2 to 120 characters).");
      return;
    }
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || cleanEmail.length > 128) {
      setAuthError("Please enter a valid email address.");
      return;
    }
    if (authPassword.length < 6 || authPassword.length > 128) {
      setAuthError("Password must be between 6 and 128 characters.");
      return;
    }

    setAuthSubmitting(true);
    try {
      if (authMode === "signup") {
        const cred = await createUserWithEmailAndPassword(auth, cleanEmail, authPassword);
        try {
          sessionStorage.setItem(`vilo_signup_name_${cred.user.uid}`, cleanName);
        } catch {
          // Ignore storage errors
        }
        await updateProfile(cred.user, { displayName: cleanName });

        // Persist user profile with real displayName to Firestore and backend registry
        const now = Math.floor(Date.now());
        try {
          const userRef = doc(db, "users", cred.user.uid);
          const snap = await getDoc(userRef);
          if (!snap.exists()) {
            await setDoc(userRef, {
              uid: cred.user.uid,
              email: cleanEmail,
              displayName: cleanName,
              createdAt: now,
              lastLogin: now,
              blocked: false,
            });
          } else {
            await updateDoc(userRef, {
              displayName: cleanName,
              email: cleanEmail,
              lastLogin: now,
            });
          }
        } catch (fsErr) {
          console.warn("Firestore signup profile sync warning:", fsErr);
        }

        const syncPayload = JSON.stringify({
          uid: cred.user.uid,
          email: cleanEmail,
          displayName: cleanName,
          createdAt: now,
          lastLoginAt: now,
        });
        try {
          const syncRes = await fetch("/api/users/sync", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: syncPayload,
          });
          if (!syncRes.ok) {
            setTimeout(() => {
              fetch("/api/users/sync", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: syncPayload,
              }).catch(() => {});
            }, 800);
          }
        } catch {
          setTimeout(() => {
            fetch("/api/users/sync", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: syncPayload,
            }).catch(() => {});
          }, 800);
        }

        try {
          sessionStorage.removeItem(`vilo_signup_name_${cred.user.uid}`);
        } catch {
          // Ignore storage errors
        }

        setAuthModalOpen(false);
        setAuthName("");
        setAuthEmail("");
        setAuthPassword("");
        showToast(`Welcome to ${settings.siteName}, ${cleanName}!`);
      } else {
        await signInWithEmailAndPassword(auth, cleanEmail, authPassword);
        setAuthModalOpen(false);
        setAuthPassword("");
        showToast("Signed in successfully.");
      }
    } catch (err: any) {
      setAuthError(mapAuthError(err));
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
      setAuthModalOpen(false);
      showToast("Signed in successfully.");
    } catch (err: any) {
      setAuthError(err?.message || "Google sign-in cancelled.");
      showToast(err?.message || "Sign-in cancelled.");
    }
  };

  const handleGoogleSignOut = async () => {
    try {
      await signOut(auth);
      setHistoryOpen(false);
      showToast("Signed out.");
    } catch {
      showToast("Could not sign out.");
    }
  };

  const handleDeleteHistoryItem = async (id: string) => {
    if (!currentUser) return;
    const colPath = `users/${currentUser.uid}/downloads`;
    try {
      await deleteDoc(doc(db, colPath, id));
      showToast("Removed from history.");
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `${colPath}/${id}`);
    }
  };

  const handleContactSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setContactNotice(null);

    if (!contactName.trim() || !contactEmail.trim() || contactMessage.trim().length < 5) {
      setContactNotice({ kind: "error", text: "Please fill in your name, a valid email, and a message." });
      return;
    }

    setContactSubmitting(true);
    try {
      const res = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: contactName.trim(),
          email: contactEmail.trim(),
          subject: contactSubject.trim() || "Support Inquiry",
          type: contactType,
          message: contactMessage.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setContactNotice({ kind: "error", text: data?.error || "Unable to submit message." });
        return;
      }
      const fbTs = Math.floor(Date.now());
      const fbId = `fb_${fbTs}_${Math.random().toString(36).slice(2, 7)}`;
      const fbPayload: Record<string, any> = {
        id: fbId,
        username: contactName.trim().slice(0, 128),
        email: contactEmail.trim().slice(0, 128),
        message: `${contactSubject.trim() ? `[${contactSubject.trim()}] ` : ""}${contactMessage.trim()}`.slice(0, 2048),
        type: contactType,
        timestamp: fbTs,
      };
      if (currentUser?.uid) {
        fbPayload.userId = currentUser.uid.slice(0, 128);
      }
      setDoc(doc(db, "feedback", fbId), fbPayload).catch(() => {});

      setContactNotice({ kind: "success", text: data?.message || "Message sent successfully." });
      setContactName("");
      setContactEmail("");
      setContactSubject("");
      setContactMessage("");
    } catch {
      setContactNotice({ kind: "error", text: "Network error submitting form. Please try again." });
    } finally {
      setContactSubmitting(false);
    }
  };

  // Suspended user notice
  if (userSuspended) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-[#080F1E] text-slate-900 dark:text-slate-100 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center space-y-5">
          <div className="w-12 h-12 rounded-xl bg-red-500/10 text-red-600 dark:text-red-400 flex items-center justify-center mx-auto">
            <AlertCircle className="w-6 h-6" />
          </div>
          <h1 className="font-display text-xl font-bold">Account Suspended</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            Your account access has been temporarily suspended by an administrator. If you believe this is an error, please contact {settings.contactEmail}.
          </p>
          <button
            onClick={handleGoogleSignOut}
            className="w-full py-2.5 px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold transition-colors cursor-pointer"
          >
            Sign Out
          </button>
        </div>
      </div>
    );
  }

  // Maintenance mode gate for public visitors
  if (settings.maintenanceMode) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-[#080F1E] text-slate-900 dark:text-slate-100 flex flex-col">
        <header className="h-16 border-b border-slate-200 dark:border-slate-800/80 px-6 flex items-center justify-between max-w-6xl w-full mx-auto">
          <div className="flex items-center gap-2.5">
            <BrandLogoImg
              src={settings.logoUrl || VILO_BRAND_LOGO_PATH}
              alt={settings.siteName}
              width={settings.logoUrl === VILO_BRAND_LOGO_PATH || !settings.logoUrl ? 104 : 32}
              height={settings.logoUrl === VILO_BRAND_LOGO_PATH || !settings.logoUrl ? 34 : 32}
            />
            {(settings.logoUrl && settings.logoUrl !== VILO_BRAND_LOGO_PATH) && (
              <span className="font-display font-bold text-lg tracking-tight">{settings.siteName}</span>
            )}
          </div>
          <button
            onClick={onToggleTheme}
            aria-label="Toggle color theme"
            className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/60 transition-colors cursor-pointer"
          >
            {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </header>
        <main className="flex-1 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center space-y-4">
            <div className="w-12 h-12 rounded-xl bg-[#2563EB]/10 text-[#2563EB] dark:text-[#38BDF8] flex items-center justify-center mx-auto">
              <Sliders className="w-6 h-6" />
            </div>
            <h1 className="font-display text-2xl font-bold">Scheduled Maintenance</h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              {settings.announcement.message || "VILO is currently undergoing scheduled maintenance. Please check back shortly."}
            </p>
          </div>
        </main>
      </div>
    );
  }

  const todayIso = new Date().toISOString().slice(0, 10);
  const showAnnouncement =
    settings.announcement.enabled &&
    !bannerDismissed &&
    (!settings.announcement.startDate || settings.announcement.startDate <= todayIso) &&
    (!settings.announcement.endDate || settings.announcement.endDate >= todayIso);

  const announcementToneClass =
    settings.announcement.style === "warning"
      ? "bg-amber-600 text-white"
      : settings.announcement.style === "promo"
      ? "bg-emerald-600 text-white"
      : "text-white";

  const headerAppearanceClass =
    themeConfig?.headerAppearance === "solid"
      ? "bg-white dark:bg-[#080F1E] border-b border-slate-200 dark:border-slate-800"
      : themeConfig?.headerAppearance === "minimal"
      ? "bg-white/70 dark:bg-[#080F1E]/70 backdrop-blur-sm border-b border-slate-200/40 dark:border-slate-800/40"
      : "bg-white/90 dark:bg-[#080F1E]/90 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800/80";

  const hasSidebarAds =
    adPlacements?.sidebar !== false &&
    ads.some((ad) => ad.placement === "sidebar" && ad.enabled && ad.desktopVisible);

  const orderedSections: HomepageSectionId[] =
    homepage?.sectionOrder && homepage.sectionOrder.length > 0
      ? homepage.sectionOrder
      : ["hero", "platforms", "howItWorks", "features", "faq", "aboutContact"];

  const nonHeroSections = orderedSections.filter((s) => s !== "hero");

  return (
    <div
      style={darkBgStyle}
      className="min-h-screen flex flex-col bg-slate-50 text-slate-900 dark:bg-[#080F1E] dark:text-slate-100 transition-colors duration-200"
    >
      {/* Scheduled Announcement Banner (DB controlled) */}
      {showAnnouncement && (
        <div
          style={
            !settings.announcement.style || settings.announcement.style === "info"
              ? { backgroundColor: primaryColor }
              : undefined
          }
          className={`${announcementToneClass} text-xs sm:text-sm py-2.5 px-4`}
        >
          <div className="max-w-6xl mx-auto flex items-center justify-between gap-4">
            <p className="truncate font-medium">
              <span className="font-semibold">{settings.announcement.title}:</span>{" "}
              {settings.announcement.message}
            </p>
            <button
              onClick={() => setBannerDismissed(true)}
              aria-label="Dismiss announcement"
              className="p-1 rounded hover:bg-white/15 shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Ad Placement 1: Header Advertisement */}
      {adPlacements?.header !== false && ads.some((a) => a.placement === "header" && a.enabled) && (
        <div className="border-b border-slate-200/70 dark:border-slate-800/70 bg-white/70 dark:bg-[#0B1426]">
          <div className="max-w-5xl md:max-w-3xl mx-auto px-4 sm:px-6 py-2 md:py-1.5">
            <AdSlot placement="header" ads={ads} adPlacements={adPlacements} />
          </div>
        </div>
      )}

      {/* A. Top Navigation Bar (Strict 3-Zone Contract) */}
      <header className={`sticky top-0 z-40 h-16 sm:h-14 ${headerAppearanceClass}`}>
        <div className="max-w-5xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-3 sm:gap-6">
          {/* Center-logo layout option when logoPlacement === "center" on desktop */}
          {branding?.logoPlacement === "center" ? (
            <>
              <nav className="hidden lg:flex items-center gap-5 text-sm font-medium text-slate-600 dark:text-slate-300">
                <a href="#home" className="hover:text-[#2563EB] dark:hover:text-[#38BDF8] transition-colors whitespace-nowrap shrink-0">
                  Home
                </a>
                <a href="#supported-platforms" className="hover:text-[#2563EB] dark:hover:text-[#38BDF8] transition-colors whitespace-nowrap shrink-0">
                  Supported Platforms
                </a>
                <a href="#how-it-works" className="hover:text-[#2563EB] dark:hover:text-[#38BDF8] transition-colors whitespace-nowrap shrink-0">
                  How It Works
                </a>
                <a href="#faq" className="hover:text-[#2563EB] dark:hover:text-[#38BDF8] transition-colors whitespace-nowrap shrink-0">
                  FAQ
                </a>
                <button
                  type="button"
                  onClick={() => {
                    setAppGuideTab("chrome");
                    setAppGuideOpen(true);
                  }}
                  className="hover:text-[#2563EB] dark:hover:text-[#38BDF8] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Install Guide
                </button>
                <a href="#contact" className="hover:text-[#2563EB] dark:hover:text-[#38BDF8] transition-colors whitespace-nowrap shrink-0">
                  Contact
                </a>
              </nav>

              <a href="#home" className="flex items-center gap-2.5 min-w-0 whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] rounded-lg">
                <span className="inline-flex sm:hidden items-center">
                  <BrandLogoImg
                    src={mobileLogo}
                    alt={settings.siteName}
                    width={isMobileWordmarkLogo ? Math.min(Math.max(logoW, 96), 116) : Math.min(logoW, 110)}
                    height={isMobileWordmarkLogo ? Math.min(Math.max(logoH, 32), 38) : Math.min(logoH, 38)}
                  />
                </span>
                <span className="hidden sm:inline-flex items-center">
                  <BrandLogoImg
                    src={desktopLogo}
                    alt={settings.siteName}
                    width={logoW}
                    height={logoH}
                  />
                </span>
                {branding?.showSiteNameInHeader !== false && !isWordmarkLogo && (
                  <span className="font-display text-lg font-extrabold tracking-tight text-slate-900 dark:text-white truncate max-w-[140px] sm:max-w-none">
                    {settings.siteName}
                  </span>
                )}
              </a>
            </>
          ) : (
            <>
              {/* Zone 1: Brand Wordmark */}
              <a href="#home" className="flex items-center gap-2.5 min-w-0 whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] rounded-lg">
                <span className="inline-flex sm:hidden items-center">
                  <BrandLogoImg
                    src={mobileLogo}
                    alt={settings.siteName}
                    width={isMobileWordmarkLogo ? Math.min(Math.max(logoW, 96), 116) : Math.min(logoW, 110)}
                    height={isMobileWordmarkLogo ? Math.min(Math.max(logoH, 32), 38) : Math.min(logoH, 38)}
                  />
                </span>
                <span className="hidden sm:inline-flex items-center">
                  <BrandLogoImg
                    src={desktopLogo}
                    alt={settings.siteName}
                    width={logoW}
                    height={logoH}
                  />
                </span>
                {branding?.showSiteNameInHeader !== false && !isWordmarkLogo && (
                  <span className="font-display text-lg font-extrabold tracking-tight text-slate-900 dark:text-white truncate max-w-[140px] sm:max-w-none">
                    {settings.siteName}
                  </span>
                )}
              </a>

              {/* Zone 2: Concise Single-Line Navigation Links */}
              <nav className="hidden lg:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-300">
                {[
                  { href: "#supported-platforms", label: "Platforms" },
                  { href: "#how-it-works", label: "How It Works" },
                  { href: "#faq", label: "FAQ" },
                  { href: "#about", label: "About" },
                  { href: "#contact", label: "Contact" },
                ].map((link) => (
                  <a
                    key={link.href}
                    href={link.href}
                    className="relative py-1 hover:text-slate-950 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 after:content-[''] after:absolute after:left-0 after:bottom-0 after:h-[1.5px] after:w-full after:scale-x-0 hover:after:scale-x-100 after:bg-[#2563EB] dark:after:bg-[#38BDF8] after:transition-transform after:duration-200 after:origin-left"
                  >
                    {link.label}
                  </a>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    setAppGuideTab("chrome");
                    setAppGuideOpen(true);
                  }}
                  className="relative py-1 hover:text-slate-950 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer after:content-[''] after:absolute after:left-0 after:bottom-0 after:h-[1.5px] after:w-full after:scale-x-0 hover:after:scale-x-100 after:bg-[#2563EB] dark:after:bg-[#38BDF8] after:transition-transform after:duration-200 after:origin-left"
                >
                  Install Guide
                </button>
              </nav>
            </>
          )}

          {/* Zone 3: Theme Toggle + Install App + Account / Mobile Menu */}
          <div className="flex items-center gap-2 shrink-0">
            <div className="hidden md:flex">
              <PWAInstallButton
                compact
                apkUrl={settings.apkDownloadUrl}
                source="header"
                onOpenGuide={(tab) => {
                  setAppGuideTab(tab || "chrome");
                  setAppGuideOpen(true);
                }}
                onInstalled={(msg) =>
                  showToast(msg || "VILO installed! Share videos from social apps directly to VILO.")
                }
              />
            </div>

            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              className="h-11 w-11 sm:h-10 sm:w-10 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C30] text-slate-700 dark:text-slate-200 hover:border-[#2563EB]/50 flex items-center justify-center transition-colors cursor-pointer"
            >
              {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            {currentUser ? (
              <div className="hidden sm:flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setHistoryOpen(true)}
                  className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C30] text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-[#2563EB]/50 flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <History className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#38BDF8]" />
                  <span>History ({userHistory.length})</span>
                </button>
                <button
                  type="button"
                  onClick={handleGoogleSignOut}
                  aria-label="Sign out"
                  title={`Signed in as ${currentUser.displayName || currentUser.email}`}
                  className="h-10 w-10 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C30] text-slate-600 dark:text-slate-300 hover:text-red-500 flex items-center justify-center cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => openAuthModal("signup")}
                className="hidden sm:inline-flex h-10 px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <UserIcon className="w-4 h-4" />
                <span>Sign Up</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Toggle navigation menu"
              aria-expanded={mobileMenuOpen}
              className="lg:hidden h-11 w-11 sm:h-10 sm:w-10 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C30] text-slate-700 dark:text-slate-200 flex items-center justify-center cursor-pointer"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="lg:hidden max-h-[calc(100dvh-4rem)] overflow-y-auto overscroll-contain border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1426] px-4 py-4 space-y-1.5 shadow-xl">
            {[
              { href: "#home", label: "Home" },
              { href: "#supported-platforms", label: "Supported Platforms" },
              { href: "#how-it-works", label: "How It Works" },
              { href: "#faq", label: "FAQ" },
              { href: "#about", label: "About Us" },
              { href: "#contact", label: "Contact" },
            ].map((item) => (
              <a
                key={item.href}
                href={item.href}
                onClick={() => setMobileMenuOpen(false)}
                className="min-h-[44px] flex items-center px-3.5 rounded-xl text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#111C30] active:bg-slate-100 dark:active:bg-[#111C30]"
              >
                {item.label}
              </a>
            ))}
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                setAppGuideTab("chrome");
                setAppGuideOpen(true);
              }}
              className="w-full min-h-[44px] text-left flex items-center px-3.5 rounded-xl text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#111C30] cursor-pointer"
            >
              Install Guide (Chrome &amp; APK)
            </button>
            <div className="pt-3 mt-1 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
              <PWAInstallButton
                apkUrl={settings.apkDownloadUrl}
                source="drawer"
                onOpenGuide={(tab) => {
                  setMobileMenuOpen(false);
                  setAppGuideTab(tab || "chrome");
                  setAppGuideOpen(true);
                }}
                onInstalled={(msg) => {
                  setMobileMenuOpen(false);
                  showToast(msg || "VILO installed! Share videos from social apps directly to VILO.");
                }}
              />
              <div className="flex items-center gap-2">
                {currentUser ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        setHistoryOpen(true);
                      }}
                      className="flex-1 min-h-[44px] px-3 rounded-xl bg-slate-100 dark:bg-[#111C30] text-sm font-semibold text-slate-800 dark:text-slate-100 cursor-pointer"
                    >
                      History ({userHistory.length})
                    </button>
                    <button
                      type="button"
                      onClick={handleGoogleSignOut}
                      className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium text-red-600 dark:text-red-400 cursor-pointer"
                    >
                      Sign Out
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      openAuthModal("signup");
                    }}
                    className="w-full min-h-[44px] px-4 rounded-xl bg-[#2563EB] text-white text-sm font-semibold cursor-pointer"
                  >
                    Sign Up / Sign In
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </header>

      {/* Ad Placement 2: Below Navigation */}
      {adPlacements?.below_nav !== false && ads.some((a) => a.placement === "below_nav" && a.enabled) && (
        <div className="max-w-5xl md:max-w-3xl w-full mx-auto px-4 sm:px-6 pt-4 md:pt-3">
          <AdSlot placement="below_nav" ads={ads} adPlacements={adPlacements} />
        </div>
      )}

      <main className="flex-1">
        {/* B. Hero & Main Downloader (controlled by Homepage Builder) */}
        {homepage?.hero?.enabled !== false && (
          <section
            id="home"
            style={
              homepage?.hero?.backgroundImageUrl
                ? {
                    backgroundImage: `url(${homepage.hero.backgroundImageUrl})`,
                    backgroundSize: "cover",
                    backgroundPosition: "center",
                  }
                : undefined
            }
            className="relative overflow-hidden border-b border-slate-200/70 dark:border-slate-800/70"
          >
            {homepage?.hero?.backgroundImageUrl ? (
              <div className="absolute inset-0 bg-slate-950/65 pointer-events-none" />
            ) : (
              <>
                <img
                  src={heroPrismImg}
                  alt=""
                  aria-hidden="true"
                  referrerPolicy="no-referrer"
                  className="hidden dark:block absolute inset-0 w-full h-full object-cover opacity-35 pointer-events-none select-none"
                />
                <div className="absolute inset-0 bg-gradient-to-b from-slate-50/90 via-slate-50/95 to-slate-50 dark:from-[#080F1E]/70 dark:via-[#080F1E]/75 dark:to-[#080F1E] pointer-events-none" />
                <div className={`absolute inset-0 ${getSectionBgClass(homepage?.hero?.backgroundStyle || "grid")} pointer-events-none`} />
                <div className="absolute inset-0 bg-vilo-hero-glow pointer-events-none" />
              </>
            )}

            <div className="relative max-w-5xl mx-auto px-4 sm:px-6 pt-8 pb-12 sm:pt-12 sm:pb-14 lg:pt-14 lg:pb-16">
              <div className="text-center max-w-2xl mx-auto space-y-3.5 sm:space-y-3.5">
                <p
                  className={`text-xs sm:text-xs font-semibold tracking-wide ${
                    homepage?.hero?.backgroundImageUrl
                      ? "text-[#38BDF8]"
                      : "text-[#2563EB] dark:text-[#38BDF8]"
                  }`}
                >
                  {settings.siteName} Media Studio · Direct MP4 &amp; Audio Extraction
                </p>
                <h1
                  className={`font-display font-extrabold tracking-[-0.03em] leading-[1.08] bg-clip-text text-transparent ${
                    homepage?.hero?.backgroundImageUrl
                      ? "bg-gradient-to-r from-white via-[#BAE6FD] to-[#38BDF8]"
                      : "bg-gradient-to-r from-[#1E40AF] via-[#2563EB] to-[#0891B2] dark:from-white dark:via-[#93C5FD] dark:to-[#38BDF8]"
                  }`}
                  style={{
                    fontSize: "clamp(1.85rem, 3.2vw, 2.75rem)",
                    textWrap: "balance",
                  }}
                >
                  {homepage?.hero?.headline || settings.heroHeadline}
                </h1>
                <p
                  className={`text-sm sm:text-base leading-relaxed max-w-xl mx-auto ${
                    homepage?.hero?.backgroundImageUrl
                      ? "text-slate-200"
                      : "text-slate-600 dark:text-slate-300"
                  }`}
                >
                  {homepage?.hero?.subtitle || settings.heroSubtitle}
                </p>
              </div>

              {/* Ad Placement 3: Above Downloader */}
              {adPlacements?.above_downloader !== false &&
                ads.some((a) => a.placement === "above_downloader" && a.enabled) && (
                  <div className="mt-6 sm:mt-6 max-w-3xl md:max-w-2xl mx-auto">
                    <AdSlot placement="above_downloader" ads={ads} adPlacements={adPlacements} />
                  </div>
                )}

              {/* Dominant Downloader Console with Ambient Blue Backlight */}
              {homepage?.downloader?.enabled !== false && (
                <div className="relative mt-7 sm:mt-7 max-w-3xl md:max-w-2xl mx-auto group">
                  {/* Soft layered blue backlight glowing from behind */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -inset-x-6 -inset-y-4 rounded-[34px] bg-gradient-to-r from-[#2563EB]/30 via-[#38BDF8]/40 to-[#1D4ED8]/30 dark:from-[#2563EB]/55 dark:via-[#38BDF8]/45 dark:to-[#1D4ED8]/55 blur-2xl opacity-90 transition-opacity duration-300 group-focus-within:opacity-100"
                  />
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -inset-1 rounded-[24px] bg-gradient-to-r from-[#2563EB]/25 via-[#38BDF8]/35 to-[#2563EB]/25 dark:from-[#38BDF8]/40 dark:via-[#2563EB]/45 dark:to-[#38BDF8]/40 blur-md opacity-85"
                  />
                  <form
                    onSubmit={handleExtract}
                    style={darkCardStyle}
                    className={`relative bg-white/95 dark:bg-[#0B1528]/95 backdrop-blur-md ${cardRadius} p-3.5 sm:p-4 shadow-[0_0_46px_-8px_rgba(37,99,235,0.36),0_20px_48px_-16px_rgba(14,165,233,0.3)] dark:shadow-[0_0_64px_-6px_rgba(37,99,235,0.58),0_0_32px_-8px_rgba(56,189,248,0.45)]`}
                  >
                    <div className="flex flex-col sm:flex-row gap-2.5 sm:gap-2.5">
                      <div className="flex-1 min-w-0 flex items-center gap-2 bg-slate-50/90 dark:bg-[#080F1E]/90 border border-blue-100 dark:border-[#1E3A5F]/75 focus-within:border-[#2563EB] dark:focus-within:border-[#38BDF8] focus-within:ring-2 focus-within:ring-[#2563EB]/20 dark:focus-within:ring-[#38BDF8]/20 rounded-xl px-2.5 sm:px-3 min-h-[54px] sm:min-h-[48px] transition-all duration-150">
                        {detectedPlatformObj ? (
                          <span
                            className="w-8 h-8 rounded-lg bg-[#2563EB]/12 dark:bg-[#38BDF8]/15 text-[#2563EB] dark:text-[#38BDF8] flex items-center justify-center shrink-0"
                            title={detectedPlatformObj.displayName}
                          >
                            <PlatformIcon icon={detectedPlatformObj.icon} className="w-4 h-4" />
                          </span>
                        ) : (
                          <span className="w-8 h-8 rounded-lg bg-blue-50 dark:bg-[#132544] text-[#2563EB]/70 dark:text-[#38BDF8]/80 flex items-center justify-center shrink-0">
                            <Video className="w-4 h-4" aria-hidden="true" />
                          </span>
                        )}

                        <input
                          ref={inputRef}
                          id="video-url-input"
                          type="url"
                          inputMode="url"
                          aria-label="Social media video URL"
                          value={urlInput}
                          onChange={(e) => {
                            setUrlInput(e.target.value);
                            if (errorMessage) setErrorMessage(null);
                          }}
                          placeholder={urlPlaceholder}
                          className="flex-1 min-w-0 w-full bg-transparent border-0 outline-none text-base sm:text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 py-2.5 sm:py-2"
                        />

                        {urlInput && (
                          <button
                            type="button"
                            onClick={handleClear}
                            aria-label="Clear URL input"
                            className="min-h-[38px] min-w-[38px] rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center justify-center transition-colors cursor-pointer shrink-0"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={handlePaste}
                          className="min-h-[38px] sm:min-h-[34px] px-2.5 sm:px-3 rounded-lg bg-blue-50 dark:bg-[#132544] hover:bg-blue-100 dark:hover:bg-[#1A335C] text-[#1D4ED8] dark:text-[#7DD3FC] text-xs font-semibold flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <Clipboard className="w-3.5 h-3.5" />
                          <span>Paste</span>
                        </button>
                      </div>

                      <button
                        type="submit"
                        disabled={isLoading}
                        style={getPrimaryBtnStyle()}
                        className="w-full sm:w-auto min-h-[52px] sm:min-h-[48px] px-6 rounded-xl hover:opacity-95 active:scale-[0.99] disabled:opacity-60 font-semibold text-base sm:text-sm flex items-center justify-center gap-2 transition-all duration-150 shrink-0 cursor-pointer whitespace-nowrap shadow-[0_8px_24px_-4px_rgba(37,99,235,0.55)]"
                      >
                        {isLoading ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            <span>Processing...</span>
                          </>
                        ) : (
                          <>
                            <Download className="w-4 h-4" />
                            <span>{homepage?.hero?.buttonText || "Download"}</span>
                          </>
                        )}
                      </button>
                    </div>

                    {/* Interactive Platform Hints + Validation Status */}
                    <div className="mt-3 pt-2.5 border-t border-blue-100/70 dark:border-[#1E3A5F]/50 px-0.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar sm:flex-wrap sm:overflow-visible pb-0.5 sm:pb-0">
                        {detectedPlatformObj ? (
                          <span className="text-[#2563EB] dark:text-[#38BDF8] font-semibold whitespace-nowrap py-1">
                            Detected: {detectedPlatformObj.displayName}
                            {!detectedPlatformObj.enabled ? " (Currently disabled)" : ""}
                          </span>
                        ) : (
                          <>
                            <span className="mr-1 text-slate-400 dark:text-slate-500 whitespace-nowrap shrink-0">Quick:</span>
                            {activePlatforms.map((p) => (
                              <button
                                key={p.id}
                                type="button"
                                onClick={() => handleSelectPlatform(p)}
                                className="inline-flex items-center gap-1.5 min-h-[34px] px-2.5 py-1 rounded-lg bg-blue-50/70 sm:bg-transparent dark:bg-[#132544]/60 sm:dark:bg-transparent hover:bg-blue-50 dark:hover:bg-[#132544] text-slate-600 dark:text-slate-300 hover:text-[#2563EB] dark:hover:text-[#38BDF8] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                              >
                                <PlatformIcon icon={p.icon} className="w-3.5 h-3.5" />
                                <span>{p.displayName}</span>
                              </button>
                            ))}
                          </>
                        )}
                      </div>
                      <span className="hidden sm:inline text-slate-400 dark:text-slate-500 whitespace-nowrap shrink-0">
                        {homepage?.downloader?.helperText || "Public content only"}
                      </span>
                    </div>
                  </form>
                </div>
              )}

              {/* Share-to-Download App Quick Setup Strip */}
              {(!isPwaInstalled || Boolean(settings.apkDownloadUrl?.trim())) && (
                <div className="mt-4 max-w-3xl md:max-w-2xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3.5 sm:py-2.5 rounded-2xl bg-white/90 dark:bg-[#0B1528]/85 backdrop-blur-md shadow-[0_10px_30px_-12px_rgba(37,99,235,0.18)] dark:shadow-[0_12px_32px_-12px_rgba(37,99,235,0.28)] border border-blue-100/80 dark:border-[#1E3A5F]/60">
                  <div className="flex items-start sm:items-center gap-2.5 min-w-0 text-xs sm:text-xs text-slate-600 dark:text-slate-300">
                    <span className="w-8 h-8 sm:w-7 sm:h-7 rounded-lg bg-[#2563EB]/10 dark:bg-[#38BDF8]/10 text-[#2563EB] dark:text-[#38BDF8] flex items-center justify-center shrink-0 mt-0.5 sm:mt-0">
                      <Share2 className="w-3.5 h-3.5" />
                    </span>
                    <span className="leading-snug">
                      <strong className="font-semibold text-slate-900 dark:text-white">Share to Download:</strong>{" "}
                      Install VILO to appear in your phone&apos;s Share menu and download directly from social apps.
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 w-full sm:w-auto shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setAppGuideTab("chrome");
                        setAppGuideOpen(true);
                      }}
                      className="w-full sm:w-auto min-h-[42px] sm:min-h-[36px] px-3 rounded-xl border border-blue-100 dark:border-[#1E3A5F]/75 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-[#2563EB] dark:hover:text-[#38BDF8] hover:border-[#2563EB]/40 dark:hover:border-[#38BDF8]/40 transition-colors whitespace-nowrap shrink-0 cursor-pointer flex items-center justify-center"
                    >
                      Guide
                    </button>
                    <PWAInstallButton
                      compact
                      apkUrl={settings.apkDownloadUrl}
                      source="hero"
                      onOpenGuide={(tab) => {
                        setAppGuideTab(tab || "apk");
                        setAppGuideOpen(true);
                      }}
                      onInstalled={(msg) =>
                        showToast(msg || "VILO installed! Share videos from social apps directly to VILO.")
                      }
                    />
                  </div>
                </div>
              )}

              {/* Ad Placement 4: Below Downloader */}
              {adPlacements?.below_downloader !== false &&
                ads.some((a) => a.placement === "below_downloader" && a.enabled) && (
                  <div className="mt-6 sm:mt-5 max-w-3xl md:max-w-2xl mx-auto">
                    <AdSlot placement="below_downloader" ads={ads} adPlacements={adPlacements} />
                  </div>
                )}

              {/* Share-to-Download Live Banner */}
              {sharedBanner && (
                <div
                  className={`mt-6 max-w-3xl md:max-w-2xl mx-auto rounded-2xl border px-4 py-3 flex items-center justify-between gap-3 text-xs sm:text-sm ${
                    sharedBanner.autoDownloading
                      ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-800 dark:text-emerald-200"
                      : "bg-[#2563EB]/10 border-[#2563EB]/25 text-slate-800 dark:text-slate-100"
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Share2 className="w-4 h-4 text-[#2563EB] dark:text-[#38BDF8] shrink-0" />
                    <span className="truncate font-medium">
                      {sharedBanner.autoDownloading
                        ? `Shared to VILO — Auto-downloading ${sharedBanner.startedLabel || "best quality"}`
                        : "Shared link received — fetching available video formats..."}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSharedBanner(null)}
                    aria-label="Dismiss share notice"
                    className="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10 shrink-0 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* C. Loading / Error / Download Results */}
              {isLoading && (
                <div style={darkCardStyle} className={`mt-8 sm:mt-6 max-w-3xl md:max-w-2xl mx-auto bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-800 ${cardRadius} p-6 sm:p-5 flex items-center gap-4 shadow-sm`}>
                  <div className="w-11 h-11 rounded-xl bg-[#2563EB]/10 dark:bg-[#38BDF8]/10 flex items-center justify-center shrink-0">
                    <Loader2 className="w-5 h-5 text-[#2563EB] dark:text-[#38BDF8] animate-spin" />
                  </div>
                  <div>
                    <h2 className="font-display font-semibold text-base text-slate-900 dark:text-white">
                      Fetching video metadata
                    </h2>
                    <p className="text-sm text-slate-500 dark:text-slate-400">
                      Checking available formats and quality options from the source platform.
                    </p>
                  </div>
                </div>
              )}

              {errorMessage && !isLoading && (
                <div
                  role="alert"
                  className={`mt-8 sm:mt-6 max-w-3xl md:max-w-2xl mx-auto bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/60 ${cardRadius} p-5 flex items-start gap-3.5`}
                >
                  <AlertCircle className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                  <div className="space-y-1 text-sm">
                    <p className="font-semibold text-red-900 dark:text-red-200">Unable to process video</p>
                    <p className="text-red-700 dark:text-red-300 leading-relaxed">{errorMessage}</p>
                  </div>
                </div>
              )}

              {result && !isLoading && (() => {
                const photoOptions = result.qualityOptions.filter(isImageOption);
                const streamOptions = result.qualityOptions.filter((opt) => !isImageOption(opt));
                return (
                <div style={darkCardStyle} className={`mt-8 sm:mt-6 max-w-4xl md:max-w-3xl mx-auto bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-800 ${cardRadius} overflow-hidden shadow-[0_20px_50px_-20px_rgba(15,23,42,0.28)] dark:shadow-[0_24px_60px_-20px_rgba(2,6,23,0.85)]`}>
                  <div className="grid grid-cols-1 md:grid-cols-12 items-stretch">
                    {/* Thumbnail Preview Column */}
                    <div className="md:col-span-5 bg-slate-100 dark:bg-[#080F1E] flex flex-col justify-between border-b md:border-b-0 md:border-r border-slate-200 dark:border-slate-800">
                      <div className="relative aspect-video w-full bg-slate-900 flex items-center justify-center overflow-hidden">
                        {result.thumbnail && !thumbFailed ? (
                          <img
                            src={`/api/thumbnail?url=${encodeURIComponent(result.thumbnail)}`}
                            alt={result.title}
                            referrerPolicy="no-referrer"
                            onError={() => setThumbFailed(true)}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="flex flex-col items-center justify-center gap-2 text-slate-400 p-6 text-center">
                            <PlatformIcon icon={result.platform} className="w-9 h-9 text-[#38BDF8]" />
                            <span className="text-xs font-medium">{result.platformName} Media</span>
                          </div>
                        )}
                        <div className="absolute inset-0 bg-gradient-to-t from-black/65 via-transparent to-transparent pointer-events-none" />
                        {photoOptions.length > 0 && (
                          <span className="absolute top-2.5 left-2.5 bg-slate-950/85 backdrop-blur-sm text-white text-[11px] font-semibold px-2.5 py-0.5 rounded-md border border-white/10 inline-flex items-center gap-1">
                            <ImageIcon className="w-3 h-3 text-[#38BDF8]" />
                            {photoOptions.length > 1 ? `Photo Carousel · ${photoOptions.length}` : "Photo Post"}
                          </span>
                        )}
                        {result.duration && (
                          <span className="absolute bottom-2.5 right-2.5 bg-slate-950/85 backdrop-blur-sm text-white text-xs font-mono tabular-nums px-2 py-0.5 rounded-md border border-white/10">
                            {result.duration}
                          </span>
                        )}
                      </div>

                      <div className="p-5 space-y-2.5">
                        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                          <span className="font-semibold text-[#2563EB] dark:text-[#38BDF8]">
                            {result.platformName}
                          </span>
                          {result.creator && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="truncate">{result.creator}</span>
                            </>
                          )}
                        </div>
                        <h2 className="font-display font-bold text-base sm:text-lg text-slate-900 dark:text-white leading-snug line-clamp-2">
                          {result.title}
                        </h2>
                      </div>
                    </div>

                    {/* Available Quality & Formats Column */}
                    <div className="md:col-span-7 p-5 sm:p-6 flex flex-col justify-between gap-4">
                      <div className="space-y-5">
                        {photoOptions.length > 0 && (
                          <div>
                            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                              <h3 className="font-display font-semibold text-sm text-slate-900 dark:text-white flex items-center gap-1.5">
                                <ImageIcon className="w-4 h-4 text-[#2563EB] dark:text-[#38BDF8]" />
                                <span>Photos &amp; Slides ({photoOptions.length})</span>
                              </h3>
                              {photoOptions.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => handleDownloadAllPhotos(photoOptions)}
                                  style={getPrimaryBtnStyle()}
                                  className="min-h-[34px] px-3 rounded-lg hover:opacity-90 text-xs font-semibold flex items-center gap-1.5 transition-opacity cursor-pointer"
                                >
                                  <Download className="w-3.5 h-3.5" />
                                  <span>Download All Photos</span>
                                </button>
                              )}
                            </div>

                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                              {photoOptions.map((opt, idx) => (
                                <div
                                  key={opt.id}
                                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B1426]/60 overflow-hidden flex flex-col"
                                >
                                  <div className="relative aspect-square bg-slate-900 overflow-hidden">
                                    <img
                                      src={`/api/thumbnail?url=${encodeURIComponent(opt.previewUrl || opt.url)}`}
                                      alt={opt.label}
                                      referrerPolicy="no-referrer"
                                      className="w-full h-full object-cover"
                                    />
                                    <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-slate-950/80 text-white text-[10px] font-mono tabular-nums">
                                      #{idx + 1} · {opt.format}
                                    </span>
                                  </div>
                                  <div className="p-2 flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => handleDownloadOption(opt)}
                                      style={getPrimaryBtnStyle()}
                                      className="flex-1 min-h-[34px] px-2.5 rounded-lg hover:opacity-90 text-[11px] font-semibold flex items-center justify-center gap-1 transition-opacity cursor-pointer whitespace-nowrap"
                                    >
                                      {startedDownloadId === opt.id ? (
                                        <>
                                          <Check className="w-3 h-3" />
                                          <span>Saved</span>
                                        </>
                                      ) : (
                                        <>
                                          <Download className="w-3 h-3" />
                                          <span>Download</span>
                                        </>
                                      )}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleCopyDownloadLink(opt)}
                                      title="Copy download link"
                                      aria-label={`Copy link for ${opt.label}`}
                                      className="h-[34px] w-[34px] rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800 flex items-center justify-center transition-colors cursor-pointer shrink-0"
                                    >
                                      {copiedId === opt.id ? (
                                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                                      ) : (
                                        <Copy className="w-3.5 h-3.5" />
                                      )}
                                    </button>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {streamOptions.length > 0 && (
                          <div>
                            <div className="flex items-center justify-between gap-2 mb-3.5">
                              <h3 className="font-display font-semibold text-sm text-slate-900 dark:text-white">
                                {photoOptions.length > 0 ? "Additional Video & Audio" : "Available Formats"}
                              </h3>
                              <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                                {streamOptions.length} {streamOptions.length === 1 ? "stream" : "streams"}
                              </span>
                            </div>

                            <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                              {streamOptions.map((opt) => {
                                const isCompleteMedia = opt.hasVideo && opt.hasAudio;
                                return (
                                  <div
                                    key={opt.id}
                                    className={`p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                                      isCompleteMedia
                                        ? "bg-blue-50/50 dark:bg-[#2563EB]/[0.06]"
                                        : "bg-slate-50/70 dark:bg-[#0B1426]/60"
                                    }`}
                                  >
                                    <div className="min-w-0 space-y-0.5">
                                      <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                                        {opt.label}
                                      </div>
                                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                                        <span>{opt.format}</span>
                                        {opt.size && (
                                          <>
                                            <span aria-hidden="true">·</span>
                                            <span>{opt.size}</span>
                                          </>
                                        )}
                                        <span aria-hidden="true">·</span>
                                        <span>
                                          {isImageOption(opt)
                                            ? "Photo · High Res"
                                            : opt.hasVideo && opt.hasAudio
                                            ? "Video + Audio"
                                            : opt.hasVideo
                                            ? "Video Only"
                                            : "Audio Only"}
                                        </span>
                                        {opt.watermarkNote && (
                                          <>
                                            <span aria-hidden="true">·</span>
                                            <span>{opt.watermarkNote}</span>
                                          </>
                                        )}
                                      </div>
                                    </div>

                                    <div className="flex items-center gap-2 w-full sm:w-auto shrink-0">
                                      <button
                                        type="button"
                                        onClick={() => handleDownloadOption(opt)}
                                        style={getPrimaryBtnStyle()}
                                        className="flex-1 sm:flex-initial min-h-[44px] sm:min-h-[36px] px-4 rounded-lg hover:opacity-90 text-xs font-semibold flex items-center justify-center gap-1.5 transition-opacity cursor-pointer whitespace-nowrap"
                                      >
                                        {startedDownloadId === opt.id ? (
                                          <>
                                            <Check className="w-3.5 h-3.5" />
                                            <span>Downloading</span>
                                          </>
                                        ) : (
                                          <>
                                            <Download className="w-3.5 h-3.5" />
                                            <span>Download</span>
                                          </>
                                        )}
                                      </button>

                                      <button
                                        type="button"
                                        onClick={() => handleCopyDownloadLink(opt)}
                                        title="Copy download link"
                                        aria-label={`Copy link for ${opt.label}`}
                                        className="h-11 w-11 sm:h-9 sm:w-9 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800 flex items-center justify-center transition-colors cursor-pointer shrink-0"
                                      >
                                        {copiedId === opt.id ? (
                                          <Check className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-emerald-500" />
                                        ) : (
                                          <Copy className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                                        )}
                                      </button>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>

                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Only media files provided directly by the source platform are listed.
                      </p>
                    </div>
                  </div>
                </div>
                );
              })()}

              {/* Ad Placement 5: Hero Bottom */}
              {adPlacements?.hero_bottom !== false &&
                ads.some((a) => a.placement === "hero_bottom" && a.enabled) && (
                  <div className="mt-6 max-w-4xl md:max-w-2xl mx-auto">
                    <AdSlot placement="hero_bottom" ads={ads} adPlacements={adPlacements} />
                  </div>
                )}
            </div>
          </section>
        )}

        {/* Dynamic Ordered Content Sections + Optional Desktop Sidebar Ads */}
        <div className={hasSidebarAds ? "max-w-6xl mx-auto px-4 sm:px-6 flex flex-col xl:flex-row gap-6 items-start" : ""}>
          <div className={hasSidebarAds ? "flex-1 min-w-0 w-full" : ""}>
            {nonHeroSections.map((sectionId, idx) => {
              const showBetweenAd =
                idx === 0 &&
                adPlacements?.between_sections !== false &&
                ads.some((a) => a.placement === "between_sections" && a.enabled);

              if (sectionId === "platforms") {
                if (homepage?.platforms?.enabled === false) return null;
                return (
                  <React.Fragment key="platforms">
                    <section
                      id="supported-platforms"
                      className={`scroll-mt-16 ${getSectionBgClass(homepage?.platforms?.backgroundStyle)}`}
                    >
                      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-12 sm:py-14 lg:py-16">
                        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 sm:gap-4 mb-8 sm:mb-7">
                          <div className="max-w-2xl">
                            <p className="text-xs font-semibold tracking-wide text-[#2563EB] dark:text-[#38BDF8] mb-2">
                              01. Supported Networks
                            </p>
                            <h2 className="font-display text-2xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                              {homepage?.platforms?.title || "Supported Platforms"}
                            </h2>
                            <p className="mt-2 sm:mt-1.5 text-sm sm:text-sm text-slate-600 dark:text-slate-400">
                              {homepage?.platforms?.subtitle ||
                                "Select a platform below or paste any supported public video link into the downloader above."}
                            </p>
                          </div>
                          <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                            {activePlatforms.length} active platforms
                          </span>
                        </div>

                        {activePlatforms.length === 0 ? (
                          <div style={darkCardStyle} className={`bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-800 ${cardRadius} p-8 text-center text-sm text-slate-500 dark:text-slate-400`}>
                            No platforms are currently active. Please check back later.
                          </div>
                        ) : (
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-4">
                            {activePlatforms.map((platform) => (
                              <button
                                key={platform.id}
                                type="button"
                                onClick={() => handleSelectPlatform(platform)}
                                style={darkCardStyle}
                                className={`relative overflow-hidden text-left bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-800/90 hover:border-[#2563EB]/60 dark:hover:border-[#38BDF8]/60 hover:-translate-y-0.5 ${cardRadius} p-5 sm:p-5 transition-all duration-200 group cursor-pointer flex flex-col justify-between shadow-xs hover:shadow-md dark:hover:shadow-[0_18px_40px_-20px_rgba(37,99,235,0.3)]`}
                              >
                                <div className="w-full">
                                  <div className="flex flex-wrap items-center justify-between gap-2 mb-4 sm:mb-4">
                                    <div className="w-11 h-11 sm:w-9 sm:h-9 rounded-xl bg-[#2563EB]/10 dark:bg-[#2563EB]/15 border border-[#2563EB]/15 dark:border-[#38BDF8]/15 text-[#2563EB] dark:text-[#38BDF8] flex items-center justify-center transition-colors duration-200 group-hover:bg-[#2563EB] group-hover:text-white">
                                      <PlatformIcon icon={platform.icon} className="w-5 h-5 sm:w-4 sm:h-4" />
                                    </div>
                                    <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                                      {platform.supportedFormats.join(" · ")}
                                    </span>
                                  </div>
                                  <div className="flex items-center justify-between gap-2">
                                    <h3 className="font-display text-base sm:text-base font-bold text-slate-900 dark:text-white group-hover:text-[#2563EB] dark:group-hover:text-[#38BDF8] transition-colors">
                                      {platform.displayName}
                                    </h3>
                                    <ArrowRight className="w-4 h-4 text-slate-400 opacity-60 sm:opacity-0 sm:-translate-x-1 sm:group-hover:opacity-100 sm:group-hover:translate-x-0 group-hover:text-[#2563EB] dark:group-hover:text-[#38BDF8] transition-all duration-200 shrink-0" />
                                  </div>
                                  <p className="mt-1.5 text-sm sm:text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                                    {platform.description}
                                  </p>
                                </div>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    </section>
                    {showBetweenAd && (
                      <div className="max-w-5xl md:max-w-3xl mx-auto px-4 sm:px-6 py-3">
                        <AdSlot placement="between_sections" ads={ads} adPlacements={adPlacements} />
                      </div>
                    )}
                  </React.Fragment>
                );
              }

              if (sectionId === "howItWorks") {
                if (homepage?.howItWorks?.enabled === false) return null;
                const steps =
                  homepage?.howItWorks?.steps && homepage.howItWorks.steps.length > 0
                    ? homepage.howItWorks.steps
                    : [
                        { title: "Copy a video URL", description: "Open the supported post or video and copy its public share link." },
                        { title: "Paste it into VILO", description: "Use the Paste button or paste the link directly into the URL input field." },
                        { title: "Select an available format", description: "Review the video preview and pick from the resolutions or audio formats returned." },
                        { title: "Download your video", description: "Click Download to save the media file directly to your computer or mobile device." },
                      ];
                return (
                  <React.Fragment key="howItWorks">
                    <section
                      id="how-it-works"
                      className={`scroll-mt-16 ${getSectionBgClass(homepage?.howItWorks?.backgroundStyle || "subtle")}`}
                    >
                      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-12 sm:py-14 lg:py-16">
                        <div className="max-w-2xl mb-8 sm:mb-7">
                          <p className="text-xs font-semibold tracking-wide text-[#2563EB] dark:text-[#38BDF8] mb-2">
                            02. Workflow
                          </p>
                          <h2 className="font-display text-2xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                            {homepage?.howItWorks?.title || "How It Works"}
                          </h2>
                          <p className="mt-2 sm:mt-1.5 text-sm sm:text-sm text-slate-600 dark:text-slate-400">
                            {homepage?.howItWorks?.subtitle || "Save authorized social media videos in four straightforward steps."}
                          </p>
                        </div>

                        <div
                          style={darkCardStyle}
                          className={`bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-800 ${cardRadius} grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800 overflow-hidden shadow-xs`}
                        >
                          {steps.map((item, sIdx) => (
                            <div
                              key={`${item.title}_${sIdx}`}
                              className={`p-5 sm:p-5 space-y-2.5 sm:space-y-2 hover:bg-slate-50/70 dark:hover:bg-slate-800/20 transition-colors ${
                                sIdx >= 2 ? "sm:border-t lg:border-t-0 border-slate-200 dark:border-slate-800" : ""
                              } ${
                                sIdx % 2 === 1 ? "sm:border-l lg:border-l-0 border-slate-200 dark:border-slate-800" : ""
                              }`}
                            >
                              <div className="flex items-center justify-between">
                                <span
                                  style={{ color: primaryColor }}
                                  className="font-display text-2xl sm:text-2xl font-extrabold tracking-tight tabular-nums"
                                >
                                  {String(sIdx + 1).padStart(2, "0")}
                                </span>
                                <span className="h-px flex-1 ml-4 bg-slate-200 dark:bg-slate-800" aria-hidden="true" />
                              </div>
                              <h3 className="font-display text-base sm:text-sm font-bold text-slate-900 dark:text-white">
                                {item.title}
                              </h3>
                              <p className="text-sm sm:text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                                {item.description}
                              </p>
                            </div>
                          ))}
                        </div>
                      </div>
                    </section>
                    {showBetweenAd && (
                      <div className="max-w-5xl md:max-w-3xl mx-auto px-4 sm:px-6 py-3">
                        <AdSlot placement="between_sections" ads={ads} adPlacements={adPlacements} />
                      </div>
                    )}
                  </React.Fragment>
                );
              }

              if (sectionId === "features") {
                if (homepage?.features?.enabled === false) return null;
                const items =
                  homepage?.features?.items && homepage.features.items.length > 0
                    ? homepage.features.items
                    : [
                        { title: "Simple interface", description: "One clean input field with automatic platform detection, paste support, and instant validation." },
                        { title: "Fast processing", description: "Duplicate request protection and direct stream proxying deliver available formats quickly." },
                        { title: "Mobile-friendly design", description: "Responsive controls and readable quality tables built for Android, iPhone, tablet, and desktop." },
                        { title: "Available quality options", description: "Choose from the genuine video resolutions and audio formats provided by the source." },
                        { title: "Easy downloading", description: "Save files directly with clean filenames or copy the stream link in a single click." },
                        { title: "Privacy-conscious processing", description: "No account required for downloads and no permanent archiving of downloaded video files." },
                      ];
                const bentoSpan = (idx: number, total: number): string => {
                  if (total >= 6 && idx < 4) {
                    if (idx === 0 || idx === 3) return "lg:col-span-7";
                    return "lg:col-span-5";
                  }
                  if (total === 5 && idx < 2) {
                    return idx === 0 ? "lg:col-span-7" : "lg:col-span-5";
                  }
                  return total >= 6 && idx >= 4 ? "lg:col-span-6" : "lg:col-span-4";
                };
                return (
                  <React.Fragment key="features">
                    <section
                      id="features"
                      className={getSectionBgClass(homepage?.features?.backgroundStyle)}
                    >
                      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-12 sm:py-14 lg:py-16">
                        <div className="max-w-2xl mb-8 sm:mb-7">
                          <p className="text-xs font-semibold tracking-wide text-[#2563EB] dark:text-[#38BDF8] mb-2">
                            03. Architecture
                          </p>
                          <h2 className="font-display text-2xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                            {homepage?.features?.title || "Designed for Reliability"}
                          </h2>
                          <p className="mt-2 sm:mt-1.5 text-sm sm:text-sm text-slate-600 dark:text-slate-400">
                            {homepage?.features?.subtitle || "Focused engineering without clutter, forced sign-ups, or confusing steps."}
                          </p>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-4 sm:gap-4">
                          {items.map((feat, fIdx) => {
                            const Icon = FEATURE_ICONS[fIdx % FEATURE_ICONS.length];
                            const isLeadCard = fIdx === 0 || fIdx === 3;
                            return (
                              <div
                                key={`${feat.title}_${fIdx}`}
                                style={darkCardStyle}
                                className={`${bentoSpan(fIdx, items.length)} ${
                                  isLeadCard
                                    ? "bg-gradient-to-br from-white to-blue-50/40 dark:from-[#111C30] dark:to-[#0E182B]"
                                    : "bg-white dark:bg-[#111C30]"
                                } border border-slate-200 dark:border-slate-800 ${cardRadius} p-5 sm:p-5 flex flex-col justify-between gap-4 sm:gap-4 hover:border-slate-300 dark:hover:border-slate-700 transition-colors`}
                              >
                                <div className="flex items-center justify-between">
                                  <div className="w-10 h-10 sm:w-9 sm:h-9 rounded-xl bg-[#2563EB]/10 dark:bg-[#2563EB]/15 border border-[#2563EB]/15 dark:border-[#38BDF8]/15 text-[#2563EB] dark:text-[#38BDF8] flex items-center justify-center">
                                    <Icon className="w-5 h-5 sm:w-4 sm:h-4" />
                                  </div>
                                  <span className="text-xs font-mono text-slate-400 dark:text-slate-500 tabular-nums">
                                    {String(fIdx + 1).padStart(2, "0")}
                                  </span>
                                </div>
                                <div className="space-y-1">
                                  <h3 className="font-display text-base sm:text-base font-bold text-slate-900 dark:text-white">
                                    {feat.title}
                                  </h3>
                                  <p className="text-sm sm:text-xs text-slate-600 dark:text-slate-400 leading-relaxed max-w-xl">
                                    {feat.description}
                                  </p>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </section>
                    {showBetweenAd && (
                      <div className="max-w-5xl md:max-w-3xl mx-auto px-4 sm:px-6 py-3">
                        <AdSlot placement="between_sections" ads={ads} adPlacements={adPlacements} />
                      </div>
                    )}
                  </React.Fragment>
                );
              }

              if (sectionId === "faq") {
                if (homepage?.faq?.enabled === false) return null;
                return (
                  <React.Fragment key="faq">
                    <section
                      id="faq"
                      className={`scroll-mt-16 ${getSectionBgClass(homepage?.faq?.backgroundStyle || "subtle")}`}
                    >
                      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-12 sm:py-14 lg:py-16">
                        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 sm:gap-8 items-start">
                          <div className="lg:col-span-4 lg:sticky lg:top-20 space-y-2.5">
                            <p className="text-xs font-semibold tracking-wide text-[#2563EB] dark:text-[#38BDF8]">
                              04. Questions
                            </p>
                            <h2 className="font-display text-2xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                              {homepage?.faq?.title || "Frequently Asked Questions"}
                            </h2>
                            <p className="text-sm sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                              {homepage?.faq?.subtitle || "Answers to common questions about supported links, formats, and privacy."}
                            </p>
                            <p className="pt-1 text-xs text-slate-500 dark:text-slate-400">
                              Need more details?{" "}
                              <a
                                href="#contact"
                                className="text-[#2563EB] dark:text-[#38BDF8] font-semibold hover:underline"
                              >
                                Send us a message
                              </a>
                            </p>
                          </div>

                          <div
                            style={darkCardStyle}
                            className={`lg:col-span-8 bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-800 ${cardRadius} divide-y divide-slate-200 dark:divide-slate-800 overflow-hidden shadow-xs`}
                          >
                            {content.faqs.map((faq) => {
                              const isOpen = openFaqId === faq.id;
                              return (
                                <div key={faq.id}>
                                  <button
                                    type="button"
                                    aria-expanded={isOpen}
                                    onClick={() => setOpenFaqId(isOpen ? null : faq.id)}
                                    className="w-full min-h-[54px] sm:min-h-[48px] px-4 sm:px-5 py-4 sm:py-3.5 text-left flex items-center justify-between gap-4 hover:bg-slate-50/80 dark:hover:bg-slate-800/30 transition-colors cursor-pointer"
                                  >
                                    <span className="font-display font-semibold text-sm sm:text-sm text-slate-900 dark:text-white">
                                      {faq.question}
                                    </span>
                                    <span
                                      className={`w-8 h-8 sm:w-7 sm:h-7 rounded-lg border flex items-center justify-center shrink-0 transition-colors ${
                                        isOpen
                                          ? "border-[#2563EB]/40 bg-[#2563EB]/10 text-[#2563EB] dark:border-[#38BDF8]/40 dark:bg-[#38BDF8]/10 dark:text-[#38BDF8]"
                                          : "border-slate-200 dark:border-slate-700 text-slate-500"
                                      }`}
                                    >
                                      <ChevronDown
                                        className={`w-4 h-4 transition-transform duration-200 ${
                                          isOpen ? "rotate-180" : ""
                                        }`}
                                      />
                                    </span>
                                  </button>
                                  {isOpen && (
                                    <div className="px-4 sm:px-5 pb-4 sm:pb-4 pt-0.5 text-sm sm:text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                                      {faq.answer}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    </section>
                    {showBetweenAd && (
                      <div className="max-w-5xl md:max-w-3xl mx-auto px-4 sm:px-6 py-3">
                        <AdSlot placement="between_sections" ads={ads} adPlacements={adPlacements} />
                      </div>
                    )}
                  </React.Fragment>
                );
              }

              if (sectionId === "aboutContact") {
                if (homepage?.aboutContact?.enabled === false) return null;
                return (
                  <React.Fragment key="aboutContact">
                    <section
                      id="about"
                      className={`scroll-mt-16 ${getSectionBgClass(homepage?.aboutContact?.backgroundStyle)}`}
                    >
                      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-12 sm:py-14 lg:py-16">
                        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 sm:gap-8 items-stretch">
                          {/* About Us Column + Studio Hardware Showcase */}
                          <div className="lg:col-span-6 flex flex-col justify-between space-y-5">
                            <div className="space-y-3">
                              <p className="text-xs font-semibold tracking-wide text-[#2563EB] dark:text-[#38BDF8]">
                                05. About VILO
                              </p>
                              <h2 className="font-display text-2xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                                {content.aboutUs.title}
                              </h2>
                              <p className="text-sm sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                                {content.aboutUs.summary}
                              </p>
                              <p className="text-sm sm:text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                                {content.aboutUs.mission}
                              </p>
                            </div>

                            <div className={`relative aspect-[4/3] lg:aspect-[16/10] w-full ${cardRadius} overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-900`}>
                              {!studioImgFailed ? (
                                <img
                                  src={mediaStudioImg}
                                  alt="VILO cross-device video workflow across mobile and desktop"
                                  referrerPolicy="no-referrer"
                                  onError={() => setStudioImgFailed(true)}
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <div className="w-full h-full flex flex-col items-center justify-center gap-2 bg-gradient-to-br from-[#0B1426] to-[#111C30] text-slate-400 p-6">
                                  <Video className="w-8 h-8 text-[#38BDF8]" />
                                  <span className="text-xs font-medium">{settings.siteName} Media Studio</span>
                                </div>
                              )}
                              <div className="absolute inset-0 bg-gradient-to-t from-slate-950/75 via-transparent to-transparent pointer-events-none" />
                              <div className="absolute bottom-3 left-4 right-4 flex items-center justify-between gap-2 text-xs text-slate-200">
                                <span className="font-medium truncate">Desktop &amp; Mobile Share Workflow</span>
                                <span className="font-mono text-[#38BDF8] tabular-nums shrink-0">MP4 · M4A · HD</span>
                              </div>
                            </div>

                            <div className="divide-y divide-slate-200 dark:divide-slate-800 border-y border-slate-200 dark:border-slate-800">
                              {content.aboutUs.principles.map((p, idx) => (
                                <div key={p.title} className="py-3.5 sm:py-3 flex items-start gap-3.5">
                                  <span className="font-mono text-xs font-semibold text-[#2563EB] dark:text-[#38BDF8] tabular-nums pt-0.5 shrink-0">
                                    {String(idx + 1).padStart(2, "0")}.
                                  </span>
                                  <div>
                                    <h3 className="font-display font-semibold text-sm text-slate-900 dark:text-white">
                                      {p.title}
                                    </h3>
                                    <p className="mt-0.5 text-sm sm:text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                                      {p.description}
                                    </p>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>

                          {/* Contact Form Column */}
                          <div id="contact" className="lg:col-span-6 scroll-mt-20">
                            <div
                              style={darkCardStyle}
                              className={`bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-800 ${cardRadius} p-5 sm:p-6 space-y-4`}
                            >
                              <div>
                                <h2 className="font-display text-xl sm:text-xl font-bold text-slate-900 dark:text-white">
                                  {homepage?.aboutContact?.title || "Contact Us"}
                                </h2>
                                <p className="mt-1.5 text-sm sm:text-xs text-slate-600 dark:text-slate-400">
                                  Questions, bug reports, or copyright inquiries? Reach us at{" "}
                                  <a
                                    href={`mailto:${settings.contactEmail}`}
                                    className="text-[#2563EB] dark:text-[#38BDF8] font-medium hover:underline break-all"
                                  >
                                    {settings.contactEmail}
                                  </a>{" "}
                                  or send a message below.
                                </p>
                              </div>

                              <form onSubmit={handleContactSubmit} className="space-y-3.5">
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                                  <div>
                                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                                      Name
                                    </label>
                                    <input
                                      type="text"
                                      required
                                      value={contactName}
                                      onChange={(e) => setContactName(e.target.value)}
                                      placeholder="Your name"
                                      className="w-full h-11 sm:h-10 px-3.5 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-base sm:text-sm text-slate-900 dark:text-white outline-none focus:border-[#2563EB] dark:focus:border-[#38BDF8]"
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                                      Email
                                    </label>
                                    <input
                                      type="email"
                                      required
                                      value={contactEmail}
                                      onChange={(e) => setContactEmail(e.target.value)}
                                      placeholder="you@example.com"
                                      className="w-full h-11 sm:h-10 px-3.5 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-base sm:text-sm text-slate-900 dark:text-white outline-none focus:border-[#2563EB] dark:focus:border-[#38BDF8]"
                                    />
                                  </div>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                                  <div>
                                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                                      Topic
                                    </label>
                                    <select
                                      value={contactType}
                                      onChange={(e) => setContactType(e.target.value as any)}
                                      className="w-full h-11 sm:h-10 px-3.5 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-base sm:text-sm text-slate-900 dark:text-white outline-none focus:border-[#2563EB] dark:focus:border-[#38BDF8]"
                                    >
                                      <option value="general">General Inquiry</option>
                                      <option value="copyright">Copyright / Privacy</option>
                                      <option value="bug">Bug Report</option>
                                      <option value="feedback">Feedback</option>
                                    </select>
                                  </div>
                                  <div>
                                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                                      Subject
                                    </label>
                                    <input
                                      type="text"
                                      value={contactSubject}
                                      onChange={(e) => setContactSubject(e.target.value)}
                                      placeholder="Brief subject"
                                      className="w-full h-11 sm:h-10 px-3.5 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-base sm:text-sm text-slate-900 dark:text-white outline-none focus:border-[#2563EB] dark:focus:border-[#38BDF8]"
                                    />
                                  </div>
                                </div>

                                <div>
                                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                                    Message
                                  </label>
                                  <textarea
                                    required
                                    rows={4}
                                    value={contactMessage}
                                    onChange={(e) => setContactMessage(e.target.value)}
                                    placeholder="Write your message..."
                                    className="w-full p-3.5 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-base sm:text-sm text-slate-900 dark:text-white outline-none focus:border-[#2563EB] dark:focus:border-[#38BDF8]"
                                  />
                                </div>

                                {contactNotice && (
                                  <div
                                    className={`p-3 rounded-xl text-xs font-medium ${
                                      contactNotice.kind === "success"
                                        ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20"
                                        : "bg-red-500/10 text-red-700 dark:text-red-300 border border-red-500/20"
                                    }`}
                                  >
                                    {contactNotice.text}
                                  </div>
                                )}

                                <button
                                  type="submit"
                                  disabled={contactSubmitting}
                                  style={getPrimaryBtnStyle()}
                                  className="w-full min-h-[46px] sm:h-10 rounded-xl hover:opacity-90 disabled:opacity-60 text-sm font-semibold transition-opacity cursor-pointer"
                                >
                                  {contactSubmitting ? "Sending..." : "Send Message"}
                                </button>
                              </form>

                              <p className="text-xs text-slate-500 dark:text-slate-400">
                                {content.contactInfo.copyrightNotice}
                              </p>
                            </div>
                          </div>
                        </div>
                      </div>
                    </section>
                    {showBetweenAd && (
                      <div className="max-w-5xl md:max-w-3xl mx-auto px-4 sm:px-6 py-3">
                        <AdSlot placement="between_sections" ads={ads} adPlacements={adPlacements} />
                      </div>
                    )}
                  </React.Fragment>
                );
              }

              return null;
            })}
          </div>

          {/* Ad Placement 7: Desktop Sidebar Advertisement */}
          {hasSidebarAds && (
            <aside className="hidden xl:block w-[240px] shrink-0 py-12 sticky top-18">
              <AdSlot placement="sidebar" ads={ads} adPlacements={adPlacements} />
            </aside>
          )}
        </div>

        {/* Ad Placement 8: Above Footer */}
        {adPlacements?.above_footer !== false &&
          ads.some((a) => a.placement === "above_footer" && a.enabled) && (
            <div className="max-w-5xl md:max-w-3xl mx-auto px-4 sm:px-6 pb-6">
              <AdSlot placement="above_footer" ads={ads} adPlacements={adPlacements} />
            </div>
          )}
      </main>

      {/* I. Footer */}
      {homepage?.footer?.enabled !== false && (
        <footer
          style={darkCardStyle}
          className={`border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1426] ${getSectionBgClass(homepage?.footer?.backgroundStyle)}`}
        >
          <div className={`max-w-5xl mx-auto px-4 sm:px-6 ${themeConfig?.footerAppearance === "compact" ? "py-7" : themeConfig?.footerAppearance === "minimal" ? "py-5" : "py-9 sm:py-10"}`}>
            {themeConfig?.footerAppearance !== "minimal" && (
              <div className="grid grid-cols-1 md:grid-cols-12 gap-6 pb-6 border-b border-slate-200 dark:border-slate-800">
                <div className="md:col-span-5 space-y-2.5">
                  <div className="flex items-center gap-2.5">
                    <BrandLogoImg
                      src={desktopLogo}
                      alt={settings.siteName}
                      width={isWordmarkLogo ? Math.min(Math.max(logoW, 108), 124) : Math.min(logoW, 120)}
                      height={isWordmarkLogo ? Math.min(Math.max(logoH, 36), 42) : Math.min(logoH, 40)}
                    />
                    {branding?.showSiteNameInFooter !== false && !isWordmarkLogo && (
                      <span className="font-display font-bold text-lg text-slate-900 dark:text-white">
                        {settings.siteName}
                      </span>
                    )}
                  </div>
                  <p className="text-sm sm:text-xs text-slate-600 dark:text-slate-400 max-w-sm leading-relaxed">
                    {branding?.footerBrandNote || settings.footerDescription || settings.siteDescription}
                  </p>
                </div>

                <div className="md:col-span-3 space-y-2">
                  <h3 className="font-display font-semibold text-sm text-slate-900 dark:text-white">
                    Platform
                  </h3>
                  <ul className="space-y-1.5 text-sm sm:text-xs text-slate-600 dark:text-slate-400">
                    <li>
                      <a href="#supported-platforms" className="hover:text-[#2563EB] dark:hover:text-[#38BDF8]">
                        Supported Platforms
                      </a>
                    </li>
                    <li>
                      <a href="#how-it-works" className="hover:text-[#2563EB] dark:hover:text-[#38BDF8]">
                        How It Works
                      </a>
                    </li>
                    <li>
                      <a href="#about" className="hover:text-[#2563EB] dark:hover:text-[#38BDF8]">
                        About Us
                      </a>
                    </li>
                    <li>
                      <a href="#contact" className="hover:text-[#2563EB] dark:hover:text-[#38BDF8]">
                        Contact
                      </a>
                    </li>
                  </ul>
                </div>

                <div className="md:col-span-4 space-y-2">
                  <h3 className="font-display font-semibold text-sm text-slate-900 dark:text-white">
                    Legal & Support
                  </h3>
                  <ul className="space-y-1.5 text-sm sm:text-xs text-slate-600 dark:text-slate-400">
                    <li>
                      <button
                        type="button"
                        onClick={() => setLegalModal("privacy")}
                        className="hover:text-[#2563EB] dark:hover:text-[#38BDF8] cursor-pointer"
                      >
                        Privacy Policy
                      </button>
                    </li>
                    <li>
                      <button
                        type="button"
                        onClick={() => setLegalModal("terms")}
                        className="hover:text-[#2563EB] dark:hover:text-[#38BDF8] cursor-pointer"
                      >
                        Terms of Service
                      </button>
                    </li>
                    <li>
                      <a
                        href={`mailto:${settings.contactEmail}`}
                        className="hover:text-[#2563EB] dark:hover:text-[#38BDF8]"
                      >
                        {settings.contactEmail}
                      </a>
                    </li>
                  </ul>
                </div>
              </div>
            )}

            {/* Ad Placement 9: Footer Advertisement */}
            {adPlacements?.footer !== false && ads.some((a) => a.placement === "footer" && a.enabled) && (
              <div className="pt-5 max-w-5xl md:max-w-3xl mx-auto">
                <AdSlot placement="footer" ads={ads} adPlacements={adPlacements} />
              </div>
            )}

            <div className="pt-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-center sm:text-left text-xs text-slate-500 dark:text-slate-400">
              <span>{settings.footerText}</span>
              <div className="flex flex-wrap items-center justify-center sm:justify-end gap-x-5 gap-y-2">
                {settings.socialLinks.twitter && (
                  <a
                    href={settings.socialLinks.twitter}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="py-1 hover:text-slate-900 dark:hover:text-white inline-flex items-center gap-1"
                  >
                    <span>X</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
                {settings.socialLinks.instagram && (
                  <a
                    href={settings.socialLinks.instagram}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="py-1 hover:text-slate-900 dark:hover:text-white inline-flex items-center gap-1"
                  >
                    <span>Instagram</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
                {settings.socialLinks.facebook && (
                  <a
                    href={settings.socialLinks.facebook}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="py-1 hover:text-slate-900 dark:hover:text-white inline-flex items-center gap-1"
                  >
                    <span>Facebook</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
                {settings.socialLinks.youtube && (
                  <a
                    href={settings.socialLinks.youtube}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="py-1 hover:text-slate-900 dark:hover:text-white inline-flex items-center gap-1"
                  >
                    <span>YouTube</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
                {settings.socialLinks.github && (
                  <a
                    href={settings.socialLinks.github}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="py-1 hover:text-slate-900 dark:hover:text-white inline-flex items-center gap-1"
                  >
                    <span>GitHub</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
            </div>
          </div>
        </footer>
      )}

      {/* Privacy Policy / Terms of Service Modal */}
      {legalModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
          onClick={() => setLegalModal(null)}
        >
          <div
            className="max-w-2xl w-full max-h-[88dvh] bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden flex flex-col shadow-xl my-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between shrink-0">
              <div>
                <h2 className="font-display font-bold text-lg text-slate-900 dark:text-white">
                  {legalModal === "privacy" ? "Privacy Policy" : "Terms of Service"}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Last updated:{" "}
                  {legalModal === "privacy"
                    ? content.privacyPolicy.updatedAt
                    : content.termsOfService.updatedAt}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLegalModal(null)}
                aria-label="Close modal"
                className="h-9 w-9 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 sm:p-6 overflow-y-auto space-y-5 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              {(legalModal === "privacy"
                ? content.privacyPolicy.sections
                : content.termsOfService.sections
              ).map((sec, idx) => (
                <div key={idx} className="space-y-1.5">
                  <h3 className="font-display font-semibold text-base text-slate-900 dark:text-white">
                    {sec.heading}
                  </h3>
                  <p>{sec.body}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Personal History Modal (for signed-in users) */}
      {historyOpen && currentUser && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
          onClick={() => setHistoryOpen(false)}
        >
          <div
            className="max-w-lg w-full max-h-[85dvh] bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden flex flex-col shadow-xl my-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between shrink-0">
              <div className="min-w-0">
                <h2 className="font-display font-bold text-base text-slate-900 dark:text-white">
                  Your Download History
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  Signed in as {currentUser.email}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryOpen(false)}
                aria-label="Close history"
                className="h-9 w-9 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 flex items-center justify-center cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 overflow-y-auto space-y-2.5">
              {userHistory.length === 0 ? (
                <p className="text-center py-8 text-sm text-slate-500 dark:text-slate-400">
                  No downloads recorded yet.
                </p>
              ) : (
                userHistory.map((item) => (
                  <div
                    key={item.id}
                    className="p-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <span className="text-xs font-semibold text-[#2563EB] dark:text-[#38BDF8] block">
                        {item.platform}
                      </span>
                      <span className="text-xs text-slate-800 dark:text-slate-200 block truncate">
                        {item.label}
                      </span>
                      <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                        {new Date(item.timestamp).toLocaleString()}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteHistoryItem(item.id)}
                      aria-label="Delete history item"
                      className="h-9 w-9 rounded-lg text-slate-400 hover:text-red-500 hover:bg-slate-200/60 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* User Sign Up / Sign In Modal (Name, Email, Password + Google) */}
      {authModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
          onClick={() => setAuthModalOpen(false)}
        >
          <div
            className="max-w-md w-full max-h-[90dvh] overflow-y-auto bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl my-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h2 className="font-display font-bold text-lg text-slate-900 dark:text-white">
                  {authMode === "signup" ? "Create your account" : "Sign in to your account"}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {authMode === "signup"
                    ? "Sign up with your name, email, and password."
                    : "Access your saved download history."}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAuthModalOpen(false)}
                aria-label="Close sign up dialog"
                className="h-9 w-9 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 flex items-center justify-center cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 sm:p-6 space-y-5">
              <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode("signup");
                    setAuthError(null);
                  }}
                  className={`min-h-[38px] py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    authMode === "signup"
                      ? "bg-white dark:bg-[#111C30] text-slate-900 dark:text-white shadow-sm"
                      : "text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                  }`}
                >
                  Sign Up
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode("signin");
                    setAuthError(null);
                  }}
                  className={`min-h-[38px] py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    authMode === "signin"
                      ? "bg-white dark:bg-[#111C30] text-slate-900 dark:text-white shadow-sm"
                      : "text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                  }`}
                >
                  Sign In
                </button>
              </div>

              <form onSubmit={handleEmailAuthSubmit} className="space-y-4">
                {authMode === "signup" && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Full Name
                    </label>
                    <input
                      type="text"
                      required
                      minLength={2}
                      maxLength={120}
                      value={authName}
                      onChange={(e) => setAuthName(e.target.value)}
                      placeholder="Enter your full name"
                      autoComplete="name"
                      className="w-full h-11 px-3.5 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-base sm:text-sm text-slate-900 dark:text-white outline-none focus:border-[#2563EB] dark:focus:border-[#38BDF8]"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Email Address
                  </label>
                  <input
                    type="email"
                    required
                    maxLength={128}
                    value={authEmail}
                    onChange={(e) => setAuthEmail(e.target.value)}
                    placeholder="you@example.com"
                    autoComplete="email"
                    className="w-full h-11 px-3.5 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-base sm:text-sm text-slate-900 dark:text-white outline-none focus:border-[#2563EB] dark:focus:border-[#38BDF8]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Password
                  </label>
                  <div className="relative">
                    <input
                      type={showPassword ? "text" : "password"}
                      required
                      minLength={6}
                      maxLength={128}
                      value={authPassword}
                      onChange={(e) => setAuthPassword(e.target.value)}
                      placeholder={authMode === "signup" ? "Minimum 6 characters" : "Enter your password"}
                      autoComplete={authMode === "signup" ? "new-password" : "current-password"}
                      className="w-full h-11 pl-3.5 pr-11 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-base sm:text-sm text-slate-900 dark:text-white outline-none focus:border-[#2563EB] dark:focus:border-[#38BDF8]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      className="absolute right-2 top-1/2 -translate-y-1/2 h-9 w-9 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 flex items-center justify-center cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {authError && (
                  <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-xs text-red-600 dark:text-red-300">
                    {authError}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={authSubmitting}
                  className="w-full min-h-[46px] sm:h-11 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white text-sm font-semibold transition-colors flex items-center justify-center gap-2 cursor-pointer"
                >
                  {authSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>{authMode === "signup" ? "Creating account..." : "Signing in..."}</span>
                    </>
                  ) : (
                    <span>{authMode === "signup" ? "Create Account" : "Sign In"}</span>
                  )}
                </button>
              </form>

              <div className="relative flex items-center">
                <div className="flex-1 border-t border-slate-200 dark:border-slate-800" />
                <span className="px-3 text-[11px] uppercase tracking-wider text-slate-400">or</span>
                <div className="flex-1 border-t border-slate-200 dark:border-slate-800" />
              </div>

              <button
                type="button"
                onClick={handleGoogleSignIn}
                className="w-full min-h-[46px] sm:h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#080F1E] hover:border-[#2563EB]/60 text-sm font-semibold text-slate-800 dark:text-slate-100 transition-colors cursor-pointer"
              >
                Continue with Google
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Chrome Home Screen & APK Install Guide Modal */}
      <AppInstallGuideModal
        open={appGuideOpen}
        onClose={() => setAppGuideOpen(false)}
        apkUrl={settings.apkDownloadUrl}
        siteName={settings.siteName}
        isInstallable={isPwaInstallable}
        isInstalled={isPwaInstalled}
        isIOS={isIOS}
        initialTab={appGuideTab}
        onInstallPwa={installPwa}
        onTriggerApk={(url) => {
          triggerApkFileDownload(url, "guide_modal");
          showToast("Downloading VILO Android APK...");
        }}
      />

      {/* Floating Social Bar Advertisement */}
      <SocialBarAdOverlay ads={ads} adPlacements={adPlacements} />

      {/* Toast */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-4 left-4 right-4 sm:left-auto sm:right-5 sm:max-w-sm z-50 bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs sm:text-sm font-medium px-4 py-3 rounded-xl shadow-lg flex items-center gap-2"
        >
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
