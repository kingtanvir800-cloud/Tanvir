import React from "react";
import BrandLogoImg, { VILO_BRAND_LOGO_PATH } from "./BrandLogoImg";

interface ViloLoaderProps {
  label?: string;
}

export const ViloLoader: React.FC<ViloLoaderProps> = ({ label = "VILO" }) => {
  const isAdmin = label.toLowerCase().includes("admin");

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={`Loading ${label}`}
      className="min-h-screen bg-slate-50 dark:bg-[#080F1E] text-slate-900 dark:text-slate-100 flex flex-col items-center justify-center p-6 relative overflow-hidden"
    >
      {/* Subtle Brand Ambient Glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_46%,rgba(37,99,235,0.14),transparent_56%)] dark:bg-[radial-gradient(circle_at_50%_46%,rgba(56,189,248,0.16),transparent_56%)]"
      />

      <div className="relative z-10 flex flex-col items-center gap-5 w-full max-w-[260px]">
        {/* Attached Brand Logo */}
        <div className="relative flex flex-col items-center justify-center gap-2 animate-pulse">
          <BrandLogoImg
            src={VILO_BRAND_LOGO_PATH}
            alt={label}
            width={176}
            height={60}
          />
          {isAdmin && (
            <span className="text-[11px] font-semibold uppercase tracking-[0.22em] text-slate-500 dark:text-slate-400">
              Admin
            </span>
          )}
        </div>

        {/* Sleek Smooth Progress Track */}
        <div className="w-44 h-1.5 rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden">
          <div className="h-full w-1/2 rounded-full bg-gradient-to-r from-[#2563EB] via-[#38BDF8] to-[#2563EB] vilo-loader-bar" />
        </div>
      </div>
    </div>
  );
};
