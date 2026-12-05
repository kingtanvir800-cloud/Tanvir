import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ExternalLink, Sparkles, X } from "lucide-react";
import type { AdPlacementId, AdPlacementSettings, AdSizePreset, Advertisement } from "../types";

interface AdSlotProps {
  placement: AdPlacementId;
  ads: Advertisement[];
  adPlacements: AdPlacementSettings;
  className?: string;
}

function isSafeLink(url?: string): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  if (trimmed.startsWith("/")) return !trimmed.startsWith("//");
  try {
    const u = new URL(trimmed);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

function isSafeImageSrc(url?: string): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  if (isSafeLink(trimmed)) return true;
  if (trimmed.length <= 360_000) {
    return /^data:image\/(png|jpeg|jpg|webp|x-icon|vnd\.microsoft\.icon);base64,[A-Za-z0-9+/=]+$/.test(
      trimmed
    );
  }
  return false;
}

function getSafeHttpsScriptUrl(url?: string): string | null {
  if (!url) return null;
  try {
    const u = new URL(url.trim());
    return u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

export function getAdSizeDimensions(ad: Advertisement): {
  preset: AdSizePreset;
  maxWidthPx?: number;
  heightPx?: number;
} {
  const preset: AdSizePreset = ad.adSize || "auto";
  switch (preset) {
    case "compact":
      return { preset, maxWidthPx: 468, heightPx: 60 };
    case "medium":
      return { preset, maxWidthPx: 728, heightPx: 100 };
    case "large":
      return { preset, heightPx: 180 };
    case "mobile_320x50":
      return { preset, maxWidthPx: 320, heightPx: 50 };
    case "banner_728x90":
      return { preset, maxWidthPx: 728, heightPx: 90 };
    case "rectangle_300x250":
      return { preset, maxWidthPx: 300, heightPx: 250 };
    case "skyscraper_160x600":
      return { preset, maxWidthPx: 160, heightPx: 600 };
    case "custom":
      return {
        preset,
        maxWidthPx: ad.customWidth && ad.customWidth > 0 ? Math.min(1200, Math.max(120, ad.customWidth)) : undefined,
        heightPx: ad.customHeight && ad.customHeight > 0 ? Math.min(600, Math.max(40, ad.customHeight)) : undefined,
      };
    case "auto":
    default:
      return { preset: "auto" };
  }
}

function buildSandboxedSrcDoc(htmlCode: string): string {
  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <style>
      html, body { margin: 0; padding: 0; background: transparent; font-family: system-ui, -apple-system, sans-serif; color: #e2e8f0; overflow: hidden; display: flex; align-items: center; justify-content: center; width: 100%; height: 100%; }
      img, video { max-width: 100%; height: auto; border-radius: 8px; }
      a { color: #38BDF8; }
    </style>
  </head>
  <body>${htmlCode || ""}</body>
</html>`;
}

export function AdItemRenderer({
  ad,
  previewOnly = false,
  inSocialBar = false,
  onAdClick,
}: {
  ad: Advertisement;
  previewOnly?: boolean;
  inSocialBar?: boolean;
  onAdClick?: (adId: string) => void;
}) {
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [ad.imageUrl]);

  const safeDest = isSafeLink(ad.destinationUrl) ? ad.destinationUrl!.trim() : undefined;
  const safeImg = isSafeImageSrc(ad.imageUrl) ? ad.imageUrl!.trim() : undefined;
  const dims = getAdSizeDimensions(ad);

  const wrapperStyle: React.CSSProperties | undefined = dims.maxWidthPx
    ? { maxWidth: `${dims.maxWidthPx}px`, width: "100%", marginInline: "auto" }
    : undefined;

  const handleClick = () => {
    if (!previewOnly && onAdClick) {
      onAdClick(ad.id);
    }
  };

  if (ad.type === "image_banner" || ad.type === "responsive_display") {
    const hasCustomHeight = Boolean(dims.heightPx);
    const defaultImgClass =
      ad.type === "responsive_display"
        ? "w-full max-h-40 md:max-h-24 lg:max-h-28 object-cover transition-transform duration-200 group-hover:scale-[1.01]"
        : "w-full max-h-28 md:max-h-20 lg:max-h-24 object-cover transition-transform duration-200 group-hover:scale-[1.01]";

    const sizedImgClass =
      "w-full object-cover transition-transform duration-200 group-hover:scale-[1.01]";

    const content = (
      <div
        style={wrapperStyle}
        className="group relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C30] shadow-sm"
      >
        {safeImg && !imgError ? (
          <img
            src={safeImg}
            alt={ad.name}
            referrerPolicy="no-referrer"
            onError={() => setImgError(true)}
            style={hasCustomHeight ? { height: `${dims.heightPx}px` } : undefined}
            className={hasCustomHeight ? sizedImgClass : defaultImgClass}
          />
        ) : (
          <div
            style={hasCustomHeight ? { minHeight: `${dims.heightPx}px` } : undefined}
            className="px-4 py-3 flex items-center justify-between gap-3 text-left"
          >
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-white truncate">
                {ad.textTitle || ad.name}
              </p>
              {ad.textBody && (
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                  {ad.textBody}
                </p>
              )}
            </div>
            {safeDest && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#2563EB] text-white text-xs font-semibold shrink-0 whitespace-nowrap">
                <span>{ad.textCta || "Open"}</span>
                <ExternalLink className="w-3 h-3" />
              </span>
            )}
          </div>
        )}
        <span
          className={`absolute top-1.5 ${
            inSocialBar ? "left-2" : "right-2"
          } text-[10px] font-medium bg-slate-950/65 text-white px-1.5 py-0.5 rounded`}
        >
          Ad
        </span>
      </div>
    );

    if (safeDest) {
      return (
        <a
          href={safeDest}
          target="_blank"
          rel="noopener noreferrer sponsored"
          onClick={handleClick}
          style={wrapperStyle}
          className="block focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] rounded-xl"
        >
          {content}
        </a>
      );
    }
    return content;
  }

  if (ad.type === "text") {
    const isCompact = dims.preset === "compact" || dims.preset === "mobile_320x50";
    const card = (
      <div
        style={{
          ...(wrapperStyle || {}),
          ...(dims.heightPx ? { minHeight: `${dims.heightPx}px` } : {}),
        }}
        className={`rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C30] ${
          isCompact ? "px-3 py-2" : "px-4 py-3 md:py-2.5"
        } flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${inSocialBar ? "pr-9" : ""}`}
      >
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-medium uppercase tracking-wider text-slate-400 shrink-0">
              Sponsored
            </span>
            <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
              {ad.textTitle || ad.name}
            </p>
          </div>
          {ad.textBody && (
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 line-clamp-2 md:line-clamp-1">
              {ad.textBody}
            </p>
          )}
        </div>
        {safeDest && (
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#2563EB] text-white text-xs font-semibold shrink-0 whitespace-nowrap">
            <span>{ad.textCta || "Learn More"}</span>
            <ExternalLink className="w-3 h-3" />
          </span>
        )}
      </div>
    );

    if (safeDest) {
      return (
        <a
          href={safeDest}
          target="_blank"
          rel="noopener noreferrer sponsored"
          onClick={handleClick}
          style={wrapperStyle}
          className="block hover:opacity-95 transition-opacity"
        >
          {card}
        </a>
      );
    }
    return card;
  }

  if (ad.type === "adsense") {
    return (
      <div
        style={{
          ...(wrapperStyle || {}),
          ...(dims.heightPx ? { minHeight: `${dims.heightPx}px` } : {}),
        }}
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-[#111C30]/80 p-3 md:p-2.5 text-center"
      >
        <span className="block text-[10px] uppercase tracking-wider text-slate-400 mb-1">
          Advertisement
        </span>
        {ad.adsenseClient && ad.adsenseSlot ? (
          <ins
            className="adsbygoogle block"
            style={{ display: "block" }}
            data-ad-client={ad.adsenseClient}
            data-ad-slot={ad.adsenseSlot}
            data-ad-format="auto"
            data-full-width-responsive="true"
          />
        ) : (
          <p className="text-xs text-slate-500 dark:text-slate-400 py-2">
            AdSense Unit ({ad.name})
          </p>
        )}
      </div>
    );
  }

  if (ad.type === "social_bar") {
    const safeScript = getSafeHttpsScriptUrl(ad.scriptUrl);
    const hasNativeContent = Boolean(ad.textTitle || ad.textBody || safeImg || safeDest);
    const isCompactBar = dims.preset === "compact" || dims.preset === "mobile_320x50";
    const isLargeBar = dims.preset === "large" || dims.preset === "rectangle_300x250";

    if (!hasNativeContent && safeScript) {
      let hostLabel = safeScript;
      try {
        hostLabel = new URL(safeScript).hostname;
      } catch {
        // Keep raw safeScript label
      }
      return (
        <div
          style={wrapperStyle}
          className="rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-white/95 dark:bg-[#0F1B31]/95 backdrop-blur-md px-4 py-3 shadow-lg flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="h-8 w-8 rounded-xl bg-[#2563EB]/15 text-[#2563EB] dark:text-[#38BDF8] flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                {ad.name || "External Social Bar"}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                Script active from {hostLabel}
              </p>
            </div>
          </div>
          <span className="text-[10px] font-medium uppercase tracking-wider px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 shrink-0">
            Social Bar
          </span>
        </div>
      );
    }

    const barCard = (
      <div
        style={{
          ...(wrapperStyle || {}),
          ...(dims.heightPx ? { minHeight: `${dims.heightPx}px` } : {}),
        }}
        className={`group relative rounded-2xl border border-slate-200/90 dark:border-slate-700/80 bg-white/95 dark:bg-[#0F1B31]/95 backdrop-blur-xl ${
          isCompactBar ? "px-3 py-2 gap-2.5" : isLargeBar ? "px-4 py-4 gap-3.5" : "px-3.5 py-3 gap-3"
        } shadow-xl shadow-slate-950/20 dark:shadow-slate-950/60 flex items-center pr-10`}
      >
        {safeImg && !imgError ? (
          <img
            src={safeImg}
            alt={ad.name}
            referrerPolicy="no-referrer"
            onError={() => setImgError(true)}
            className={`${
              isCompactBar ? "w-8 h-8" : isLargeBar ? "w-12 h-12" : "w-10 h-10 sm:w-11 sm:h-11"
            } rounded-xl object-cover shrink-0 border border-slate-200 dark:border-slate-700`}
          />
        ) : (
          <div
            className={`${
              isCompactBar ? "w-8 h-8" : isLargeBar ? "w-12 h-12" : "w-10 h-10 sm:w-11 sm:h-11"
            } rounded-xl bg-gradient-to-br from-[#2563EB] to-[#38BDF8] text-white flex items-center justify-center shrink-0 shadow-sm`}
          >
            <Sparkles className={isCompactBar ? "w-4 h-4" : "w-5 h-5"} />
          </div>
        )}

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 mb-0.5">
            <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-[#2563EB]/12 dark:bg-[#38BDF8]/15 text-[#2563EB] dark:text-[#38BDF8] text-[10px] font-bold uppercase tracking-wider shrink-0">
              {ad.socialBarBadge || "Sponsored"}
            </span>
            <p className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-white truncate">
              {ad.textTitle || ad.name}
            </p>
          </div>
          {ad.textBody && (
            <p className="text-[11px] sm:text-xs text-slate-600 dark:text-slate-300 line-clamp-2 leading-snug">
              {ad.textBody}
            </p>
          )}
        </div>

        {safeDest && (
          <span className="inline-flex items-center gap-1 px-2.5 sm:px-3 py-1.5 rounded-xl bg-[#2563EB] group-hover:bg-[#1D4ED8] text-white text-[11px] sm:text-xs font-semibold shrink-0 whitespace-nowrap transition-colors">
            <span>{ad.textCta || "Open"}</span>
            <ExternalLink className="w-3 h-3" />
          </span>
        )}
      </div>
    );

    if (safeDest) {
      return (
        <a
          href={safeDest}
          target="_blank"
          rel="noopener noreferrer sponsored"
          onClick={handleClick}
          style={wrapperStyle}
          className="block focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] rounded-2xl"
        >
          {barCard}
        </a>
      );
    }
    return barCard;
  }

  // html or custom_code: rendered inside an opaque null-origin sandboxed iframe (allow-scripts WITHOUT allow-same-origin)
  return (
    <div
      onClick={handleClick}
      style={wrapperStyle}
      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C30] overflow-hidden relative"
    >
      <span
        className={`absolute top-1.5 ${
          inSocialBar ? "left-2" : "right-2"
        } z-10 text-[10px] text-slate-400 pointer-events-none`}
      >
        Sponsored
      </span>
      <iframe
        title={ad.name}
        sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"
        srcDoc={buildSandboxedSrcDoc(ad.htmlCode || "")}
        style={dims.heightPx ? { height: `${dims.heightPx}px` } : undefined}
        className={dims.heightPx ? "w-full border-0 bg-transparent" : "w-full h-28 md:h-20 lg:h-24 border-0 bg-transparent"}
      />
    </div>
  );
}

