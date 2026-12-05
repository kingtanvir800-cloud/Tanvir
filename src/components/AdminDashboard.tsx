import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FileText,
  Globe,
  Image as ImageIcon,
  KeyRound,
  LayoutDashboard,
  LayoutTemplate,
  Loader2,
  LogOut,
  Mail,
  Megaphone,
  Menu,
  Moon,
  PackageCheck,
  Palette,
  Plus,
  RefreshCw,
  Search,
  Settings as SettingsIcon,
  Shield,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  UserCheck,
  UserX,
  Users,
  X,
} from "lucide-react";
import type {
  AdPlacementSettings,
  AdminApkStats,
  AdminAuditLog,
  AdminOverview,
  Advertisement,
  AnalyticsReport,
  AppUserRecord,
  BrandingConfig,
  ContactSubmission,
  ContentSettings,
  DownloadRecord,
  HomepageBuilderConfig,
  PlatformConfig,
  SeoConfig,
  ThemeConfig,
  UploadedAsset,
  WebsiteSettings,
} from "../types";
import PlatformIcon from "./PlatformIcon";
import BrandLogoImg, { VILO_BRAND_LOGO_PATH } from "./BrandLogoImg";
import { ViloLoader } from "./ViloLoader";
import { onAuthStateChanged, signInWithPopup, type User } from "firebase/auth";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  updateDoc,
} from "firebase/firestore";
import { auth, db, googleProvider } from "../firebase";
import {
  AdsManagerTab,
  BrandingTab,
  HomepageBuilderTab,
  SeoAndAnnouncementsTab,
  ThemeCustomizerTab,
} from "./AdminSectionsExtra";

interface AdminDashboardProps {
  theme: "dark" | "light";
  onToggleTheme: () => void;
  onNavigateHome: () => void;
  onRefreshPublicConfig: () => Promise<void>;
}

type AdminTab =
  | "overview"
  | "downloads"
  | "apk"
  | "users"
  | "platforms"
  | "branding"
  | "ads"
  | "homepage"
  | "theme"
  | "settings"
  | "content"
  | "seo"
  | "analytics"
  | "security";

