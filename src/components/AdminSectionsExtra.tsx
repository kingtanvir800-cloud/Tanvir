import React, { useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Eye,
  ExternalLink,
  Image as ImageIcon,
  Loader2,
  Megaphone,
  Palette,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import type {
  AdPlacementId,
  AdPlacementSettings,
  AdSizePreset,
  AdType,
  Advertisement,
  BrandingConfig,
  HomepageBuilderConfig,
  HomepageSectionId,
  SectionBackgroundStyle,
  SeoConfig,
  ThemeConfig,
  UploadedAsset,
  WebsiteSettings,
} from "../types";
import { AdItemRenderer } from "./AdSlot";
import BrandLogoImg, { VILO_BRAND_LOGO_PATH } from "./BrandLogoImg";

export type AdminFetchFn = (url: string, init?: RequestInit) => Promise<Response>;

const MAX_CLIENT_UPLOAD_BYTES = 2 * 1024 * 1024;
const ALLOWED_UPLOAD_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/svg+xml",
  "image/x-icon",
  "image/vnd.microsoft.icon",
]);

async function compressRasterImageIfNeeded(
  file: File,
  mime: string
): Promise<{ mimeType: string; dataBase64: string }> {
  const readAsDataUrl = (blob: Blob) =>
    new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(new Error("Could not read selected file."));
      reader.readAsDataURL(blob);
    });

  // Keep SVG/ICO and already-compact raster assets (< 115 KB) untouched
  if (
    mime === "image/svg+xml" ||
    mime === "image/x-icon" ||
    mime === "image/vnd.microsoft.icon" ||
    file.size <= 115 * 1024
  ) {
    return { mimeType: mime, dataBase64: await readAsDataUrl(file) };
  }

  try {
    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error("Image decode failed"));
        el.src = objectUrl;
      });

      const maxDim = 1400;
      const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
      const targetW = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
      const targetH = Math.max(1, Math.round((img.naturalHeight || 1) * scale));

      const canvas = document.createElement("canvas");
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        return { mimeType: mime, dataBase64: await readAsDataUrl(file) };
      }
      ctx.drawImage(img, 0, 0, targetW, targetH);

      const encodeCanvas = (outMime: string, quality: number) =>
        new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, outMime, quality));

      const targetMime = mime === "image/jpeg" ? "image/jpeg" : "image/webp";
      let bestBlob: Blob | null = null;
      for (const q of [0.85, 0.72, 0.58]) {
        const candidate = await encodeCanvas(targetMime, q);
        if (candidate && candidate.size > 0) {
          bestBlob = candidate;
          if (candidate.size <= 135 * 1024) break;
        }
      }

      if (bestBlob && bestBlob.type === targetMime && bestBlob.size < file.size) {
        return {
          mimeType: targetMime,
          dataBase64: await readAsDataUrl(bestBlob),
        };
      }
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  } catch {
    // Fallback to raw upload if client canvas optimization is unsupported
  }

  return { mimeType: mime, dataBase64: await readAsDataUrl(file) };
}