export default function AdSlot({ placement, ads, adPlacements, className = "" }: AdSlotProps) {
  const sentImpressionsRef = useRef<Set<string>>(new Set());

  const isPlacementActive = adPlacements?.[placement] !== false;
  const matchingAds = isPlacementActive
    ? ads.filter((ad) => {
        if (ad.placement !== placement) return false;
        if (!ad.enabled) return false;
        if (!ad.desktopVisible && !ad.mobileVisible) return false;
        return true;
      })
    : [];

  const matchingIdsKey = matchingAds.map((a) => a.id).join("|");

  useEffect(() => {
    for (const ad of matchingAds) {
      if (!sentImpressionsRef.current.has(ad.id)) {
        sentImpressionsRef.current.add(ad.id);
        fetch(`/api/promo/${encodeURIComponent(ad.id)}/view`, {
          method: "POST",
        }).catch(() => {});
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [matchingIdsKey]);

  if (!isPlacementActive || matchingAds.length === 0) {
    return null;
  }

  const handleClickTrack = (adId: string) => {
    fetch(`/api/promo/${encodeURIComponent(adId)}/tap`, {
      method: "POST",
    }).catch(() => {});
  };

  return (
    <div
      className={`space-y-3 ${placement === "sidebar" ? "hidden xl:block" : ""} ${className}`}
      data-vilo-slot={placement}
    >
      {matchingAds.map((ad) => {
        const visibilityClass =
          ad.desktopVisible && ad.mobileVisible
            ? "block"
            : ad.desktopVisible
            ? "hidden md:block"
            : "block md:hidden";

        return (
          <div key={ad.id} className={visibilityClass}>
            <AdItemRenderer ad={ad} onAdClick={handleClickTrack} />
          </div>
        );
      })}
    </div>
  );
}

function getDismissKey(ad: Advertisement): string {
  return `${ad.id}:${ad.updatedAt || 0}`;
}

function getSocialBarOverlayBoxClass(ad: Advertisement): {
  positionClass: string;
  widthStyle?: React.CSSProperties;
} {
  const dims = getAdSizeDimensions(ad);
  const customDesktopWidth = dims.maxWidthPx
    ? Math.min(560, Math.max(220, dims.maxWidthPx))
    : undefined;

  const desktopDefaultWidthClass =
    dims.preset === "compact" || dims.preset === "mobile_320x50"
      ? "md:max-w-[290px]"
      : dims.preset === "large"
      ? "md:max-w-[440px]"
      : "md:max-w-[350px]";

  const positionClass =
    ad.socialBarPosition === "bottom_left"
      ? `md:left-4 md:right-auto ${customDesktopWidth ? "" : desktopDefaultWidthClass}`
      : ad.socialBarPosition === "bottom_center"
      ? `md:left-1/2 md:-translate-x-1/2 md:right-auto ${
          customDesktopWidth ? "" : "md:w-[420px] md:max-w-[92vw]"
        }`
      : `md:right-4 md:left-auto ${customDesktopWidth ? "" : desktopDefaultWidthClass}`;

  return {
    positionClass,
    widthStyle: customDesktopWidth ? { maxWidth: `${customDesktopWidth}px` } : undefined,
  };
}

export function SocialBarAdOverlay({
  ads,
  adPlacements,
}: {
  ads: Advertisement[];
  adPlacements: AdPlacementSettings;
}) {
  const sentImpressionsRef = useRef<Set<string>>(new Set());
  const [dismissedKeys, setDismissedKeys] = useState<Set<string>>(() => new Set());
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() =>
    typeof window !== "undefined" ? window.innerWidth < 768 : false
  );

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(max-width: 767px)");
    const update = () => setIsMobileViewport(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  const isPlacementActive = adPlacements?.social_bar !== false;
  const activeSocialBars = isPlacementActive
    ? ads.filter((ad) => {
        const isSocialBarAd = ad.placement === "social_bar" || ad.type === "social_bar";
        if (!isSocialBarAd) return false;
        if (adPlacements?.[ad.placement] === false) return false;
        if (!ad.enabled) return false;
        if (!ad.desktopVisible && !ad.mobileVisible) return false;
        if (dismissedKeys.has(getDismissKey(ad))) return false;
        return true;
      })
    : [];

  const socialBarIdsKey = `${isMobileViewport ? "m" : "d"}:${activeSocialBars.map((a) => a.id).join("|")}`;

  // Record real impressions for active matching ads on current viewport
  useEffect(() => {
    for (const ad of activeSocialBars) {
      if (isMobileViewport && !ad.mobileVisible) continue;
      if (!isMobileViewport && !ad.desktopVisible) continue;
      if (!sentImpressionsRef.current.has(ad.id)) {
        sentImpressionsRef.current.add(ad.id);
        fetch(`/api/promo/${encodeURIComponent(ad.id)}/view`, {
          method: "POST",
        }).catch(() => {});
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [socialBarIdsKey]);

  // Mount validated HTTPS external Social Bar scripts (e.g., Adsterra / Monetag) on public pages
  const scriptTargets = activeSocialBars
    .filter((ad) => (isMobileViewport ? ad.mobileVisible : ad.desktopVisible))
    .map((ad) => ({
      id: ad.id,
      url: getSafeHttpsScriptUrl(ad.scriptUrl),
    }))
    .filter((item): item is { id: string; url: string } => Boolean(item.url));

  const scriptKey = `${isMobileViewport ? "m" : "d"}:${scriptTargets.map((s) => `${s.id}:${s.url}`).join("|")}`;

  useEffect(() => {
    if (scriptTargets.length === 0) return;
    const mountedScripts: HTMLScriptElement[] = [];

    for (const target of scriptTargets) {
      const existing = document.querySelector(`script[data-vilo-social-bar="${target.id}"]`);
      if (existing) continue;

      const scriptEl = document.createElement("script");
      scriptEl.src = target.url;
      scriptEl.async = true;
      scriptEl.setAttribute("data-vilo-social-bar", target.id);
      document.body.appendChild(scriptEl);
      mountedScripts.push(scriptEl);
    }

    return () => {
      for (const el of mountedScripts) {
        el.remove();
      }
    };
  }, [scriptKey]);

  const handleDismiss = (ad: Advertisement) => {
    const key = getDismissKey(ad);
    setDismissedKeys((prev) => {
      const next = new Set(prev);
      next.add(key);
      return next;
    });
  };

  const handleClickTrack = (adId: string) => {
    fetch(`/api/promo/${encodeURIComponent(adId)}/tap`, {
      method: "POST",
    }).catch(() => {});
  };

  // Visual native/banner Social Bar widgets (skip script-only entries that have no visual content)
  const visualBars = activeSocialBars.filter((ad) => {
    if (ad.type !== "social_bar") return true;
    return Boolean(ad.textTitle || ad.textBody || isSafeImageSrc(ad.imageUrl) || isSafeLink(ad.destinationUrl));
  });

  if (!isPlacementActive || visualBars.length === 0 || typeof document === "undefined") {
    return null;
  }

  // Pick viewport-appropriate ad independently so desktop-only ads never hide mobile Social Bars
  const activeAdForViewport = isMobileViewport
    ? visualBars.find((ad) => ad.mobileVisible)
    : visualBars.find((ad) => ad.desktopVisible);

  if (!activeAdForViewport) {
    return null;
  }

  const { positionClass, widthStyle } = getSocialBarOverlayBoxClass(activeAdForViewport);

  return createPortal(
    <div
      data-vilo-slot="social_bar"
      className={`fixed bottom-[max(0.75rem,env(safe-area-inset-bottom))] left-3 right-3 z-[45] pointer-events-none ${positionClass}`}
    >
      <div
        style={widthStyle}
        className="relative w-full mx-auto pointer-events-auto"
      >
        <AdItemRenderer ad={activeAdForViewport} inSocialBar onAdClick={handleClickTrack} />
        <button
          type="button"
          onClick={() => handleDismiss(activeAdForViewport)}
          aria-label="Close advertisement"
          className="absolute top-2 right-2 z-20 h-7 w-7 rounded-full bg-slate-900/75 dark:bg-slate-800/90 hover:bg-slate-900 dark:hover:bg-slate-700 text-white dark:text-slate-200 flex items-center justify-center shadow-sm transition-colors cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>,
    document.body
  );
}
