import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from "react";
import { onAuthStateChanged, User } from "firebase/auth";
import { doc, getDoc, onSnapshot, setDoc, updateDoc } from "firebase/firestore";
import { auth, db, testConnection } from "./firebase";
import type { PublicSiteConfig } from "./types";
import PublicHome from "./components/PublicHome";
import { OfflineIndicator } from "./components/OfflineIndicator";
import { ViloLoader } from "./components/ViloLoader";

const AdminDashboard = lazy(() => import("./components/AdminDashboard"));

function getStoredTheme(): "dark" | "light" | null {
  try {
    const val = localStorage.getItem("vilo_theme");
    return val === "light" || val === "dark" ? val : null;
  } catch {
    return null;
  }
}

function getInitialTheme(): "dark" | "light" {
  return getStoredTheme() || "light";
}

function getIsAdminPath(): boolean {
  const clean = window.location.pathname.replace(/\/+$/, "") || "/";
  return clean === "/admin";
}

function getOrCreateVisitorId(): string {
  try {
    const existing = localStorage.getItem("vilo_visitor_id");
    if (existing && /^[a-zA-Z0-9_\-.]{8,128}$/.test(existing)) {
      return existing;
    }
    const generated =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? `vid_${crypto.randomUUID().replace(/-/g, "")}`
        : `vid_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
    localStorage.setItem("vilo_visitor_id", generated);
    return generated;
  } catch {
    return `vid_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  }
}

let bootStarted = false;
let lastTrackedPublicEntryMs = 0;

