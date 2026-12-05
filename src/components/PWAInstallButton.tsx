import React from "react";
import { Download } from "lucide-react";
import { doc, setDoc } from "firebase/firestore";
import { db } from "../firebase";
import { usePWAInstall } from "../hooks/usePWAInstall";
import type { ApkDownloadSource } from "../types";

interface PWAInstallButtonProps {
  compact?: boolean;
  apkUrl?: string;
  source?: ApkDownloadSource;
  onInstalled?: (message?: string) => void;
  onOpenGuide?: (initialTab?: "chrome" | "apk") => void;
}

export function triggerApkFileDownload(url: string, source: ApkDownloadSource = "direct") {
  const clean = url.trim();
  if (!clean) return;
  try {
    void fetch("/api/apk/download", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ source }),
      keepalive: true,
    }).catch(() => {});

    const apkTs = Math.floor(Date.now());
    const evId = `apkev_${apkTs}_${Math.random().toString(36).slice(2, 7)}`;
    void setDoc(doc(db, "apk_events", evId), {
      id: evId,
      source: String(source || "direct").slice(0, 32),
      apkUrl: clean.slice(0, 512),
      timestamp: apkTs,
    }).catch(() => {});
  } catch {
    // Non-blocking analytics call
  }
  const anchor = document.createElement("a");
  anchor.href = clean;
  anchor.download = "VILO.apk";
  if (!clean.startsWith("/")) {
    anchor.target = "_blank";
    anchor.rel = "noopener noreferrer";
  }
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  compact = false,
  apkUrl,
  source = "direct" as ApkDownloadSource,
  onInstalled,
  onOpenGuide,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const cleanApkUrl = (apkUrl || "").trim();

  // Hide only when already running as standalone PWA AND no APK download link is configured
  if (isInstalled && !cleanApkUrl) {
    return null;
  }

  const handleClick = async () => {
    // 1. If an APK link is configured, clicking "Install App" downloads/installs that APK directly
    if (cleanApkUrl) {
      triggerApkFileDownload(cleanApkUrl, source);
      onInstalled?.("Downloading VILO Android APK...");
      return;
    }

    // 2. Otherwise, if browser native PWA install is available, trigger it
    if (isInstallable) {
      const accepted = await install();
      if (accepted) {
        onInstalled?.("VILO installed! Share videos from social apps directly to VILO.");
      }
      return;
    }

    // 3. Fallback: open the Chrome & APK installation guide modal
    onOpenGuide?.(isIOS ? "chrome" : "apk");
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      title={
        cleanApkUrl
          ? "Download and install the VILO Android APK"
          : "Install VILO app to appear in your phone's Share menu"
      }
      className={
        compact
          ? "w-full sm:w-auto min-h-[42px] sm:min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C30] text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-[#2563EB]/50 hover:text-[#2563EB] dark:hover:text-[#38BDF8] flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          : "w-full min-h-[44px] py-2.5 px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#111C30] text-sm font-semibold text-slate-800 dark:text-slate-100 hover:border-[#2563EB]/50 flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
      }
    >
      <Download className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#38BDF8] shrink-0" />
      <span>{isIOS && !cleanApkUrl ? "Install on iOS" : "Install App"}</span>
    </button>
  );
};