export default function AdminDashboard({
  theme,
  onToggleTheme,
  onNavigateHome,
  onRefreshPublicConfig,
}: AdminDashboardProps) {
  // Auth state (Bearer token kept strictly in React memory; HttpOnly session cookie persists across reloads)
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [adminEmail, setAdminEmail] = useState<string | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);

  // Login / Setup form state
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [authError, setAuthError] = useState<string | null>(null);
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [googleLoginLoading, setGoogleLoginLoading] = useState(false);

  // Active tab & mobile sidebar
  const [activeTab, setActiveTab] = useState<AdminTab>("overview");
  const [sidebarOpen, setSidebarOpen] = useState(false);

  // Notification banner
  const [notice, setNotice] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const showNotice = useCallback((kind: "success" | "error", text: string) => {
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    setNotice({ kind, text });
    noticeTimerRef.current = window.setTimeout(() => {
      setNotice(null);
      noticeTimerRef.current = null;
    }, 4500);
  }, []);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
    };
  }, []);

  const [tabErrors, setTabErrors] = useState<Partial<Record<AdminTab, string | null>>>({});
  const [tabLoading, setTabLoading] = useState<Partial<Record<AdminTab, boolean>>>({});

  // Data states
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(false);
  const [overviewError, setOverviewError] = useState<string | null>(null);

  // Downloads tab
  const [downloadsData, setDownloadsData] = useState<{
    items: DownloadRecord[];
    total: number;
    page: number;
    totalPages: number;
  }>({ items: [], total: 0, page: 1, totalPages: 1 });
  const [loadingDownloads, setLoadingDownloads] = useState(false);
  const [downloadsError, setDownloadsError] = useState<string | null>(null);
  const [dlSearch, setDlSearch] = useState("");
  const [dlPlatform, setDlPlatform] = useState("all");
  const [dlStatus, setDlStatus] = useState("all");
  const [dlDateFrom, setDlDateFrom] = useState("");
  const [dlDateTo, setDlDateTo] = useState("");
  const [dlPage, setDlPage] = useState(1);
  const [selectedErrorRecord, setSelectedErrorRecord] = useState<DownloadRecord | null>(null);

  // Users tab
  const [usersData, setUsersData] = useState<{
    items: AppUserRecord[];
    total: number;
    page: number;
    totalPages: number;
    summary?: {
      totalUsers: number;
      activeUsers: number;
      suspendedUsers: number;
    };
  }>({ items: [], total: 0, page: 1, totalPages: 1 });
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [usersError, setUsersError] = useState<string | null>(null);
  const [userSearch, setUserSearch] = useState("");
  const [userStatusFilter, setUserStatusFilter] = useState("all");
  const [userPage, setUserPage] = useState(1);
  const [confirmUserAction, setConfirmUserAction] = useState<{
    user: AppUserRecord;
    nextStatus: "active" | "suspended";
  } | null>(null);
  const [confirmDeleteUser, setConfirmDeleteUser] = useState<AppUserRecord | null>(null);
  const [firebaseAdminUser, setFirebaseAdminUser] = useState<User | null>(() => auth.currentUser);
  const [syncingCloud, setSyncingCloud] = useState(false);
  const [cloudSyncedOnce, setCloudSyncedOnce] = useState(false);

  // Platforms tab
  const [platformsDraft, setPlatformsDraft] = useState<PlatformConfig[]>([]);
  const [savingPlatforms, setSavingPlatforms] = useState(false);

  // Branding & Media tab
  const [brandingDraft, setBrandingDraft] = useState<BrandingConfig | null>(null);
  const [assetsList, setAssetsList] = useState<UploadedAsset[]>([]);
  const [savingBranding, setSavingBranding] = useState(false);

  // Ads Manager tab
  const [adsList, setAdsList] = useState<Advertisement[]>([]);
  const [adPlacements, setAdPlacements] = useState<AdPlacementSettings>({
    header: true,
    below_nav: true,
    hero_bottom: true,
    between_sections: true,
    above_downloader: true,
    below_downloader: true,
    sidebar: true,
    above_footer: true,
    footer: true,
    social_bar: true,
  });

  // Homepage Builder tab
  const [homepageDraft, setHomepageDraft] = useState<HomepageBuilderConfig | null>(null);
  const [savingHomepage, setSavingHomepage] = useState(false);

  // Theme Customizer tab
  const [themeDraft, setThemeDraft] = useState<ThemeConfig | null>(null);
  const [savingTheme, setSavingTheme] = useState(false);

  // SEO tab
  const [seoDraft, setSeoDraft] = useState<SeoConfig | null>(null);
  const [savingSeo, setSavingSeo] = useState(false);

  // Settings tab
  const [settingsDraft, setSettingsDraft] = useState<WebsiteSettings | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);

  // Android APK tab
  const [apkStats, setApkStats] = useState<AdminApkStats | null>(null);
  const [apkUrlDraft, setApkUrlDraft] = useState("");
  const [loadingApk, setLoadingApk] = useState(false);
  const [savingApk, setSavingApk] = useState(false);
  const [uploadingApk, setUploadingApk] = useState(false);
  const [apkUploadProgress, setApkUploadProgress] = useState(0);
  const [apkUploadingName, setApkUploadingName] = useState("");
  const [apkUploadError, setApkUploadError] = useState<string | null>(null);
  const [apkDragOver, setApkDragOver] = useState(false);

  // Content tab
  const [contentDraft, setContentDraft] = useState<ContentSettings | null>(null);
  const [contentSubTab, setContentSubTab] = useState<"faqs" | "about" | "privacy" | "terms" | "contact">("faqs");
  const [savingContent, setSavingContent] = useState(false);

  // Analytics tab
  const [analytics, setAnalytics] = useState<AnalyticsReport | null>(null);
  const [loadingAnalytics, setLoadingAnalytics] = useState(false);
  const [analyticsError, setAnalyticsError] = useState<string | null>(null);
  const [chartWindow, setChartWindow] = useState<"daily" | "weekly" | "monthly">("daily");
  const [visitorWindow, setVisitorWindow] = useState<"today" | "7d" | "30d">("7d");

  // Security & Inbox tab
  const [contactsData, setContactsData] = useState<{
    items: ContactSubmission[];
    total: number;
    page: number;
    totalPages: number;
  }>({ items: [], total: 0, page: 1, totalPages: 1 });
  const [auditLogsData, setAuditLogsData] = useState<{
    items: AdminAuditLog[];
    total: number;
    page: number;
    totalPages: number;
  }>({ items: [], total: 0, page: 1, totalPages: 1 });
  const [contactsPage, setContactsPage] = useState(1);
  const [auditLogsPage, setAuditLogsPage] = useState(1);
  const [currentPw, setCurrentPw] = useState("");
  const [newPw, setNewPw] = useState("");
  const [confirmDeleteContact, setConfirmDeleteContact] = useState<ContactSubmission | null>(null);

  const saveAuthToken = useCallback((token: string | null) => {
    setAuthToken(token);
  }, []);

  const adminFetch = useCallback(
    async (url: string, init: RequestInit = {}) => {
      const headers = new Headers(init.headers || {});
      headers.set("X-Requested-With", "XMLHttpRequest");
      if (init.body && !headers.has("Content-Type")) {
        headers.set("Content-Type", "application/json");
      }
      if (authToken) {
        headers.set("Authorization", `Bearer ${authToken}`);
      }
      const res = await fetch(url, { ...init, headers, credentials: "include" });
      if (
        res.status === 401 &&
        url !== "/api/admin/session" &&
        url !== "/api/admin/login" &&
        url !== "/api/admin/change-password"
      ) {
        saveAuthToken(null);
        setAdminEmail(null);
      }
      return res;
    },
    [authToken, saveAuthToken]
  );

  // Initial session & setup check
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const sessionHeaders = new Headers();
        if (authToken) {
          sessionHeaders.set("Authorization", `Bearer ${authToken}`);
        }
        const [statusRes, sessionRes] = await Promise.all([
          fetch("/api/admin/status", { credentials: "include" }),
          fetch("/api/admin/session", { credentials: "include", headers: sessionHeaders }),
        ]);

        if (!active) return;
        if (statusRes.ok) {
          const st = await statusRes.json();
          setNeedsSetup(Boolean(st.needsSetup));
        }
        if (sessionRes.ok) {
          const sess = await sessionRes.json();
          if (sess.authenticated) {
            setAdminEmail(sess.email);
          }
        } else if (sessionRes.status === 401 && authToken) {
          saveAuthToken(null);
        }
      } catch {
        // Stay unauthenticated
      } finally {
        if (active) setCheckingSession(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const loadOverview = useCallback(async () => {
    setLoadingOverview(true);
    setOverviewError(null);
    try {
      const res = await adminFetch("/api/admin/overview");
      if (res.ok) {
        setOverview(await res.json());
      } else {
        const errData = await res.json().catch(() => ({}));
        setOverviewError(errData?.error || `Failed to load dashboard overview (${res.status}).`);
      }
    } catch {
      setOverviewError("Network error while loading dashboard overview.");
    } finally {
      setLoadingOverview(false);
    }
  }, [adminFetch]);

  const loadDownloads = useCallback(async () => {
    setLoadingDownloads(true);
    setDownloadsError(null);
    try {
      const params = new URLSearchParams({
        page: String(dlPage),
        limit: "12",
        platform: dlPlatform,
        status: dlStatus,
      });
      if (dlSearch.trim()) params.set("search", dlSearch.trim());
      if (dlDateFrom) params.set("dateFrom", dlDateFrom);
      if (dlDateTo) params.set("dateTo", dlDateTo);
      const res = await adminFetch(`/api/admin/downloads?${params.toString()}`);
      if (res.ok) {
        setDownloadsData(await res.json());
      } else {
        const errData = await res.json().catch(() => ({}));
        setDownloadsError(errData?.error || `Failed to load download records (${res.status}).`);
      }
    } catch {
      setDownloadsError("Network error while loading download records.");
    } finally {
      setLoadingDownloads(false);
    }
  }, [adminFetch, dlPage, dlPlatform, dlStatus, dlSearch, dlDateFrom, dlDateTo]);

  const loadUsers = useCallback(async () => {
    setLoadingUsers(true);
    setUsersError(null);
    try {
      const params = new URLSearchParams({
        page: String(userPage),
        limit: "12",
        status: userStatusFilter,
      });
      if (userSearch.trim()) params.set("search", userSearch.trim());
      const res = await adminFetch(`/api/admin/users?${params.toString()}`);
      if (res.ok) {
        setUsersData(await res.json());
      } else {
        const errData = await res.json().catch(() => ({}));
        setUsersError(errData?.error || `Failed to load registered users (${res.status}).`);
      }
    } catch {
      setUsersError("Network error while loading registered users.");
    } finally {
      setLoadingUsers(false);
    }
  }, [adminFetch, userPage, userStatusFilter, userSearch]);

  const loadPlatforms = useCallback(async () => {
    setTabLoading((prev) => ({ ...prev, platforms: true }));
    setTabErrors((prev) => ({ ...prev, platforms: null }));
    try {
      const res = await adminFetch("/api/admin/platforms");
      if (res.ok) {
        const d = await res.json();
        setPlatformsDraft(d.platforms || []);
      } else {
        const errData = await res.json().catch(() => ({}));
        setTabErrors((prev) => ({ ...prev, platforms: errData?.error || "Could not load platform configurations." }));
      }
    } catch {
      setTabErrors((prev) => ({ ...prev, platforms: "Network error loading platforms." }));
    } finally {
      setTabLoading((prev) => ({ ...prev, platforms: false }));
    }
  }, [adminFetch]);

  const loadSettings = useCallback(async () => {
    setTabLoading((prev) => ({ ...prev, settings: true }));
    setTabErrors((prev) => ({ ...prev, settings: null }));
    try {
      const res = await adminFetch("/api/admin/settings");
      if (res.ok) {
        const d = await res.json();
        setSettingsDraft(d.settings || null);
      } else {
        const errData = await res.json().catch(() => ({}));
        setTabErrors((prev) => ({ ...prev, settings: errData?.error || "Could not load website settings." }));
      }
    } catch {
      setTabErrors((prev) => ({ ...prev, settings: "Network error loading settings." }));
    } finally {
      setTabLoading((prev) => ({ ...prev, settings: false }));
    }
  }, [adminFetch]);

  const loadAssets = useCallback(async () => {
    try {
      const res = await adminFetch("/api/admin/assets");
      if (res.ok) {
        const d = await res.json();
        setAssetsList(d.assets || []);
      }
    } catch {
      // Non-blocking asset load
    }
  }, [adminFetch]);

  const loadBranding = useCallback(async () => {
    setTabLoading((prev) => ({ ...prev, branding: true }));
    setTabErrors((prev) => ({ ...prev, branding: null }));
    try {
      const [bRes, aRes, sRes] = await Promise.all([
        adminFetch("/api/admin/branding"),
        adminFetch("/api/admin/assets"),
        adminFetch("/api/admin/settings"),
      ]);
      if (bRes.ok) {
        const d = await bRes.json();
        setBrandingDraft(d.branding || null);
      } else {
        const errData = await bRes.json().catch(() => ({}));
        setTabErrors((prev) => ({ ...prev, branding: errData?.error || "Could not load branding configuration." }));
      }
      if (aRes.ok) {
        const d = await aRes.json();
        setAssetsList(d.assets || []);
      }
      if (sRes.ok) {
        const d = await sRes.json();
        setSettingsDraft(d.settings || null);
      }
    } catch {
      setTabErrors((prev) => ({ ...prev, branding: "Network error loading branding configuration." }));
    } finally {
      setTabLoading((prev) => ({ ...prev, branding: false }));
    }
  }, [adminFetch]);

  const loadAds = useCallback(async () => {
    setTabLoading((prev) => ({ ...prev, ads: true }));
    setTabErrors((prev) => ({ ...prev, ads: null }));
    try {
      const res = await adminFetch("/api/admin/ads");
      if (res.ok) {
        const d = await res.json();
        setAdsList(d.ads || []);
        if (d.placements) {
          setAdPlacements(d.placements);
        }
      } else {
        const errData = await res.json().catch(() => ({}));
        setTabErrors((prev) => ({ ...prev, ads: errData?.error || "Could not load advertisements." }));
      }
    } catch {
      setTabErrors((prev) => ({ ...prev, ads: "Network error loading advertisements." }));
    } finally {
      setTabLoading((prev) => ({ ...prev, ads: false }));
    }
  }, [adminFetch]);

  const loadHomepage = useCallback(async () => {
    setTabLoading((prev) => ({ ...prev, homepage: true }));
    setTabErrors((prev) => ({ ...prev, homepage: null }));
    try {
      const res = await adminFetch("/api/admin/homepage");
      if (res.ok) {
        const d = await res.json();
        setHomepageDraft(d.homepage || null);
      } else {
        const errData = await res.json().catch(() => ({}));
        setTabErrors((prev) => ({ ...prev, homepage: errData?.error || "Could not load homepage layout." }));
      }
    } catch {
      setTabErrors((prev) => ({ ...prev, homepage: "Network error loading homepage layout." }));
    } finally {
      setTabLoading((prev) => ({ ...prev, homepage: false }));
    }
  }, [adminFetch]);

  const loadTheme = useCallback(async () => {
    setTabLoading((prev) => ({ ...prev, theme: true }));
    setTabErrors((prev) => ({ ...prev, theme: null }));
    try {
      const res = await adminFetch("/api/admin/theme");
      if (res.ok) {
        const d = await res.json();
        setThemeDraft(d.theme || null);
      } else {
        const errData = await res.json().catch(() => ({}));
        setTabErrors((prev) => ({ ...prev, theme: errData?.error || "Could not load theme settings." }));
      }
    } catch {
      setTabErrors((prev) => ({ ...prev, theme: "Network error loading theme settings." }));
    } finally {
      setTabLoading((prev) => ({ ...prev, theme: false }));
    }
  }, [adminFetch]);

  const loadSeo = useCallback(async () => {
    setTabLoading((prev) => ({ ...prev, seo: true }));
    setTabErrors((prev) => ({ ...prev, seo: null }));
    try {
      const [seoRes, settingsRes] = await Promise.all([
        adminFetch("/api/admin/seo"),
        adminFetch("/api/admin/settings"),
      ]);
      if (seoRes.ok) {
        const d = await seoRes.json();
        setSeoDraft(d.seo || null);
      } else {
        const errData = await seoRes.json().catch(() => ({}));
        setTabErrors((prev) => ({ ...prev, seo: errData?.error || "Could not load SEO settings." }));
      }
      if (settingsRes.ok) {
        const d = await settingsRes.json();
        setSettingsDraft(d.settings || null);
      } else if (seoRes.ok) {
        const errData = await settingsRes.json().catch(() => ({}));
        setTabErrors((prev) => ({ ...prev, seo: errData?.error || "Could not load site announcement settings." }));
      }
    } catch {
      setTabErrors((prev) => ({ ...prev, seo: "Network error loading SEO settings." }));
    } finally {
      setTabLoading((prev) => ({ ...prev, seo: false }));
    }
  }, [adminFetch]);

  const loadContent = useCallback(async () => {
    setTabLoading((prev) => ({ ...prev, content: true }));
    setTabErrors((prev) => ({ ...prev, content: null }));
    try {
      const res = await adminFetch("/api/admin/content");
      if (res.ok) {
        const d = await res.json();
        setContentDraft(d.content || null);
      } else {
        const errData = await res.json().catch(() => ({}));
        setTabErrors((prev) => ({ ...prev, content: errData?.error || "Could not load CMS content." }));
      }
    } catch {
      setTabErrors((prev) => ({ ...prev, content: "Network error loading CMS content." }));
    } finally {
      setTabLoading((prev) => ({ ...prev, content: false }));
    }
  }, [adminFetch]);

  const loadAnalytics = useCallback(async () => {
    setLoadingAnalytics(true);
    setAnalyticsError(null);
    try {
      const res = await adminFetch("/api/admin/analytics");
      if (res.ok) {
        setAnalytics(await res.json());
      } else {
        const errData = await res.json().catch(() => ({}));
        setAnalyticsError(errData?.error || `Failed to load analytics (${res.status}).`);
      }
    } catch {
      setAnalyticsError("Network error while loading analytics.");
    } finally {
      setLoadingAnalytics(false);
    }
  }, [adminFetch]);

  const loadSecurityData = useCallback(async () => {
    setTabErrors((prev) => ({ ...prev, security: null }));
    try {
      const [cRes, aRes] = await Promise.all([
        adminFetch(`/api/admin/contacts?page=${contactsPage}&limit=15`),
        adminFetch(`/api/admin/audit-logs?page=${auditLogsPage}&limit=20`),
      ]);
      if (cRes.ok) setContactsData(await cRes.json());
      if (aRes.ok) setAuditLogsData(await aRes.json());
      if (!cRes.ok || !aRes.ok) {
        setTabErrors((prev) => ({ ...prev, security: "Could not refresh security inbox or audit logs." }));
      }
    } catch {
      setTabErrors((prev) => ({ ...prev, security: "Network error loading security & inbox data." }));
      showNotice("error", "Network error loading security & inbox data.");
    }
  }, [adminFetch, contactsPage, auditLogsPage, showNotice]);

  const loadApkStats = useCallback(async () => {
    setLoadingApk(true);
    setTabErrors((prev) => ({ ...prev, apk: null }));
    try {
      const res = await adminFetch("/api/admin/apk");
      if (res.ok) {
        const d = (await res.json()) as AdminApkStats;
        setApkStats(d);
        setApkUrlDraft(d.apkDownloadUrl || "");
      } else {
        const errData = await res.json().catch(() => ({}));
        setTabErrors((prev) => ({ ...prev, apk: errData?.error || `Failed to load APK stats (${res.status}).` }));
      }
    } catch {
      setTabErrors((prev) => ({ ...prev, apk: "Network error loading APK stats." }));
    } finally {
      setLoadingApk(false);
    }
  }, [adminFetch]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseAdminUser(user);
    });
    return () => unsub();
  }, []);

  const ADMIN_GOOGLE_EMAIL = "kingtanvir800@gmail.com";
  const isGoogleAdminConnected = Boolean(
    firebaseAdminUser?.email && firebaseAdminUser.email.toLowerCase() === ADMIN_GOOGLE_EMAIL
  );

  const pushCloudStateToFirestore = useCallback(
    async (overrideCloudState?: any): Promise<boolean> => {
      const fbUser = auth.currentUser;
      if (!fbUser || fbUser.email?.toLowerCase() !== ADMIN_GOOGLE_EMAIL) return false;
      try {
        let cloud = overrideCloudState;
        if (!cloud) {
          const res = await adminFetch("/api/admin/cloud-state");
          if (!res.ok) return false;
          cloud = await res.json();
        }
        const pub = cloud?.publicConfig;
        let adm = cloud?.adminState;
        const now = Math.floor(Date.now());
        const writes: Promise<void>[] = [];

        if (pub && typeof pub === "object") {
          const pubJson = JSON.stringify(pub);
          if (pubJson.length >= 2 && pubJson.length <= 790000) {
            writes.push(
              setDoc(doc(db, "admin_config", "public"), {
                appName: String(pub.settings?.siteName || "VILO").slice(0, 64) || "VILO",
                themeColor: String(pub.theme?.primaryColor || "#2563EB").slice(0, 32) || "#2563EB",
                appVersion: "1.0.0",
                adsEnabled: Array.isArray(pub.ads) ? pub.ads.some((a: any) => a?.enabled) : true,
                maintenanceMode: Boolean(pub.settings?.maintenanceMode),
                payloadJson: pubJson,
                updatedAt: Math.floor(Number(pub.updatedAt || now)),
              })
            );
          }
        }

        if (adm && typeof adm === "object") {
          let admJson = JSON.stringify(adm);
          if (admJson.length > 790000) {
            adm = {
              ...adm,
              assets: Array.isArray(adm.assets)
                ? adm.assets.filter((a: any) => typeof a?.url === "string" && !a.url.startsWith("data:")).slice(0, 50)
                : [],
              auditLogs: Array.isArray(adm.auditLogs) ? adm.auditLogs.slice(0, 120) : [],
            };
            admJson = JSON.stringify(adm);
          }
          if (admJson.length >= 2 && admJson.length <= 790000) {
            writes.push(
              setDoc(doc(db, "admin_state", "main"), {
                id: "main",
                payloadJson: admJson,
                updatedAt: Math.floor(Number(adm.updatedAt || now)),
              })
            );
          }
        }

        if (writes.length > 0) {
          await Promise.all(writes);
          return true;
        }
        return false;
      } catch (err) {
        console.warn("Firestore cloud-state push skipped:", err);
        return false;
      }
    },
    [adminFetch]
  );

  const handleAdsRefreshAndPush = useCallback(
    async (overrideCloudState?: any, nextAds?: Advertisement[]) => {
      if (Array.isArray(nextAds)) {
        setAdsList(nextAds);
      } else {
        await loadAds();
      }
      await pushCloudStateToFirestore(overrideCloudState);
    },
    [loadAds, pushCloudStateToFirestore]
  );

  const syncFromFirestore = useCallback(
    async (interactive = false) => {
      if (!adminEmail) return;
      setSyncingCloud(true);
      try {
        let fbUser = auth.currentUser;
        if ((!fbUser || fbUser.email?.toLowerCase() !== ADMIN_GOOGLE_EMAIL) && interactive) {
          const cred = await signInWithPopup(auth, googleProvider);
          fbUser = cred.user;
          setFirebaseAdminUser(fbUser);
        }
        if (!fbUser || fbUser.email?.toLowerCase() !== ADMIN_GOOGLE_EMAIL) {
          if (interactive) {
            showNotice("error", `Please sign in with Google Admin (${ADMIN_GOOGLE_EMAIL}) to sync Firestore records.`);
          }
          return;
        }

        const [
          usersSnap,
          dlSnap,
          fbSnap,
          apkEventsSnap,
          siteVisitsSnap,
          pubConfigSnap,
          adminStateSnap,
        ] = await Promise.all([
          getDocs(query(collection(db, "users"), limit(500))),
          getDocs(query(collection(db, "global_downloads"), orderBy("timestamp", "desc"), limit(500))),
          getDocs(query(collection(db, "feedback"), orderBy("timestamp", "desc"), limit(200))),
          getDocs(query(collection(db, "apk_events"), orderBy("timestamp", "desc"), limit(500))).catch(() => null),
          getDocs(query(collection(db, "site_visits"), orderBy("timestamp", "desc"), limit(1500))).catch(() => null),
          getDoc(doc(db, "admin_config", "public")).catch(() => null),
          getDoc(doc(db, "admin_state", "main")).catch(() => null),
        ]);

        const users = usersSnap.docs.map((d) => d.data());
        const downloads = dlSnap.docs.map((d) => ({
          ...d.data(),
          id: d.id,
        }));
        const contacts = fbSnap.docs.map((d) => ({
          ...d.data(),
          id: d.id,
        }));
        const apkEvents = apkEventsSnap
          ? apkEventsSnap.docs.map((d) => ({ ...d.data(), id: d.id }))
          : [];
        const siteVisits = siteVisitsSnap
          ? siteVisitsSnap.docs.map((d) => ({ ...d.data(), id: d.id }))
          : [];

        let publicConfig: any;
        if (pubConfigSnap && pubConfigSnap.exists()) {
          const rawPub = pubConfigSnap.data()?.payloadJson;
          if (typeof rawPub === "string") {
            try {
              publicConfig = JSON.parse(rawPub);
            } catch {
              // Ignore malformed JSON
            }
          }
        }

        let adminState: any;
        if (adminStateSnap && adminStateSnap.exists()) {
          const rawAdm = adminStateSnap.data()?.payloadJson;
          if (typeof rawAdm === "string") {
            try {
              adminState = JSON.parse(rawAdm);
            } catch {
              // Ignore malformed JSON
            }
          }
        }

        const res = await adminFetch("/api/admin/cloud-state", {
          method: "POST",
          body: JSON.stringify({
            publicConfig,
            adminState,
            users,
            downloads,
            contacts,
            apkEvents,
            siteVisits,
            forceRestore: false,
          }),
        });

        if (res.ok) {
          const summary = await res.json();
          setCloudSyncedOnce(true);

          const cloudPubUpdatedAt = Number(publicConfig?.updatedAt || pubConfigSnap?.data()?.updatedAt || 0);
          const serverUpdatedAt = Number(summary?.cloudState?.updatedAt || 0);
          if (
            !pubConfigSnap?.exists() ||
            !adminStateSnap?.exists() ||
            (!summary.restoredConfig && serverUpdatedAt > cloudPubUpdatedAt)
          ) {
            await pushCloudStateToFirestore(summary?.cloudState);
          }

          if (summary.restoredConfig) {
            await Promise.all([
              loadPlatforms(),
              loadBranding(),
              loadAds(),
              loadHomepage(),
              loadTheme(),
              loadSeo(),
              loadSettings(),
              loadContent(),
              onRefreshPublicConfig(),
            ]);
          }
          if (activeTab === "overview") loadOverview();
          if (activeTab === "apk") loadApkStats();
          if (activeTab === "users") loadUsers();
          if (activeTab === "downloads") loadDownloads();
          if (activeTab === "analytics") loadAnalytics();
          if (activeTab === "security") loadSecurityData();
          if (interactive) {
            showNotice(
              "success",
              `Cloud sync complete (${summary.syncedUsers || 0} users, ${summary.syncedDownloads || 0} downloads, ${summary.mergedEvents || 0} APK/visit events).`
            );
          }
        }
      } catch (err: any) {
        if (interactive) {
          const code = err?.code || "";
          const friendly =
            code === "auth/popup-blocked"
              ? "Popup was blocked by your browser. Please allow popups for this site and click Connect Google Admin again."
              : code === "auth/popup-closed-by-user"
              ? "Google sign-in popup was closed before completing."
              : err?.message || "Could not sync Firestore records. Ensure you signed in with the admin Google account.";
          showNotice("error", friendly);
        }
      } finally {
        setSyncingCloud(false);
      }
    },
    [
      adminEmail,
      adminFetch,
      activeTab,
      loadOverview,
      loadApkStats,
      loadUsers,
      loadDownloads,
      loadPlatforms,
      loadBranding,
      loadAds,
      loadHomepage,
      loadTheme,
      loadSeo,
      loadSettings,
      loadContent,
      loadAnalytics,
      loadSecurityData,
      onRefreshPublicConfig,
      pushCloudStateToFirestore,
      showNotice,
    ]
  );

  useEffect(() => {
    if (!adminEmail || !firebaseAdminUser || cloudSyncedOnce) return;
    if (firebaseAdminUser.email?.toLowerCase() === ADMIN_GOOGLE_EMAIL) {
      void syncFromFirestore(false);
    }
  }, [adminEmail, firebaseAdminUser, cloudSyncedOnce, syncFromFirestore]);

  // Real-time Firestore user registration listener for authorized Google Admin
  useEffect(() => {
    if (!adminEmail || firebaseAdminUser?.email?.toLowerCase() !== ADMIN_GOOGLE_EMAIL) return;
    let firstSnapshot = true;
    const usersQuery = query(collection(db, "users"), limit(500));
    const unsubscribeUsers = onSnapshot(
      usersQuery,
      (snapshot) => {
        if (firstSnapshot) {
          firstSnapshot = false;
          return;
        }
        const liveUsers = snapshot.docs.map((d) => d.data());
        if (liveUsers.length === 0) return;
        void (async () => {
          const res = await adminFetch("/api/admin/sync-cloud", {
            method: "POST",
            body: JSON.stringify({ users: liveUsers }),
          });
          if (res.ok) {
            void loadUsers();
            void loadOverview();
          }
        })();
      },
      (err) => {
        console.warn("Firestore live users watcher warning:", err);
      }
    );
    return () => unsubscribeUsers();
  }, [adminEmail, firebaseAdminUser, adminFetch, loadUsers, loadOverview]);

  // Fetch data when authenticated or tab changes
  useEffect(() => {
    if (!adminEmail) return;
    if (activeTab === "overview") loadOverview();
    if (activeTab === "downloads") loadDownloads();
    if (activeTab === "apk") loadApkStats();
    if (activeTab === "users") loadUsers();
    if (activeTab === "platforms") loadPlatforms();
    if (activeTab === "branding") loadBranding();
    if (activeTab === "ads") loadAds();
    if (activeTab === "homepage") loadHomepage();
    if (activeTab === "theme") loadTheme();
    if (activeTab === "settings") loadSettings();
    if (activeTab === "content") loadContent();
    if (activeTab === "seo") loadSeo();
    if (activeTab === "analytics") loadAnalytics();
    if (activeTab === "security") loadSecurityData();
  }, [
    adminEmail,
    activeTab,
    loadOverview,
    loadDownloads,
    loadApkStats,
    loadUsers,
    loadPlatforms,
    loadBranding,
    loadAds,
    loadHomepage,
    loadTheme,
    loadSettings,
    loadContent,
    loadSeo,
    loadAnalytics,
    loadSecurityData,
  ]);

  // Auto-refresh active data tab when switching back to the admin window
  useEffect(() => {
    if (!adminEmail) return;
    const onFocusRefresh = () => {
      if (document.visibilityState === "hidden") return;
      if (activeTab === "overview") loadOverview();
      else if (activeTab === "users") loadUsers();
      else if (activeTab === "downloads") loadDownloads();
      else if (activeTab === "analytics") loadAnalytics();
    };
    window.addEventListener("focus", onFocusRefresh);
    document.addEventListener("visibilitychange", onFocusRefresh);
    return () => {
      window.removeEventListener("focus", onFocusRefresh);
      document.removeEventListener("visibilitychange", onFocusRefresh);
    };
  }, [adminEmail, activeTab, loadOverview, loadUsers, loadDownloads, loadAnalytics]);

  const handleBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    if (loginPassword.length < 8) {
      setAuthError("Password must be at least 8 characters long.");
      return;
    }
    if (loginPassword !== confirmPassword) {
      setAuthError("Passwords do not match.");
      return;
    }
    setAuthSubmitting(true);
    try {
      const res = await fetch("/api/admin/bootstrap", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest" },
        credentials: "include",
        body: JSON.stringify({ email: loginEmail.trim(), password: loginPassword }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAuthError(data?.error || "Failed to configure administrator account.");
        return;
      }
      setNeedsSetup(false);
      saveAuthToken(data.token || null);
      setAdminEmail(data.email);
      setLoginPassword("");
      setConfirmPassword("");
    } catch {
      setAuthError("Network error while configuring administrator account.");
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthSubmitting(true);
    try {
      const res = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest" },
        credentials: "include",
        body: JSON.stringify({ email: loginEmail.trim(), password: loginPassword }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAuthError(data?.error || "Invalid credentials.");
        return;
      }
      saveAuthToken(data.token || null);
      setAdminEmail(data.email);
      setLoginPassword("");
    } catch {
      setAuthError("Network error while signing in.");
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleGoogleAdminLogin = async () => {
    setAuthError(null);
    setGoogleLoginLoading(true);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      setFirebaseAdminUser(cred.user);
      const idToken = await cred.user.getIdToken();
      const res = await fetch("/api/admin/login/google", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest" },
        credentials: "include",
        body: JSON.stringify({ idToken }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setAuthError(data?.error || "This Google account is not authorized as administrator.");
        return;
      }
      saveAuthToken(data.token || null);
      setAdminEmail(data.email);
      setLoginPassword("");
    } catch (err: any) {
      setAuthError(err?.message || "Google sign-in failed or was cancelled.");
    } finally {
      setGoogleLoginLoading(false);
    }
  };

  const handleLogout = async () => {
    await adminFetch("/api/admin/logout", { method: "POST" }).catch(() => {});
    saveAuthToken(null);
    setAdminEmail(null);
    setOverview(null);
    setAnalytics(null);
    setDownloadsData({ items: [], total: 0, page: 1, totalPages: 1 });
  };

  const handleConfirmUserStatus = async () => {
    if (!confirmUserAction) return;
    const { user, nextStatus } = confirmUserAction;
    try {
      const res = await adminFetch(`/api/admin/users/${encodeURIComponent(user.uid)}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus }),
      });
      setConfirmUserAction(null);
      if (res.ok) {
        if (auth.currentUser?.email?.toLowerCase() === ADMIN_GOOGLE_EMAIL) {
          updateDoc(doc(db, "users", user.uid), { blocked: nextStatus === "suspended" }).catch(() => {});
        }
        showNotice("success", `User ${user.email} is now ${nextStatus}.`);
        void loadUsers();
        void loadOverview();
      } else {
        const d = await res.json().catch(() => ({}));
        showNotice("error", d?.error || "Could not update user status.");
      }
    } catch {
      setConfirmUserAction(null);
      showNotice("error", "Network error updating user status.");
    }
  };

  const handleConfirmDeleteUser = async () => {
    if (!confirmDeleteUser) return;
    const target = confirmDeleteUser;
    setConfirmDeleteUser(null);
    try {
      const res = await adminFetch(`/api/admin/users/${encodeURIComponent(target.uid)}`, {
        method: "DELETE",
      });
      if (res.ok) {
        if (auth.currentUser?.email?.toLowerCase() === ADMIN_GOOGLE_EMAIL) {
          deleteDoc(doc(db, "users", target.uid)).catch(() => {});
        }
        showNotice("success", `Deleted user account ${target.email}.`);
        void loadUsers();
        void loadOverview();
      } else {
        const d = await res.json().catch(() => ({}));
        showNotice("error", d?.error || "Could not delete user account.");
      }
    } catch {
      showNotice("error", "Network error deleting user account.");
    }
  };

  const handleSavePlatforms = async () => {
    setSavingPlatforms(true);
    try {
      const res = await adminFetch("/api/admin/platforms", {
        method: "PUT",
        body: JSON.stringify({ platforms: platformsDraft }),
      });
      if (res.ok) {
        const d = await res.json();
        setPlatformsDraft(d.platforms);
        await pushCloudStateToFirestore();
        await onRefreshPublicConfig();
        showNotice("success", "Platform configurations updated and enforced.");
      } else {
        const d = await res.json().catch(() => ({}));
        showNotice("error", d?.error || "Failed saving platform settings.");
      }
    } catch {
      showNotice("error", "Network error while saving platform settings.");
    } finally {
      setSavingPlatforms(false);
    }
  };

  const handleSaveBranding = async () => {
    if (!brandingDraft) return;
    setSavingBranding(true);
    try {
      const res = await adminFetch("/api/admin/branding", {
        method: "PUT",
        body: JSON.stringify({ branding: brandingDraft }),
      });
      if (res.ok) {
        const d = await res.json();
        setBrandingDraft(d.branding);
        await pushCloudStateToFirestore();
        await onRefreshPublicConfig();
        showNotice("success", "Logo & branding settings published.");
      } else {
        const d = await res.json().catch(() => ({}));
        showNotice("error", d?.error || "Failed saving branding settings.");
      }
    } catch {
      showNotice("error", "Network error while saving branding settings.");
    } finally {
      setSavingBranding(false);
    }
  };

  const handleSaveHomepage = async () => {
    if (!homepageDraft) return;
    setSavingHomepage(true);
    try {
      const res = await adminFetch("/api/admin/homepage", {
        method: "PUT",
        body: JSON.stringify({ homepage: homepageDraft }),
      });
      if (res.ok) {
        const d = await res.json();
        setHomepageDraft(d.homepage);
        await pushCloudStateToFirestore();
        await onRefreshPublicConfig();
        showNotice("success", "Homepage builder layout and copy published.");
      } else {
        const d = await res.json().catch(() => ({}));
        showNotice("error", d?.error || "Failed saving homepage layout.");
      }
    } catch {
      showNotice("error", "Network error while saving homepage layout.");
    } finally {
      setSavingHomepage(false);
    }
  };

  const handleSaveTheme = async () => {
    if (!themeDraft) return;
    setSavingTheme(true);
    try {
      const res = await adminFetch("/api/admin/theme", {
        method: "PUT",
        body: JSON.stringify({ theme: themeDraft }),
      });
      if (res.ok) {
        const d = await res.json();
        setThemeDraft(d.theme);
        await pushCloudStateToFirestore();
        await onRefreshPublicConfig();
        showNotice("success", "Theme & design tokens published.");
      } else {
        const d = await res.json().catch(() => ({}));
        showNotice("error", d?.error || "Failed saving theme settings.");
      }
    } catch {
      showNotice("error", "Network error while saving theme settings.");
    } finally {
      setSavingTheme(false);
    }
  };

  const handleSaveSeo = async () => {
    if (!seoDraft) return;
    setSavingSeo(true);
    try {
      const res = await adminFetch("/api/admin/seo", {
        method: "PUT",
        body: JSON.stringify({ seo: seoDraft }),
      });
      if (res.ok) {
        const d = await res.json();
        setSeoDraft(d.seo);
        await pushCloudStateToFirestore();
        await onRefreshPublicConfig();
        showNotice("success", "SEO & metadata settings published.");
      } else {
        const d = await res.json().catch(() => ({}));
        showNotice("error", d?.error || "Failed saving SEO settings.");
      }
    } catch {
      showNotice("error", "Network error while saving SEO settings.");
    } finally {
      setSavingSeo(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settingsDraft) return;
    setSavingSettings(true);
    try {
      const res = await adminFetch("/api/admin/settings", {
        method: "PUT",
        body: JSON.stringify({ settings: settingsDraft }),
      });
      if (res.ok) {
        const d = await res.json();
        setSettingsDraft(d.settings);
        if (d.settings && typeof d.settings.apkDownloadUrl === "string") {
          setApkUrlDraft(d.settings.apkDownloadUrl);
        }
        await pushCloudStateToFirestore();
        await onRefreshPublicConfig();
        showNotice("success", "Website settings saved and published.");
      } else {
        const d = await res.json().catch(() => ({}));
        showNotice("error", d?.error || "Failed saving website settings.");
      }
    } catch {
      showNotice("error", "Network error while saving website settings.");
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSaveApkUrl = async (overrideUrl?: string) => {
    const nextUrl = typeof overrideUrl === "string" ? overrideUrl : apkUrlDraft;
    setSavingApk(true);
    try {
      const res = await adminFetch("/api/admin/apk", {
        method: "PUT",
        body: JSON.stringify({ apkDownloadUrl: nextUrl }),
      });
      if (res.ok) {
        const d = (await res.json()) as AdminApkStats;
        setApkStats(d);
        setApkUrlDraft(d.apkDownloadUrl || "");
        setSettingsDraft((prev) => (prev ? { ...prev, apkDownloadUrl: d.apkDownloadUrl } : prev));
        await pushCloudStateToFirestore();
        await onRefreshPublicConfig();
        showNotice(
          "success",
          d.apkDownloadUrl
            ? "Android APK download link saved and published."
            : "Android APK download link cleared."
        );
      } else {
        const d = await res.json().catch(() => ({}));
        showNotice("error", d?.error || "Failed updating Android APK link.");
      }
    } catch {
      showNotice("error", "Network error while updating Android APK link.");
    } finally {
      setSavingApk(false);
    }
  };

  const handleUploadApkFile = async (file: File) => {
    setApkUploadError(null);
    if (!file.name.toLowerCase().endsWith(".apk")) {
      const msg = "Please select a valid .apk Android application file.";
      setApkUploadError(msg);
      showNotice("error", msg);
      return;
    }
    if (file.size <= 0) {
      const msg = "Selected APK file is empty.";
      setApkUploadError(msg);
      showNotice("error", msg);
      return;
    }
    if (file.size > 150 * 1024 * 1024) {
      const msg = "APK file exceeds the 150 MB maximum limit.";
      setApkUploadError(msg);
      showNotice("error", msg);
      return;
    }

    setUploadingApk(true);
    setApkUploadProgress(0);
    setApkUploadingName(file.name);

    try {
      const initRes = await adminFetch("/api/admin/apk/upload/init", {
        method: "POST",
        body: JSON.stringify({
          filename: file.name,
          size: file.size,
        }),
      });
      const initText = await initRes.text();
      let initData: any = {};
      try {
        initData = initText ? JSON.parse(initText) : {};
      } catch {
        initData = {};
      }
      if (!initRes.ok || !initData?.uploadId) {
        throw new Error(initData?.error || `Failed to initialize APK upload (HTTP ${initRes.status}).`);
      }

      const uploadId = String(initData.uploadId);
      const chunkSize = Number(initData.chunkSize) || 512 * 1024;
      const totalChunks = Math.ceil(file.size / chunkSize);

      for (let index = 0; index < totalChunks; index++) {
        const start = index * chunkSize;
        const end = Math.min(file.size, start + chunkSize);
        const chunkBuffer = await file.slice(start, end).arrayBuffer();

        const chunkRes = await adminFetch(
          `/api/admin/apk/upload/chunk?uploadId=${encodeURIComponent(uploadId)}&index=${index}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/octet-stream" },
            body: chunkBuffer,
          }
        );
        const chunkText = await chunkRes.text();
        let chunkData: any = {};
        try {
          chunkData = chunkText ? JSON.parse(chunkText) : {};
        } catch {
          chunkData = {};
        }
        if (!chunkRes.ok) {
          throw new Error(
            chunkData?.error ||
              (chunkRes.status === 413
                ? "Server proxy rejected the chunk size (413 Payload Too Large)."
                : `APK chunk ${index + 1}/${totalChunks} failed (HTTP ${chunkRes.status}).`)
          );
        }
        setApkUploadProgress(Math.min(99, Math.round((end / file.size) * 100)));
      }

      const completeRes = await adminFetch("/api/admin/apk/upload/complete", {
        method: "POST",
        body: JSON.stringify({ uploadId }),
      });
      const completeText = await completeRes.text();
      let completeData: any = {};
      try {
        completeData = completeText ? JSON.parse(completeText) : {};
      } catch {
        completeData = {};
      }
      if (!completeRes.ok) {
        throw new Error(completeData?.error || `Failed to finalize APK upload (HTTP ${completeRes.status}).`);
      }

      const stats = completeData as AdminApkStats;
      setApkUploadProgress(100);
      setApkUploadError(null);
      setApkStats(stats);
      setApkUrlDraft(stats.apkDownloadUrl || "");
      setSettingsDraft((prev) => (prev ? { ...prev, apkDownloadUrl: stats.apkDownloadUrl } : prev));
      await pushCloudStateToFirestore();
      await onRefreshPublicConfig();
      showNotice("success", `Uploaded ${file.name} and published it as the active APK download.`);
    } catch (err: any) {
      const errMsg = err?.message || "Failed uploading APK file.";
      setApkUploadError(errMsg);
      showNotice("error", errMsg);
    } finally {
      setUploadingApk(false);
      setApkUploadingName("");
    }
  };

  const handleDeleteUploadedApk = async () => {
    setSavingApk(true);
    try {
      const res = await adminFetch("/api/admin/apk/file", {
        method: "DELETE",
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        const stats = data as AdminApkStats;
        setApkStats(stats);
        setApkUrlDraft(stats.apkDownloadUrl || "");
        setSettingsDraft((prev) => (prev ? { ...prev, apkDownloadUrl: stats.apkDownloadUrl } : prev));
        await pushCloudStateToFirestore();
        await onRefreshPublicConfig();
        showNotice("success", "Uploaded APK file removed.");
      } else {
        showNotice("error", data?.error || "Failed removing APK file.");
      }
    } finally {
      setSavingApk(false);
    }
  };

  const handleSaveContent = async () => {
    if (!contentDraft) return;
    setSavingContent(true);
    try {
      const res = await adminFetch("/api/admin/content", {
        method: "PUT",
        body: JSON.stringify({ content: contentDraft }),
      });
      if (res.ok) {
        const d = await res.json();
        setContentDraft(d.content);
        await pushCloudStateToFirestore();
        await onRefreshPublicConfig();
        showNotice("success", "Content updates saved and published.");
      } else {
        const d = await res.json().catch(() => ({}));
        showNotice("error", d?.error || "Failed saving content.");
      }
    } catch {
      showNotice("error", "Network error while saving content.");
    } finally {
      setSavingContent(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await adminFetch("/api/admin/change-password", {
        method: "POST",
        body: JSON.stringify({ currentPassword: currentPw, newPassword: newPw }),
      });
      const d = await res.json().catch(() => ({}));
      if (res.ok) {
        setCurrentPw("");
        setNewPw("");
        showNotice("success", "Administrator password updated.");
        loadSecurityData();
      } else {
        showNotice("error", d?.error || "Could not change password.");
      }
    } catch {
      showNotice("error", "Network error while updating password.");
    }
  };

  const handleExportDownloadsCsv = () => {
    if (downloadsData.items.length === 0) {
      showNotice("error", "No download records to export on this page.");
      return;
    }
    const headers = ["ID", "Platform", "Title", "Domain", "Status", "Format", "Quality", "Timestamp"];
    const rows = downloadsData.items.map((d) => [
      d.id,
      d.platformName,
      `"${(d.title || "").replace(/"/g, '""')}"`,
      d.urlDomain,
      d.status,
      d.format || "",
      d.quality || "",
      new Date(d.timestamp).toISOString(),
    ]);
    const csv = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `vilo-downloads-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Loading session check (matches Suspense ViloLoader seamlessly)
  if (checkingSession) {
    return <ViloLoader label="VILO Admin" />;
  }

  // Unauthenticated Admin Login / First-Run Setup Gate
  if (!adminEmail) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-[#080F1E] text-slate-900 dark:text-slate-100 flex flex-col relative overflow-hidden bg-vilo-grid bg-vilo-hero-glow vilo-fade-in">
        <header className="relative z-10 h-16 px-6 flex items-center justify-between max-w-5xl w-full mx-auto">
          <button
            type="button"
            onClick={onNavigateHome}
            className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-[#2563EB] dark:hover:text-[#38BDF8] transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to VILO</span>
          </button>
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label="Toggle color theme"
            className="h-9 w-9 rounded-lg border border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-[#111C30]/90 backdrop-blur-sm flex items-center justify-center hover:border-slate-300 dark:hover:border-slate-700 transition-colors cursor-pointer"
          >
            {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </header>

        <main className="relative z-10 flex-1 flex items-center justify-center p-4 pb-12">
          <div className="w-full max-w-md bg-white/95 dark:bg-[#111C30]/95 backdrop-blur-xl border border-slate-200/90 dark:border-slate-800 rounded-2xl p-6 sm:p-8 shadow-[0_24px_60px_-20px_rgba(37,99,235,0.22)] space-y-6">
            <div className="space-y-2 text-center">
              <div className="w-12 h-12 rounded-xl bg-[#2563EB]/10 border border-[#2563EB]/20 text-[#2563EB] dark:text-[#38BDF8] flex items-center justify-center mx-auto">
                <ShieldCheck className="w-6 h-6" />
              </div>
              <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                {needsSetup ? "Admin Account Setup" : "VILO Admin Sign In"}
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                {needsSetup
                  ? "Configure the primary administrator credentials for this VILO instance. Public registration is disabled."
                  : "Sign in with your administrator email and password to access the control panel."}
              </p>
            </div>

            <form onSubmit={needsSetup ? handleBootstrap : handleLogin} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Administrator Email
                </label>
                <input
                  type="email"
                  required
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  placeholder="admin@vilo.app"
                  className="w-full h-11 px-3.5 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-base sm:text-sm text-slate-900 dark:text-white outline-none focus:border-[#2563EB] dark:focus:border-[#38BDF8]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Password
                </label>
                <input
                  type="password"
                  required
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder={needsSetup ? "Minimum 8 characters" : "Enter password"}
                  className="w-full h-11 px-3.5 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-base sm:text-sm text-slate-900 dark:text-white outline-none focus:border-[#2563EB] dark:focus:border-[#38BDF8]"
                />
              </div>

              {needsSetup && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Confirm Password
                  </label>
                  <input
                    type="password"
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter password"
                    className="w-full h-11 px-3.5 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-base sm:text-sm text-slate-900 dark:text-white outline-none focus:border-[#2563EB] dark:focus:border-[#38BDF8]"
                  />
                </div>
              )}

              {authError && (
                <div
                  role="alert"
                  className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 text-xs text-red-700 dark:text-red-300 flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{authError}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={authSubmitting || googleLoginLoading}
                className="w-full h-11 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                {authSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{needsSetup ? "Create Admin Account" : "Sign In"}</span>
              </button>
            </form>

            <div className="relative flex items-center py-1">
              <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
              <span className="px-3 text-[11px] font-medium uppercase tracking-wider text-slate-400">or</span>
              <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
            </div>

            <button
              type="button"
              disabled={authSubmitting || googleLoginLoading}
              onClick={handleGoogleAdminLogin}
              className="w-full h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#080F1E] hover:bg-slate-100 dark:hover:bg-slate-800/70 disabled:opacity-60 text-slate-800 dark:text-slate-100 font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              {googleLoginLoading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <ShieldCheck className="w-4 h-4 text-[#2563EB] dark:text-[#38BDF8]" />
              )}
              <span>Sign in with Google Admin</span>
            </button>
          </div>
        </main>
      </div>
    );
  }

  const navGroups: Array<{
    group: string;
    items: Array<{ id: AdminTab; label: string; Icon: any }>;
  }> = [
    {
      group: "Operations",
      items: [
        { id: "overview", label: "Overview", Icon: LayoutDashboard },
        { id: "downloads", label: "Downloads", Icon: Download },
        { id: "apk", label: "Android APK", Icon: Smartphone },
        { id: "users", label: "Users", Icon: Users },
        { id: "platforms", label: "Platforms", Icon: Globe },
      ],
    },
    {
      group: "Website Studio",
      items: [
        { id: "branding", label: "Logo & Branding", Icon: ImageIcon },
        { id: "ads", label: "Ad Manager", Icon: Megaphone },
        { id: "homepage", label: "Homepage Builder", Icon: LayoutTemplate },
        { id: "theme", label: "Theme Customizer", Icon: Palette },
      ],
    },
    {
      group: "System & Growth",
      items: [
        { id: "settings", label: "Website Settings", Icon: SettingsIcon },
        { id: "content", label: "Content (CMS)", Icon: FileText },
        { id: "seo", label: "SEO & Alerts", Icon: Sparkles },
        { id: "analytics", label: "Analytics", Icon: BarChart3 },
        { id: "security", label: "Security & Inbox", Icon: Shield },
      ],
    },
  ];
  const navItems = navGroups.flatMap((g) => g.items);

  const chartSeries =
    analytics && chartWindow === "daily"
      ? analytics.daily
      : analytics && chartWindow === "weekly"
      ? analytics.weekly
      : analytics?.monthly || [];
  const maxChartVal = Math.max(1, ...chartSeries.map((c) => c.total));

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#080F1E] text-slate-900 dark:text-slate-100 flex vilo-fade-in">
      {/* Mobile Sidebar Backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-950/60 backdrop-blur-xs lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed lg:static inset-y-0 left-0 z-50 w-64 bg-white dark:bg-[#0B1426] border-r border-slate-200 dark:border-slate-800/80 flex flex-col transition-transform duration-200 ${
          sidebarOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"
        }`}
      >
        <div className="h-16 px-5 border-b border-slate-200 dark:border-slate-800/80 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <BrandLogoImg src={VILO_BRAND_LOGO_PATH} alt="VILO" width={88} height={30} />
            <span className="text-[11px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
              Admin
            </span>
          </div>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close sidebar"
            className="lg:hidden p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <nav className="flex-1 px-3 py-3 space-y-4 overflow-y-auto">
          {navGroups.map((group) => (
            <div key={group.group} className="space-y-0.5">
              <div className="px-3 pb-1 text-[11px] font-medium text-slate-400 dark:text-slate-500">
                {group.group}
              </div>
              {group.items.map((item) => {
                const Icon = item.Icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setSidebarOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-sm font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      active
                        ? "bg-[#2563EB] text-white shadow-sm shadow-[#2563EB]/25"
                        : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#111C30] hover:text-slate-900 dark:hover:text-white"
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
          <button
            type="button"
            onClick={onNavigateHome}
            className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#111C30] flex items-center justify-center gap-2 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>View Public Site</span>
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full h-9 px-3 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-600 dark:text-red-400 text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="h-16 px-4 sm:px-6 border-b border-slate-200 dark:border-slate-800/80 bg-white/90 dark:bg-[#0B1426]/90 backdrop-blur-md flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open menu"
              className="lg:hidden h-10 w-10 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0 cursor-pointer"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <h1 className="font-display font-bold text-base sm:text-lg tracking-tight text-slate-900 dark:text-white truncate">
                {navItems.find((n) => n.id === activeTab)?.label}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden sm:inline text-xs text-slate-500 dark:text-slate-400 truncate max-w-[200px]">
              {adminEmail}
            </span>
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label="Toggle theme"
              className="h-10 w-10 sm:h-9 sm:w-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#111C30] hover:border-slate-300 dark:hover:border-slate-600 transition-colors flex items-center justify-center cursor-pointer"
            >
              {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </header>

        {/* Global Admin Notice */}
        {notice && (
          <div className="px-4 sm:px-6 pt-4">
            <div
              className={`p-3 rounded-xl text-xs font-medium flex items-center justify-between ${
                notice.kind === "success"
                  ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20"
                  : "bg-red-500/10 text-red-700 dark:text-red-300 border border-red-500/20"
              }`}
            >
              <span>{notice.text}</span>
              <button type="button" onClick={() => setNotice(null)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        <main className="flex-1 p-4 sm:p-6 lg:p-8 space-y-6 max-w-7xl w-full mx-auto">
          {/* 1. OVERVIEW TAB */}
          {activeTab === "overview" && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  Live metrics collected from platform traffic and extraction requests.
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={syncingCloud}
                    onClick={() => void syncFromFirestore(true)}
                    className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium flex items-center gap-1.5 hover:bg-slate-100 dark:hover:bg-[#111C30] cursor-pointer disabled:opacity-60"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${syncingCloud ? "animate-spin" : ""}`} />
                    <span>{firebaseAdminUser ? "Sync Cloud Data" : "Connect & Sync Cloud"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={loadOverview}
                    className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium flex items-center gap-1.5 hover:bg-slate-100 dark:hover:bg-[#111C30] cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingOverview ? "animate-spin" : ""}`} />
                    <span>Refresh</span>
                  </button>
                </div>
              </div>

              {overviewError && (
                <div className="p-4 rounded-2xl bg-red-500/10 border border-red-500/20 flex flex-wrap items-center justify-between gap-3 text-xs text-red-700 dark:text-red-300">
                  <div className="flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{overviewError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={loadOverview}
                    className="h-8 px-3 rounded-lg bg-red-600 hover:bg-red-700 text-white font-semibold cursor-pointer"
                  >
                    Retry
                  </button>
                </div>
              )}

              {loadingOverview && !overview && !overviewError && (
                <div className="space-y-6 animate-pulse">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    {Array.from({ length: 8 }).map((_, i) => (
                      <div
                        key={i}
                        className="h-24 rounded-2xl bg-white dark:bg-[#111C30] border border-slate-200/80 dark:border-slate-800 p-5 space-y-3"
                      >
                        <div className="h-3 w-28 rounded bg-slate-200 dark:bg-slate-800" />
                        <div className="h-7 w-20 rounded bg-slate-200 dark:bg-slate-800" />
                      </div>
                    ))}
                  </div>
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                    <div className="lg:col-span-5 h-64 rounded-2xl bg-white dark:bg-[#111C30] border border-slate-200/80 dark:border-slate-800" />
                    <div className="lg:col-span-7 h-64 rounded-2xl bg-white dark:bg-[#111C30] border border-slate-200/80 dark:border-slate-800" />
                  </div>
                </div>
              )}

              {overview && (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    {[
                      {
                        label: "Active Visitors (Live)",
                        value: overview.activeVisitors,
                        liveDot: true,
                        tone: "text-emerald-600 dark:text-emerald-400",
                        onClick: () => setActiveTab("analytics"),
                      },
                      {
                        label: "Total Visitors",
                        value: overview.totalVisitors,
                        onClick: () => setActiveTab("analytics"),
                      },
                      {
                        label: "Unique Visitors",
                        value: overview.uniqueVisitors,
                        tone: "text-[#2563EB] dark:text-[#38BDF8]",
                        onClick: () => setActiveTab("analytics"),
                      },
                      {
                        label: "Total Page Views",
                        value: overview.totalPageViews,
                        onClick: () => setActiveTab("analytics"),
                      },
                      {
                        label: "Visitors (Today / 7d / 30d)",
                        value: `${overview.dailyVisitors.toLocaleString()} / ${overview.last7DaysVisitors.toLocaleString()} / ${overview.last30DaysVisitors.toLocaleString()}`,
                        onClick: () => setActiveTab("analytics"),
                      },
                      {
                        label: "Total Downloads",
                        value: overview.totalDownloads,
                        onClick: () => {
                          setDlStatus("all");
                          setDlPage(1);
                          setActiveTab("downloads");
                        },
                      },
                      {
                        label: "Successful Downloads",
                        value: overview.successfulDownloads,
                        tone: "text-emerald-600 dark:text-emerald-400",
                        onClick: () => {
                          setDlStatus("success");
                          setDlPage(1);
                          setActiveTab("downloads");
                        },
                      },
                      {
                        label: "Failed Downloads",
                        value: overview.failedDownloads,
                        tone: "text-red-600 dark:text-red-400",
                        onClick: () => {
                          setDlStatus("failed");
                          setDlPage(1);
                          setActiveTab("downloads");
                        },
                      },
                      {
                        label: "Registered Users",
                        value: overview.totalRegisteredUsers,
                        onClick: () => setActiveTab("users"),
                      },
                      {
                        label: "Today's / Monthly Downloads",
                        value: `${overview.todaysDownloads.toLocaleString()} / ${overview.monthlyDownloads.toLocaleString()}`,
                        onClick: () => {
                          setDlStatus("all");
                          setDlPage(1);
                          setActiveTab("downloads");
                        },
                      },
                      {
                        label: "Ad Impressions / Clicks",
                        value: `${overview.adImpressions.toLocaleString()} / ${overview.adClicks.toLocaleString()}`,
                        tone: "text-[#2563EB] dark:text-[#38BDF8]",
                        onClick: () => setActiveTab("ads"),
                      },
                      {
                        label: "APK Downloads (Users / Total)",
                        value: `${(overview.uniqueApkDownloaders ?? 0).toLocaleString()} / ${(overview.apkDownloads ?? 0).toLocaleString()}`,
                        tone: "text-[#2563EB] dark:text-[#38BDF8]",
                        onClick: () => setActiveTab("apk"),
                      },
                      {
                        label: "Top Platform",
                        value:
                          overview.popularPlatforms[0]?.count > 0
                            ? `${overview.popularPlatforms[0].name} (${overview.popularPlatforms[0].count})`
                            : "No data yet",
                        onClick: () => setActiveTab("analytics"),
                      },
                    ].map((kpi) => (
                      <div
                        key={kpi.label}
                        onClick={kpi.onClick}
                        className={`bg-white dark:bg-[#111C30] border border-slate-200/90 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 transition-colors rounded-2xl p-5 shadow-[0_1px_2px_rgba(0,0,0,0.03)] ${
                          kpi.onClick ? "cursor-pointer hover:border-[#2563EB]/50 dark:hover:border-[#38BDF8]/50" : ""
                        }`}
                      >
                        <span className="text-xs font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                          {"liveDot" in kpi && kpi.liveDot && (
                            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse shrink-0" />
                          )}
                          <span>{kpi.label}</span>
                        </span>
                        <span
                          className={`mt-2 font-display text-2xl font-bold tabular-nums tracking-tight block ${
                            kpi.tone || "text-slate-900 dark:text-white"
                          }`}
                        >
                          {typeof kpi.value === "number" ? kpi.value.toLocaleString() : kpi.value}
                        </span>
                      </div>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                    {/* Popular Platforms */}
                    <div className="lg:col-span-5 bg-white dark:bg-[#111C30] border border-slate-200/90 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-[0_1px_2px_rgba(0,0,0,0.03)] space-y-4">
                      <h2 className="font-display font-bold text-base tracking-tight">Platform Breakdown</h2>
                      <div className="space-y-3">
                        {overview.popularPlatforms.map((p) => (
                          <div key={p.id} className="space-y-1.5">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-medium text-slate-700 dark:text-slate-200 flex items-center gap-2">
                                <PlatformIcon icon={p.id} className="w-4 h-4 text-[#2563EB] dark:text-[#38BDF8]" />
                                {p.name}
                              </span>
                              <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                                {p.count} ({p.percentage}%)
                              </span>
                            </div>
                            <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                              <div
                                className="h-full bg-[#2563EB] dark:bg-[#38BDF8] rounded-full transition-all duration-300"
                                style={{ width: `${p.percentage}%` }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Recent Download Activity */}
                    <div className="lg:col-span-7 bg-white dark:bg-[#111C30] border border-slate-200/90 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-[0_1px_2px_rgba(0,0,0,0.03)] space-y-4">
                      <div className="flex items-center justify-between gap-2">
                        <h2 className="font-display font-bold text-base tracking-tight">Recent Download Activity</h2>
                        <button
                          type="button"
                          onClick={() => {
                            setDlStatus("all");
                            setDlPage(1);
                            setActiveTab("downloads");
                          }}
                          className="text-xs font-semibold text-[#2563EB] dark:text-[#38BDF8] hover:underline cursor-pointer"
                        >
                          View All
                        </button>
                      </div>
                      {overview.recentDownloads.length === 0 ? (
                        <p className="text-sm text-slate-500 dark:text-slate-400 py-8 text-center">
                          No download requests recorded yet.
                        </p>
                      ) : (
                        <div className="divide-y divide-slate-200 dark:divide-slate-800">
                          {overview.recentDownloads.map((dl) => (
                            <div key={dl.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                              <div className="min-w-0">
                                <div className="font-semibold text-slate-900 dark:text-white truncate">
                                  {dl.title || dl.urlDomain}
                                </div>
                                <div className="text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                                  {dl.platformName} · {new Date(dl.timestamp).toLocaleString()}
                                </div>
                              </div>
                              <span
                                className={`font-semibold shrink-0 flex items-center gap-1 ${
                                  dl.status === "success"
                                    ? "text-emerald-600 dark:text-emerald-400"
                                    : "text-red-600 dark:text-red-400"
                                }`}
                              >
                                {dl.status === "success" ? (
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                ) : (
                                  <AlertCircle className="w-3.5 h-3.5" />
                                )}
                                {dl.status === "success" ? "Success" : "Failed"}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {/* 2. DOWNLOAD MANAGEMENT */}
          {activeTab === "downloads" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="inline-flex p-1 rounded-xl bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-800">
                  {[
                    { id: "all", label: "All Downloads" },
                    { id: "success", label: "Successful" },
                    { id: "failed", label: "Failed" },
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => {
                        setDlStatus(tab.id);
                        setDlPage(1);
                      }}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                        dlStatus === tab.id
                          ? "bg-[#2563EB] text-white"
                          : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2">
                  {(dlSearch || dlPlatform !== "all" || dlStatus !== "all" || dlDateFrom || dlDateTo) && (
                    <button
                      type="button"
                      onClick={() => {
                        setDlSearch("");
                        setDlPlatform("all");
                        setDlStatus("all");
                        setDlDateFrom("");
                        setDlDateTo("");
                        setDlPage(1);
                      }}
                      className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-[#111C30] cursor-pointer"
                    >
                      Reset Filters
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={loadDownloads}
                    className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium flex items-center gap-1.5 hover:bg-slate-100 dark:hover:bg-[#111C30] cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingDownloads ? "animate-spin" : ""}`} />
                    <span>Refresh</span>
                  </button>
                </div>
              </div>

              {downloadsError && (
                <div className="p-4 rounded-2xl bg-red-500/10 border border-red-500/20 flex flex-wrap items-center justify-between gap-3 text-xs text-red-700 dark:text-red-300">
                  <div className="flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{downloadsError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={loadDownloads}
                    className="h-8 px-3 rounded-lg bg-red-600 hover:bg-red-700 text-white font-semibold cursor-pointer"
                  >
                    Retry
                  </button>
                </div>
              )}

              <div className="bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
                <div className="lg:col-span-2 flex items-center gap-2 px-3 h-10 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700">
                  <Search className="w-4 h-4 text-slate-400 shrink-0" />
                  <input
                    type="text"
                    value={dlSearch}
                    onChange={(e) => {
                      setDlSearch(e.target.value);
                      setDlPage(1);
                    }}
                    placeholder="Search title, domain, error..."
                    className="w-full bg-transparent text-xs outline-none"
                  />
                </div>
                <select
                  value={dlPlatform}
                  onChange={(e) => {
                    setDlPlatform(e.target.value);
                    setDlPage(1);
                  }}
                  className="h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-xs"
                >
                  <option value="all">All Platforms</option>
                  <option value="facebook">Facebook</option>
                  <option value="instagram">Instagram</option>
                  <option value="tiktok">TikTok</option>
                  <option value="youtube">YouTube</option>
                  <option value="twitter">X (Twitter)</option>
                  <option value="vimeo">Vimeo</option>
                </select>
                <select
                  value={dlStatus}
                  onChange={(e) => {
                    setDlStatus(e.target.value);
                    setDlPage(1);
                  }}
                  className="h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-xs"
                >
                  <option value="all">All Statuses</option>
                  <option value="success">Success</option>
                  <option value="failed">Failed</option>
                </select>
                <input
                  type="date"
                  value={dlDateFrom}
                  onChange={(e) => {
                    setDlDateFrom(e.target.value);
                    setDlPage(1);
                  }}
                  aria-label="Filter start date"
                  className="h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-xs"
                />
                <div className="flex gap-2">
                  <input
                    type="date"
                    value={dlDateTo}
                    onChange={(e) => {
                      setDlDateTo(e.target.value);
                      setDlPage(1);
                    }}
                    aria-label="Filter end date"
                    className="flex-1 min-w-0 h-10 px-2.5 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-xs"
                  />
                  <button
                    type="button"
                    onClick={handleExportDownloadsCsv}
                    className="h-10 px-3 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold shrink-0 cursor-pointer"
                  >
                    CSV
                  </button>
                </div>
              </div>

              <div className="bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1426] text-slate-500 dark:text-slate-400">
                      <tr>
                        <th className="py-3 px-4 font-semibold">Platform</th>
                        <th className="py-3 px-4 font-semibold">Title / Source</th>
                        <th className="py-3 px-4 font-semibold">Format</th>
                        <th className="py-3 px-4 font-semibold">Status</th>
                        <th className="py-3 px-4 font-semibold">Time</th>
                        <th className="py-3 px-4 font-semibold text-right">Details</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {loadingDownloads && downloadsData.items.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-10 text-center text-slate-500 dark:text-slate-400">
                            <span className="inline-flex items-center gap-2">
                              <Loader2 className="w-4 h-4 animate-spin text-[#2563EB] dark:text-[#38BDF8]" />
                              Loading download records...
                            </span>
                          </td>
                        </tr>
                      ) : downloadsData.items.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-10 text-center text-slate-500 dark:text-slate-400">
                            No download records match the current filters.
                          </td>
                        </tr>
                      ) : (
                        downloadsData.items.map((item) => (
                          <tr key={item.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                            <td className="py-3 px-4 font-medium whitespace-nowrap">{item.platformName}</td>
                            <td className="py-3 px-4 max-w-xs truncate">
                              <span className="font-medium text-slate-900 dark:text-white block truncate">
                                {item.title}
                              </span>
                              <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                                {item.urlDomain}
                              </span>
                            </td>
                            <td className="py-3 px-4 font-mono whitespace-nowrap">
                              {item.format ? `${item.format} · ${item.quality || ""}` : "—"}
                            </td>
                            <td className="py-3 px-4 whitespace-nowrap">
                              <span
                                className={`inline-flex items-center gap-1 font-semibold ${
                                  item.status === "success"
                                    ? "text-emerald-600 dark:text-emerald-400"
                                    : "text-red-600 dark:text-red-400"
                                }`}
                              >
                                {item.status === "success" ? (
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                ) : (
                                  <AlertCircle className="w-3.5 h-3.5" />
                                )}
                                {item.status === "success" ? "Success" : "Failed"}
                              </span>
                            </td>
                            <td className="py-3 px-4 font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                              {new Date(item.timestamp).toLocaleString()}
                            </td>
                            <td className="py-3 px-4 text-right whitespace-nowrap">
                              {item.errorMessage ? (
                                <button
                                  type="button"
                                  onClick={() => setSelectedErrorRecord(item)}
                                  className="text-[#2563EB] dark:text-[#38BDF8] hover:underline font-medium cursor-pointer"
                                >
                                  View Error
                                </button>
                              ) : (
                                <span className="text-slate-400 font-mono">{item.maskedIp}</span>
                              )}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                {/* Pagination */}
                <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                  <span className="tabular-nums">
                    Page {downloadsData.page} of {downloadsData.totalPages} ({downloadsData.total} records)
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={dlPage <= 1}
                      onClick={() => setDlPage((p) => Math.max(1, p - 1))}
                      className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={dlPage >= downloadsData.totalPages}
                      onClick={() => setDlPage((p) => Math.min(downloadsData.totalPages, p + 1))}
                      className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 2B. ANDROID APK MANAGER */}
          {activeTab === "apk" && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display font-bold text-lg text-slate-900 dark:text-white">
                    Android APK Link &amp; Download Analytics
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Edit the direct APK download link and monitor how many users have downloaded your Android app.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={loadApkStats}
                  className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium flex items-center gap-1.5 hover:bg-slate-100 dark:hover:bg-[#111C30] cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingApk ? "animate-spin" : ""}`} />
                  <span>Refresh Stats</span>
                </button>
              </div>

              {/* APK Download KPIs */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {[
                  {
                    label: "Unique Downloaders (People)",
                    value: apkStats?.uniqueDownloaders ?? 0,
                    tone: "text-[#2563EB] dark:text-[#38BDF8]",
                  },
                  {
                    label: "Total APK Downloads",
                    value: apkStats?.totalDownloads ?? 0,
                    tone: "text-emerald-600 dark:text-emerald-400",
                  },
                  {
                    label: "Today's APK Downloads",
                    value: apkStats?.todaysDownloads ?? 0,
                  },
                  {
                    label: "This Month's Downloads",
                    value: apkStats?.monthlyDownloads ?? 0,
                  },
                ].map((kpi) => (
                  <div
                    key={kpi.label}
                    className="bg-white dark:bg-[#111C30] border border-slate-200/90 dark:border-slate-800 rounded-2xl p-5 shadow-[0_1px_2px_rgba(0,0,0,0.03)]"
                  >
                    <span className="text-xs font-medium text-slate-500 dark:text-slate-400 block">
                      {kpi.label}
                    </span>
                    <span
                      className={`mt-2 font-display text-2xl font-bold tabular-nums tracking-tight block ${
                        kpi.tone || "text-slate-900 dark:text-white"
                      }`}
                    >
                      {kpi.value.toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>

              {/* Upload APK File Directly */}
              <div className="bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-[#2563EB]/10 border border-[#2563EB]/20 text-[#2563EB] dark:text-[#38BDF8] flex items-center justify-center">
                      <Upload className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="font-display font-bold text-sm text-slate-900 dark:text-white">
                        Upload Android APK File (.apk)
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Upload your .apk file directly from your device (up to 150 MB). It will automatically activate for &ldquo;Install App&rdquo;.
                      </p>
                    </div>
                  </div>
                  {apkStats?.uploadedApk && (
                    <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                      File Hosted
                    </span>
                  )}
                </div>

                {apkStats?.uploadedApk && (
                  <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                        <PackageCheck className="w-4 h-4" />
                      </div>
                      <div className="min-w-0 space-y-0.5">
                        <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                          {apkStats.uploadedApk.originalName}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                          {(apkStats.uploadedApk.size / (1024 * 1024)).toFixed(2)} MB • Uploaded{" "}
                          {new Date(apkStats.uploadedApk.uploadedAt).toLocaleString()}
                        </p>
                        {apkStats.apkDownloadUrl !== apkStats.uploadedApk.url && (
                          <p className="text-[11px] text-amber-600 dark:text-amber-400">
                            An external URL is currently active below instead of this uploaded file.
                          </p>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {apkStats.apkDownloadUrl !== apkStats.uploadedApk.url && (
                        <button
                          type="button"
                          disabled={savingApk}
                          onClick={() => void handleSaveApkUrl(apkStats.uploadedApk!.url)}
                          className="h-9 px-3 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold cursor-pointer"
                        >
                          Use This File
                        </button>
                      )}
                      <a
                        href={apkStats.uploadedApk.url}
                        download={apkStats.uploadedApk.originalName}
                        className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#080F1E] text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
                      >
                        <Download className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#38BDF8]" />
                        <span>Download</span>
                      </a>
                      <button
                        type="button"
                        disabled={savingApk || uploadingApk}
                        onClick={() => void handleDeleteUploadedApk()}
                        className="h-9 px-3 rounded-lg border border-red-500/30 text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-500/10 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Remove</span>
                      </button>
                    </div>
                  </div>
                )}

                {apkUploadError && (
                  <div className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/25 flex items-center justify-between gap-2 text-xs text-red-700 dark:text-red-300">
                    <div className="flex items-center gap-2 min-w-0">
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      <span>{apkUploadError}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setApkUploadError(null)}
                      className="text-red-500 hover:text-red-700 cursor-pointer shrink-0"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                )}

                <label
                  onDragOver={(e) => {
                    e.preventDefault();
                    setApkDragOver(true);
                  }}
                  onDragLeave={() => setApkDragOver(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setApkDragOver(false);
                    const file = e.dataTransfer.files?.[0];
                    if (file && !uploadingApk) {
                      void handleUploadApkFile(file);
                    }
                  }}
                  className={`block rounded-xl border-2 border-dashed p-6 text-center transition-colors ${
                    uploadingApk
                      ? "border-[#2563EB]/40 bg-[#2563EB]/5 cursor-wait"
                      : apkDragOver
                      ? "border-[#2563EB] bg-[#2563EB]/10 cursor-pointer"
                      : "border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-[#080F1E]/60 hover:border-[#2563EB]/60 cursor-pointer"
                  }`}
                >
                  <input
                    type="file"
                    accept=".apk,application/vnd.android.package-archive,application/octet-stream,*/*"
                    disabled={uploadingApk}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      if (file) void handleUploadApkFile(file);
                    }}
                    className="hidden"
                  />
                  {uploadingApk ? (
                    <div className="space-y-3 max-w-md mx-auto">
                      <div className="flex items-center justify-center gap-2 text-sm font-semibold text-[#2563EB] dark:text-[#38BDF8]">
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span className="truncate">Uploading {apkUploadingName}... ({apkUploadProgress}%)</span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full bg-[#2563EB] transition-all duration-200"
                          style={{ width: `${apkUploadProgress}%` }}
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      <div className="w-10 h-10 rounded-xl bg-[#2563EB]/10 text-[#2563EB] dark:text-[#38BDF8] flex items-center justify-center mx-auto">
                        <Upload className="w-5 h-5" />
                      </div>
                      <p className="text-sm font-semibold text-slate-900 dark:text-white">
                        {apkStats?.uploadedApk ? "Click or drop a new .apk file to replace" : "Click to select or drag & drop your .apk file"}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Validates Android APK package signature automatically • Max 150 MB
                      </p>
                    </div>
                  )}
                </label>

                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Tip: Direct APK uploads stream cleanly from your Node server. If deploying on serverless Netlify (6 MB function limit), host APKs larger than 5 MB on GitHub Releases or CDN and paste the URL below.
                </p>
              </div>

              {/* Edit APK Download Link */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleSaveApkUrl();
                }}
                className="bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-[#2563EB]/10 border border-[#2563EB]/20 text-[#2563EB] dark:text-[#38BDF8] flex items-center justify-center">
                      <Smartphone className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="font-display font-bold text-sm text-slate-900 dark:text-white">
                        APK Download URL
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Automatically populated when you upload an APK above, or paste an external download link.
                      </p>
                    </div>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-full text-xs font-semibold ${
                      apkStats?.apkDownloadUrl
                        ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                        : "bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400"
                    }`}
                  >
                    {apkStats?.apkDownloadUrl ? "Active" : "Not Configured"}
                  </span>
                </div>

                <div>
                  <label className="block text-xs font-semibold mb-1.5 text-slate-700 dark:text-slate-300">
                    Active APK Download Link (uploaded /api/apk/... path or https://...)
                  </label>
                  <input
                    type="text"
                    value={apkUrlDraft}
                    onChange={(e) => setApkUrlDraft(e.target.value)}
                    placeholder="https://example.com/downloads/vilo-latest.apk"
                    className="w-full h-11 px-3.5 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white outline-none focus:border-[#2563EB] dark:focus:border-[#38BDF8]"
                  />
                  <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                    Leave empty and click &ldquo;Clear Link&rdquo; to revert to standard Chrome Web App installation.
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <div className="flex flex-wrap items-center gap-2">
                    {apkStats?.apkDownloadUrl && (
                      <a
                        href={apkStats.apkDownloadUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="h-10 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
                      >
                        <ExternalLink className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#38BDF8]" />
                        <span>Test Current Link</span>
                      </a>
                    )}
                    {apkUrlDraft.trim() && (
                      <button
                        type="button"
                        disabled={savingApk}
                        onClick={() => void handleSaveApkUrl("")}
                        className="h-10 px-3.5 rounded-xl border border-red-500/30 text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-500/10 disabled:opacity-60 cursor-pointer"
                      >
                        Clear Link
                      </button>
                    )}
                  </div>
                  <button
                    type="submit"
                    disabled={savingApk}
                    className="h-10 px-6 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white text-sm font-semibold cursor-pointer"
                  >
                    {savingApk ? "Saving..." : "Save APK Link"}
                  </button>
                </div>
              </form>

              {/* Recent APK Download Events */}
              <div className="bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                  <div>
                    <h3 className="font-display font-bold text-sm text-slate-900 dark:text-white">
                      Recent APK Downloads
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Tracks every click on &ldquo;Install App&rdquo; and the APK guide modal.
                    </p>
                  </div>
                  <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                    {apkStats?.recentDownloads.length ?? 0} recent
                  </span>
                </div>

                {!apkStats || apkStats.recentDownloads.length === 0 ? (
                  <div className="py-12 px-4 text-center text-sm text-slate-500 dark:text-slate-400">
                    No APK downloads recorded yet. Once users click Install App with a configured APK link, downloads will appear here.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 dark:bg-[#080F1E] text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                        <tr>
                          <th className="py-3 px-4 font-semibold">Button Source</th>
                          <th className="py-3 px-4 font-semibold">APK URL</th>
                          <th className="py-3 px-4 font-semibold">Visitor IP</th>
                          <th className="py-3 px-4 font-semibold text-right">Date &amp; Time</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {apkStats.recentDownloads.map((item) => {
                          const sourceLabels: Record<string, string> = {
                            header: "Top Header",
                            drawer: "Mobile Menu",
                            hero: "Hero Install Bar",
                            guide_modal: "Install Guide Modal",
                            direct: "Direct Button",
                          };
                          return (
                            <tr key={item.id} className="hover:bg-slate-50/70 dark:hover:bg-[#080F1E]/50">
                              <td className="py-3 px-4">
                                <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#2563EB]/10 text-[#2563EB] dark:text-[#38BDF8]">
                                  {sourceLabels[item.source] || item.source}
                                </span>
                              </td>
                              <td className="py-3 px-4 font-mono text-slate-600 dark:text-slate-300 max-w-xs truncate">
                                {item.apkUrl}
                              </td>
                              <td className="py-3 px-4 font-mono text-slate-500 dark:text-slate-400">
                                {item.maskedIp}
                              </td>
                              <td className="py-3 px-4 text-right text-slate-500 dark:text-slate-400 whitespace-nowrap">
                                {new Date(item.timestamp).toLocaleString()}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 3. USER MANAGEMENT */}
          {activeTab === "users" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Registered website user accounts synced from Firebase Authentication and backend API.
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={syncingCloud}
                    onClick={() => void syncFromFirestore(true)}
                    className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium flex items-center gap-1.5 hover:bg-slate-100 dark:hover:bg-[#111C30] cursor-pointer disabled:opacity-60"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${syncingCloud ? "animate-spin" : ""}`} />
                    <span>{firebaseAdminUser ? "Sync Cloud Users" : "Connect & Sync Cloud"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      loadUsers();
                      if (firebaseAdminUser?.email?.toLowerCase() === ADMIN_GOOGLE_EMAIL) {
                        void syncFromFirestore(false);
                      }
                    }}
                    className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium flex items-center gap-1.5 hover:bg-slate-100 dark:hover:bg-[#111C30] cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingUsers ? "animate-spin" : ""}`} />
                    <span>Refresh</span>
                  </button>
                </div>
              </div>

              {/* User Summary Strip */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
                  <span className="text-xs font-medium text-slate-500 dark:text-slate-400 block">
                    Total Registered Users
                  </span>
                  <span className="mt-1 font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-white block">
                    {(usersData.summary?.totalUsers ?? usersData.total).toLocaleString()}
                  </span>
                </div>
                <div className="bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
                  <span className="text-xs font-medium text-slate-500 dark:text-slate-400 block">
                    Active Accounts
                  </span>
                  <span className="mt-1 font-display text-2xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400 block">
                    {(usersData.summary?.activeUsers ?? 0).toLocaleString()}
                  </span>
                </div>
                <div className="bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
                  <span className="text-xs font-medium text-slate-500 dark:text-slate-400 block">
                    Suspended Accounts
                  </span>
                  <span className="mt-1 font-display text-2xl font-bold tabular-nums text-amber-600 dark:text-amber-400 block">
                    {(usersData.summary?.suspendedUsers ?? 0).toLocaleString()}
                  </span>
                </div>
              </div>

              {!firebaseAdminUser && (
                <div className="p-3.5 rounded-2xl bg-[#2563EB]/5 dark:bg-[#38BDF8]/10 border border-[#2563EB]/20 dark:border-[#38BDF8]/20 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-700 dark:text-slate-200">
                  <span>
                    Connect your Google Admin account to enable real-time cross-device Firestore user sync.
                  </span>
                  <button
                    type="button"
                    disabled={syncingCloud}
                    onClick={() => void syncFromFirestore(true)}
                    className="h-8 px-3 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold cursor-pointer disabled:opacity-60"
                  >
                    Connect Google Admin
                  </button>
                </div>
              )}

              {usersError && (
                <div className="p-4 rounded-2xl bg-red-500/10 border border-red-500/20 flex flex-wrap items-center justify-between gap-3 text-xs text-red-700 dark:text-red-300">
                  <div className="flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{usersError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={loadUsers}
                    className="h-8 px-3 rounded-lg bg-red-600 hover:bg-red-700 text-white font-semibold cursor-pointer"
                  >
                    Retry
                  </button>
                </div>
              )}

              <div className="bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex flex-col sm:flex-row gap-3">
                <div className="flex-1 flex items-center gap-2 px-3 h-10 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700">
                  <Search className="w-4 h-4 text-slate-400 shrink-0" />
                  <input
                    type="text"
                    value={userSearch}
                    onChange={(e) => {
                      setUserSearch(e.target.value);
                      setUserPage(1);
                    }}
                    placeholder="Search registered users by name or email..."
                    className="w-full bg-transparent text-xs outline-none"
                  />
                </div>
                <select
                  value={userStatusFilter}
                  onChange={(e) => {
                    setUserStatusFilter(e.target.value);
                    setUserPage(1);
                  }}
                  className="h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-xs"
                >
                  <option value="all">All Accounts</option>
                  <option value="active">Active</option>
                  <option value="suspended">Suspended</option>
                </select>
              </div>

              <div className="bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1426] text-slate-500 dark:text-slate-400">
                      <tr>
                        <th className="py-3 px-4 font-semibold">User</th>
                        <th className="py-3 px-4 font-semibold">Registered</th>
                        <th className="py-3 px-4 font-semibold">Last Login</th>
                        <th className="py-3 px-4 font-semibold">Downloads</th>
                        <th className="py-3 px-4 font-semibold">Status</th>
                        <th className="py-3 px-4 font-semibold text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {loadingUsers && usersData.items.length === 0 ? (
                        Array.from({ length: 4 }).map((_, idx) => (
                          <tr key={idx} className="animate-pulse">
                            <td className="py-3.5 px-4 space-y-1.5">
                              <div className="h-3.5 w-32 rounded bg-slate-200 dark:bg-slate-800" />
                              <div className="h-3 w-44 rounded bg-slate-200 dark:bg-slate-800" />
                            </td>
                            <td className="py-3.5 px-4">
                              <div className="h-3.5 w-20 rounded bg-slate-200 dark:bg-slate-800" />
                            </td>
                            <td className="py-3.5 px-4">
                              <div className="h-3.5 w-20 rounded bg-slate-200 dark:bg-slate-800" />
                            </td>
                            <td className="py-3.5 px-4">
                              <div className="h-3.5 w-8 rounded bg-slate-200 dark:bg-slate-800" />
                            </td>
                            <td className="py-3.5 px-4">
                              <div className="h-3.5 w-14 rounded bg-slate-200 dark:bg-slate-800" />
                            </td>
                            <td className="py-3.5 px-4 text-right">
                              <div className="h-7 w-28 ml-auto rounded bg-slate-200 dark:bg-slate-800" />
                            </td>
                          </tr>
                        ))
                      ) : usersData.items.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-10 text-center text-slate-500 dark:text-slate-400">
                            No registered user accounts found.
                          </td>
                        </tr>
                      ) : (
                        usersData.items.map((u) => (
                          <tr key={u.uid} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                            <td className="py-3 px-4">
                              <span className="font-semibold text-slate-900 dark:text-white block">
                                {u.displayName}
                              </span>
                              <span className="text-slate-500 dark:text-slate-400">{u.email}</span>
                            </td>
                            <td className="py-3 px-4 font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                              {new Date(u.createdAt).toLocaleDateString()}
                            </td>
                            <td className="py-3 px-4 font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                              {new Date(u.lastLoginAt || u.createdAt).toLocaleDateString()}
                            </td>
                            <td className="py-3 px-4 font-mono tabular-nums">{u.downloadCount}</td>
                            <td className="py-3 px-4">
                              <span
                                className={`font-semibold ${
                                  u.status === "active"
                                    ? "text-emerald-600 dark:text-emerald-400"
                                    : "text-red-600 dark:text-red-400"
                                }`}
                              >
                                {u.status === "active" ? "Active" : "Suspended"}
                              </span>
                            </td>
                            <td className="py-3 px-4 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-2">
                                {u.status === "active" ? (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmUserAction({ user: u, nextStatus: "suspended" })}
                                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 text-amber-600 dark:text-amber-400 font-semibold cursor-pointer"
                                  >
                                    <UserX className="w-3.5 h-3.5" />
                                    <span>Suspend</span>
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmUserAction({ user: u, nextStatus: "active" })}
                                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 font-semibold cursor-pointer"
                                  >
                                    <UserCheck className="w-3.5 h-3.5" />
                                    <span>Activate</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteUser(u)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-red-500/10 hover:bg-red-500/20 text-red-600 dark:text-red-400 font-semibold cursor-pointer"
                                  title="Delete user account"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  <span>Delete</span>
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                  <span className="tabular-nums">
                    Page {usersData.page} of {usersData.totalPages} ({usersData.total} users)
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={userPage <= 1}
                      onClick={() => setUserPage((p) => Math.max(1, p - 1))}
                      className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={userPage >= usersData.totalPages}
                      onClick={() => setUserPage((p) => Math.min(usersData.totalPages, p + 1))}
                      className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 4. PLATFORM MANAGEMENT */}
          {activeTab === "platforms" && (
            <div className="space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  Disabling a platform hides it from the public site and immediately blocks backend extraction requests for that platform.
                </p>
                <button
                  type="button"
                  disabled={savingPlatforms}
                  onClick={handleSavePlatforms}
                  className="h-10 px-5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white text-sm font-semibold cursor-pointer shrink-0"
                >
                  {savingPlatforms ? "Saving..." : "Save Platforms"}
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {platformsDraft.map((p, idx) => (
                  <div
                    key={p.id}
                    className="bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-[#2563EB]/10 text-[#2563EB] dark:text-[#38BDF8] flex items-center justify-center">
                          <PlatformIcon icon={p.icon} className="w-5 h-5" />
                        </div>
                        <div>
                          <span className="font-display font-bold text-sm block">{p.displayName}</span>
                          <span className="text-xs font-mono text-slate-500">{p.id}</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const next = [...platformsDraft];
                          next[idx] = { ...p, enabled: !p.enabled };
                          setPlatformsDraft(next);
                        }}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                          p.enabled
                            ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20"
                            : "bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-400"
                        }`}
                      >
                        {p.enabled ? "Enabled" : "Disabled"}
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-500 mb-1">Display Name</label>
                        <input
                          type="text"
                          value={p.displayName}
                          onChange={(e) => {
                            const next = [...platformsDraft];
                            next[idx] = { ...p, displayName: e.target.value };
                            setPlatformsDraft(next);
                          }}
                          className="w-full h-9 px-3 rounded-lg bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-500 mb-1">Icon Key</label>
                        <input
                          type="text"
                          value={p.icon}
                          onChange={(e) => {
                            const next = [...platformsDraft];
                            next[idx] = { ...p, icon: e.target.value };
                            setPlatformsDraft(next);
                          }}
                          className="w-full h-9 px-3 rounded-lg bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-xs font-mono"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-500 mb-1">Description</label>
                      <input
                        type="text"
                        value={p.description}
                        onChange={(e) => {
                          const next = [...platformsDraft];
                          next[idx] = { ...p, description: e.target.value };
                          setPlatformsDraft(next);
                        }}
                        className="w-full h-9 px-3 rounded-lg bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-xs"
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 4B. LOGO & BRANDING */}
          {activeTab === "branding" && brandingDraft && (
            <BrandingTab
              branding={brandingDraft}
              setBranding={setBrandingDraft}
              siteName={settingsDraft?.siteName || "VILO"}
              assets={assetsList}
              onReloadAssets={loadAssets}
              onSave={handleSaveBranding}
              saving={savingBranding}
              adminFetch={adminFetch}
              showNotice={showNotice}
            />
          )}

          {/* 4C. ADVANCED ADVERTISEMENT MANAGER */}
          {activeTab === "ads" && (
            <AdsManagerTab
              ads={adsList}
              placements={adPlacements}
              setPlacements={setAdPlacements}
              onRefreshAds={handleAdsRefreshAndPush}
              onRefreshPublicConfig={onRefreshPublicConfig}
              adminFetch={adminFetch}
              showNotice={showNotice}
            />
          )}

          {/* 4D. HOMEPAGE BUILDER */}
          {activeTab === "homepage" && homepageDraft && (
            <HomepageBuilderTab
              homepage={homepageDraft}
              setHomepage={setHomepageDraft}
              onSave={handleSaveHomepage}
              saving={savingHomepage}
              adminFetch={adminFetch}
              showNotice={showNotice}
            />
          )}

          {/* 4E. THEME & DESIGN CUSTOMIZER */}
          {activeTab === "theme" && themeDraft && (
            <ThemeCustomizerTab
              themeConfig={themeDraft}
              setThemeConfig={setThemeDraft}
              onSave={handleSaveTheme}
              saving={savingTheme}
            />
          )}

          {/* 5. WEBSITE SETTINGS */}
          {activeTab === "settings" && settingsDraft && (
            <form
              onSubmit={handleSaveSettings}
              className="bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-6"
            >
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold mb-1.5">Website Name</label>
                  <input
                    type="text"
                    value={settingsDraft.siteName}
                    onChange={(e) => setSettingsDraft({ ...settingsDraft, siteName: e.target.value })}
                    className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1.5">Website Title</label>
                  <input
                    type="text"
                    value={settingsDraft.siteTitle || ""}
                    onChange={(e) => setSettingsDraft({ ...settingsDraft, siteTitle: e.target.value })}
                    className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1.5">Website URL</label>
                  <input
                    type="url"
                    value={settingsDraft.siteUrl || ""}
                    onChange={(e) => setSettingsDraft({ ...settingsDraft, siteUrl: e.target.value })}
                    placeholder="https://vilo.app"
                    className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1.5">Contact Email</label>
                  <input
                    type="email"
                    value={settingsDraft.contactEmail}
                    onChange={(e) => setSettingsDraft({ ...settingsDraft, contactEmail: e.target.value })}
                    className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1.5">Website Logo URL</label>
                  <input
                    type="text"
                    value={settingsDraft.logoUrl}
                    onChange={(e) => setSettingsDraft({ ...settingsDraft, logoUrl: e.target.value })}
                    className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1.5">Website Favicon URL</label>
                  <input
                    type="text"
                    value={settingsDraft.faviconUrl}
                    onChange={(e) => setSettingsDraft({ ...settingsDraft, faviconUrl: e.target.value })}
                    className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-xs font-semibold mb-1.5">Website Description</label>
                  <input
                    type="text"
                    value={settingsDraft.siteDescription}
                    onChange={(e) => setSettingsDraft({ ...settingsDraft, siteDescription: e.target.value })}
                    className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-xs font-semibold mb-1.5">Homepage Headline</label>
                  <input
                    type="text"
                    value={settingsDraft.heroHeadline}
                    onChange={(e) => setSettingsDraft({ ...settingsDraft, heroHeadline: e.target.value })}
                    className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-xs font-semibold mb-1.5">Homepage Subtitle</label>
                  <textarea
                    rows={2}
                    value={settingsDraft.heroSubtitle}
                    onChange={(e) => setSettingsDraft({ ...settingsDraft, heroSubtitle: e.target.value })}
                    className="w-full p-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1.5">Default Language</label>
                  <select
                    value={settingsDraft.defaultLanguage || "en"}
                    onChange={(e) =>
                      setSettingsDraft({
                        ...settingsDraft,
                        defaultLanguage: e.target.value as WebsiteSettings["defaultLanguage"],
                      })
                    }
                    className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm"
                  >
                    <option value="en">English (en)</option>
                    <option value="bn">Bengali (bn)</option>
                    <option value="es">Spanish (es)</option>
                    <option value="fr">French (fr)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1.5">Default Theme</label>
                  <select
                    value={settingsDraft.defaultTheme || "light"}
                    onChange={(e) =>
                      setSettingsDraft({
                        ...settingsDraft,
                        defaultTheme: e.target.value as "dark" | "light",
                      })
                    }
                    className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm"
                  >
                    <option value="dark">Dark Mode</option>
                    <option value="light">Light Mode</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1.5">X (Twitter) Link</label>
                  <input
                    type="text"
                    value={settingsDraft.socialLinks.twitter}
                    onChange={(e) =>
                      setSettingsDraft({
                        ...settingsDraft,
                        socialLinks: { ...settingsDraft.socialLinks, twitter: e.target.value },
                      })
                    }
                    className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1.5">Instagram Link</label>
                  <input
                    type="text"
                    value={settingsDraft.socialLinks.instagram}
                    onChange={(e) =>
                      setSettingsDraft({
                        ...settingsDraft,
                        socialLinks: { ...settingsDraft.socialLinks, instagram: e.target.value },
                      })
                    }
                    className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1.5">Facebook Link</label>
                  <input
                    type="text"
                    value={settingsDraft.socialLinks.facebook || ""}
                    onChange={(e) =>
                      setSettingsDraft({
                        ...settingsDraft,
                        socialLinks: { ...settingsDraft.socialLinks, facebook: e.target.value },
                      })
                    }
                    className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1.5">YouTube Link</label>
                  <input
                    type="text"
                    value={settingsDraft.socialLinks.youtube || ""}
                    onChange={(e) =>
                      setSettingsDraft({
                        ...settingsDraft,
                        socialLinks: { ...settingsDraft.socialLinks, youtube: e.target.value },
                      })
                    }
                    className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1.5">GitHub Link</label>
                  <input
                    type="text"
                    value={settingsDraft.socialLinks.github}
                    onChange={(e) =>
                      setSettingsDraft({
                        ...settingsDraft,
                        socialLinks: { ...settingsDraft.socialLinks, github: e.target.value },
                      })
                    }
                    className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1.5">Rate Limit (requests/min)</label>
                  <input
                    type="number"
                    min={5}
                    max={300}
                    value={settingsDraft.rateLimitPerMinute}
                    onChange={(e) =>
                      setSettingsDraft({ ...settingsDraft, rateLimitPerMinute: Number(e.target.value) || 30 })
                    }
                    className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm font-mono"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-xs font-semibold mb-1.5">Android APK Download Link</label>
                  <input
                    type="text"
                    value={settingsDraft.apkDownloadUrl || ""}
                    onChange={(e) => setSettingsDraft({ ...settingsDraft, apkDownloadUrl: e.target.value })}
                    placeholder="https://example.com/vilo-app.apk or /api/apk/file/..."
                    className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm"
                  />
                  <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                    When provided, clicking &ldquo;Install App&rdquo; on the public site downloads this Android APK directly.
                  </p>
                </div>
                <div className="md:col-span-2">
                  <label className="block text-xs font-semibold mb-1.5">Footer Description</label>
                  <input
                    type="text"
                    value={settingsDraft.footerDescription || ""}
                    onChange={(e) => setSettingsDraft({ ...settingsDraft, footerDescription: e.target.value })}
                    className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-xs font-semibold mb-1.5">Footer Copyright Text</label>
                  <input
                    type="text"
                    value={settingsDraft.footerText}
                    onChange={(e) => setSettingsDraft({ ...settingsDraft, footerText: e.target.value })}
                    className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm"
                  />
                </div>
              </div>

              {/* Announcement & Maintenance */}
              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-4">
                <h3 className="font-display font-bold text-sm">Announcement & Maintenance Controls</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold mb-1.5">Announcement Title</label>
                    <input
                      type="text"
                      value={settingsDraft.announcement.title}
                      onChange={(e) =>
                        setSettingsDraft({
                          ...settingsDraft,
                          announcement: { ...settingsDraft.announcement, title: e.target.value },
                        })
                      }
                      className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm"
                    />
                  </div>
                  <div className="flex items-end gap-4">
                    <label className="flex items-center gap-2 text-xs font-medium cursor-pointer h-10">
                      <input
                        type="checkbox"
                        checked={settingsDraft.announcement.enabled}
                        onChange={(e) =>
                          setSettingsDraft({
                            ...settingsDraft,
                            announcement: { ...settingsDraft.announcement, enabled: e.target.checked },
                          })
                        }
                        className="w-4 h-4 accent-[#2563EB]"
                      />
                      Show Homepage Announcement
                    </label>
                    <label className="flex items-center gap-2 text-xs font-medium text-amber-600 dark:text-amber-400 cursor-pointer h-10">
                      <input
                        type="checkbox"
                        checked={settingsDraft.maintenanceMode}
                        onChange={(e) => setSettingsDraft({ ...settingsDraft, maintenanceMode: e.target.checked })}
                        className="w-4 h-4 accent-amber-500"
                      />
                      Maintenance Mode
                    </label>
                  </div>
                  <div className="md:col-span-2">
                    <label className="block text-xs font-semibold mb-1.5">Announcement Message</label>
                    <input
                      type="text"
                      value={settingsDraft.announcement.message}
                      onChange={(e) =>
                        setSettingsDraft({
                          ...settingsDraft,
                          announcement: { ...settingsDraft.announcement, message: e.target.value },
                        })
                      }
                      className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm"
                    />
                  </div>
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={savingSettings}
                  className="h-10 px-6 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white text-sm font-semibold cursor-pointer"
                >
                  {savingSettings ? "Saving..." : "Save Settings"}
                </button>
              </div>
            </form>
          )}

          {/* 6. CONTENT MANAGEMENT (CMS) */}
          {activeTab === "content" && contentDraft && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap gap-1.5 bg-white dark:bg-[#111C30] p-1 rounded-xl border border-slate-200 dark:border-slate-800">
                  {[
                    { id: "faqs", label: "FAQs" },
                    { id: "about", label: "About Us" },
                    { id: "privacy", label: "Privacy Policy" },
                    { id: "terms", label: "Terms of Service" },
                    { id: "contact", label: "Contact Info" },
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setContentSubTab(tab.id as any)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                        contentSubTab === tab.id
                          ? "bg-[#2563EB] text-white"
                          : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  disabled={savingContent}
                  onClick={handleSaveContent}
                  className="h-10 px-5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white text-sm font-semibold cursor-pointer"
                >
                  {savingContent ? "Publishing..." : "Save Content"}
                </button>
              </div>

              {contentSubTab === "faqs" && (
                <div className="space-y-4">
                  {contentDraft.faqs.map((faq, idx) => (
                    <div
                      key={faq.id}
                      className="bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-mono text-slate-500">FAQ #{idx + 1}</span>
                        <button
                          type="button"
                          onClick={() =>
                            setContentDraft({
                              ...contentDraft,
                              faqs: contentDraft.faqs.filter((_, i) => i !== idx),
                            })
                          }
                          className="text-xs text-red-500 hover:underline flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> Remove
                        </button>
                      </div>
                      <input
                        type="text"
                        value={faq.question}
                        onChange={(e) => {
                          const next = [...contentDraft.faqs];
                          next[idx] = { ...faq, question: e.target.value };
                          setContentDraft({ ...contentDraft, faqs: next });
                        }}
                        placeholder="Question"
                        className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm font-semibold"
                      />
                      <textarea
                        rows={3}
                        value={faq.answer}
                        onChange={(e) => {
                          const next = [...contentDraft.faqs];
                          next[idx] = { ...faq, answer: e.target.value };
                          setContentDraft({ ...contentDraft, faqs: next });
                        }}
                        placeholder="Answer"
                        className="w-full p-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm"
                      />
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() =>
                      setContentDraft({
                        ...contentDraft,
                        faqs: [
                          ...contentDraft.faqs,
                          {
                            id: `faq_${Date.now()}`,
                            order: contentDraft.faqs.length + 1,
                            question: "New Question",
                            answer: "Answer details...",
                          },
                        ],
                      })
                    }
                    className="h-10 px-4 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 hover:border-[#2563EB] cursor-pointer"
                  >
                    <Plus className="w-4 h-4" /> Add FAQ Item
                  </button>
                </div>
              )}

              {contentSubTab === "about" && (
                <div className="bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
                  <div>
                    <label className="block text-xs font-semibold mb-1.5">About Section Title</label>
                    <input
                      type="text"
                      value={contentDraft.aboutUs.title}
                      onChange={(e) =>
                        setContentDraft({
                          ...contentDraft,
                          aboutUs: { ...contentDraft.aboutUs, title: e.target.value },
                        })
                      }
                      className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1.5">Summary</label>
                    <textarea
                      rows={3}
                      value={contentDraft.aboutUs.summary}
                      onChange={(e) =>
                        setContentDraft({
                          ...contentDraft,
                          aboutUs: { ...contentDraft.aboutUs, summary: e.target.value },
                        })
                      }
                      className="w-full p-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1.5">Mission</label>
                    <textarea
                      rows={2}
                      value={contentDraft.aboutUs.mission}
                      onChange={(e) =>
                        setContentDraft({
                          ...contentDraft,
                          aboutUs: { ...contentDraft.aboutUs, mission: e.target.value },
                        })
                      }
                      className="w-full p-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm"
                    />
                  </div>
                  <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-semibold">Core Principles</label>
                      <button
                        type="button"
                        onClick={() =>
                          setContentDraft({
                            ...contentDraft,
                            aboutUs: {
                              ...contentDraft.aboutUs,
                              principles: [
                                ...(contentDraft.aboutUs.principles || []),
                                { title: "New Principle", description: "Principle details..." },
                              ],
                            },
                          })
                        }
                        className="h-8 px-3 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 text-xs font-semibold flex items-center gap-1 hover:border-[#2563EB] cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" /> Add Principle
                      </button>
                    </div>
                    {(contentDraft.aboutUs.principles || []).map((pr, idx) => (
                      <div
                        key={idx}
                        className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-800 space-y-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-mono text-slate-500">Principle #{idx + 1}</span>
                          <button
                            type="button"
                            onClick={() =>
                              setContentDraft({
                                ...contentDraft,
                                aboutUs: {
                                  ...contentDraft.aboutUs,
                                  principles: contentDraft.aboutUs.principles.filter((_, i) => i !== idx),
                                },
                              })
                            }
                            className="text-xs text-red-500 hover:underline flex items-center gap-1 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" /> Remove
                          </button>
                        </div>
                        <input
                          type="text"
                          value={pr.title}
                          onChange={(e) => {
                            const next = [...contentDraft.aboutUs.principles];
                            next[idx] = { ...pr, title: e.target.value };
                            setContentDraft({
                              ...contentDraft,
                              aboutUs: { ...contentDraft.aboutUs, principles: next },
                            });
                          }}
                          placeholder="Principle Title"
                          className="w-full h-9 px-3 rounded-lg bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-700 text-xs font-semibold"
                        />
                        <textarea
                          rows={2}
                          value={pr.description}
                          onChange={(e) => {
                            const next = [...contentDraft.aboutUs.principles];
                            next[idx] = { ...pr, description: e.target.value };
                            setContentDraft({
                              ...contentDraft,
                              aboutUs: { ...contentDraft.aboutUs, principles: next },
                            });
                          }}
                          placeholder="Principle Description"
                          className="w-full p-2.5 rounded-lg bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-700 text-xs"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {(contentSubTab === "privacy" || contentSubTab === "terms") && (
                <div className="space-y-4">
                  <div className="bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
                    <label className="block text-xs font-semibold mb-1.5">Last Updated Date</label>
                    <input
                      type="text"
                      value={
                        contentSubTab === "privacy"
                          ? contentDraft.privacyPolicy.updatedAt
                          : contentDraft.termsOfService.updatedAt
                      }
                      onChange={(e) => {
                        if (contentSubTab === "privacy") {
                          setContentDraft({
                            ...contentDraft,
                            privacyPolicy: { ...contentDraft.privacyPolicy, updatedAt: e.target.value },
                          });
                        } else {
                          setContentDraft({
                            ...contentDraft,
                            termsOfService: { ...contentDraft.termsOfService, updatedAt: e.target.value },
                          });
                        }
                      }}
                      className="w-48 h-9 px-3 rounded-lg bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-xs font-mono"
                    />
                  </div>

                  {(contentSubTab === "privacy"
                    ? contentDraft.privacyPolicy.sections
                    : contentDraft.termsOfService.sections
                  ).map((sec, idx) => (
                    <div
                      key={idx}
                      className="bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-mono text-slate-500">Section #{idx + 1}</span>
                        <button
                          type="button"
                          onClick={() => {
                            const list =
                              contentSubTab === "privacy"
                                ? contentDraft.privacyPolicy.sections.filter((_, i) => i !== idx)
                                : contentDraft.termsOfService.sections.filter((_, i) => i !== idx);
                            setContentDraft({
                              ...contentDraft,
                              ...(contentSubTab === "privacy"
                                ? { privacyPolicy: { ...contentDraft.privacyPolicy, sections: list } }
                                : { termsOfService: { ...contentDraft.termsOfService, sections: list } }),
                            });
                          }}
                          className="text-xs text-red-500 hover:underline flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> Remove
                        </button>
                      </div>
                      <input
                        type="text"
                        value={sec.heading}
                        onChange={(e) => {
                          const list =
                            contentSubTab === "privacy"
                              ? [...contentDraft.privacyPolicy.sections]
                              : [...contentDraft.termsOfService.sections];
                          list[idx] = { ...sec, heading: e.target.value };
                          setContentDraft({
                            ...contentDraft,
                            ...(contentSubTab === "privacy"
                              ? { privacyPolicy: { ...contentDraft.privacyPolicy, sections: list } }
                              : { termsOfService: { ...contentDraft.termsOfService, sections: list } }),
                          });
                        }}
                        className="w-full h-9 px-3 rounded-lg bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm font-semibold"
                      />
                      <textarea
                        rows={3}
                        value={sec.body}
                        onChange={(e) => {
                          const list =
                            contentSubTab === "privacy"
                              ? [...contentDraft.privacyPolicy.sections]
                              : [...contentDraft.termsOfService.sections];
                          list[idx] = { ...sec, body: e.target.value };
                          setContentDraft({
                            ...contentDraft,
                            ...(contentSubTab === "privacy"
                              ? { privacyPolicy: { ...contentDraft.privacyPolicy, sections: list } }
                              : { termsOfService: { ...contentDraft.termsOfService, sections: list } }),
                          });
                        }}
                        className="w-full p-3 rounded-lg bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm"
                      />
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() => {
                      const nextSec = { heading: "New Policy Section", body: "Section details..." };
                      setContentDraft({
                        ...contentDraft,
                        ...(contentSubTab === "privacy"
                          ? {
                              privacyPolicy: {
                                ...contentDraft.privacyPolicy,
                                sections: [...contentDraft.privacyPolicy.sections, nextSec],
                              },
                            }
                          : {
                              termsOfService: {
                                ...contentDraft.termsOfService,
                                sections: [...contentDraft.termsOfService.sections, nextSec],
                              },
                            }),
                      });
                    }}
                    className="h-10 px-4 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 hover:border-[#2563EB] cursor-pointer"
                  >
                    <Plus className="w-4 h-4" /> Add Section
                  </button>
                </div>
              )}

              {contentSubTab === "contact" && (
                <div className="bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
                  <div>
                    <label className="block text-xs font-semibold mb-1.5">Support Email</label>
                    <input
                      type="email"
                      value={contentDraft.contactInfo.email}
                      onChange={(e) =>
                        setContentDraft({
                          ...contentDraft,
                          contactInfo: { ...contentDraft.contactInfo, email: e.target.value },
                        })
                      }
                      className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1.5">Response Time Note</label>
                    <input
                      type="text"
                      value={contentDraft.contactInfo.responseTime}
                      onChange={(e) =>
                        setContentDraft({
                          ...contentDraft,
                          contactInfo: { ...contentDraft.contactInfo, responseTime: e.target.value },
                        })
                      }
                      className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1.5">Copyright & Privacy Notice</label>
                    <textarea
                      rows={3}
                      value={contentDraft.contactInfo.copyrightNotice}
                      onChange={(e) =>
                        setContentDraft({
                          ...contentDraft,
                          contactInfo: { ...contentDraft.contactInfo, copyrightNotice: e.target.value },
                        })
                      }
                      className="w-full p-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm"
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 6B. SEO & SCHEDULED ANNOUNCEMENTS */}
          {activeTab === "seo" && seoDraft && settingsDraft && (
            <SeoAndAnnouncementsTab
              seo={seoDraft}
              setSeo={setSeoDraft}
              settings={settingsDraft}
              setSettings={setSettingsDraft}
              onSaveSeo={handleSaveSeo}
              onSaveSettings={handleSaveSettings}
              savingSeo={savingSeo}
              savingSettings={savingSettings}
              adminFetch={adminFetch}
              showNotice={showNotice}
            />
          )}

          {/* 7. ANALYTICS & REPORTS */}
          {activeTab === "analytics" && (
            <div className="space-y-6">
              <div className="flex items-center justify-between">
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  Historical download performance, platform demand, and advertisement CTR metrics.
                </p>
                <button
                  type="button"
                  onClick={loadAnalytics}
                  className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium flex items-center gap-1.5 hover:bg-slate-100 dark:hover:bg-[#111C30] cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingAnalytics ? "animate-spin" : ""}`} />
                  <span>Refresh</span>
                </button>
              </div>

              {analyticsError && (
                <div className="p-4 rounded-2xl bg-red-500/10 border border-red-500/20 flex flex-wrap items-center justify-between gap-3 text-xs text-red-700 dark:text-red-300">
                  <div className="flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{analyticsError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={loadAnalytics}
                    className="h-8 px-3 rounded-lg bg-red-600 hover:bg-red-700 text-white font-semibold cursor-pointer"
                  >
                    Retry
                  </button>
                </div>
              )}

              {loadingAnalytics && !analytics && !analyticsError && (
                <div className="space-y-6 animate-pulse">
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                    {Array.from({ length: 4 }).map((_, i) => (
                      <div
                        key={i}
                        className="h-24 rounded-2xl bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-800 p-5 space-y-3"
                      >
                        <div className="h-3 w-24 rounded bg-slate-200 dark:bg-slate-800" />
                        <div className="h-7 w-16 rounded bg-slate-200 dark:bg-slate-800" />
                      </div>
                    ))}
                  </div>
                  <div className="h-72 rounded-2xl bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-800" />
                  <div className="h-72 rounded-2xl bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-800" />
                </div>
              )}

              {analytics && (
                <>
                  {/* Website Visitor Analytics */}
                  <div className="bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <h2 className="font-display font-bold text-base">Website Visitor Analytics</h2>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          Real-time active visitors, deduplicated unique visitors, and page views stored in the database.
                        </p>
                      </div>
                      <div className="inline-flex p-1 rounded-xl bg-slate-100 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-800">
                        {(
                          [
                            { id: "today", label: "Today" },
                            { id: "7d", label: "Last 7 Days" },
                            { id: "30d", label: "Last 30 Days" },
                          ] as const
                        ).map((w) => (
                          <button
                            key={w.id}
                            type="button"
                            onClick={() => setVisitorWindow(w.id)}
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                              visitorWindow === w.id
                                ? "bg-[#2563EB] text-white"
                                : "text-slate-600 dark:text-slate-300"
                            }`}
                          >
                            {w.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                      <div className="rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-800 p-4">
                        <span className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                          <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse shrink-0" />
                          Active Visitors (Live)
                        </span>
                        <span className="mt-1 font-display text-2xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400 block">
                          {analytics.visitorStats.activeVisitors.toLocaleString()}
                        </span>
                      </div>
                      <div className="rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-800 p-4">
                        <span className="text-xs text-slate-500 dark:text-slate-400">Total Visitors</span>
                        <span className="mt-1 font-display text-2xl font-bold tabular-nums block">
                          {analytics.visitorStats.totalVisitors.toLocaleString()}
                        </span>
                      </div>
                      <div className="rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-800 p-4">
                        <span className="text-xs text-slate-500 dark:text-slate-400">Unique Visitors</span>
                        <span className="mt-1 font-display text-2xl font-bold tabular-nums text-[#2563EB] dark:text-[#38BDF8] block">
                          {analytics.visitorStats.uniqueVisitors.toLocaleString()}
                        </span>
                      </div>
                      <div className="rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-800 p-4">
                        <span className="text-xs text-slate-500 dark:text-slate-400">Total Page Views</span>
                        <span className="mt-1 font-display text-2xl font-bold tabular-nums block">
                          {analytics.visitorStats.totalPageViews.toLocaleString()}
                        </span>
                      </div>
                    </div>

                    {(() => {
                      const periodStats =
                        visitorWindow === "today"
                          ? analytics.visitorStats.today
                          : visitorWindow === "7d"
                          ? analytics.visitorStats.last7Days
                          : analytics.visitorStats.last30Days;
                      const seriesCount = visitorWindow === "today" ? 1 : visitorWindow === "7d" ? 7 : 30;
                      const visitorSeries = analytics.visitorDaily30d.slice(-seriesCount);
                      const maxVisVal = Math.max(
                        1,
                        ...visitorSeries.map((pt) => Math.max(pt.pageViews, pt.uniqueVisitors))
                      );
                      return (
                        <div className="space-y-4">
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-800 flex items-center justify-between">
                              <span className="text-xs text-slate-500 dark:text-slate-400">
                                {visitorWindow === "today"
                                  ? "Today Visitors"
                                  : visitorWindow === "7d"
                                  ? "7-Day Visitors"
                                  : "30-Day Visitors"}
                              </span>
                              <span className="font-mono text-sm font-bold tabular-nums">
                                {periodStats.visitors.toLocaleString()}
                              </span>
                            </div>
                            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-800 flex items-center justify-between">
                              <span className="text-xs text-slate-500 dark:text-slate-400">
                                Deduplicated Unique
                              </span>
                              <span className="font-mono text-sm font-bold tabular-nums text-[#2563EB] dark:text-[#38BDF8]">
                                {periodStats.uniqueVisitors.toLocaleString()}
                              </span>
                            </div>
                            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-800 flex items-center justify-between">
                              <span className="text-xs text-slate-500 dark:text-slate-400">Page Views</span>
                              <span className="font-mono text-sm font-bold tabular-nums">
                                {periodStats.pageViews.toLocaleString()}
                              </span>
                            </div>
                          </div>

                          <div className="overflow-x-auto pb-2">
                            <div
                              className={`${
                                visitorWindow === "30d" ? "min-w-[680px]" : "min-w-[320px]"
                              } h-48 flex items-end gap-1.5 pt-4 border-b border-slate-200 dark:border-slate-800`}
                            >
                              {visitorSeries.map((pt) => {
                                const pvH = Math.round((pt.pageViews / maxVisVal) * 130);
                                const uvH = Math.round((pt.uniqueVisitors / maxVisVal) * 130);
                                return (
                                  <div
                                    key={pt.date}
                                    className="flex-1 flex flex-col items-center gap-1"
                                    title={`${pt.date} · Unique: ${pt.uniqueVisitors}, Page Views: ${pt.pageViews}`}
                                  >
                                    <span className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                                      {pt.uniqueVisitors}/{pt.pageViews}
                                    </span>
                                    <div className="w-full max-w-[36px] flex items-end justify-center gap-0.5 h-32">
                                      <div
                                        style={{ height: `${pt.uniqueVisitors > 0 ? Math.max(4, uvH) : 2}px` }}
                                        className="flex-1 rounded-t bg-[#2563EB] dark:bg-[#38BDF8]"
                                      />
                                      <div
                                        style={{ height: `${pt.pageViews > 0 ? Math.max(4, pvH) : 2}px` }}
                                        className="flex-1 rounded-t bg-slate-300 dark:bg-slate-600"
                                      />
                                    </div>
                                    <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate max-w-full">
                                      {pt.label}
                                    </span>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                          <div className="flex items-center gap-4 text-[11px] text-slate-500 dark:text-slate-400">
                            <span className="inline-flex items-center gap-1.5">
                              <span className="w-2.5 h-2.5 rounded-sm bg-[#2563EB] dark:bg-[#38BDF8]" />
                              Unique Visitors
                            </span>
                            <span className="inline-flex items-center gap-1.5">
                              <span className="w-2.5 h-2.5 rounded-sm bg-slate-300 dark:bg-slate-600" />
                              Page Views
                            </span>
                          </div>
                        </div>
                      );
                    })()}
                  </div>

                  {/* Download Summary Strip */}
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
                      <span className="text-xs text-slate-500">Total Requests</span>
                      <span className="mt-1 font-display text-2xl font-bold tabular-nums block">
                        {analytics.summary.total}
                      </span>
                    </div>
                    <div className="bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
                      <span className="text-xs text-slate-500">Successful</span>
                      <span className="mt-1 font-display text-2xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400 block">
                        {analytics.summary.success}
                      </span>
                    </div>
                    <div className="bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
                      <span className="text-xs text-slate-500">Failed</span>
                      <span className="mt-1 font-display text-2xl font-bold tabular-nums text-red-600 dark:text-red-400 block">
                        {analytics.summary.failed}
                      </span>
                    </div>
                    <div className="bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
                      <span className="text-xs text-slate-500">Success Rate</span>
                      <span className="mt-1 font-display text-2xl font-bold tabular-nums text-[#2563EB] dark:text-[#38BDF8] block">
                        {analytics.summary.successRate}%
                      </span>
                    </div>
                  </div>

              {/* Time-Series Chart */}
              <div className="bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display font-bold text-base">Download Activity</h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Successful (Blue) vs Failed (Red) requests over time
                    </p>
                  </div>
                  <div className="inline-flex p-1 rounded-xl bg-slate-100 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-800">
                    {(["daily", "weekly", "monthly"] as const).map((w) => (
                      <button
                        key={w}
                        type="button"
                        onClick={() => setChartWindow(w)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize cursor-pointer ${
                          chartWindow === w
                            ? "bg-[#2563EB] text-white"
                            : "text-slate-600 dark:text-slate-300"
                        }`}
                      >
                        {w}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="overflow-x-auto pb-2">
                  <div className="min-w-[520px] h-56 flex items-end gap-2 pt-4 border-b border-slate-200 dark:border-slate-800">
                    {chartSeries.map((pt) => {
                      const successH = Math.round((pt.success / maxChartVal) * 160);
                      const failedH = Math.round((pt.failed / maxChartVal) * 160);
                      return (
                        <div key={pt.label} className="flex-1 flex flex-col items-center gap-1.5 group">
                          <span className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                            {pt.total}
                          </span>
                          <div className="w-full max-w-[32px] flex flex-col justify-end rounded-t-md overflow-hidden bg-slate-100 dark:bg-slate-800/60 h-40">
                            {pt.failed > 0 && (
                              <div
                                style={{ height: `${Math.max(4, failedH)}px` }}
                                className="w-full bg-red-500"
                                title={`Failed: ${pt.failed}`}
                              />
                            )}
                            {pt.success > 0 && (
                              <div
                                style={{ height: `${Math.max(4, successH)}px` }}
                                className="w-full bg-[#2563EB] dark:bg-[#38BDF8]"
                                title={`Success: ${pt.success}`}
                              />
                            )}
                          </div>
                          <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate">
                            {pt.label}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Platform Usage Table */}
              <div className="bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
                <h2 className="font-display font-bold text-base">Platform Usage Statistics</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {analytics.platforms.map((p) => (
                    <div
                      key={p.id}
                      className="p-4 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-800 space-y-2"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-sm flex items-center gap-2">
                          <PlatformIcon icon={p.id} className="w-4 h-4 text-[#2563EB] dark:text-[#38BDF8]" />
                          {p.name}
                        </span>
                        <span className="font-mono text-xs tabular-nums text-slate-500">{p.total} total</span>
                      </div>
                      <div className="flex justify-between text-xs font-mono tabular-nums">
                        <span className="text-emerald-600 dark:text-emerald-400">Success: {p.success}</span>
                        <span className="text-red-600 dark:text-red-400">Failed: {p.failed}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Advertisement Performance Report */}
              <div className="bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display font-bold text-base">Advertisement Performance</h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Real database-tracked impressions, clicks, and CTR across all ad placements.
                    </p>
                  </div>
                  <div className="flex items-center gap-4 text-xs font-mono tabular-nums">
                    <span>Impressions: {analytics.totalAdImpressions.toLocaleString()}</span>
                    <span>Clicks: {analytics.totalAdClicks.toLocaleString()}</span>
                  </div>
                </div>
                {analytics.adPerformance.length === 0 ? (
                  <p className="text-sm text-slate-500 py-6 text-center">No advertisements created yet.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                        <tr>
                          <th className="py-2.5 pr-4 font-semibold">Ad Name</th>
                          <th className="py-2.5 pr-4 font-semibold">Placement</th>
                          <th className="py-2.5 pr-4 font-semibold">Impressions</th>
                          <th className="py-2.5 pr-4 font-semibold">Clicks</th>
                          <th className="py-2.5 pr-4 font-semibold">CTR</th>
                          <th className="py-2.5 font-semibold">State</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {analytics.adPerformance.map((ad) => (
                          <tr key={ad.id}>
                            <td className="py-2.5 pr-4 font-semibold text-slate-900 dark:text-white">{ad.name}</td>
                            <td className="py-2.5 pr-4 font-mono text-slate-500">{ad.placement}</td>
                            <td className="py-2.5 pr-4 font-mono tabular-nums">{ad.impressions.toLocaleString()}</td>
                            <td className="py-2.5 pr-4 font-mono tabular-nums">{ad.clicks.toLocaleString()}</td>
                            <td className="py-2.5 pr-4 font-mono tabular-nums text-[#2563EB] dark:text-[#38BDF8]">{ad.ctr}%</td>
                            <td className="py-2.5 font-semibold">
                              {ad.expired ? (
                                <span className="text-amber-600 dark:text-amber-400">Expired</span>
                              ) : ad.enabled ? (
                                <span className="text-emerald-600 dark:text-emerald-400">Active</span>
                              ) : (
                                <span className="text-slate-400">Paused</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}
            </div>
          )}

          {/* 8. SECURITY, AUDIT LOGS & CONTACT INBOX */}
          {activeTab === "security" && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                {/* Change Password */}
                <form
                  onSubmit={handleChangePassword}
                  className="lg:col-span-5 bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4"
                >
                  <div className="flex items-center gap-2">
                    <KeyRound className="w-4 h-4 text-[#2563EB] dark:text-[#38BDF8]" />
                    <h2 className="font-display font-bold text-base">Rotate Admin Password</h2>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1.5">Current Password</label>
                    <input
                      type="password"
                      required
                      value={currentPw}
                      onChange={(e) => setCurrentPw(e.target.value)}
                      className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1.5">New Password (min 8 chars)</label>
                    <input
                      type="password"
                      required
                      value={newPw}
                      onChange={(e) => setNewPw(e.target.value)}
                      className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm"
                    />
                  </div>
                  <button
                    type="submit"
                    className="h-10 px-5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold cursor-pointer"
                  >
                    Update Password
                  </button>
                </form>

                {/* Contact Inbox */}
                <div className="lg:col-span-7 bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
                  <div className="flex items-center gap-2">
                    <Mail className="w-4 h-4 text-[#2563EB] dark:text-[#38BDF8]" />
                    <h2 className="font-display font-bold text-base">
                      Contact & Copyright Inbox ({contactsData.total})
                    </h2>
                  </div>
                  {contactsData.items.length === 0 ? (
                    <p className="text-sm text-slate-500 py-6 text-center">No contact submissions yet.</p>
                  ) : (
                    <>
                      <div className="space-y-3 max-h-80 overflow-y-auto">
                        {contactsData.items.map((c) => (
                          <div
                            key={c.id}
                            className="p-4 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-800 space-y-2 text-xs"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-slate-900 dark:text-white">
                                {c.name} · {c.email}
                              </span>
                              <span className="font-mono text-slate-500">
                                {c.type} · {c.status}
                              </span>
                            </div>
                            <p className="font-medium text-slate-700 dark:text-slate-200">{c.subject}</p>
                            <p className="text-slate-600 dark:text-slate-400 leading-relaxed">{c.message}</p>
                            <div className="flex items-center gap-3 pt-1">
                              <button
                                type="button"
                                onClick={async () => {
                                  const nextStatus = c.status === "open" ? "resolved" : "open";
                                  const res = await adminFetch(`/api/admin/contacts/${encodeURIComponent(c.id)}`, {
                                    method: "PATCH",
                                    body: JSON.stringify({ status: nextStatus }),
                                  });
                                  if (res.ok) {
                                    if (auth.currentUser?.email?.toLowerCase() === ADMIN_GOOGLE_EMAIL) {
                                      updateDoc(doc(db, "feedback", c.id), { status: nextStatus }).catch(() => {});
                                    }
                                    loadSecurityData();
                                  }
                                }}
                                className="text-[#2563EB] dark:text-[#38BDF8] font-semibold hover:underline cursor-pointer"
                              >
                                Mark {c.status === "open" ? "Resolved" : "Open"}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteContact(c)}
                                className="text-red-500 font-semibold hover:underline cursor-pointer"
                              >
                                Delete
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                      {contactsData.totalPages > 1 && (
                        <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                          <span className="tabular-nums">
                            Page {contactsData.page} of {contactsData.totalPages}
                          </span>
                          <div className="flex gap-2">
                            <button
                              type="button"
                              disabled={contactsPage <= 1}
                              onClick={() => setContactsPage((p) => Math.max(1, p - 1))}
                              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
                            >
                              <ChevronLeft className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              disabled={contactsPage >= contactsData.totalPages}
                              onClick={() => setContactsPage((p) => Math.min(contactsData.totalPages, p + 1))}
                              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
                            >
                              <ChevronRight className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>

              {/* Audit Logs */}
              <div className="bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Activity className="w-4 h-4 text-[#2563EB] dark:text-[#38BDF8]" />
                    <h2 className="font-display font-bold text-base">
                      Admin Audit Logs ({auditLogsData.total})
                    </h2>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1426] text-slate-500">
                      <tr>
                        <th className="py-3 px-4 font-semibold">Action</th>
                        <th className="py-3 px-4 font-semibold">Admin</th>
                        <th className="py-3 px-4 font-semibold">Details</th>
                        <th className="py-3 px-4 font-semibold">IP</th>
                        <th className="py-3 px-4 font-semibold">Timestamp</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {auditLogsData.items.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="py-8 text-center text-slate-500">
                            No audit log entries recorded yet.
                          </td>
                        </tr>
                      ) : (
                        auditLogsData.items.map((log) => (
                          <tr key={log.id}>
                            <td className="py-3 px-4 font-mono font-semibold text-[#2563EB] dark:text-[#38BDF8]">
                              {log.action}
                            </td>
                            <td className="py-3 px-4">{log.adminEmail}</td>
                            <td className="py-3 px-4 text-slate-600 dark:text-slate-300">{log.details}</td>
                            <td className="py-3 px-4 font-mono text-slate-500">{log.maskedIp}</td>
                            <td className="py-3 px-4 font-mono tabular-nums text-slate-500">
                              {new Date(log.timestamp).toLocaleString()}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
                {auditLogsData.totalPages > 1 && (
                  <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                    <span className="tabular-nums">
                      Page {auditLogsData.page} of {auditLogsData.totalPages} ({auditLogsData.total} entries)
                    </span>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={auditLogsPage <= 1}
                        onClick={() => setAuditLogsPage((p) => Math.max(1, p - 1))}
                        className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        disabled={auditLogsPage >= auditLogsData.totalPages}
                        onClick={() => setAuditLogsPage((p) => Math.min(auditLogsData.totalPages, p + 1))}
                        className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Confirmation Modal for User Suspend/Activate */}
      {confirmUserAction && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 flex items-center justify-center p-4 overflow-y-auto">
          <div className="max-w-sm w-full bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 shadow-xl my-auto">
            <div className="flex items-center gap-2.5 text-amber-500">
              <AlertTriangle className="w-5 h-5" />
              <h3 className="font-display font-bold text-base text-slate-900 dark:text-white">
                Confirm Account Action
              </h3>
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Are you sure you want to change{" "}
              <span className="font-semibold">{confirmUserAction.user.email}</span> to{" "}
              <span className="font-semibold">{confirmUserAction.nextStatus}</span>?
            </p>
            <div className="flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmUserAction(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmUserStatus}
                className="px-4 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold cursor-pointer"
              >
                Confirm
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal for Permanent User Deletion */}
      {confirmDeleteUser && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 flex items-center justify-center p-4 overflow-y-auto">
          <div className="max-w-sm w-full bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 shadow-xl my-auto">
            <div className="flex items-center gap-2.5 text-red-500">
              <AlertTriangle className="w-5 h-5" />
              <h3 className="font-display font-bold text-base text-slate-900 dark:text-white">
                Delete User Account?
              </h3>
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Are you sure you want to permanently remove{" "}
              <span className="font-semibold">{confirmDeleteUser.displayName}</span> ({confirmDeleteUser.email}) from the platform registry?
            </p>
            <div className="flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmDeleteUser(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteUser}
                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
              >
                Delete User
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal for Contact Deletion */}
      {confirmDeleteContact && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 flex items-center justify-center p-4 overflow-y-auto">
          <div className="max-w-sm w-full bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 shadow-xl my-auto">
            <h3 className="font-display font-bold text-base">Delete Contact Message?</h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              This will permanently remove the message from {confirmDeleteContact.name}.
            </p>
            <div className="flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmDeleteContact(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const id = confirmDeleteContact.id;
                  setConfirmDeleteContact(null);
                  const res = await adminFetch(`/api/admin/contacts/${encodeURIComponent(id)}`, {
                    method: "DELETE",
                  });
                  if (res.ok) {
                    if (auth.currentUser?.email?.toLowerCase() === ADMIN_GOOGLE_EMAIL) {
                      deleteDoc(doc(db, "feedback", id)).catch(() => {});
                    }
                    showNotice("success", "Contact message deleted.");
                    loadSecurityData();
                  }
                }}
                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Download Error Detail Modal */}
      {selectedErrorRecord && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/75 flex items-center justify-center p-4 overflow-y-auto"
          onClick={() => setSelectedErrorRecord(null)}
        >
          <div
            className="max-w-md w-full max-h-[88dvh] overflow-y-auto bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-3 shadow-xl my-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-base">Failed Request Details</h3>
              <button
                type="button"
                onClick={() => setSelectedErrorRecord(null)}
                className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-xs space-y-2 text-slate-600 dark:text-slate-300">
              <p>
                <span className="font-semibold">Platform:</span> {selectedErrorRecord.platformName}
              </p>
              <p>
                <span className="font-semibold">Domain:</span> {selectedErrorRecord.urlDomain}
              </p>
              <p>
                <span className="font-semibold">Timestamp:</span>{" "}
                {new Date(selectedErrorRecord.timestamp).toLocaleString()}
              </p>
              <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-red-700 dark:text-red-300 font-mono">
                {selectedErrorRecord.errorMessage}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