async function uploadImageFile(
  file: File,
  category: UploadedAsset["category"],
  adminFetch: AdminFetchFn
): Promise<UploadedAsset> {
  const mime = file.type || (file.name.endsWith(".svg") ? "image/svg+xml" : file.name.endsWith(".ico") ? "image/x-icon" : "");
  if (!ALLOWED_UPLOAD_TYPES.has(mime)) {
    throw new Error("Unsupported file type. Please choose PNG, JPG, WebP, SVG, or ICO.");
  }
  if (file.size > MAX_CLIENT_UPLOAD_BYTES) {
    throw new Error("File is larger than 2 MB. Please upload an image under 2 MB.");
  }

  const { mimeType: uploadMime, dataBase64 } = await compressRasterImageIfNeeded(file, mime);

  const res = await adminFetch("/api/admin/upload", {
    method: "POST",
    body: JSON.stringify({
      filename: file.name,
      mimeType: uploadMime,
      dataBase64,
      category,
    }),
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok || !payload?.asset) {
    throw new Error(payload?.error || "Image upload failed.");
  }
  return payload.asset as UploadedAsset;
}

// -----------------------------------------------------------------------------
// 1. BRANDING & LOGO MANAGEMENT TAB
// -----------------------------------------------------------------------------

export function BrandingTab({
  branding,
  setBranding,
  siteName,
  assets,
  onReloadAssets,
  onSave,
  saving,
  adminFetch,
  showNotice,
}: {
  branding: BrandingConfig;
  setBranding: React.Dispatch<React.SetStateAction<BrandingConfig | null>>;
  siteName: string;
  assets: UploadedAsset[];
  onReloadAssets: () => Promise<void>;
  onSave: () => Promise<void>;
  saving: boolean;
  adminFetch: AdminFetchFn;
  showNotice: (kind: "success" | "error", text: string) => void;
}) {
  const [uploadingField, setUploadingField] = useState<string | null>(null);

  const handleFilePick = async (
    e: React.ChangeEvent<HTMLInputElement>,
    field: "logoUrl" | "mobileLogoUrl" | "faviconUrl",
    category: UploadedAsset["category"]
  ) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploadingField(field);
    try {
      const asset = await uploadImageFile(file, category, adminFetch);
      setBranding((prev) => (prev ? { ...prev, [field]: asset.url } : prev));
      await onReloadAssets();
      showNotice("success", `Uploaded ${file.name}. Click Publish Branding to apply globally.`);
    } catch (err: any) {
      showNotice("error", err?.message || "Upload failed.");
    } finally {
      setUploadingField(null);
    }
  };

  const handleDeleteAsset = async (asset: UploadedAsset) => {
    try {
      const res = await adminFetch(`/api/admin/assets/${encodeURIComponent(asset.id)}`, {
        method: "DELETE",
      });
      if (res.ok) {
        await onReloadAssets();
        showNotice("success", `Deleted ${asset.filename}.`);
      } else {
        const d = await res.json().catch(() => ({}));
        showNotice("error", d?.error || "Could not delete asset.");
      }
    } catch {
      showNotice("error", "Network error while deleting asset.");
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div>
            <h2 className="font-display font-bold text-lg text-slate-900 dark:text-white">
              Logo & Branding Management
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Upload PNG, JPG, WebP, SVG, or ICO assets (max 2 MB) and control header/footer logo placement.
            </p>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onSave}
            className="px-4 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white text-xs font-semibold flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0"
          >
            {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>Publish Branding</span>
          </button>
        </div>

        {/* Live Header & Footer Branding Preview */}
        <div className="space-y-2">
          <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
            Live Preview
          </p>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#080F1E] p-4 space-y-4">
            <div
              className={`flex items-center ${
                branding.logoPlacement === "center" ? "justify-center" : "justify-between"
              } px-4 py-3 rounded-lg bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-800`}
            >
              <div className="flex items-center gap-2.5">
                <BrandLogoImg
                  src={branding.logoUrl || VILO_BRAND_LOGO_PATH}
                  alt={siteName}
                  width={branding.logoWidth || 112}
                  height={branding.logoHeight || 38}
                />
                {branding.showSiteNameInHeader && branding.logoUrl !== VILO_BRAND_LOGO_PATH && (
                  <span className="font-display font-bold text-base text-slate-900 dark:text-white">
                    {siteName}
                  </span>
                )}
              </div>
              {branding.logoPlacement === "left" && (
                <span className="text-xs text-slate-400">Header Navigation Preview</span>
              )}
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-4 py-3 rounded-lg bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <BrandLogoImg
                  src={branding.mobileLogoUrl || branding.logoUrl || VILO_BRAND_LOGO_PATH}
                  alt={`${siteName} mobile`}
                  width={(branding.mobileLogoUrl || branding.logoUrl) === VILO_BRAND_LOGO_PATH ? 86 : 24}
                  height={(branding.mobileLogoUrl || branding.logoUrl) === VILO_BRAND_LOGO_PATH ? 28 : 24}
                />
                {branding.showSiteNameInFooter && (branding.mobileLogoUrl || branding.logoUrl) !== VILO_BRAND_LOGO_PATH && (
                  <span className="font-display font-semibold text-sm text-slate-900 dark:text-white">
                    {siteName}
                  </span>
                )}
              </div>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {branding.footerBrandNote}
              </span>
            </div>
          </div>
        </div>

        {/* Upload Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[
            {
              key: "logoUrl" as const,
              label: "Primary Desktop Logo",
              category: "logo" as const,
              value: branding.logoUrl,
            },
            {
              key: "mobileLogoUrl" as const,
              label: "Mobile Logo",
              category: "logo" as const,
              value: branding.mobileLogoUrl,
            },
            {
              key: "faviconUrl" as const,
              label: "Browser Favicon",
              category: "favicon" as const,
              value: branding.faviconUrl,
            },
          ].map((slot) => (
            <div
              key={slot.key}
              className="p-4 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-800 space-y-3"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  {slot.label}
                </span>
                <div className="h-9 min-w-[36px] max-w-[96px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111C30] px-1.5 flex items-center justify-center overflow-hidden">
                  <BrandLogoImg
                    src={slot.value || VILO_BRAND_LOGO_PATH}
                    alt={slot.label}
                    width={slot.value === VILO_BRAND_LOGO_PATH ? 78 : 28}
                    height={slot.value === VILO_BRAND_LOGO_PATH ? 26 : 28}
                  />
                </div>
              </div>

              <input
                type="text"
                value={slot.value}
                onChange={(e) =>
                  setBranding((p) => (p ? { ...p, [slot.key]: e.target.value } : p))
                }
                placeholder={slot.key === "faviconUrl" ? "/vilo_logo.png" : VILO_BRAND_LOGO_PATH}
                className="w-full h-9 px-2.5 rounded-lg bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
              />

              <label className="w-full h-9 rounded-lg border border-dashed border-[#2563EB]/50 hover:bg-[#2563EB]/5 text-[#2563EB] dark:text-[#38BDF8] text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer">
                {uploadingField === slot.key ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Upload className="w-3.5 h-3.5" />
                )}
                <span>Upload Image</span>
                <input
                  type="file"
                  accept=".png,.jpg,.jpeg,.webp,.svg,.ico,image/png,image/jpeg,image/webp,image/svg+xml,image/x-icon"
                  onChange={(e) => handleFilePick(e, slot.key, slot.category)}
                  className="hidden"
                />
              </label>
            </div>
          ))}
        </div>

        {/* Dimensions & Placement */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Logo Width (px)
            </label>
            <input
              type="number"
              min={20}
              max={200}
              value={branding.logoWidth}
              onChange={(e) =>
                setBranding((p) =>
                  p ? { ...p, logoWidth: Number(e.target.value) || 32 } : p
                )
              }
              className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Logo Height (px)
            </label>
            <input
              type="number"
              min={20}
              max={120}
              value={branding.logoHeight}
              onChange={(e) =>
                setBranding((p) =>
                  p ? { ...p, logoHeight: Number(e.target.value) || 32 } : p
                )
              }
              className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Header Placement
            </label>
            <select
              value={branding.logoPlacement}
              onChange={(e) =>
                setBranding((p) =>
                  p ? { ...p, logoPlacement: e.target.value as "left" | "center" } : p
                )
              }
              className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
            >
              <option value="left">Left Aligned (Standard)</option>
              <option value="center">Centered Wordmark</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Footer Brand Note
            </label>
            <input
              type="text"
              value={branding.footerBrandNote}
              onChange={(e) =>
                setBranding((p) =>
                  p ? { ...p, footerBrandNote: e.target.value } : p
                )
              }
              className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-6 pt-1">
          <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={branding.showSiteNameInHeader}
              onChange={(e) =>
                setBranding((p) =>
                  p ? { ...p, showSiteNameInHeader: e.target.checked } : p
                )
              }
            />
            <span>Show website name beside header logo</span>
          </label>
          <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={branding.showSiteNameInFooter}
              onChange={(e) =>
                setBranding((p) =>
                  p ? { ...p, showSiteNameInFooter: e.target.checked } : p
                )
              }
            />
            <span>Show website name beside footer logo</span>
          </label>
        </div>
      </div>

      {/* Uploaded Asset Library */}
      {assets.length > 0 && (
        <div className="bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
          <h3 className="font-display font-semibold text-sm text-slate-900 dark:text-white">
            Uploaded Media Library ({assets.length})
          </h3>
          <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-3">
            {assets.map((asset) => (
              <div
                key={asset.id}
                className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-800 space-y-2"
              >
                <img
                  src={asset.url}
                  alt={asset.filename}
                  className="w-full h-16 object-contain rounded-lg bg-white dark:bg-[#111C30] p-1"
                  referrerPolicy="no-referrer"
                />
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[11px] font-mono text-slate-500 truncate">
                    {Math.max(1, Math.round(asset.size / 1024))} KB
                  </span>
                  <button
                    type="button"
                    onClick={() => handleDeleteAsset(asset)}
                    aria-label="Delete uploaded asset"
                    className="p-1 text-slate-400 hover:text-red-500 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// -----------------------------------------------------------------------------
// 2. ADVANCED ADVERTISEMENT MANAGER TAB
// -----------------------------------------------------------------------------

const PLACEMENT_LABELS: Array<{ id: AdPlacementId; label: string; note: string }> = [
  { id: "header", label: "Header Advertisement", note: "Top strip above header" },
  { id: "below_nav", label: "Below Navigation", note: "Full-width container below navbar" },
  { id: "above_downloader", label: "Above Downloader Section", note: "Directly above URL input box" },
  { id: "below_downloader", label: "Below Downloader Section", note: "Directly below extraction box" },
  { id: "hero_bottom", label: "Homepage Hero Bottom", note: "Bottom of hero section" },
  { id: "between_sections", label: "Between Homepage Sections", note: "Mid-page separator slot" },
  { id: "sidebar", label: "Sidebar Advertisement (Desktop Only)", note: "Sticky side panel on xl screens" },
  { id: "above_footer", label: "Above Footer Advertisement", note: "Before footer block" },
  { id: "footer", label: "Footer Advertisement", note: "Inside footer container" },
  { id: "social_bar", label: "Social Bar (Floating Overlay)", note: "Dismissible floating bottom widget / script" },
];

const AD_SIZE_LABELS: Array<{ id: AdSizePreset; label: string }> = [
  { id: "auto", label: "Auto (Responsive)" },
  { id: "compact", label: "Compact Strip (468×60)" },
  { id: "medium", label: "Medium Banner (728×100)" },
  { id: "large", label: "Large Display (180px Tall)" },
  { id: "mobile_320x50", label: "Mobile Banner (320×50)" },
  { id: "banner_728x90", label: "Leaderboard (728×90)" },
  { id: "rectangle_300x250", label: "Medium Rectangle (300×250)" },
  { id: "skyscraper_160x600", label: "Sidebar Skyscraper (160×600)" },
  { id: "custom", label: "Custom Size (px)" },
];

const EMPTY_AD_FORM: Omit<Advertisement, "id" | "impressions" | "clicks" | "createdAt" | "updatedAt"> = {
  name: "",
  type: "image_banner",
  placement: "below_downloader",
  adSize: "auto",
  customWidth: undefined,
  customHeight: undefined,
  imageUrl: "",
  destinationUrl: "",
  htmlCode: "",
  scriptUrl: "",
  socialBarBadge: "Sponsored",
  socialBarPosition: "bottom_right",
  adsenseClient: "",
  adsenseSlot: "",
  textTitle: "",
  textBody: "",
  textCta: "Learn More",
  desktopVisible: true,
  mobileVisible: true,
  startDate: "",
  endDate: "",
  enabled: true,
  priority: 10,
};

export function AdsManagerTab({
  ads,
  placements,
  setPlacements,
  onRefreshAds,
  onRefreshPublicConfig,
  adminFetch,
  showNotice,
}: {
  ads: Advertisement[];
  placements: AdPlacementSettings;
  setPlacements: React.Dispatch<React.SetStateAction<AdPlacementSettings>>;
  onRefreshAds: (cloudState?: any, nextAds?: Advertisement[]) => Promise<void>;
  onRefreshPublicConfig: () => Promise<void>;
  adminFetch: AdminFetchFn;
  showNotice: (kind: "success" | "error", text: string) => void;
}) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_AD_FORM);
  const [savingAd, setSavingAd] = useState(false);
  const [uploadingBanner, setUploadingBanner] = useState(false);
  const [savingPlacements, setSavingPlacements] = useState(false);
  const [previewAd, setPreviewAd] = useState<Advertisement | null>(null);
  const [confirmDeleteAd, setConfirmDeleteAd] = useState<Advertisement | null>(null);

  const todayStr = new Date().toISOString().slice(0, 10);

  const totalImpressions = ads.reduce((sum, a) => sum + (a.impressions || 0), 0);
  const totalClicks = ads.reduce((sum, a) => sum + (a.clicks || 0), 0);
  const overallCtr = totalImpressions > 0 ? ((totalClicks / totalImpressions) * 100).toFixed(2) : "0.00";
  const activeCount = ads.filter((a) => a.enabled && (!a.endDate || a.endDate >= todayStr)).length;
  const expiredCount = ads.filter((a) => Boolean(a.endDate && a.endDate < todayStr)).length;

  const openNewForm = () => {
    setEditingId(null);
    setForm(EMPTY_AD_FORM);
    setFormOpen(true);
  };

  const openEditForm = (ad: Advertisement) => {
    setEditingId(ad.id);
    setForm({
      name: ad.name,
      type: ad.type,
      placement: ad.placement,
      adSize: ad.adSize || "auto",
      customWidth: ad.customWidth,
      customHeight: ad.customHeight,
      imageUrl: ad.imageUrl || "",
      destinationUrl: ad.destinationUrl || "",
      htmlCode: ad.htmlCode || "",
      scriptUrl: ad.scriptUrl || "",
      socialBarBadge: ad.socialBarBadge || "Sponsored",
      socialBarPosition: ad.socialBarPosition || "bottom_right",
      adsenseClient: ad.adsenseClient || "",
      adsenseSlot: ad.adsenseSlot || "",
      textTitle: ad.textTitle || "",
      textBody: ad.textBody || "",
      textCta: ad.textCta || "Learn More",
      desktopVisible: ad.desktopVisible,
      mobileVisible: ad.mobileVisible,
      startDate: ad.startDate || "",
      endDate: ad.endDate || "",
      enabled: ad.enabled,
      priority: ad.priority || 10,
    });
    setFormOpen(true);
  };

  const handleBannerUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploadingBanner(true);
    try {
      const asset = await uploadImageFile(file, "banner", adminFetch);
      setForm((f) => ({ ...f, imageUrl: asset.url }));
      showNotice("success", `Uploaded banner ${file.name}.`);
    } catch (err: any) {
      showNotice("error", err?.message || "Banner upload failed.");
    } finally {
      setUploadingBanner(false);
    }
  };

  const handleSaveAd = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingAd(true);
    try {
      const url = editingId ? `/api/admin/ads/${encodeURIComponent(editingId)}` : "/api/admin/ads";
      const method = editingId ? "PUT" : "POST";
      const res = await adminFetch(url, {
        method,
        body: JSON.stringify(form),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showNotice("error", data?.error || "Failed saving advertisement.");
        return;
      }
      setFormOpen(false);
      setEditingId(null);
      await onRefreshAds(data?.cloudState, Array.isArray(data?.ads) ? data.ads : undefined);
      await onRefreshPublicConfig();
      showNotice("success", editingId ? "Advertisement updated." : "Advertisement created and published.");
    } catch {
      showNotice("error", "Network error while saving advertisement.");
    } finally {
      setSavingAd(false);
    }
  };

  const handleToggleAd = async (ad: Advertisement) => {
    try {
      const res = await adminFetch(`/api/admin/ads/${encodeURIComponent(ad.id)}`, {
        method: "PUT",
        body: JSON.stringify({ enabled: !ad.enabled }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        await onRefreshAds(data?.cloudState, Array.isArray(data?.ads) ? data.ads : undefined);
        await onRefreshPublicConfig();
        showNotice("success", `${ad.name} ${!ad.enabled ? "enabled" : "paused"}.`);
      } else {
        showNotice("error", data?.error || "Failed updating advertisement.");
      }
    } catch {
      showNotice("error", "Network error while updating advertisement.");
    }
  };

  const handleDeleteAd = async () => {
    if (!confirmDeleteAd) return;
    const targetId = confirmDeleteAd.id;
    try {
      const res = await adminFetch(`/api/admin/ads/${encodeURIComponent(targetId)}`, {
        method: "DELETE",
      });
      const data = await res.json().catch(() => ({}));
      setConfirmDeleteAd(null);
      if (res.ok) {
        await onRefreshAds(data?.cloudState, Array.isArray(data?.ads) ? data.ads : undefined);
        await onRefreshPublicConfig();
        showNotice("success", "Advertisement deleted.");
      } else {
        showNotice("error", data?.error || "Failed deleting advertisement.");
      }
    } catch {
      setConfirmDeleteAd(null);
      showNotice("error", "Network error while deleting advertisement.");
    }
  };

  const handleSavePlacements = async () => {
    setSavingPlacements(true);
    try {
      const res = await adminFetch("/api/admin/ad-placements", {
        method: "PUT",
        body: JSON.stringify({ placements }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        await onRefreshAds(data?.cloudState);
        await onRefreshPublicConfig();
        showNotice("success", "Advertisement placement settings saved.");
      } else {
        showNotice("error", data?.error || "Failed saving placements.");
      }
    } catch {
      showNotice("error", "Network error while saving placements.");
    } finally {
      setSavingPlacements(false);
    }
  };

  const draftPreviewAd: Advertisement = {
    id: editingId || "preview",
    ...form,
    impressions: 0,
    clicks: 0,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };

  return (
    <div className="space-y-6">
      {/* Real Ad Analytics KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        {[
          { label: "Total Impressions", value: totalImpressions.toLocaleString() },
          { label: "Total Clicks", value: totalClicks.toLocaleString() },
          { label: "Click-Through Rate", value: `${overallCtr}%` },
          { label: "Active Ads", value: String(activeCount) },
          { label: "Expired Ads", value: String(expiredCount) },
        ].map((kpi) => (
          <div
            key={kpi.label}
            className="bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-800 rounded-xl p-4"
          >
            <p className="text-xs text-slate-500 dark:text-slate-400">{kpi.label}</p>
            <p className="font-display font-bold text-xl text-slate-900 dark:text-white font-mono tabular-nums mt-1">
              {kpi.value}
            </p>
          </div>
        ))}
      </div>

      {/* Placement Controls */}
      <div className="bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display font-bold text-base text-slate-900 dark:text-white">
              Advertisement Placements
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Enable or disable individual ad slots across the public site.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={savingPlacements}
              onClick={handleSavePlacements}
              className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-[#2563EB] text-xs font-semibold text-slate-800 dark:text-white cursor-pointer whitespace-nowrap"
            >
              {savingPlacements ? "Saving..." : "Save Placements"}
            </button>
            <button
              type="button"
              onClick={openNewForm}
              className="px-4 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Advertisement</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {PLACEMENT_LABELS.map((pl) => {
            const active = placements[pl.id] !== false;
            return (
              <label
                key={pl.id}
                className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-800 cursor-pointer"
              >
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                    {pl.label}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {pl.note}
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={active}
                  onChange={(e) =>
                    setPlacements((prev) => ({ ...prev, [pl.id]: e.target.checked }))
                  }
                  className="shrink-0"
                />
              </label>
            );
          })}
        </div>
      </div>

      {/* Add / Edit Ad Form */}
      {formOpen && (
        <form
          onSubmit={handleSaveAd}
          className="bg-white dark:bg-[#111C30] border border-[#2563EB]/40 rounded-xl p-6 space-y-5"
        >
          <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
            <h3 className="font-display font-bold text-base text-slate-900 dark:text-white">
              {editingId ? "Edit Advertisement" : "Create New Advertisement"}
            </h3>
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="text-xs font-medium text-slate-500 hover:text-slate-800 dark:hover:text-white cursor-pointer"
            >
              Cancel
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Advertisement Name
              </label>
              <input
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="e.g., Partner Leaderboard"
                className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Advertisement Type
              </label>
              <select
                value={form.type}
                onChange={(e) => {
                  const nextType = e.target.value as AdType;
                  setForm((f) => ({
                    ...f,
                    type: nextType,
                    placement: nextType === "social_bar" ? "social_bar" : f.placement,
                  }));
                }}
                className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
              >
                <option value="image_banner">Image Banner Ad</option>
                <option value="responsive_display">Responsive Display Ad</option>
                <option value="text">Text Ad</option>
                <option value="social_bar">Social Bar Ad (Floating / Script)</option>
                <option value="html">HTML Ad (Sandboxed)</option>
                <option value="custom_code">Custom Ad Code (Sandboxed)</option>
                <option value="adsense">Google AdSense Unit</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Placement Position
              </label>
              <select
                value={form.placement}
                onChange={(e) =>
                  setForm((f) => ({ ...f, placement: e.target.value as AdPlacementId }))
                }
                className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
              >
                {PLACEMENT_LABELS.map((pl) => (
                  <option key={pl.id} value={pl.id}>
                    {pl.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Advertisement Size
              </label>
              <select
                value={form.adSize || "auto"}
                onChange={(e) =>
                  setForm((f) => ({ ...f, adSize: e.target.value as AdSizePreset }))
                }
                className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
              >
                {AD_SIZE_LABELS.map((sz) => (
                  <option key={sz.id} value={sz.id}>
                    {sz.label}
                  </option>
                ))}
              </select>
            </div>
            {form.adSize === "custom" && (
              <>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Max Width (px, optional)
                  </label>
                  <input
                    type="number"
                    min={120}
                    max={1200}
                    value={form.customWidth ?? ""}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        customWidth: e.target.value ? Number(e.target.value) : undefined,
                      }))
                    }
                    placeholder="e.g., 320 (blank = auto)"
                    className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm font-mono text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Height (px)
                  </label>
                  <input
                    type="number"
                    min={40}
                    max={600}
                    value={form.customHeight ?? ""}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        customHeight: e.target.value ? Number(e.target.value) : undefined,
                      }))
                    }
                    placeholder="e.g., 90 (40–600)"
                    className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm font-mono text-slate-900 dark:text-white"
                  />
                </div>
              </>
            )}
          </div>

          {(form.type === "image_banner" || form.type === "responsive_display") && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Banner Image URL or Upload
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={form.imageUrl}
                    onChange={(e) => setForm((f) => ({ ...f, imageUrl: e.target.value }))}
                    placeholder="/api/assets/... or https://..."
                    className="flex-1 h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
                  />
                  <label className="px-3 h-10 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-[#2563EB] text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 cursor-pointer shrink-0">
                    {uploadingBanner ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Upload className="w-3.5 h-3.5" />
                    )}
                    <span>Upload</span>
                    <input
                      type="file"
                      accept=".png,.jpg,.jpeg,.webp,.svg,image/png,image/jpeg,image/webp,image/svg+xml"
                      onChange={handleBannerUpload}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-2">
                  Destination URL (Click Target)
                </label>
                <input
                  type="url"
                  value={form.destinationUrl}
                  onChange={(e) => setForm((f) => ({ ...f, destinationUrl: e.target.value }))}
                  placeholder="https://example.com/landing"
                  className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
                />
              </div>
            </div>
          )}

          {form.type === "text" && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Headline
                </label>
                <input
                  type="text"
                  value={form.textTitle}
                  onChange={(e) => setForm((f) => ({ ...f, textTitle: e.target.value }))}
                  placeholder="Sponsor headline"
                  className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Destination URL
                </label>
                <input
                  type="url"
                  value={form.destinationUrl}
                  onChange={(e) => setForm((f) => ({ ...f, destinationUrl: e.target.value }))}
                  placeholder="https://..."
                  className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Description
                </label>
                <input
                  type="text"
                  value={form.textBody}
                  onChange={(e) => setForm((f) => ({ ...f, textBody: e.target.value }))}
                  placeholder="Concise sponsor message"
                  className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Button Label
                </label>
                <input
                  type="text"
                  value={form.textCta}
                  onChange={(e) => setForm((f) => ({ ...f, textCta: e.target.value }))}
                  placeholder="Learn More"
                  className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
                />
              </div>
            </div>
          )}

          {form.type === "social_bar" && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Badge Label
                  </label>
                  <input
                    type="text"
                    maxLength={24}
                    value={form.socialBarBadge || ""}
                    onChange={(e) => setForm((f) => ({ ...f, socialBarBadge: e.target.value }))}
                    placeholder="Sponsored"
                    className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Desktop Position
                  </label>
                  <select
                    value={form.socialBarPosition || "bottom_right"}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        socialBarPosition: e.target.value as "bottom_right" | "bottom_left" | "bottom_center",
                      }))
                    }
                    className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
                  >
                    <option value="bottom_right">Bottom Right</option>
                    <option value="bottom_left">Bottom Left</option>
                    <option value="bottom_center">Bottom Center</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Icon / Avatar Image (Optional)
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={form.imageUrl}
                      onChange={(e) => setForm((f) => ({ ...f, imageUrl: e.target.value }))}
                      placeholder="/api/assets/... or https://..."
                      className="flex-1 min-w-0 h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
                    />
                    <label className="px-3 h-10 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-[#2563EB] text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 cursor-pointer shrink-0">
                      {uploadingBanner ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Upload className="w-3.5 h-3.5" />
                      )}
                      <span>Upload</span>
                      <input
                        type="file"
                        accept=".png,.jpg,.jpeg,.webp,.svg,image/png,image/jpeg,image/webp,image/svg+xml"
                        onChange={handleBannerUpload}
                        className="hidden"
                      />
                    </label>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Notification Headline (Native Widget)
                  </label>
                  <input
                    type="text"
                    value={form.textTitle}
                    onChange={(e) => setForm((f) => ({ ...f, textTitle: e.target.value }))}
                    placeholder="e.g., Try Fast Cloud VPN Free"
                    className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Destination URL
                  </label>
                  <input
                    type="url"
                    value={form.destinationUrl}
                    onChange={(e) => setForm((f) => ({ ...f, destinationUrl: e.target.value }))}
                    placeholder="https://..."
                    className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Short Message
                  </label>
                  <input
                    type="text"
                    value={form.textBody}
                    onChange={(e) => setForm((f) => ({ ...f, textBody: e.target.value }))}
                    placeholder="Short message shown inside the floating bar"
                    className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    CTA Button Label
                  </label>
                  <input
                    type="text"
                    value={form.textCta}
                    onChange={(e) => setForm((f) => ({ ...f, textCta: e.target.value }))}
                    placeholder="Open"
                    className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  External Social Bar Script URL or &lt;script src="..."&gt; Snippet (Optional)
                </label>
                <input
                  type="text"
                  value={form.scriptUrl || ""}
                  onChange={(e) => setForm((f) => ({ ...f, scriptUrl: e.target.value }))}
                  placeholder='https://pl12345.effectivegatecpm.com/xx/yy/zz.js or <script src="..."></script>'
                  className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-xs font-mono text-slate-900 dark:text-white"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  Supports Adsterra / Monetag Social Bar HTTPS script URLs (or paste the full &lt;script src="..."&gt; tag). Leave blank to use only the native floating widget above.
                </p>
              </div>
            </div>
          )}

          {(form.type === "html" || form.type === "custom_code") && (
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                HTML Markup (Sanitized & Sandboxed)
              </label>
              <textarea
                rows={4}
                value={form.htmlCode}
                onChange={(e) => setForm((f) => ({ ...f, htmlCode: e.target.value }))}
                placeholder='<a href="https://example.com" target="_blank">Banner Markup</a>'
                className="w-full p-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-xs font-mono text-slate-900 dark:text-white"
              />
              <p className="text-[11px] text-slate-500 mt-1">
                External HTTPS &lt;script src=&quot;...&quot;&gt; tags and safe HTML run inside an isolated opaque sandbox; inline scripts, event handlers, and unsafe URLs are stripped.
              </p>
            </div>
          )}

          {form.type === "adsense" && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  AdSense Publisher ID
                </label>
                <input
                  type="text"
                  value={form.adsenseClient}
                  onChange={(e) => setForm((f) => ({ ...f, adsenseClient: e.target.value }))}
                  placeholder="ca-pub-0000000000000000"
                  className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm font-mono text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Ad Slot ID
                </label>
                <input
                  type="text"
                  value={form.adsenseSlot}
                  onChange={(e) => setForm((f) => ({ ...f, adsenseSlot: e.target.value }))}
                  placeholder="1234567890"
                  className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm font-mono text-slate-900 dark:text-white"
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Start Date (Optional)
              </label>
              <input
                type="date"
                value={form.startDate}
                onChange={(e) => setForm((f) => ({ ...f, startDate: e.target.value }))}
                className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                End Date (Optional)
              </label>
              <input
                type="date"
                value={form.endDate}
                onChange={(e) => setForm((f) => ({ ...f, endDate: e.target.value }))}
                className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Priority (1–100)
              </label>
              <input
                type="number"
                min={1}
                max={100}
                value={form.priority}
                onChange={(e) =>
                  setForm((f) => ({ ...f, priority: Number(e.target.value) || 10 }))
                }
                className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm font-mono text-slate-900 dark:text-white"
              />
            </div>
            <div className="flex flex-col justify-end gap-2">
              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.desktopVisible}
                  onChange={(e) => setForm((f) => ({ ...f, desktopVisible: e.target.checked }))}
                />
                <span>Show on Desktop</span>
              </label>
              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.mobileVisible}
                  onChange={(e) => setForm((f) => ({ ...f, mobileVisible: e.target.checked }))}
                />
                <span>Show on Mobile</span>
              </label>
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
              Preview Before Publishing
            </p>
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-800">
              <AdItemRenderer ad={draftPreviewAd} previewOnly />
            </div>
          </div>

          <div className="flex items-center justify-between pt-2">
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={form.enabled}
                onChange={(e) => setForm((f) => ({ ...f, enabled: e.target.checked }))}
              />
              <span>Publish as Active immediately</span>
            </label>
            <button
              type="submit"
              disabled={savingAd}
              className="px-5 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white text-xs font-semibold cursor-pointer flex items-center gap-2"
            >
              {savingAd && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{editingId ? "Update Advertisement" : "Publish Advertisement"}</span>
            </button>
          </div>
        </form>
      )}

      {/* Advertisement List & Real Performance Table */}
      <div className="bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h3 className="font-display font-bold text-base text-slate-900 dark:text-white">
            Advertisements & Performance ({ads.length})
          </h3>
        </div>
        {ads.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-sm text-slate-500 dark:text-slate-400">
              No advertisements configured yet. Add an advertisement to start monetizing placements.
            </p>
            <button
              type="button"
              onClick={openNewForm}
              className="px-4 py-2 rounded-xl bg-[#2563EB] text-white text-xs font-semibold cursor-pointer"
            >
              Create First Advertisement
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4 font-semibold">Name</th>
                  <th className="py-3 px-4 font-semibold">Type & Placement</th>
                  <th className="py-3 px-4 font-semibold">Devices / Schedule</th>
                  <th className="py-3 px-4 font-semibold text-right">Impressions</th>
                  <th className="py-3 px-4 font-semibold text-right">Clicks</th>
                  <th className="py-3 px-4 font-semibold text-right">CTR</th>
                  <th className="py-3 px-4 font-semibold">Status</th>
                  <th className="py-3 px-4 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {ads.map((ad) => {
                  const expired = Boolean(ad.endDate && ad.endDate < todayStr);
                  const ctr = ad.impressions > 0 ? ((ad.clicks / ad.impressions) * 100).toFixed(2) : "0.00";
                  return (
                    <tr key={ad.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                      <td className="py-3 px-4 font-semibold text-slate-900 dark:text-white">
                        {ad.name}
                      </td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-300">
                        <span className="block capitalize">{ad.type.replace("_", " ")}</span>
                        <span className="text-[11px] text-slate-400">
                          {ad.placement.replace(/_/g, " ")}
                          {ad.adSize && ad.adSize !== "auto"
                            ? ` · ${
                                ad.adSize === "custom"
                                  ? `${ad.customWidth || "auto"}×${ad.customHeight || "auto"}px`
                                  : ad.adSize.replace(/_/g, " ")
                              }`
                            : ""}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-300">
                        <span className="block">
                          {ad.desktopVisible ? "Desktop" : ""}
                          {ad.desktopVisible && ad.mobileVisible ? " · " : ""}
                          {ad.mobileVisible ? "Mobile" : ""}
                        </span>
                        {(ad.startDate || ad.endDate) && (
                          <span className="text-[11px] font-mono text-slate-400">
                            {ad.startDate || "Now"} → {ad.endDate || "Ongoing"}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                        {ad.impressions.toLocaleString()}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                        {ad.clicks.toLocaleString()}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                        {ctr}%
                      </td>
                      <td className="py-3 px-4">
                        <button
                          type="button"
                          onClick={() => handleToggleAd(ad)}
                          className={`font-semibold cursor-pointer ${
                            expired
                              ? "text-amber-600 dark:text-amber-400"
                              : ad.enabled
                              ? "text-emerald-600 dark:text-emerald-400"
                              : "text-slate-500"
                          }`}
                        >
                          {expired ? "Expired" : ad.enabled ? "Active" : "Paused"}
                        </button>
                      </td>
                      <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setPreviewAd(ad)}
                          className="text-slate-500 hover:text-[#2563EB] cursor-pointer"
                          title="Preview"
                        >
                          <Eye className="w-4 h-4 inline" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditForm(ad)}
                          className="text-[#2563EB] dark:text-[#38BDF8] font-semibold hover:underline cursor-pointer"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteAd(ad)}
                          className="text-red-500 hover:text-red-600 cursor-pointer"
                          title="Delete"
                        >
                          <Trash2 className="w-4 h-4 inline" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Preview Modal */}
      {previewAd && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/75 flex items-center justify-center p-4"
          onClick={() => setPreviewAd(null)}
        >
          <div
            className="max-w-lg w-full bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h4 className="font-display font-bold text-base text-slate-900 dark:text-white">
                Preview: {previewAd.name}
              </h4>
              <button
                type="button"
                onClick={() => setPreviewAd(null)}
                className="text-xs text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                Close
              </button>
            </div>
            <AdItemRenderer ad={previewAd} previewOnly />
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {confirmDeleteAd && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 flex items-center justify-center p-4">
          <div className="max-w-sm w-full bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
            <h4 className="font-display font-bold text-base text-slate-900 dark:text-white">
              Delete Advertisement
            </h4>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Permanently delete "{confirmDeleteAd.name}"? Tracked analytics for this ad will be removed.
            </p>
            <div className="flex gap-2 justify-end">
              <button
                type="button"
                onClick={() => setConfirmDeleteAd(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDeleteAd}
                className="px-4 py-2 rounded-xl bg-red-600 text-white text-xs font-semibold cursor-pointer"
              >
                Delete Ad
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// -----------------------------------------------------------------------------
// 3. ADVANCED HOMEPAGE BUILDER TAB
// -----------------------------------------------------------------------------

const SECTION_LABELS: Record<HomepageSectionId, string> = {
  hero: "Hero & Main Downloader",
  platforms: "Supported Platforms Grid",
  howItWorks: "How It Works (Steps)",
  features: "Features Highlights",
  faq: "Frequently Asked Questions",
  aboutContact: "About Us & Contact",
};

export function HomepageBuilderTab({
  homepage,
  setHomepage,
  onSave,
  saving,
  adminFetch,
  showNotice,
}: {
  homepage: HomepageBuilderConfig;
  setHomepage: React.Dispatch<React.SetStateAction<HomepageBuilderConfig | null>>;
  onSave: () => Promise<void>;
  saving: boolean;
  adminFetch: AdminFetchFn;
  showNotice: (kind: "success" | "error", text: string) => void;
}) {
  const [uploadingHeroBg, setUploadingHeroBg] = useState(false);

  const moveSection = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= homepage.sectionOrder.length) return;
    const nextOrder = [...homepage.sectionOrder];
    const [moved] = nextOrder.splice(index, 1);
    nextOrder.splice(target, 0, moved);
    setHomepage((prev) => (prev ? { ...prev, sectionOrder: nextOrder } : prev));
  };

  const handleHeroImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploadingHeroBg(true);
    try {
      const asset = await uploadImageFile(file, "section", adminFetch);
      setHomepage((prev) =>
        prev ? { ...prev, hero: { ...prev.hero, backgroundImageUrl: asset.url } } : prev
      );
      showNotice("success", "Uploaded hero background image.");
    } catch (err: any) {
      showNotice("error", err?.message || "Upload failed.");
    } finally {
      setUploadingHeroBg(false);
    }
  };

  const renderBgSelect = (
    val: SectionBackgroundStyle,
    onChange: (next: SectionBackgroundStyle) => void
  ) => (
    <select
      value={val}
      onChange={(e) => onChange(e.target.value as SectionBackgroundStyle)}
      className="h-9 px-2.5 rounded-lg bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
    >
      <option value="default">Background: Default Canvas</option>
      <option value="grid">Background: Subtle Grid</option>
      <option value="subtle">Background: Tinted Surface</option>
      <option value="accent">Background: Soft Accent Tint</option>
    </select>
  );

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div>
            <h2 className="font-display font-bold text-lg text-slate-900 dark:text-white">
              Homepage Builder
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Reorder sections, customize headlines, toggle visibility, and preview homepage layout changes.
            </p>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onSave}
            className="px-4 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white text-xs font-semibold flex items-center gap-2 cursor-pointer whitespace-nowrap"
          >
            {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>Publish Homepage</span>
          </button>
        </div>

        {/* Section Order & Visibility */}
        <div className="space-y-2">
          <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            Section Order & Visibility
          </h3>
          <div className="space-y-2">
            {homepage.sectionOrder.map((secId, idx) => {
              const secEnabled = homepage[secId].enabled;
              return (
                <div
                  key={secId}
                  className="p-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-xs text-slate-400 tabular-nums">
                      0{idx + 1}
                    </span>
                    <span className="text-xs font-semibold text-slate-900 dark:text-white">
                      {SECTION_LABELS[secId]}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer mr-2">
                      <input
                        type="checkbox"
                        checked={secEnabled}
                        onChange={(e) =>
                          setHomepage((p) =>
                            p
                              ? {
                                  ...p,
                                  [secId]: { ...p[secId], enabled: e.target.checked },
                                }
                              : p
                          )
                        }
                      />
                      <span>Visible</span>
                    </label>
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveSection(idx, -1)}
                      aria-label="Move section up"
                      className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === homepage.sectionOrder.length - 1}
                      onClick={() => moveSection(idx, 1)}
                      aria-label="Move section down"
                      className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Hero & Downloader Settings */}
        <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-800 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display font-semibold text-sm text-slate-900 dark:text-white">
              Hero & Main Downloader
            </h3>
            {renderBgSelect(homepage.hero.backgroundStyle, (val) =>
              setHomepage((p) => (p ? { ...p, hero: { ...p.hero, backgroundStyle: val } } : p))
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Hero Headline
              </label>
              <input
                type="text"
                value={homepage.hero.headline}
                onChange={(e) =>
                  setHomepage((p) =>
                    p ? { ...p, hero: { ...p.hero, headline: e.target.value } } : p
                  )
                }
                className="w-full h-10 px-3 rounded-xl bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Hero Button Text
              </label>
              <input
                type="text"
                value={homepage.hero.buttonText}
                onChange={(e) =>
                  setHomepage((p) =>
                    p ? { ...p, hero: { ...p.hero, buttonText: e.target.value } } : p
                  )
                }
                className="w-full h-10 px-3 rounded-xl bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Hero Subtitle
              </label>
              <input
                type="text"
                value={homepage.hero.subtitle}
                onChange={(e) =>
                  setHomepage((p) =>
                    p ? { ...p, hero: { ...p.hero, subtitle: e.target.value } } : p
                  )
                }
                className="w-full h-10 px-3 rounded-xl bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Hero Background Image (Optional)
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={homepage.hero.backgroundImageUrl}
                  onChange={(e) =>
                    setHomepage((p) =>
                      p ? { ...p, hero: { ...p.hero, backgroundImageUrl: e.target.value } } : p
                    )
                  }
                  placeholder="Optional uploaded background image URL"
                  className="flex-1 h-10 px-3 rounded-xl bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
                />
                <label className="px-3 h-10 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer bg-white dark:bg-[#111C30]">
                  {uploadingHeroBg ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Upload className="w-3.5 h-3.5" />
                  )}
                  <span>Upload</span>
                  <input
                    type="file"
                    accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
                    onChange={handleHeroImageUpload}
                    className="hidden"
                  />
                </label>
              </div>
            </div>
          </div>

          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-3">
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={homepage.downloader.enabled}
                onChange={(e) =>
                  setHomepage((p) =>
                    p ? { ...p, downloader: { ...p.downloader, enabled: e.target.checked } } : p
                  )
                }
              />
              <span>Show Main URL Downloader Widget</span>
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                value={homepage.downloader.placeholder}
                onChange={(e) =>
                  setHomepage((p) =>
                    p ? { ...p, downloader: { ...p.downloader, placeholder: e.target.value } } : p
                  )
                }
                placeholder="URL input placeholder"
                className="h-10 px-3 rounded-xl bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
              />
              <input
                type="text"
                value={homepage.downloader.helperText}
                onChange={(e) =>
                  setHomepage((p) =>
                    p ? { ...p, downloader: { ...p.downloader, helperText: e.target.value } } : p
                  )
                }
                placeholder="Helper text under input"
                className="h-10 px-3 rounded-xl bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
              />
            </div>
          </div>
        </div>

        {/* Section Headings & Footer Toggle */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-900 dark:text-white">
                Supported Platforms Section
              </span>
              {renderBgSelect(homepage.platforms.backgroundStyle, (val) =>
                setHomepage((p) =>
                  p ? { ...p, platforms: { ...p.platforms, backgroundStyle: val } } : p
                )
              )}
            </div>
            <input
              type="text"
              value={homepage.platforms.title}
              onChange={(e) =>
                setHomepage((p) =>
                  p ? { ...p, platforms: { ...p.platforms, title: e.target.value } } : p
                )
              }
              className="w-full h-9 px-3 rounded-lg bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
            />
            <input
              type="text"
              value={homepage.platforms.subtitle}
              onChange={(e) =>
                setHomepage((p) =>
                  p ? { ...p, platforms: { ...p.platforms, subtitle: e.target.value } } : p
                )
              }
              className="w-full h-9 px-3 rounded-lg bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
            />
          </div>

          <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-900 dark:text-white">
                FAQ & Footer Section
              </span>
              <label className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={homepage.footer.enabled}
                  onChange={(e) =>
                    setHomepage((p) =>
                      p ? { ...p, footer: { ...p.footer, enabled: e.target.checked } } : p
                    )
                  }
                />
                <span>Footer Visible</span>
              </label>
            </div>
            <input
              type="text"
              value={homepage.faq.title}
              onChange={(e) =>
                setHomepage((p) =>
                  p ? { ...p, faq: { ...p.faq, title: e.target.value } } : p
                )
              }
              placeholder="FAQ Title"
              className="w-full h-9 px-3 rounded-lg bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
            />
            <input
              type="text"
              value={homepage.aboutContact.title}
              onChange={(e) =>
                setHomepage((p) =>
                  p ? { ...p, aboutContact: { ...p.aboutContact, title: e.target.value } } : p
                )
              }
              placeholder="About Section Heading"
              className="w-full h-9 px-3 rounded-lg bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
            />
          </div>
        </div>

        {/* How It Works Steps */}
        <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display font-semibold text-sm text-slate-900 dark:text-white">
              How It Works Section ({homepage.howItWorks.steps.length} steps)
            </h3>
            {renderBgSelect(homepage.howItWorks.backgroundStyle, (val) =>
              setHomepage((p) =>
                p ? { ...p, howItWorks: { ...p.howItWorks, backgroundStyle: val } } : p
              )
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              value={homepage.howItWorks.title}
              onChange={(e) =>
                setHomepage((p) =>
                  p ? { ...p, howItWorks: { ...p.howItWorks, title: e.target.value } } : p
                )
              }
              className="h-9 px-3 rounded-lg bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
            />
            <input
              type="text"
              value={homepage.howItWorks.subtitle}
              onChange={(e) =>
                setHomepage((p) =>
                  p ? { ...p, howItWorks: { ...p.howItWorks, subtitle: e.target.value } } : p
                )
              }
              className="h-9 px-3 rounded-lg bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {homepage.howItWorks.steps.map((step, i) => (
              <div key={i} className="space-y-1.5">
                <input
                  type="text"
                  value={step.title}
                  onChange={(e) =>
                    setHomepage((p) => {
                      if (!p) return p;
                      const steps = p.howItWorks.steps.map((st, idx) =>
                        idx === i ? { ...st, title: e.target.value } : st
                      );
                      return { ...p, howItWorks: { ...p.howItWorks, steps } };
                    })
                  }
                  className="w-full h-8 px-2.5 rounded-lg bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white"
                />
                <input
                  type="text"
                  value={step.description}
                  onChange={(e) =>
                    setHomepage((p) => {
                      if (!p) return p;
                      const steps = p.howItWorks.steps.map((st, idx) =>
                        idx === i ? { ...st, description: e.target.value } : st
                      );
                      return { ...p, howItWorks: { ...p.howItWorks, steps } };
                    })
                  }
                  className="w-full h-8 px-2.5 rounded-lg bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300"
                />
              </div>
            ))}
          </div>
        </div>

        {/* Features Section */}
        <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display font-semibold text-sm text-slate-900 dark:text-white">
              Features Section
            </h3>
            {renderBgSelect(homepage.features.backgroundStyle, (val) =>
              setHomepage((p) =>
                p ? { ...p, features: { ...p.features, backgroundStyle: val } } : p
              )
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              value={homepage.features.title}
              onChange={(e) =>
                setHomepage((p) =>
                  p ? { ...p, features: { ...p.features, title: e.target.value } } : p
                )
              }
              className="h-9 px-3 rounded-lg bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
            />
            <input
              type="text"
              value={homepage.features.subtitle}
              onChange={(e) =>
                setHomepage((p) =>
                  p ? { ...p, features: { ...p.features, subtitle: e.target.value } } : p
                )
              }
              className="h-9 px-3 rounded-lg bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {homepage.features.items.map((item, i) => (
              <div key={i} className="space-y-1.5">
                <input
                  type="text"
                  value={item.title}
                  onChange={(e) =>
                    setHomepage((p) => {
                      if (!p) return p;
                      const items = p.features.items.map((it, idx) =>
                        idx === i ? { ...it, title: e.target.value } : it
                      );
                      return { ...p, features: { ...p.features, items } };
                    })
                  }
                  className="w-full h-8 px-2.5 rounded-lg bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white"
                />
                <input
                  type="text"
                  value={item.description}
                  onChange={(e) =>
                    setHomepage((p) => {
                      if (!p) return p;
                      const items = p.features.items.map((it, idx) =>
                        idx === i ? { ...it, description: e.target.value } : it
                      );
                      return { ...p, features: { ...p.features, items } };
                    })
                  }
                  className="w-full h-8 px-2.5 rounded-lg bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300"
                />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

// -----------------------------------------------------------------------------
// 4. THEME & DESIGN CUSTOMIZER TAB
// -----------------------------------------------------------------------------

const THEME_PRESETS: Array<{ name: string; config: Partial<ThemeConfig> }> = [
  {
    name: "VILO Electric Navy",
    config: {
      primaryColor: "#2563EB",
      secondaryColor: "#38BDF8",
      backgroundColor: "#080F1E",
      cardColor: "#111C30",
      textColor: "#F1F5F9",
      buttonColor: "#2563EB",
      defaultMode: "dark",
    },
  },
  {
    name: "Deep Indigo Slate",
    config: {
      primaryColor: "#4F46E5",
      secondaryColor: "#60A5FA",
      backgroundColor: "#0B1120",
      cardColor: "#141D33",
      textColor: "#F8FAFC",
      buttonColor: "#4F46E5",
      defaultMode: "dark",
    },
  },
  {
    name: "Oceanic Teal Navy",
    config: {
      primaryColor: "#0284C7",
      secondaryColor: "#2DD4BF",
      backgroundColor: "#07131D",
      cardColor: "#0F2130",
      textColor: "#F1F5F9",
      buttonColor: "#0284C7",
      defaultMode: "dark",
    },
  },
  {
    name: "Crisp Daylight Blue",
    config: {
      primaryColor: "#2563EB",
      secondaryColor: "#0284C7",
      backgroundColor: "#080F1E",
      cardColor: "#111C30",
      textColor: "#F1F5F9",
      buttonColor: "#2563EB",
      defaultMode: "light",
    },
  },
];

function hexLuminance(hex: string): number {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return 0;
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const toLinear = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

function getContrastRatio(hexA: string, hexB: string): number {
  const l1 = hexLuminance(hexA);
  const l2 = hexLuminance(hexB);
  const bright = Math.max(l1, l2);
  const dark = Math.min(l1, l2);
  return (bright + 0.05) / (dark + 0.05);
}

export function ThemeCustomizerTab({
  themeConfig,
  setThemeConfig,
  onSave,
  saving,
}: {
  themeConfig: ThemeConfig;
  setThemeConfig: React.Dispatch<React.SetStateAction<ThemeConfig | null>>;
  onSave: () => Promise<void>;
  saving: boolean;
}) {
  const contrastRatio = getContrastRatio(themeConfig.textColor, themeConfig.backgroundColor);
  const lowContrast = contrastRatio < 4.5;

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div>
            <h2 className="font-display font-bold text-lg text-slate-900 dark:text-white">
              Theme & Design Customizer
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Customize colors, typography, radii, and header/footer appearances with live contrast safety.
            </p>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onSave}
            className="px-4 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white text-xs font-semibold flex items-center gap-2 cursor-pointer whitespace-nowrap"
          >
            {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>Publish Theme</span>
          </button>
        </div>

        {/* Presets */}
        <div className="space-y-2">
          <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
            Color Presets
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {THEME_PRESETS.map((preset) => (
              <button
                key={preset.name}
                type="button"
                onClick={() =>
                  setThemeConfig((p) => (p ? { ...p, ...preset.config } : p))
                }
                className="p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#080F1E] hover:border-[#2563EB] text-left space-y-2 cursor-pointer"
              >
                <div className="flex items-center gap-1.5">
                  <span
                    className="w-4 h-4 rounded-full border border-white/20"
                    style={{ backgroundColor: preset.config.primaryColor }}
                  />
                  <span
                    className="w-4 h-4 rounded-full border border-white/20"
                    style={{ backgroundColor: preset.config.secondaryColor }}
                  />
                  <span
                    className="w-4 h-4 rounded-full border border-white/20"
                    style={{ backgroundColor: preset.config.backgroundColor }}
                  />
                </div>
                <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                  {preset.name}
                </p>
              </button>
            ))}
          </div>
        </div>

        {/* Color Pickers */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[
            { key: "primaryColor" as const, label: "Primary Color" },
            { key: "secondaryColor" as const, label: "Secondary Accent" },
            { key: "backgroundColor" as const, label: "Dark Background" },
            { key: "cardColor" as const, label: "Dark Card Surface" },
            { key: "textColor" as const, label: "Dark Text Color" },
            { key: "buttonColor" as const, label: "Primary Button Color" },
          ].map((field) => (
            <div key={field.key}>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                {field.label}
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={themeConfig[field.key]}
                  onChange={(e) =>
                    setThemeConfig((p) => (p ? { ...p, [field.key]: e.target.value } : p))
                  }
                  className="w-10 h-10 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent cursor-pointer shrink-0"
                />
                <input
                  type="text"
                  value={themeConfig[field.key]}
                  onChange={(e) =>
                    setThemeConfig((p) => (p ? { ...p, [field.key]: e.target.value } : p))
                  }
                  className="flex-1 h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-xs font-mono text-slate-900 dark:text-white"
                />
              </div>
            </div>
          ))}
        </div>

        {lowContrast && (
          <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-700 dark:text-amber-300 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              Text-to-background contrast ratio is {contrastRatio.toFixed(1)}:1 (recommended ≥ 4.5:1 for readability).
            </span>
          </div>
        )}

        {/* Typography & Appearance Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Font Family
            </label>
            <select
              value={themeConfig.fontFamily}
              onChange={(e) =>
                setThemeConfig((p) =>
                  p ? { ...p, fontFamily: e.target.value as ThemeConfig["fontFamily"] } : p
                )
              }
              className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
            >
              <option value="Plus Jakarta Sans">Plus Jakarta Sans</option>
              <option value="DM Sans">DM Sans</option>
              <option value="Manrope">Manrope</option>
              <option value="Outfit">Outfit</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Border Radius
            </label>
            <select
              value={themeConfig.borderRadius}
              onChange={(e) =>
                setThemeConfig((p) =>
                  p ? { ...p, borderRadius: e.target.value as ThemeConfig["borderRadius"] } : p
                )
              }
              className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
            >
              <option value="none">Sharp (0px)</option>
              <option value="sm">Subtle (6px)</option>
              <option value="md">Medium (8px)</option>
              <option value="lg">Rounded (12px)</option>
              <option value="xl">Modern (16px)</option>
              <option value="2xl">Pill-Soft (20px)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Button Style
            </label>
            <select
              value={themeConfig.buttonStyle}
              onChange={(e) =>
                setThemeConfig((p) =>
                  p ? { ...p, buttonStyle: e.target.value as ThemeConfig["buttonStyle"] } : p
                )
              }
              className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
            >
              <option value="solid">Solid Primary Fill</option>
              <option value="outline">Bordered Outline</option>
              <option value="soft">Soft Tinted Surface</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Header Appearance
            </label>
            <select
              value={themeConfig.headerAppearance}
              onChange={(e) =>
                setThemeConfig((p) =>
                  p
                    ? { ...p, headerAppearance: e.target.value as ThemeConfig["headerAppearance"] }
                    : p
                )
              }
              className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
            >
              <option value="glass">Glass Translucent</option>
              <option value="solid">Solid Opaque</option>
              <option value="minimal">Minimal Clean</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Footer Appearance
            </label>
            <select
              value={themeConfig.footerAppearance}
              onChange={(e) =>
                setThemeConfig((p) =>
                  p
                    ? { ...p, footerAppearance: e.target.value as ThemeConfig["footerAppearance"] }
                    : p
                )
              }
              className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
            >
              <option value="standard">Standard Multi-Column</option>
              <option value="compact">Compact</option>
              <option value="minimal">Minimal Single Row</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Default Visitor Mode
            </label>
            <select
              value={themeConfig.defaultMode}
              onChange={(e) =>
                setThemeConfig((p) =>
                  p ? { ...p, defaultMode: e.target.value as "dark" | "light" } : p
                )
              }
              className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
            >
              <option value="dark">Dark Mode (Default)</option>
              <option value="light">Light Mode</option>
            </select>
          </div>
        </div>

        {/* Live Theme Preview */}
        <div
          className="p-6 border border-white/10 transition-colors"
          style={{
            backgroundColor: themeConfig.backgroundColor,
            color: themeConfig.textColor,
            fontFamily: `"${themeConfig.fontFamily}", sans-serif`,
            borderRadius:
              themeConfig.borderRadius === "none"
                ? "0px"
                : themeConfig.borderRadius === "sm"
                ? "6px"
                : themeConfig.borderRadius === "md"
                ? "8px"
                : themeConfig.borderRadius === "lg"
                ? "12px"
                : themeConfig.borderRadius === "2xl"
                ? "20px"
                : "16px",
          }}
        >
          <div
            className="p-5 border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            style={{
              backgroundColor: themeConfig.cardColor,
              borderRadius: "inherit",
            }}
          >
            <div>
              <span
                className="text-xs font-semibold"
                style={{ color: themeConfig.secondaryColor }}
              >
                Live Theme Preview
              </span>
              <h4 className="font-bold text-lg mt-0.5">Download Videos. Save Your Moments.</h4>
              <p className="text-xs opacity-75 mt-1">
                Previewing {themeConfig.fontFamily} with {themeConfig.buttonStyle} buttons.
              </p>
            </div>
            <button
              type="button"
              className="px-4 py-2.5 text-xs font-semibold shrink-0"
              style={{
                borderRadius: "8px",
                backgroundColor:
                  themeConfig.buttonStyle === "solid"
                    ? themeConfig.buttonColor
                    : themeConfig.buttonStyle === "soft"
                    ? `${themeConfig.buttonColor}26`
                    : "transparent",
                color:
                  themeConfig.buttonStyle === "solid" ? "#FFFFFF" : themeConfig.secondaryColor,
                border:
                  themeConfig.buttonStyle === "outline"
                    ? `1px solid ${themeConfig.buttonColor}`
                    : "none",
              }}
            >
              Sample Action Button
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// -----------------------------------------------------------------------------
// 5. SEO & SCHEDULED ANNOUNCEMENTS TAB
// -----------------------------------------------------------------------------

export function SeoAndAnnouncementsTab({
  seo,
  setSeo,
  settings,
  setSettings,
  onSaveSeo,
  onSaveSettings,
  savingSeo,
  savingSettings,
  adminFetch,
  showNotice,
}: {
  seo: SeoConfig;
  setSeo: React.Dispatch<React.SetStateAction<SeoConfig | null>>;
  settings: WebsiteSettings;
  setSettings: React.Dispatch<React.SetStateAction<WebsiteSettings | null>>;
  onSaveSeo: () => Promise<void>;
  onSaveSettings: (e: React.FormEvent) => Promise<void>;
  savingSeo: boolean;
  savingSettings: boolean;
  adminFetch: AdminFetchFn;
  showNotice: (kind: "success" | "error", text: string) => void;
}) {
  const [uploadingOg, setUploadingOg] = useState(false);

  const handleOgUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploadingOg(true);
    try {
      const asset = await uploadImageFile(file, "og", adminFetch);
      setSeo((p) => (p ? { ...p, ogImage: asset.url } : p));
      showNotice("success", "Uploaded Open Graph share image.");
    } catch (err: any) {
      showNotice("error", err?.message || "Upload failed.");
    } finally {
      setUploadingOg(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Announcements & Maintenance Scheduling */}
      <form
        onSubmit={onSaveSettings}
        className="bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div>
            <h2 className="font-display font-bold text-lg text-slate-900 dark:text-white">
              Announcements & Maintenance Notices
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Schedule sitewide banners with start/expiration dates or enable maintenance mode.
            </p>
          </div>
          <button
            type="submit"
            disabled={savingSettings}
            className="px-4 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white text-xs font-semibold flex items-center gap-2 cursor-pointer whitespace-nowrap"
          >
            {savingSettings && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>Publish Announcement</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="flex items-center justify-between p-3.5 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-800 cursor-pointer">
            <div>
              <span className="text-xs font-semibold text-slate-900 dark:text-white block">
                Announcement Banner Active
              </span>
              <span className="text-[11px] text-slate-500">
                Displays top banner on the public site
              </span>
            </div>
            <input
              type="checkbox"
              checked={settings.announcement.enabled}
              onChange={(e) =>
                setSettings((p) =>
                  p
                    ? { ...p, announcement: { ...p.announcement, enabled: e.target.checked } }
                    : p
                )
              }
            />
          </label>

          <label className="flex items-center justify-between p-3.5 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-800 cursor-pointer">
            <div>
              <span className="text-xs font-semibold text-slate-900 dark:text-white block">
                Maintenance Mode
              </span>
              <span className="text-[11px] text-slate-500">
                Pauses public extraction and shows notice
              </span>
            </div>
            <input
              type="checkbox"
              checked={settings.maintenanceMode}
              onChange={(e) =>
                setSettings((p) => (p ? { ...p, maintenanceMode: e.target.checked } : p))
              }
            />
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Banner Title
            </label>
            <input
              type="text"
              value={settings.announcement.title}
              onChange={(e) =>
                setSettings((p) =>
                  p ? { ...p, announcement: { ...p.announcement, title: e.target.value } } : p
                )
              }
              className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Start Date (Optional)
            </label>
            <input
              type="date"
              value={settings.announcement.startDate || ""}
              onChange={(e) =>
                setSettings((p) =>
                  p
                    ? { ...p, announcement: { ...p.announcement, startDate: e.target.value } }
                    : p
                )
              }
              className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Expiration Date (Optional)
            </label>
            <input
              type="date"
              value={settings.announcement.endDate || ""}
              onChange={(e) =>
                setSettings((p) =>
                  p ? { ...p, announcement: { ...p.announcement, endDate: e.target.value } } : p
                )
              }
              className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
          <div className="sm:col-span-3">
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Announcement Message
            </label>
            <input
              type="text"
              value={settings.announcement.message}
              onChange={(e) =>
                setSettings((p) =>
                  p ? { ...p, announcement: { ...p.announcement, message: e.target.value } } : p
                )
              }
              className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Banner Style
            </label>
            <select
              value={settings.announcement.style || "info"}
              onChange={(e) =>
                setSettings((p) =>
                  p
                    ? {
                        ...p,
                        announcement: {
                          ...p.announcement,
                          style: e.target.value as "info" | "warning" | "promo",
                        },
                      }
                    : p
                )
              }
              className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
            >
              <option value="info">Electric Blue (Info)</option>
              <option value="warning">Amber (Maintenance)</option>
              <option value="promo">Indigo (Highlight)</option>
            </select>
          </div>
        </div>
      </form>

      {/* SEO Management */}
      <div className="bg-white dark:bg-[#111C30] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div>
            <h2 className="font-display font-bold text-lg text-slate-900 dark:text-white">
              SEO, Open Graph & Sitemap Settings
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Control search engine meta tags, social preview cards, robots.txt, and sitemap.xml.
            </p>
          </div>
          <button
            type="button"
            disabled={savingSeo}
            onClick={onSaveSeo}
            className="px-4 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white text-xs font-semibold flex items-center gap-2 cursor-pointer whitespace-nowrap"
          >
            {savingSeo && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>Save SEO Settings</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Meta Title
            </label>
            <input
              type="text"
              value={seo.metaTitle}
              onChange={(e) => setSeo((p) => (p ? { ...p, metaTitle: e.target.value } : p))}
              className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Keywords (comma-separated)
            </label>
            <input
              type="text"
              value={seo.keywords}
              onChange={(e) => setSeo((p) => (p ? { ...p, keywords: e.target.value } : p))}
              className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Meta Description
            </label>
            <textarea
              rows={2}
              value={seo.metaDescription}
              onChange={(e) =>
                setSeo((p) => (p ? { ...p, metaDescription: e.target.value } : p))
              }
              className="w-full p-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Open Graph Title
            </label>
            <input
              type="text"
              value={seo.ogTitle}
              onChange={(e) => setSeo((p) => (p ? { ...p, ogTitle: e.target.value } : p))}
              className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Open Graph Image
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={seo.ogImage}
                onChange={(e) => setSeo((p) => (p ? { ...p, ogImage: e.target.value } : p))}
                className="flex-1 h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
              />
              <label className="px-3 h-10 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer">
                {uploadingOg ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Upload className="w-3.5 h-3.5" />
                )}
                <span>Upload</span>
                <input
                  type="file"
                  accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
                  onChange={handleOgUpload}
                  className="hidden"
                />
              </label>
            </div>
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Open Graph Description
            </label>
            <input
              type="text"
              value={seo.ogDescription}
              onChange={(e) => setSeo((p) => (p ? { ...p, ogDescription: e.target.value } : p))}
              className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-slate-200 dark:border-slate-800">
          <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={seo.robotsIndex}
              onChange={(e) => setSeo((p) => (p ? { ...p, robotsIndex: e.target.checked } : p))}
            />
            <span>Allow search indexing (index)</span>
          </label>
          <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={seo.robotsFollow}
              onChange={(e) => setSeo((p) => (p ? { ...p, robotsFollow: e.target.checked } : p))}
            />
            <span>Allow link following (follow)</span>
          </label>
          <div className="flex items-center gap-3">
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={seo.sitemapEnabled}
                onChange={(e) =>
                  setSeo((p) => (p ? { ...p, sitemapEnabled: e.target.checked } : p))
                }
              />
              <span>Generate sitemap.xml</span>
            </label>
            <select
              value={seo.sitemapChangeFreq}
              onChange={(e) =>
                setSeo((p) =>
                  p
                    ? { ...p, sitemapChangeFreq: e.target.value as SeoConfig["sitemapChangeFreq"] }
                    : p
                )
              }
              className="h-8 px-2 rounded-lg bg-slate-50 dark:bg-[#080F1E] border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
            >
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs text-[#2563EB] dark:text-[#38BDF8]">
          <a href="/robots.txt" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 hover:underline">
            <span>View /robots.txt</span>
            <ExternalLink className="w-3 h-3" />
          </a>
          <a href="/sitemap.xml" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 hover:underline">
            <span>View /sitemap.xml</span>
            <ExternalLink className="w-3 h-3" />
          </a>
        </div>
      </div>
    </div>
  );
}
