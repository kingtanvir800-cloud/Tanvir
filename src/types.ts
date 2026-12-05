export type PlatformId =
  | "facebook"
  | "instagram"
  | "tiktok"
  | "youtube"
  | "twitter"
  | "vimeo";

export interface PlatformConfig {
  id: PlatformId;
  displayName: string;
  icon: string;
  enabled: boolean;
  description: string;
  supportedFormats: string[];
  updatedAt: number;
}

export interface WebsiteSettings {
  siteName: string;
  siteTitle: string;
  siteUrl: string;
  logoUrl: string;
  faviconUrl: string;
  siteDescription: string;
  heroHeadline: string;
  heroSubtitle: string;
  contactEmail: string;
  socialLinks: {
    twitter: string;
    github: string;
    instagram: string;
    facebook?: string;
    youtube?: string;
  };
  footerText: string;
  footerDescription: string;
  defaultLanguage: "en" | "bn" | "es" | "fr";
  defaultTheme: "dark" | "light";
  maintenanceMode: boolean;
  announcement: {
    enabled: boolean;
    title: string;
    message: string;
    style?: "info" | "warning" | "promo";
    startDate?: string;
    endDate?: string;
  };
  rateLimitPerMinute: number;
  apkDownloadUrl?: string;
}

export interface BrandingConfig {
  logoUrl: string;
  mobileLogoUrl: string;
  faviconUrl: string;
  logoWidth: number;
  logoHeight: number;
  logoPlacement: "left" | "center";
  showSiteNameInHeader: boolean;
  showSiteNameInFooter: boolean;
  footerBrandNote: string;
}

export type AdType =
  | "image_banner"
  | "html"
  | "custom_code"
  | "adsense"
  | "responsive_display"
  | "text"
  | "social_bar";

export type AdPlacementId =
  | "header"
  | "below_nav"
  | "hero_bottom"
  | "between_sections"
  | "above_downloader"
  | "below_downloader"
  | "sidebar"
  | "above_footer"
  | "footer"
  | "social_bar";

export type AdSizePreset =
  | "auto"
  | "compact"
  | "medium"
  | "large"
  | "mobile_320x50"
  | "banner_728x90"
  | "rectangle_300x250"
  | "skyscraper_160x600"
  | "custom";

export type AdPlacementSettings = Record<AdPlacementId, boolean>;

export interface Advertisement {
  id: string;
  name: string;
  type: AdType;
  placement: AdPlacementId;
  adSize?: AdSizePreset;
  customWidth?: number;
  customHeight?: number;
  imageUrl?: string;
  destinationUrl?: string;
  htmlCode?: string;
  scriptUrl?: string;
  socialBarBadge?: string;
  socialBarPosition?: "bottom_right" | "bottom_left" | "bottom_center";
  adsenseClient?: string;
  adsenseSlot?: string;
  textTitle?: string;
  textBody?: string;
  textCta?: string;
  desktopVisible: boolean;
  mobileVisible: boolean;
  startDate?: string;
  endDate?: string;
  enabled: boolean;
  priority: number;
  impressions: number;
  clicks: number;
  createdAt: number;
  updatedAt: number;
}

export type HomepageSectionId =
  | "hero"
  | "platforms"
  | "howItWorks"
  | "features"
  | "faq"
  | "aboutContact";

export type SectionBackgroundStyle = "default" | "grid" | "subtle" | "accent";

export interface HomepageBuilderConfig {
  sectionOrder: HomepageSectionId[];
  hero: {
    enabled: boolean;
    headline: string;
    subtitle: string;
    buttonText: string;
    backgroundStyle: SectionBackgroundStyle;
    backgroundImageUrl: string;
  };
  downloader: {
    enabled: boolean;
    placeholder: string;
    helperText: string;
  };
  platforms: {
    enabled: boolean;
    title: string;
    subtitle: string;
    backgroundStyle: SectionBackgroundStyle;
  };
  howItWorks: {
    enabled: boolean;
    title: string;
    subtitle: string;
    backgroundStyle: SectionBackgroundStyle;
    steps: Array<{ title: string; description: string }>;
  };
  features: {
    enabled: boolean;
    title: string;
    subtitle: string;
    backgroundStyle: SectionBackgroundStyle;
    items: Array<{ title: string; description: string }>;
  };
  faq: {
    enabled: boolean;
    title: string;
    subtitle: string;
    backgroundStyle: SectionBackgroundStyle;
  };
  aboutContact: {
    enabled: boolean;
    title: string;
    backgroundStyle: SectionBackgroundStyle;
  };
  footer: {
    enabled: boolean;
    backgroundStyle: SectionBackgroundStyle;
  };
}

export interface ThemeConfig {
  primaryColor: string;
  secondaryColor: string;
  backgroundColor: string;
  cardColor: string;
  textColor: string;
  buttonColor: string;
  borderRadius: "none" | "sm" | "md" | "lg" | "xl" | "2xl";
  fontFamily: "Plus Jakarta Sans" | "DM Sans" | "Manrope" | "Outfit";
  buttonStyle: "solid" | "outline" | "soft";
  headerAppearance: "glass" | "solid" | "minimal";
  footerAppearance: "standard" | "compact" | "minimal";
  defaultMode: "dark" | "light";
}

export interface SeoConfig {
  metaTitle: string;
  metaDescription: string;
  keywords: string;
  ogTitle: string;
  ogDescription: string;
  ogImage: string;
  robotsIndex: boolean;
  robotsFollow: boolean;
  sitemapEnabled: boolean;
  sitemapChangeFreq: "daily" | "weekly" | "monthly";
}

export interface UploadedAsset {
  id: string;
  filename: string;
  url: string;
  mimeType: string;
  size: number;
  category: "logo" | "favicon" | "banner" | "section" | "og";
  createdAt: number;
}

