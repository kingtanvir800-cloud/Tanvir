import React from "react";

export const VILO_BRAND_LOGO_PATH = "/assets/aistudio/CATNIVO-Photoroom_08e8bb42.png";

interface BrandLogoImgProps {
  src?: string;
  alt: string;
  width?: number;
  height?: number;
  className?: string;
}

export default function BrandLogoImg({
  src,
  alt,
  width = 112,
  height = 38,
  className = "",
}: BrandLogoImgProps) {
  const resolvedSrc = src || VILO_BRAND_LOGO_PATH;
  const isWordmarkAsset = resolvedSrc === VILO_BRAND_LOGO_PATH;
  const hasBaseDisplay = /(?:^|\s)(hidden|block|flex|inline-block|inline-flex|grid)(?:\s|$)/.test(
    className
  );
  const displayFallback = hasBaseDisplay ? "" : "inline-flex";

  if (isWordmarkAsset) {
    return (
      <span
        style={{ width: `${width}px`, height: `${height}px` }}
        className={`relative overflow-hidden ${displayFallback} items-center justify-center shrink-0 select-none ${className}`}
      >
        <img
          src={VILO_BRAND_LOGO_PATH}
          alt={alt}
          referrerPolicy="no-referrer"
          style={{
            width: "168%",
            height: "auto",
            transform: "translate(1.4%, 1.9%)",
          }}
          className="max-w-none pointer-events-none select-none"
        />
      </span>
    );
  }

  return (
    <img
      src={resolvedSrc}
      alt={alt}
      style={{ width: `${width}px`, height: `${height}px` }}
      className={`rounded-lg object-contain shrink-0 ${className}`}
      referrerPolicy="no-referrer"
    />
  );
}
