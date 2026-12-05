import React, { useEffect, useState } from "react";
import { Chrome, Download, Globe, PackageCheck, Share2, Smartphone, X } from "lucide-react";

interface AppInstallGuideModalProps {
  open: boolean;
  onClose: () => void;
  apkUrl?: string;
  siteName: string;
  isInstallable: boolean;
  isInstalled: boolean;
  isIOS: boolean;
  onInstallPwa: () => Promise<boolean>;
  onTriggerApk: (url: string) => void;
  initialTab?: "chrome" | "apk";
}

export const AppInstallGuideModal: React.FC<AppInstallGuideModalProps> = ({
  open,
  onClose,
  apkUrl,
  siteName,
  isInstallable,
  isInstalled,
  isIOS,
  onInstallPwa,
  onTriggerApk,
  initialTab = "chrome",
}) => {
  const [tab, setTab] = useState<"chrome" | "apk">(initialTab);
  const [lang, setLang] = useState<"bn" | "en">("bn");

  useEffect(() => {
    if (open) {
      setTab(initialTab);
    }
  }, [open, initialTab]);

  if (!open) return null;

  const cleanApkUrl = (apkUrl || "").trim();

  const chromeStepsBn = isIOS
    ? [
        {
          title: "Safari বা Chrome দিয়ে VILO ওপেন করুন",
          desc: `ফোনের ব্রাউজারে ${siteName} ওয়েবসাইটটি চালু করুন।`,
        },
        {
          title: "Share আইকনে ট্যাপ করুন",
          desc: "ব্রাউজারের নিচে বা উপরে থাকা Share আইকনে ক্লিক করুন।",
        },
        {
          title: "Add to Home Screen সিলেক্ট করুন",
          desc: "তালিকা থেকে 'Add to Home Screen' অপশনে ট্যাপ করে Add দিন।",
        },
        {
          title: "হোম স্ক্রিন থেকে ওপেন করুন",
          desc: "আপনার ফোনের হোম স্ক্রিনে VILO আইকন যুক্ত হয়ে যাবে এবং অ্যাপের মতো চালু হবে।",
        },
      ]
    : [
        {
          title: "Chrome দিয়ে VILO ওপেন করুন",
          desc: `আপনার Android ফোনের Google Chrome ব্রাউজারে ${siteName} ওয়েবসাইট ওপেন করুন।`,
        },
        {
          title: "উপরে ডানের তিন ডট (⋮) মেনুতে ক্লিক করুন",
          desc: "Chrome ব্রাউজারের একদম উপরে ডান কোণায় থাকা ⋮ মেনু আইকনে ট্যাপ করুন।",
        },
        {
          title: "Add to Home screen / Install app বেছে নিন",
          desc: "মেনু থেকে 'Add to Home screen' অথবা 'Install app' অপশনে ট্যাপ করুন।",
        },
        {
          title: "Install কনফার্ম করুন ও Share-to-Download ব্যবহার করুন",
          desc: "Install চাপলেই হোমপেজে VILO অ্যাপ যুক্ত হবে এবং Facebook/YouTube/TikTok থেকে Share করলেই অটো ডাউনলোড হবে।",
        },
      ];

  const chromeStepsEn = isIOS
    ? [
        {
          title: `Open ${siteName} in Safari`,
          desc: `Visit ${siteName} on your iPhone or iPad browser.`,
        },
        {
          title: "Tap the Share icon",
          desc: "Tap the Share icon in your browser toolbar.",
        },
        {
          title: "Choose Add to Home Screen",
          desc: "Scroll down and select 'Add to Home Screen', then tap Add.",
        },
        {
          title: "Launch from your Home Screen",
          desc: `${siteName} will appear on your home screen like a native app.`,
        },
      ]
    : [
        {
          title: `Open ${siteName} in Google Chrome`,
          desc: `Visit the ${siteName} website using Google Chrome on your Android phone.`,
        },
        {
          title: "Tap the top-right menu (⋮)",
          desc: "Open the three-dot menu at the top-right corner of Chrome.",
        },
        {
          title: "Select Add to Home screen / Install app",
          desc: "Tap 'Add to Home screen' or 'Install app' from the Chrome menu.",
        },
        {
          title: "Confirm Install & use Share-to-Download",
          desc: `${siteName} is added to your home screen and appears in your phone's Share menu for social video downloads.`,
        },
      ];

  const apkStepsBn = [
    {
      title: "Install App বাটনে ক্লিক করে APK ডাউনলোড করুন",
      desc: `নিচের 'Install App (APK)' বাটনে ট্যাপ করলে ${siteName} Android APK ফাইলটি ডাউনলোড শুরু হবে।`,
    },
    {
      title: "ডাউনলোড করা APK ফাইলটি ওপেন করুন",
      desc: "ডাউনলোড শেষ হলে ফোনের নোটিফিকেশন বার বা Files / Downloads ফোল্ডার থেকে ফাইলটিতে ট্যাপ করুন।",
    },
    {
      title: "Unknown Apps পারমিশন Allow করুন",
      desc: "নিরাপত্তা পপআপ এলে Settings -> 'Allow from this source' বা 'Install unknown apps' অন করে ব্যাক করুন।",
    },
    {
      title: "Install সম্পন্ন করে ব্যবহার শুরু করুন",
      desc: "Install বাটনে ট্যাপ করুন। ইনস্টল হলে Open করে সরাসরি ভিডিও লিংক পেস্ট বা Share করে ডাউনলোড করুন।",
    },
  ];

  const apkStepsEn = [
    {
      title: "Tap Install App to download the APK",
      desc: `Tap the 'Install App (APK)' button below to download the ${siteName} Android installer.`,
    },
    {
      title: "Open the downloaded .apk file",
      desc: "Once downloaded, tap the file from your notification shade or Downloads folder.",
    },
    {
      title: "Allow Unknown Apps permission if asked",
      desc: "If prompted by Android, open Settings and enable 'Allow from this source' for your browser, then return.",
    },
    {
      title: "Tap Install and Open",
      desc: `Complete installation and open ${siteName} to paste links or share videos directly from social media apps.`,
    },
  ];

  const activeSteps =
    tab === "chrome"
      ? lang === "bn"
        ? chromeStepsBn
        : chromeStepsEn
      : lang === "bn"
      ? apkStepsBn
      : apkStepsEn;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="App Installation Guide"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-xs p-3 sm:p-4 overflow-y-auto"
    >
      <div className="w-full max-w-xl max-h-[92dvh] rounded-2xl bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col my-auto">
        {/* Header */}
        <div className="px-4 sm:px-6 py-4 sm:py-5 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#2563EB]/10 border border-[#2563EB]/20 text-[#2563EB] dark:text-[#38BDF8] flex items-center justify-center shrink-0">
              <Smartphone className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-base sm:text-lg font-bold text-slate-900 dark:text-white truncate">
                {lang === "bn" ? `${siteName} অ্যাপ ইনস্টল গাইড` : `${siteName} App Install Guide`}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-snug">
                {lang === "bn"
                  ? "Chrome থেকে হোমপেজ অ্যাড এবং Android APK ইনস্টল করার সহজ নিয়ম"
                  : "How to add from Chrome to Home Screen & install the Android APK"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setLang((prev) => (prev === "bn" ? "en" : "bn"))}
              className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Globe className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#38BDF8]" />
              <span>{lang === "bn" ? "English" : "বাংলা"}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close guide"
              className="h-9 w-9 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Guide Switch Tabs */}
        <div className="px-4 sm:px-6 pt-3.5 shrink-0">
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setTab("chrome")}
              className={`min-h-[40px] py-2 px-2 sm:px-3 rounded-lg text-[11px] sm:text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                tab === "chrome"
                  ? "bg-white dark:bg-[#111C30] text-[#2563EB] dark:text-[#38BDF8] shadow-xs"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
              }`}
            >
              <Chrome className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{lang === "bn" ? "Chrome হোমপেজ" : "Chrome Home Screen"}</span>
            </button>
            <button
              type="button"
              onClick={() => setTab("apk")}
              className={`min-h-[40px] py-2 px-2 sm:px-3 rounded-lg text-[11px] sm:text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                tab === "apk"
                  ? "bg-white dark:bg-[#111C30] text-[#2563EB] dark:text-[#38BDF8] shadow-xs"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
              }`}
            >
              <PackageCheck className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{lang === "bn" ? "APK ইনস্টল" : "APK App Install"}</span>
            </button>
          </div>
        </div>

        {/* Step-by-Step Content */}
        <div className="p-4 sm:p-6 space-y-4 overflow-y-auto flex-1">
          <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden bg-slate-50/70 dark:bg-[#080F1E]/60">
            {activeSteps.map((step, idx) => (
              <div key={step.title} className="p-3.5 sm:p-4 flex items-start gap-3">
                <span className="font-mono text-xs font-bold tabular-nums text-[#2563EB] dark:text-[#38BDF8] pt-0.5 shrink-0">
                  {String(idx + 1).padStart(2, "0")}.
                </span>
                <div className="space-y-1 min-w-0">
                  <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white leading-snug">
                    {step.title}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    {step.desc}
                  </p>
                </div>
              </div>
            ))}
          </div>

          <div className="rounded-xl bg-[#2563EB]/8 border border-[#2563EB]/20 p-3.5 flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300">
            <Share2 className="w-4 h-4 text-[#2563EB] dark:text-[#38BDF8] shrink-0 mt-0.5" />
            <span>
              {lang === "bn"
                ? "টিপস: Chrome দিয়ে হোমপেজে অ্যাড বা APK ইনস্টল করার পর Facebook, YouTube, TikTok বা Instagram থেকে যেকোনো ভিডিও Share -> VILO করলেই ডাউনলোড শুরু হয়ে যাবে।"
                : "Tip: Once added from Chrome or installed via APK, tapping Share -> VILO in Facebook, YouTube, TikTok, or Instagram starts downloading automatically."}
            </span>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B1426] flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {cleanApkUrl
              ? lang === "bn"
                ? "Android APK ডাউনলোডের জন্য প্রস্তুত"
                : "Android APK ready for download"
              : lang === "bn"
              ? "APK লিংক খুব শীঘ্রই যুক্ত হবে"
              : "Android APK link coming soon"}
          </div>

          <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto">
            {tab === "chrome" && isInstallable && !isInstalled && (
              <button
                type="button"
                onClick={async () => {
                  const ok = await onInstallPwa();
                  if (ok) onClose();
                }}
                className="min-h-[42px] sm:h-9 px-3.5 rounded-xl border border-[#2563EB]/40 text-[#2563EB] dark:text-[#38BDF8] hover:bg-[#2563EB]/10 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Chrome className="w-3.5 h-3.5" />
                <span>{lang === "bn" ? "Chrome Web App ইনস্টল" : "Install Web App"}</span>
              </button>
            )}

            {cleanApkUrl ? (
              <button
                type="button"
                onClick={() => onTriggerApk(cleanApkUrl)}
                className="min-h-[42px] sm:h-9 px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Install App (APK)</span>
              </button>
            ) : (
              isInstallable &&
              !isInstalled && (
                <button
                  type="button"
                  onClick={async () => {
                    const ok = await onInstallPwa();
                    if (ok) onClose();
                  }}
                  className="min-h-[42px] sm:h-9 px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Install App</span>
                </button>
              )
            )}

            <button
              type="button"
              onClick={onClose}
              className="min-h-[42px] sm:h-9 px-4 rounded-xl bg-slate-200/80 dark:bg-slate-800 text-slate-800 dark:text-slate-200 text-xs font-semibold hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
            >
              {lang === "bn" ? "বন্ধ করুন" : "Close"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