export interface FAQItem {
  id: string;
  question: string;
  answer: string;
  order: number;
}

export interface PolicySection {
  heading: string;
  body: string;
}

export interface ContentSettings {
  faqs: FAQItem[];
  aboutUs: {
    title: string;
    summary: string;
    mission: string;
    principles: Array<{ title: string; description: string }>;
  };
  privacyPolicy: {
    updatedAt: string;
    sections: PolicySection[];
  };
  termsOfService: {
    updatedAt: string;
    sections: PolicySection[];
  };
  contactInfo: {
    email: string;
    responseTime: string;
    copyrightNotice: string;
  };
}

export interface PublicSiteConfig {
  settings: WebsiteSettings;
  branding: BrandingConfig;
  ads: Advertisement[];
  adPlacements: AdPlacementSettings;
  homepage: HomepageBuilderConfig;
  theme: ThemeConfig;
  seo: SeoConfig;
  platforms: PlatformConfig[];
  content: ContentSettings;
  updatedAt?: number;
}

export interface QualityOption {
  id: string;
  label: string;
  format: string;
  quality: string;
  size?: string;
  hasAudio: boolean;
  hasVideo: boolean;
  isImage?: boolean;
  previewUrl?: string;
  watermarkNote?: string;
  url: string;
}

export interface ExtractedVideo {
  platform: PlatformId;
  platformName: string;
  mediaType?: "video" | "photo" | "carousel";
  title: string;
  creator?: string;
  duration?: string;
  thumbnail?: string;
  sourceUrl: string;
  qualityOptions: QualityOption[];
}

export interface DownloadRecord {
  id: string;
  platform: PlatformId;
  platformName: string;
  urlDomain: string;
  title: string;
  status: "success" | "failed";
  format?: string;
  quality?: string;
  errorMessage?: string;
  userId?: string;
  maskedIp: string;
  timestamp: number;
}

export interface AppUserRecord {
  uid: string;
  email: string;
  displayName: string;
  role: "user";
  status: "active" | "suspended";
  downloadCount: number;
  createdAt: number;
  lastLoginAt: number;
}

export interface ContactSubmission {
  id: string;
  name: string;
  email: string;
  subject: string;
  message: string;
  type: "general" | "copyright" | "bug" | "feedback";
  status: "open" | "resolved";
  timestamp: number;
}

export interface AdminAuditLog {
  id: string;
  adminEmail: string;
  action: string;
  target: string;
  details: string;
  maskedIp: string;
  timestamp: number;
}

export type ApkDownloadSource =
  | "header"
  | "drawer"
  | "hero"
  | "guide_modal"
  | "direct";

export interface ApkDownloadEvent {
  id: string;
  source: ApkDownloadSource;
  apkUrl: string;
  maskedIp: string;
  timestamp: number;
}

export interface UploadedApkFile {
  filename: string;
  originalName: string;
  url: string;
  size: number;
  sha256: string;
  uploadedAt: number;
}

export interface AdminApkStats {
  apkDownloadUrl: string;
  uploadedApk?: UploadedApkFile | null;
  totalDownloads: number;
  uniqueDownloaders: number;
  todaysDownloads: number;
  monthlyDownloads: number;
  recentDownloads: ApkDownloadEvent[];
}

export interface AdminOverview {
  activeVisitors: number;
  totalVisitors: number;
  uniqueVisitors: number;
  totalPageViews: number;
  dailyVisitors: number;
  todayUniqueVisitors: number;
  todayPageViews: number;
  monthlyVisitors: number;
  last7DaysVisitors: number;
  last7DaysUniqueVisitors: number;
  last7DaysPageViews: number;
  last30DaysVisitors: number;
  last30DaysUniqueVisitors: number;
  last30DaysPageViews: number;
  totalDownloads: number;
  successfulDownloads: number;
  failedDownloads: number;
  totalRegisteredUsers: number;
  todaysDownloads: number;
  monthlyDownloads: number;
  apkDownloads?: number;
  uniqueApkDownloaders?: number;
  adImpressions: number;
  adClicks: number;
  activeAds: number;
  expiredAds: number;
  popularPlatforms: Array<{
    id: PlatformId;
    name: string;
    count: number;
    percentage: number;
  }>;
  recentDownloads: DownloadRecord[];
  recentAuditLogs: AdminAuditLog[];
}

export interface VisitorTimelinePoint {
  date: string;
  label: string;
  visitors: number;
  uniqueVisitors: number;
  pageViews: number;
}

export interface AnalyticsReport {
  visitorStats: {
    activeVisitors: number;
    totalVisitors: number;
    uniqueVisitors: number;
    totalPageViews: number;
    today: { visitors: number; uniqueVisitors: number; pageViews: number };
    last7Days: { visitors: number; uniqueVisitors: number; pageViews: number };
    last30Days: { visitors: number; uniqueVisitors: number; pageViews: number };
  };
  visitorDaily30d: VisitorTimelinePoint[];
  daily: Array<{ label: string; success: number; failed: number; total: number }>;
  weekly: Array<{ label: string; success: number; failed: number; total: number }>;
  monthly: Array<{ label: string; success: number; failed: number; total: number }>;
  platforms: Array<{ id: PlatformId; name: string; success: number; failed: number; total: number }>;
  summary: {
    total: number;
    success: number;
    failed: number;
    successRate: number;
  };
  adPerformance: Array<{
    id: string;
    name: string;
    placement: AdPlacementId;
    impressions: number;
    clicks: number;
    ctr: number;
    enabled: boolean;
    expired: boolean;
  }>;
  totalAdImpressions: number;
  totalAdClicks: number;
}