export default function App() {
  const [theme, setTheme] = useState<"dark" | "light">(getInitialTheme);
  const [isAdminRoute, setIsAdminRoute] = useState<boolean>(getIsAdminPath);
  const [siteConfig, setSiteConfig] = useState<PublicSiteConfig | null>(null);
  const [configError, setConfigError] = useState<string | null>(null);

  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [userSuspended, setUserSuspended] = useState<boolean>(false);

  const configFetchInFlightRef = useRef<Promise<void> | null>(null);
  const isAdminRouteRef = useRef<boolean>(isAdminRoute);
  isAdminRouteRef.current = isAdminRoute;

  // Apply light/dark root class
  useEffect(() => {
    const root = document.documentElement;
    if (theme === "dark") {
      root.classList.add("dark");
    } else {
      root.classList.remove("dark");
    }
    const themeColorMeta = document.querySelector('meta[name="theme-color"]');
    if (themeColorMeta) {
      themeColorMeta.setAttribute("content", theme === "dark" ? "#080F1E" : "#F8FAFC");
    }
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = prev === "dark" ? "light" : "dark";
      try {
        localStorage.setItem("vilo_theme", next);
      } catch {
        // Ignore storage errors inside restricted contexts
      }
      return next;
    });
  }, []);

  // SPA navigation between / and /admin
  useEffect(() => {
    const onPopState = () => {
      setIsAdminRoute(getIsAdminPath());
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const navigateTo = useCallback((targetPath: "/" | "/admin") => {
    const normalized = window.location.pathname.replace(/\/+$/, "") || "/";
    if (normalized !== targetPath) {
      window.history.pushState({}, "", targetPath);
    }
    setIsAdminRoute(targetPath === "/admin");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  // Sync dynamic document metadata, SEO tags, language, favicon, and theme tokens from database
  const applyDocumentSettings = useCallback((cfg: PublicSiteConfig, adminRouteActive: boolean) => {
    const { settings, branding, seo, theme: themeCfg } = cfg;
    const root = document.documentElement;

    if (settings.defaultLanguage) {
      root.lang = settings.defaultLanguage;
    }

    const effectiveTitle = seo?.metaTitle || settings.siteTitle || `${settings.siteName} — Social Media Video Downloader`;
    document.title = adminRouteActive ? `${settings.siteName || "VILO"} Admin Console` : effectiveTitle;

    const setMeta = (selector: string, content: string | undefined) => {
      if (!content) return;
      const el = document.querySelector(selector);
      if (el) el.setAttribute("content", content);
    };

    setMeta('meta[name="description"]', seo?.metaDescription || settings.siteDescription);
    setMeta('meta[name="keywords"]', seo?.keywords);
    if (seo) {
      setMeta(
        'meta[name="robots"]',
        `${seo.robotsIndex ? "index" : "noindex"}, ${seo.robotsFollow ? "follow" : "nofollow"}`
      );
      setMeta('meta[property="og:title"]', seo.ogTitle || effectiveTitle);
      setMeta('meta[property="og:description"]', seo.ogDescription || seo.metaDescription || settings.siteDescription);
      setMeta('meta[property="og:image"]', seo.ogImage || branding?.logoUrl || settings.logoUrl);
    }

    const favicon = branding?.faviconUrl || settings.faviconUrl;
    if (favicon) {
      const iconLink = document.querySelector('link[rel="icon"]');
      if (iconLink) iconLink.setAttribute("href", favicon);
    }

    if (themeCfg) {
      root.style.setProperty("--vilo-primary", themeCfg.primaryColor);
      root.style.setProperty("--vilo-secondary", themeCfg.secondaryColor);
      root.style.setProperty("--vilo-button", themeCfg.buttonColor);
      root.style.setProperty("--vilo-bg", themeCfg.backgroundColor);
      root.style.setProperty("--vilo-card", themeCfg.cardColor);
      root.style.setProperty("--vilo-text", themeCfg.textColor);
      root.style.setProperty("--vilo-font-display", `"${themeCfg.fontFamily}"`);
      root.style.setProperty("--vilo-font-body", `"${themeCfg.fontFamily === "Plus Jakarta Sans" ? "DM Sans" : themeCfg.fontFamily}"`);
    }

    // Apply server default theme only when visitor has not set a manual override
    if (!getStoredTheme()) {
      const preferredDefault = themeCfg?.defaultMode || settings.defaultTheme;
      if (preferredDefault === "light" || preferredDefault === "dark") {
        setTheme(preferredDefault);
      }
    }
  }, []);

  const fetchPublicConfig = useCallback(async () => {
    if (configFetchInFlightRef.current) {
      return configFetchInFlightRef.current;
    }

    const run = (async () => {
      try {
        const res = await fetch("/api/public/config", { cache: "no-store" });
        if (!res.ok) {
          throw new Error(`Failed to load configuration (${res.status})`);
        }
        const data: PublicSiteConfig = await res.json();

        // Render immediately without blocking on secondary cloud staleness check
        setSiteConfig(data);
        setConfigError(null);
        applyDocumentSettings(data, isAdminRouteRef.current);

        // Background check: rehydrate server config if Firestore holds a newer published revision
        void (async () => {
          try {
            const cloudSnap = await getDoc(doc(db, "admin_config", "public"));
            if (!cloudSnap.exists()) return;
            const cloudData = cloudSnap.data();
            const rawPayload = typeof cloudData?.payloadJson === "string" ? cloudData.payloadJson : "";
            const cloudUpdatedAt = Number(cloudData?.updatedAt || 0);
            const serverUpdatedAt = Number(data?.updatedAt || 0);
            if (rawPayload && (serverUpdatedAt === 0 || cloudUpdatedAt > serverUpdatedAt)) {
              const parsedCloud = JSON.parse(rawPayload);
              if (parsedCloud && typeof parsedCloud === "object") {
                const restoreRes = await fetch("/api/public/cloud-restore", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ publicConfig: parsedCloud }),
                });
                if (restoreRes.ok) {
                  const restoredPayload = await restoreRes.json();
                  if (restoredPayload?.config) {
                    const updatedCfg = restoredPayload.config as PublicSiteConfig;
                    setSiteConfig(updatedCfg);
                    applyDocumentSettings(updatedCfg, isAdminRouteRef.current);
                  }
                }
              }
            }
          } catch {
            // Non-blocking cloud config check
          }
        })();
      } catch (err) {
        setConfigError(err instanceof Error ? err.message : "Unable to load VILO configuration.");
      } finally {
        configFetchInFlightRef.current = null;
      }
    })();

    configFetchInFlightRef.current = run;
    return run;
  }, [applyDocumentSettings]);

  // One-time initial startup (prevents duplicate boot waterfalls in StrictMode or route toggles)
  useEffect(() => {
    if (bootStarted) {
      if (!siteConfig) {
        void fetchPublicConfig();
      }
      return;
    }
    bootStarted = true;
    void testConnection();
    void fetchPublicConfig();
  }, [fetchPublicConfig, siteConfig]);

  // Apply updated metadata when config or route changes
  useEffect(() => {
    if (siteConfig) {
      applyDocumentSettings(siteConfig, isAdminRoute);
    }
  }, [siteConfig, isAdminRoute, applyDocumentSettings]);

  // Accurate real-time visitor analytics: pageview tracking, unique daily cloud marker, and live presence heartbeats
  useEffect(() => {
    if (isAdminRoute) return;

    const visitorId = getOrCreateVisitorId();
    const now = Date.now();

    if (now - lastTrackedPublicEntryMs > 2500) {
      lastTrackedPublicEntryMs = now;
      fetch("/api/visit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ visitorId, type: "pageview" }),
      }).catch(() => {});

      const day = new Date(now).toISOString().slice(0, 10);
      let shouldWriteFirestoreVisit = true;
      try {
        if (localStorage.getItem("vilo_visit_fs_day") === day) {
          shouldWriteFirestoreVisit = false;
        } else {
          localStorage.setItem("vilo_visit_fs_day", day);
        }
      } catch {
        // Fallback when localStorage unavailable
      }

      if (shouldWriteFirestoreVisit) {
        const safeVid = visitorId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48) || Math.random().toString(36).slice(2, 10);
        const visitId = `vis_${day.replace(/-/g, "")}_${safeVid}`;
        setDoc(doc(db, "site_visits", visitId), {
          id: visitId,
          day,
          visitorId,
          eventType: "visit",
          timestamp: Math.floor(now),
        }).catch(() => {});
      }
    }

    const sendHeartbeat = () => {
      if (document.visibilityState === "hidden") return;
      fetch("/api/visit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ visitorId, type: "heartbeat" }),
      }).catch(() => {});
    };

    const intervalId = window.setInterval(sendHeartbeat, 45000);

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        sendHeartbeat();
      }
    };

    const onPageHide = () => {
      if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
        try {
          const blob = new Blob([JSON.stringify({ visitorId, type: "leave" })], {
            type: "text/plain",
          });
          navigator.sendBeacon("/api/visit", blob);
        } catch {
          // Ignore beacon errors on unload
        }
      }
    };

    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pagehide", onPageHide);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pagehide", onPageHide);
    };
  }, [isAdminRoute]);

  // Firebase user authentication & backend user synchronization
  useEffect(() => {
    const syncUserWithRetry = async (payload: {
      uid: string;
      email: string;
      displayName: string;
      createdAt?: number;
      lastLoginAt?: number;
    }) => {
      const attempt = async () => {
        const syncRes = await fetch("/api/users/sync", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        if (!syncRes.ok) {
          throw new Error(`Sync failed (${syncRes.status})`);
        }
        return syncRes.json();
      };

      try {
        const result = await attempt();
        if (result?.user?.status === "suspended") {
          setUserSuspended(true);
        }
      } catch {
        setTimeout(() => {
          attempt()
            .then((result) => {
              if (result?.user?.status === "suspended") {
                setUserSuspended(true);
              }
            })
            .catch(() => {});
        }, 900);
      }
    };

    const unsubscribeAuth = onAuthStateChanged(auth, async (user) => {
      setCurrentUser(user);

      if (!user) {
        setUserSuspended(false);
        return;
      }

      let pendingSignupName = "";
      try {
        pendingSignupName = (sessionStorage.getItem(`vilo_signup_name_${user.uid}`) || "").trim().slice(0, 120);
      } catch {
        // Ignore storage errors
      }

      let resolvedName = pendingSignupName || (user.displayName || "").trim().slice(0, 120);
      if (!resolvedName) {
        await new Promise((r) => setTimeout(r, 450));
        try {
          pendingSignupName = (sessionStorage.getItem(`vilo_signup_name_${user.uid}`) || "").trim().slice(0, 120);
        } catch {
          // Ignore storage errors
        }
        resolvedName = pendingSignupName || (auth.currentUser?.displayName || "").trim().slice(0, 120);
      }

      const email = (user.email || `${user.uid}@user.vilo`).trim().toLowerCase().slice(0, 128);
      const now = Math.floor(Date.now());
      let finalDisplayName = resolvedName || (email.includes("@") ? email.split("@")[0] : "VILO User");
      let createdAtTs = now;

      // Sync to Firestore users/{uid} respecting firestore.rules schema
      try {
        const userRef = doc(db, "users", user.uid);
        const snap = await getDoc(userRef);
        if (!snap.exists()) {
          await setDoc(userRef, {
            uid: user.uid,
            email,
            displayName: finalDisplayName,
            createdAt: now,
            lastLogin: now,
            blocked: false,
          });
        } else {
          const data = snap.data();
          if (typeof data?.createdAt === "number" && data.createdAt > 0) {
            createdAtTs = data.createdAt;
          }
          if (!resolvedName && typeof data?.displayName === "string" && data.displayName.trim()) {
            finalDisplayName = data.displayName.trim().slice(0, 120);
          }
          if (data?.blocked === true) {
            setUserSuspended(true);
          } else {
            await updateDoc(userRef, {
              displayName: finalDisplayName,
              email,
              lastLogin: now,
            });
          }
        }
      } catch (err) {
        console.warn("Firestore user profile sync skipped:", err);
      }

      // Sync reliably to backend user registry and check server-side suspension status
      await syncUserWithRetry({
        uid: user.uid,
        email,
        displayName: finalDisplayName,
        createdAt: createdAtTs,
        lastLoginAt: now,
      });
    });

    return () => unsubscribeAuth();
  }, []);

  // Watch real-time Firestore suspension flag if user is signed in
  useEffect(() => {
    if (!currentUser) return;
    const userDocRef = doc(db, "users", currentUser.uid);
    const unsub = onSnapshot(
      userDocRef,
      (snap) => {
        if (snap.exists() && snap.data()?.blocked === true) {
          setUserSuspended(true);
        }
      },
      () => {}
    );
    return () => unsub();
  }, [currentUser]);

  if (isAdminRoute) {
    return (
      <Suspense fallback={<ViloLoader label="VILO Admin" />}>
        <AdminDashboard
          theme={theme}
          onToggleTheme={toggleTheme}
          onNavigateHome={() => navigateTo("/")}
          onRefreshPublicConfig={fetchPublicConfig}
        />
      </Suspense>
    );
  }

  if (!siteConfig) {
    if (configError) {
      return (
        <div className="min-h-screen bg-slate-50 dark:bg-[#080F1E] text-slate-900 dark:text-slate-100 flex items-center justify-center p-6">
          <div className="max-w-md w-full rounded-2xl bg-white dark:bg-[#111C30] border border-slate-200 dark:border-white/10 p-6 text-center space-y-4">
            <p className="text-sm text-rose-500 font-medium">{configError}</p>
            <button
              type="button"
              onClick={fetchPublicConfig}
              className="px-4 py-2 rounded-xl bg-[#2563EB] hover:bg-blue-500 text-white text-sm font-medium transition-colors cursor-pointer"
            >
              Retry
            </button>
          </div>
        </div>
      );
    }
    return <ViloLoader label="VILO" />;
  }

  return (
    <div className="vilo-fade-in">
      <PublicHome
        siteConfig={siteConfig}
        theme={theme}
        onToggleTheme={toggleTheme}
        currentUser={currentUser}
        userSuspended={userSuspended}
      />
      <OfflineIndicator />
    </div>
  );
}
