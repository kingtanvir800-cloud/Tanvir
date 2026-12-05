import fs from "fs";
import path from "path";
import type {
  AdPlacementSettings,
  AdminAuditLog,
  Advertisement,
  ApkDownloadEvent,
  ApkDownloadSource,
  AppUserRecord,
  BrandingConfig,
  ContactSubmission,
  ContentSettings,
  DownloadRecord,
  HomepageBuilderConfig,
  PlatformConfig,
  PlatformId,
  SeoConfig,
  ThemeConfig,
  UploadedApkFile,
  UploadedAsset,
  WebsiteSettings,
} from "../src/types";

export interface AdminAuthRecord {
  email: string;
  passwordHash: string;
  createdAt: number;
  updatedAt: number;
}

export interface DatabaseSchema {
  adminAuth: AdminAuthRecord | null;
  settings: WebsiteSettings;
  branding: BrandingConfig;
  ads: Advertisement[];
  adPlacements: AdPlacementSettings;
  homepage: HomepageBuilderConfig;
  theme: ThemeConfig;
  seo: SeoConfig;
  assets: UploadedAsset[];
  platforms: PlatformConfig[];
  content: ContentSettings;
  downloads: DownloadRecord[];
  users: AppUserRecord[];
  contacts: ContactSubmission[];
  auditLogs: AdminAuditLog[];
  visitors: {
    totalVisits: number;
    dailyVisits: Record<string, number>;
    seenVisitorKeys: Record<string, string[]>;
    uniqueVisitorsCount?: number;
    uniqueVisitorKeys?: string[];
    totalPageViews?: number;
    dailyPageViews?: Record<string, number>;
    activeSessions?: Record<string, number>;
  };
  apkFile?: UploadedApkFile | null;
  apkStats: {
    totalDownloads: number;
    uniqueDownloaders: string[];
    recentDownloads: ApkDownloadEvent[];
  };
  deletedAdIds?: string[];
  configUpdatedAt?: number;
}

const IS_SERVERLESS = Boolean(
  process.env.VERCEL ||
    process.env.VERCEL_ENV ||
    process.env.NETLIFY ||
    process.env.LAMBDA_TASK_ROOT ||
    process.env.AWS_LAMBDA_FUNCTION_NAME ||
    process.env.FUNCTIONS_SIGNATURE
);
const BUNDLED_DB_FILE = path.join(process.cwd(), "server-data", "vilo-db.json");
const DATA_DIR = IS_SERVERLESS
  ? path.join("/tmp", "vilo-data")
  : path.join(process.cwd(), "server-data");
const DB_FILE = path.join(DATA_DIR, "vilo-db.json");

function createDefaultDatabase(): DatabaseSchema {
  const now = Date.now();
  return {
    adminAuth: null,
    configUpdatedAt: 0,
    settings: {
      siteName: "VILO",
      siteTitle: "VILO — Social Media Video Downloader",
      siteUrl: "",
      logoUrl: "/assets/aistudio/CATNIVO-Photoroom_08e8bb42.png",
      faviconUrl: "/assets/aistudio/CATNIVO_5d5fda63.png",
      siteDescription:
        "Download your favorite videos from supported social platforms with a simple and seamless experience.",
      heroHeadline: "Download Videos. Save Your Moments.",
      heroSubtitle:
        "Download your favorite videos from supported social platforms with a simple and seamless experience.",
      contactEmail: "support@vilo.app",
      socialLinks: {
        twitter: "https://x.com",
        github: "https://github.com",
        instagram: "https://instagram.com",
        facebook: "",
        youtube: "",
      },
      footerText: "© 2026 VILO. All rights reserved.",
      footerDescription:
        "Fast, straightforward, and privacy-conscious video downloading across supported public platforms.",
      defaultLanguage: "en",
      defaultTheme: "light",
      maintenanceMode: false,
      announcement: {
        enabled: false,
        title: "Platform Notice",
        message: "All supported video extraction services are operating normally.",
        style: "info",
        startDate: "",
        endDate: "",
      },
      rateLimitPerMinute: 30,
      apkDownloadUrl: "",
    },
    branding: {
      logoUrl: "/assets/aistudio/CATNIVO-Photoroom_08e8bb42.png",
      mobileLogoUrl: "/assets/aistudio/CATNIVO-Photoroom_08e8bb42.png",
      faviconUrl: "/assets/aistudio/CATNIVO_5d5fda63.png",
      logoWidth: 112,
      logoHeight: 38,
      logoPlacement: "left",
      showSiteNameInHeader: false,
      showSiteNameInFooter: false,
      footerBrandNote: "VILO Media Tools",
    },
    ads: [],
    deletedAdIds: [],
    adPlacements: {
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
    },
    homepage: {
      sectionOrder: [
        "hero",
        "platforms",
        "howItWorks",
        "features",
        "faq",
        "aboutContact",
      ],
      hero: {
        enabled: true,
        headline: "Download Videos. Save Your Moments.",
        subtitle:
          "Download your favorite videos from supported social platforms with a simple and seamless experience.",
        buttonText: "Download",
        backgroundStyle: "grid",
        backgroundImageUrl: "",
      },
      downloader: {
        enabled: true,
        placeholder:
          "Paste a video URL from Facebook, Instagram, TikTok, YouTube, X, or Vimeo...",
        helperText:
          "Supports public links only. Private or login-restricted videos are not accessed.",
      },
      platforms: {
        enabled: true,
        title: "Supported Platforms",
        subtitle:
          "Available video download pipelines actively enabled on the VILO backend.",
        backgroundStyle: "default",
      },
      howItWorks: {
        enabled: true,
        title: "How It Works",
        subtitle: "Four quick steps from copying a public link to saving the video.",
        backgroundStyle: "subtle",
        steps: [
          {
            title: "Copy a video URL",
            description: "Copy the public post or video link from any supported social platform.",
          },
          {
            title: "Paste it into VILO",
            description: "Use the Paste button or paste directly into the URL input field.",
          },
          {
            title: "Select an available format",
            description: "Review the extracted video title, thumbnail, and real available resolutions.",
          },
          {
            title: "Download your video",
            description: "Click Download next to your preferred format to save the file directly.",
          },
        ],
      },
      features: {
        enabled: true,
        title: "Designed for Clarity and Speed",
        subtitle: "Every capability reflects actual backend behavior—no fake previews or clutter.",
        backgroundStyle: "default",
        items: [
          {
            title: "Simple interface",
            description: "Clean paste-and-download flow without distracting popups or multi-step redirects.",
          },
          {
            title: "Fast processing",
            description: "Direct server metadata extraction with request deduplication and short-lived caching.",
          },
          {
            title: "Mobile-friendly design",
            description: "Comfortable tap targets and responsive layout tailored for phones, tablets, and desktops.",
          },
          {
            title: "Available quality options",
            description: "Honest format listings showing real video resolutions, codecs, and audio availability.",
          },
          {
            title: "Easy downloading",
            description: "One-click streamed download with clean sanitized filenames and copyable links.",
          },
          {
            title: "Privacy-conscious processing",
            description: "No account required to download public videos and no permanent media file storage.",
          },
        ],
      },
      faq: {
        enabled: true,
        title: "Frequently Asked Questions",
        subtitle: "Clear answers about supported platforms, formats, and privacy.",
        backgroundStyle: "subtle",
      },
      aboutContact: {
        enabled: true,
        title: "About VILO",
        backgroundStyle: "default",
      },
      footer: {
        enabled: true,
        backgroundStyle: "default",
      },
    },
    theme: {
      primaryColor: "#2563EB",
      secondaryColor: "#38BDF8",
      backgroundColor: "#080F1E",
      cardColor: "#111C30",
      textColor: "#F1F5F9",
      buttonColor: "#2563EB",
      borderRadius: "xl",
      fontFamily: "Plus Jakarta Sans",
      buttonStyle: "solid",
      headerAppearance: "glass",
      footerAppearance: "standard",
      defaultMode: "light",
    },
    seo: {
      metaTitle: "VILO — Social Media Video Downloader",
      metaDescription:
        "Download your favorite videos from supported social platforms with a simple, fast, and privacy-conscious experience.",
      keywords:
        "video downloader, social media downloader, save video, vilo, mp4 downloader",
      ogTitle: "VILO — Social Media Video Downloader",
      ogDescription:
        "Download your favorite videos from supported social platforms with a simple and seamless experience.",
      ogImage: "/vilo_logo.png",
      robotsIndex: true,
      robotsFollow: true,
      sitemapEnabled: true,
      sitemapChangeFreq: "weekly",
    },
    assets: [],
    platforms: [
      {
        id: "facebook",
        displayName: "Facebook",
        icon: "facebook",
        enabled: true,
        description: "Public Facebook Watch videos and reels in available qualities.",
        supportedFormats: ["MP4"],
        updatedAt: now,
      },
      {
        id: "instagram",
        displayName: "Instagram",
        icon: "instagram",
        enabled: true,
        description: "Public Instagram Reels and video posts when permitted.",
        supportedFormats: ["MP4"],
        updatedAt: now,
      },
      {
        id: "tiktok",
        displayName: "TikTok",
        icon: "tiktok",
        enabled: true,
        description: "Public TikTok videos and audio tracks in source-provided formats.",
        supportedFormats: ["MP4", "MP3"],
        updatedAt: now,
      },
      {
        id: "youtube",
        displayName: "YouTube",
        icon: "youtube",
        enabled: true,
        description: "Public YouTube videos and Shorts in available resolutions.",
        supportedFormats: ["MP4", "MP3"],
        updatedAt: now,
      },
      {
        id: "twitter",
        displayName: "X (Twitter)",
        icon: "twitter",
        enabled: true,
        description: "Public video posts from X (Twitter) in multiple bitrates.",
        supportedFormats: ["MP4"],
        updatedAt: now,
      },
      {
        id: "vimeo",
        displayName: "Vimeo",
        icon: "vimeo",
        enabled: true,
        description: "Public Vimeo videos with progressive stream downloads.",
        supportedFormats: ["MP4"],
        updatedAt: now,
      },
    ],
    content: {
      faqs: [
        {
          id: "faq-1",
          order: 1,
          question: "How do I download a video using VILO?",
          answer:
            "Copy the public link of a supported video, paste it into the VILO URL field, click Download to inspect available formats, and select the quality option you want to save.",
        },
        {
          id: "faq-2",
          order: 2,
          question: "Which platforms and formats are supported?",
          answer:
            "VILO supports enabled public platforms including Facebook, Instagram, TikTok, YouTube, X (Twitter), and Vimeo. Available formats (such as MP4 video or MP3 audio) depend directly on what the source platform provides for that media item.",
        },
        {
          id: "faq-3",
          order: 3,
          question: "Can I download private or restricted videos?",
          answer:
            "No. VILO respects platform access controls, privacy settings, and copyright rules. Private, deleted, login-gated, or DRM-protected videos cannot be processed.",
        },
        {
          id: "faq-4",
          order: 4,
          question: "Does VILO store the videos I download?",
          answer:
            "No. VILO does not permanently store video files on our servers. Media metadata is resolved on demand and streamed directly to your browser.",
        },
        {
          id: "faq-5",
          order: 5,
          question: "Why do some high-resolution streams say Video Only?",
          answer:
            "Platforms such as YouTube deliver certain high-definition streams (like 1080p) separately from audio tracks. VILO labels each stream honestly so you know whether it includes audio before downloading.",
        },
      ],
      aboutUs: {
        title: "Built for fast, straightforward media saving",
        summary:
          "VILO is a focused web utility designed to help creators, researchers, and everyday users save authorized public social media videos cleanly without cluttered popups or confusing steps.",
        mission:
          "We prioritize clarity, speed, mobile usability, and strict respect for user privacy and platform access policies.",
        principles: [
          {
            title: "Privacy-Conscious Processing",
            description:
              "We do not require account logins to download public media, and we never permanently archive downloaded video files.",
          },
          {
            title: "Transparent Formats",
            description:
              "Only genuine formats and resolutions returned by the source are displayed, labeled clearly with file type and audio status.",
          },
          {
            title: "Respect for Ownership",
            description:
              "Users are responsible for ensuring they have permission to save content. Private or login-protected media is never bypassed.",
          },
        ],
      },
      privacyPolicy: {
        updatedAt: "2026-11-01",
        sections: [
          {
            heading: "1. Information We Process",
            body: "When you submit a public video URL, VILO temporarily processes the URL to fetch media metadata and available download links. We log aggregated operational records (platform, status, timestamp, and anonymized IP prefix) to maintain reliability and prevent abuse.",
          },
          {
            heading: "2. Optional User Accounts",
            body: "Signing in is entirely optional. If you sign in, your name, email address, and personal download history are stored solely to sync your history and enforce account access controls.",
          },
          {
            heading: "3. Media Files & Cookies",
            body: "VILO does not permanently host or archive downloaded video files. Essential cookies are used strictly for secure session state where applicable.",
          },
          {
            heading: "4. Contact for Privacy Requests",
            body: "If you have questions about data handling or wish to request removal of account records, please reach out through our Contact form or support email.",
          },
        ],
      },
      termsOfService: {
        updatedAt: "2026-11-01",
        sections: [
          {
            heading: "1. Acceptable Use",
            body: "VILO is provided strictly for saving publicly accessible media that you own, have permission to download, or are permitted to archive under applicable copyright law and source platform terms.",
          },
          {
            heading: "2. Prohibited Actions",
            body: "You may not use automated scrapers, bypass rate limits, attempt to access private or restricted accounts, or redistribute copyrighted material without authorization from the rights holder.",
          },
          {
            heading: "3. Service Availability",
            body: "Platform availability depends on upstream media providers. VILO reserves the right to enable, disable, or rate-limit supported platforms at any time to preserve service stability.",
          },
          {
            heading: "4. Copyright & DMCA Concerns",
            body: "Rights holders with copyright or takedown concerns may contact our team using the Contact section with specific details so we can review and act promptly.",
          },
        ],
      },
      contactInfo: {
        email: "support@vilo.app",
        responseTime: "Typically within 1–2 business days",
        copyrightNotice:
          "For copyright, DMCA, or privacy inquiries, select 'Copyright / Privacy' in the contact form or email our support team directly.",
      },
    },
    downloads: [],
    users: [],
    contacts: [],
    auditLogs: [],
    visitors: {
      totalVisits: 0,
      dailyVisits: {},
      seenVisitorKeys: {},
      uniqueVisitorsCount: 0,
      uniqueVisitorKeys: [],
      totalPageViews: 0,
      dailyPageViews: {},
      activeSessions: {},
    },
    apkStats: {
      totalDownloads: 0,
      uniqueDownloaders: [],
      recentDownloads: [],
    },
  };
}

class ViloStore {
  private data: DatabaseSchema;
  private writeLock: Promise<void> = Promise.resolve();

  constructor() {
    this.data = this.loadFromDisk();
  }

  private loadFromDisk(): DatabaseSchema {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      const sourceFile = fs.existsSync(DB_FILE)
        ? DB_FILE
        : IS_SERVERLESS && fs.existsSync(BUNDLED_DB_FILE)
        ? BUNDLED_DB_FILE
        : null;
      if (sourceFile) {
        const raw = fs.readFileSync(sourceFile, "utf-8");
        const parsed = JSON.parse(raw) as Partial<DatabaseSchema>;
        const defaults = createDefaultDatabase();
        return {
          adminAuth: parsed.adminAuth ?? defaults.adminAuth,
          settings: {
            ...defaults.settings,
            ...(parsed.settings || {}),
            socialLinks: {
              ...defaults.settings.socialLinks,
              ...(parsed.settings?.socialLinks || {}),
            },
            announcement: {
              ...defaults.settings.announcement,
              ...(parsed.settings?.announcement || {}),
            },
          },
          branding: {
            ...defaults.branding,
            ...(parsed.branding || {}),
          },
          ads: Array.isArray(parsed.ads) ? parsed.ads : defaults.ads,
          adPlacements: {
            ...defaults.adPlacements,
            ...(parsed.adPlacements || {}),
          },
          homepage: {
            ...defaults.homepage,
            ...(parsed.homepage || {}),
            hero: {
              ...defaults.homepage.hero,
              ...(parsed.homepage?.hero || {}),
            },
            downloader: {
              ...defaults.homepage.downloader,
              ...(parsed.homepage?.downloader || {}),
            },
            platforms: {
              ...defaults.homepage.platforms,
              ...(parsed.homepage?.platforms || {}),
            },
            howItWorks: {
              ...defaults.homepage.howItWorks,
              ...(parsed.homepage?.howItWorks || {}),
            },
            features: {
              ...defaults.homepage.features,
              ...(parsed.homepage?.features || {}),
            },
            faq: {
              ...defaults.homepage.faq,
              ...(parsed.homepage?.faq || {}),
            },
            aboutContact: {
              ...defaults.homepage.aboutContact,
              ...(parsed.homepage?.aboutContact || {}),
            },
            footer: {
              ...defaults.homepage.footer,
              ...(parsed.homepage?.footer || {}),
            },
          },
          theme: {
            ...defaults.theme,
            ...(parsed.theme || {}),
          },
          seo: {
            ...defaults.seo,
            ...(parsed.seo || {}),
          },
          assets: Array.isArray(parsed.assets) ? parsed.assets : [],
          platforms:
            Array.isArray(parsed.platforms) && parsed.platforms.length > 0
              ? parsed.platforms
              : defaults.platforms,
          content: {
            ...defaults.content,
            ...(parsed.content || {}),
            aboutUs: {
              ...defaults.content.aboutUs,
              ...(parsed.content?.aboutUs || {}),
            },
            privacyPolicy: {
              ...defaults.content.privacyPolicy,
              ...(parsed.content?.privacyPolicy || {}),
            },
            termsOfService: {
              ...defaults.content.termsOfService,
              ...(parsed.content?.termsOfService || {}),
            },
            contactInfo: {
              ...defaults.content.contactInfo,
              ...(parsed.content?.contactInfo || {}),
            },
          },
          downloads: Array.isArray(parsed.downloads) ? parsed.downloads : [],
          users: Array.isArray(parsed.users) ? parsed.users : [],
          contacts: Array.isArray(parsed.contacts) ? parsed.contacts : [],
          auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
          visitors: {
            totalVisits: Number(parsed.visitors?.totalVisits || 0),
            dailyVisits: parsed.visitors?.dailyVisits && typeof parsed.visitors.dailyVisits === "object"
              ? parsed.visitors.dailyVisits
              : {},
            seenVisitorKeys: parsed.visitors?.seenVisitorKeys && typeof parsed.visitors.seenVisitorKeys === "object"
              ? parsed.visitors.seenVisitorKeys
              : {},
            uniqueVisitorsCount: Number(
              parsed.visitors?.uniqueVisitorsCount ??
                (Array.isArray(parsed.visitors?.uniqueVisitorKeys) && parsed.visitors.uniqueVisitorKeys.length > 0
                  ? parsed.visitors.uniqueVisitorKeys.length
                  : parsed.visitors?.totalVisits || 0)
            ),
            uniqueVisitorKeys: Array.isArray(parsed.visitors?.uniqueVisitorKeys)
              ? parsed.visitors.uniqueVisitorKeys
              : [],
            totalPageViews: Number(parsed.visitors?.totalPageViews ?? parsed.visitors?.totalVisits ?? 0),
            dailyPageViews: parsed.visitors?.dailyPageViews && typeof parsed.visitors.dailyPageViews === "object"
              ? parsed.visitors.dailyPageViews
              : { ...(parsed.visitors?.dailyVisits || {}) },
            activeSessions: parsed.visitors?.activeSessions && typeof parsed.visitors.activeSessions === "object"
              ? parsed.visitors.activeSessions
              : {},
          },
          apkFile: parsed.apkFile ?? null,
          apkStats: {
            totalDownloads: Number(parsed.apkStats?.totalDownloads || 0),
            uniqueDownloaders: Array.isArray(parsed.apkStats?.uniqueDownloaders)
              ? parsed.apkStats.uniqueDownloaders
              : [],
            recentDownloads: Array.isArray(parsed.apkStats?.recentDownloads)
              ? parsed.apkStats.recentDownloads
              : [],
          },
          deletedAdIds: Array.isArray(parsed.deletedAdIds)
            ? parsed.deletedAdIds.filter((id): id is string => typeof id === "string" && id.length > 0).slice(-300)
            : [],
          configUpdatedAt: Number(parsed.configUpdatedAt || 0),
        };
      }
    } catch (err) {
      console.error("[Store] Failed reading database file, initializing fresh store:", err);
    }
    const fresh = createDefaultDatabase();
    this.persistSync(fresh);
    return fresh;
  }

  private persistSync(snapshot: DatabaseSchema) {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      const tmpFile = `${DB_FILE}.${process.pid}.tmp`;
      fs.writeFileSync(tmpFile, JSON.stringify(snapshot, null, 2), "utf-8");
      fs.renameSync(tmpFile, DB_FILE);
    } catch (err) {
      console.error("[Store] Failed persisting database file:", err);
    }
  }

  private async schedulePersist() {
    const snapshot = JSON.parse(JSON.stringify(this.data)) as DatabaseSchema;
    this.writeLock = this.writeLock.then(async () => {
      this.persistSync(snapshot);
    });
    return this.writeLock;
  }

  getSnapshot(): DatabaseSchema {
    return this.data;
  }

  getSettings(): WebsiteSettings {
    return this.data.settings;
  }

  async updateSettings(next: WebsiteSettings) {
    this.data.settings = next;
    // Keep synchronized settings reflected in Theme, Homepage Hero, and Branding
    this.data.theme.defaultMode = next.defaultTheme;
    this.data.homepage.hero.headline = next.heroHeadline;
    this.data.homepage.hero.subtitle = next.heroSubtitle;
    if (next.logoUrl) {
      this.data.branding.logoUrl = next.logoUrl;
    }
    if (next.faviconUrl) {
      this.data.branding.faviconUrl = next.faviconUrl;
    }
    this.data.configUpdatedAt = Date.now();
    await this.schedulePersist();
  }

  getBranding(): BrandingConfig {
    return this.data.branding;
  }

  async updateBranding(next: BrandingConfig) {
    this.data.branding = next;
    // Keep WebsiteSettings logo/favicon synced everywhere
    this.data.settings.logoUrl = next.logoUrl;
    this.data.settings.faviconUrl = next.faviconUrl;
    this.data.configUpdatedAt = Date.now();
    await this.schedulePersist();
  }

  getAds(): Advertisement[] {
    return this.data.ads;
  }

  async addAd(ad: Advertisement) {
    if (Array.isArray(this.data.deletedAdIds)) {
      this.data.deletedAdIds = this.data.deletedAdIds.filter((id) => id !== ad.id);
    }
    this.data.ads.unshift(ad);
    if (this.data.ads.length > 200) {
      this.data.ads = this.data.ads.slice(0, 200);
    }
    this.data.configUpdatedAt = Date.now();
    await this.schedulePersist();
  }

  async updateAd(id: string, patch: Partial<Advertisement>): Promise<Advertisement | null> {
    const idx = this.data.ads.findIndex((a) => a.id === id);
    if (idx === -1) return null;
    const updated: Advertisement = {
      ...this.data.ads[idx],
      ...patch,
      id: this.data.ads[idx].id,
      impressions: this.data.ads[idx].impressions,
      clicks: this.data.ads[idx].clicks,
      createdAt: this.data.ads[idx].createdAt,
      updatedAt: Date.now(),
    };
    this.data.ads[idx] = updated;
    this.data.configUpdatedAt = Date.now();
    await this.schedulePersist();
    return updated;
  }

  async deleteAd(id: string): Promise<boolean> {
    const idx = this.data.ads.findIndex((a) => a.id === id);
    if (idx === -1) return false;
    this.data.ads.splice(idx, 1);
    const prevDeleted = Array.isArray(this.data.deletedAdIds) ? this.data.deletedAdIds : [];
    if (!prevDeleted.includes(id)) {
      this.data.deletedAdIds = [...prevDeleted, id].slice(-300);
    }
    this.data.configUpdatedAt = Date.now();
    await this.schedulePersist();
    return true;
  }

  async recordAdEvent(id: string, event: "impression" | "click"): Promise<boolean> {
    const ad = this.data.ads.find((a) => a.id === id);
    if (!ad) return false;
    if (event === "impression") ad.impressions += 1;
    else ad.clicks += 1;
    await this.schedulePersist();
    return true;
  }

  getAdPlacements(): AdPlacementSettings {
    return this.data.adPlacements;
  }

  async updateAdPlacements(next: AdPlacementSettings) {
    this.data.adPlacements = next;
    this.data.configUpdatedAt = Date.now();
    await this.schedulePersist();
  }

  getHomepage(): HomepageBuilderConfig {
    return this.data.homepage;
  }

  async updateHomepage(next: HomepageBuilderConfig) {
    this.data.homepage = next;
    this.data.settings.heroHeadline = next.hero.headline;
    this.data.settings.heroSubtitle = next.hero.subtitle;
    this.data.configUpdatedAt = Date.now();
    await this.schedulePersist();
  }

  getTheme(): ThemeConfig {
    return this.data.theme;
  }

  async updateTheme(next: ThemeConfig) {
    this.data.theme = next;
    this.data.settings.defaultTheme = next.defaultMode;
    this.data.configUpdatedAt = Date.now();
    await this.schedulePersist();
  }

  getSeo(): SeoConfig {
    return this.data.seo;
  }

  async updateSeo(next: SeoConfig) {
    this.data.seo = next;
    this.data.settings.siteTitle = next.metaTitle;
    this.data.settings.siteDescription = next.metaDescription;
    this.data.configUpdatedAt = Date.now();
    await this.schedulePersist();
  }

  getAssets(): UploadedAsset[] {
    return this.data.assets;
  }

  async addAsset(asset: UploadedAsset) {
    this.data.assets.unshift(asset);
    if (this.data.assets.length > 200) {
      this.data.assets = this.data.assets.slice(0, 200);
    }
    this.data.configUpdatedAt = Date.now();
    await this.schedulePersist();
  }

  async deleteAsset(id: string): Promise<UploadedAsset | null> {
    const idx = this.data.assets.findIndex((a) => a.id === id);
    if (idx === -1) return null;
    const [removed] = this.data.assets.splice(idx, 1);
    this.data.configUpdatedAt = Date.now();
    await this.schedulePersist();
    return removed;
  }

  getPlatforms(): PlatformConfig[] {
    return this.data.platforms;
  }

  getPlatform(id: PlatformId): PlatformConfig | undefined {
    return this.data.platforms.find((p) => p.id === id);
  }

  async updatePlatforms(next: PlatformConfig[]) {
    this.data.platforms = next;
    this.data.configUpdatedAt = Date.now();
    await this.schedulePersist();
  }

  getContent(): ContentSettings {
    return this.data.content;
  }

  async updateContent(next: ContentSettings) {
    this.data.content = next;
    this.data.configUpdatedAt = Date.now();
    await this.schedulePersist();
  }

  getAdminAuth(): AdminAuthRecord | null {
    return this.data.adminAuth;
  }

  async setAdminAuth(auth: AdminAuthRecord) {
    this.data.adminAuth = auth;
    await this.schedulePersist();
  }

  async addDownloadRecord(record: DownloadRecord) {
    this.data.downloads.unshift(record);
    if (this.data.downloads.length > 5000) {
      this.data.downloads = this.data.downloads.slice(0, 5000);
    }
    if (record.userId) {
      const user = this.data.users.find((u) => u.uid === record.userId);
      if (user) {
        user.downloadCount += 1;
        user.lastLoginAt = Date.now();
      }
    }
    await this.schedulePersist();
  }

  getDownloads(): DownloadRecord[] {
    return this.data.downloads;
  }

  async upsertUser(userInput: {
    uid: string;
    email: string;
    displayName: string;
    createdAt?: number;
    lastLoginAt?: number;
  }): Promise<AppUserRecord> {
    const now = Date.now();
    const cleanEmail = userInput.email.trim().toLowerCase();
    const incomingCreatedAt =
      typeof userInput.createdAt === "number" && Number.isFinite(userInput.createdAt) && userInput.createdAt > 0
        ? Math.floor(userInput.createdAt)
        : now;
    const incomingLastLogin =
      typeof userInput.lastLoginAt === "number" && Number.isFinite(userInput.lastLoginAt) && userInput.lastLoginAt > 0
        ? Math.floor(userInput.lastLoginAt)
        : now;

    const existing = this.data.users.find(
      (u) => u.uid === userInput.uid || u.email.toLowerCase() === cleanEmail
    );
    if (existing) {
      if (userInput.uid && existing.uid !== userInput.uid) {
        existing.uid = userInput.uid;
      }
      if (userInput.displayName && userInput.displayName.trim() && userInput.displayName !== "VILO User") {
        existing.displayName = userInput.displayName.trim();
      } else if (!existing.displayName) {
        existing.displayName = userInput.displayName || "VILO User";
      }
      existing.email = cleanEmail || existing.email;
      existing.createdAt = Math.min(existing.createdAt || incomingCreatedAt, incomingCreatedAt);
      existing.lastLoginAt = Math.max(existing.lastLoginAt || 0, incomingLastLogin);
      await this.schedulePersist();
      return existing;
    }
    const created: AppUserRecord = {
      uid: userInput.uid,
      email: cleanEmail,
      displayName: userInput.displayName || "VILO User",
      role: "user",
      status: "active",
      downloadCount: 0,
      createdAt: incomingCreatedAt,
      lastLoginAt: incomingLastLogin,
    };
    this.data.users.unshift(created);
    this.data.users.sort((a, b) => b.createdAt - a.createdAt);
    await this.schedulePersist();
    return created;
  }

  async syncUsersBatch(
    incoming: Array<{
      uid: string;
      email: string;
      displayName: string;
      createdAt?: number;
      lastLoginAt?: number;
      status?: "active" | "suspended";
    }>
  ): Promise<number> {
    let addedOrUpdated = 0;
    for (const u of incoming) {
      if (!u.uid || !u.email) continue;
      const cleanEmail = u.email.trim().toLowerCase();
      const existing = this.data.users.find(
        (cur) => cur.uid === u.uid || cur.email.toLowerCase() === cleanEmail
      );
      if (existing) {
        let dirty = false;
        if (u.uid && existing.uid !== u.uid) {
          existing.uid = u.uid;
          dirty = true;
        }
        if (u.displayName && u.displayName !== "VILO User" && existing.displayName !== u.displayName) {
          existing.displayName = u.displayName;
          dirty = true;
        }
        if (typeof u.createdAt === "number" && u.createdAt > 0 && u.createdAt < existing.createdAt) {
          existing.createdAt = u.createdAt;
          dirty = true;
        }
        if (typeof u.lastLoginAt === "number" && u.lastLoginAt > existing.lastLoginAt) {
          existing.lastLoginAt = u.lastLoginAt;
          dirty = true;
        }
        if (u.status === "suspended" && existing.status !== "suspended") {
          existing.status = "suspended";
          dirty = true;
        }
        if (dirty) addedOrUpdated += 1;
      } else {
        this.data.users.push({
          uid: u.uid,
          email: cleanEmail,
          displayName: u.displayName || "VILO User",
          role: "user",
          status: u.status === "suspended" ? "suspended" : "active",
          downloadCount: 0,
          createdAt: Number(u.createdAt) || Date.now(),
          lastLoginAt: Number(u.lastLoginAt) || Date.now(),
        });
        addedOrUpdated += 1;
      }
    }
    this.data.users.sort((a, b) => b.createdAt - a.createdAt);
    if (addedOrUpdated > 0) {
      await this.schedulePersist();
    }
    return addedOrUpdated;
  }

  async syncDownloadsBatch(incoming: DownloadRecord[]): Promise<number> {
    const existingIds = new Set(this.data.downloads.map((d) => d.id));
    let added = 0;
    for (const rec of incoming) {
      if (!rec.id || existingIds.has(rec.id)) continue;
      existingIds.add(rec.id);
      this.data.downloads.push(rec);
      added += 1;
    }
    if (added > 0) {
      this.data.downloads.sort((a, b) => b.timestamp - a.timestamp);
      if (this.data.downloads.length > 5000) {
        this.data.downloads = this.data.downloads.slice(0, 5000);
      }
      await this.schedulePersist();
    }
    return added;
  }

  async syncContactsBatch(incoming: ContactSubmission[]): Promise<number> {
    const existingIds = new Set(this.data.contacts.map((c) => c.id));
    let added = 0;
    for (const item of incoming) {
      if (!item.id || existingIds.has(item.id)) continue;
      existingIds.add(item.id);
      this.data.contacts.push(item);
      added += 1;
    }
    if (added > 0) {
      this.data.contacts.sort((a, b) => b.timestamp - a.timestamp);
      if (this.data.contacts.length > 1000) {
        this.data.contacts = this.data.contacts.slice(0, 1000);
      }
      await this.schedulePersist();
    }
    return added;
  }

  getUsers(): AppUserRecord[] {
    return this.data.users;
  }

  getUserById(uid: string): AppUserRecord | undefined {
    return this.data.users.find((u) => u.uid === uid);
  }

  async setUserStatus(uid: string, status: "active" | "suspended"): Promise<AppUserRecord | null> {
    const user = this.data.users.find((u) => u.uid === uid);
    if (!user) return null;
    user.status = status;
    await this.schedulePersist();
    return user;
  }

  async deleteUser(uid: string): Promise<AppUserRecord | null> {
    const idx = this.data.users.findIndex((u) => u.uid === uid);
    if (idx === -1) return null;
    const [removed] = this.data.users.splice(idx, 1);
    await this.schedulePersist();
    return removed;
  }

  async addContact(contact: ContactSubmission) {
    this.data.contacts.unshift(contact);
    if (this.data.contacts.length > 1000) {
      this.data.contacts = this.data.contacts.slice(0, 1000);
    }
    await this.schedulePersist();
  }

  getContacts(): ContactSubmission[] {
    return this.data.contacts;
  }

  async updateContactStatus(id: string, status: "open" | "resolved"): Promise<ContactSubmission | null> {
    const item = this.data.contacts.find((c) => c.id === id);
    if (!item) return null;
    item.status = status;
    await this.schedulePersist();
    return item;
  }

  async deleteContact(id: string): Promise<boolean> {
    const idx = this.data.contacts.findIndex((c) => c.id === id);
    if (idx === -1) return false;
    this.data.contacts.splice(idx, 1);
    await this.schedulePersist();
    return true;
  }

  async addAuditLog(entry: Omit<AdminAuditLog, "id" | "timestamp">) {
    this.data.auditLogs.unshift({
      id: `audit_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      timestamp: Date.now(),
      ...entry,
    });
    if (this.data.auditLogs.length > 2000) {
      this.data.auditLogs = this.data.auditLogs.slice(0, 2000);
    }
    await this.schedulePersist();
  }

  getAuditLogs(): AdminAuditLog[] {
    return this.data.auditLogs;
  }

  private lastHeartbeatPersistMs = 0;

  private pruneActiveSessions(now = Date.now()) {
    if (!this.data.visitors.activeSessions) {
      this.data.visitors.activeSessions = {};
      return;
    }
    const cutoff = now - 5 * 60 * 1000;
    for (const [key, lastSeen] of Object.entries(this.data.visitors.activeSessions)) {
      if (!Number.isFinite(lastSeen) || lastSeen < cutoff) {
        delete this.data.visitors.activeSessions[key];
      }
    }
  }

  async recordVisit(
    visitorHash: string,
    eventType: "pageview" | "heartbeat" | "leave" = "pageview"
  ) {
    const now = Date.now();
    this.pruneActiveSessions(now);

    if (!this.data.visitors.activeSessions) this.data.visitors.activeSessions = {};
    if (!this.data.visitors.dailyPageViews) this.data.visitors.dailyPageViews = {};
    if (!this.data.visitors.uniqueVisitorKeys) this.data.visitors.uniqueVisitorKeys = [];
    if (typeof this.data.visitors.totalPageViews !== "number") {
      this.data.visitors.totalPageViews = this.data.visitors.totalVisits;
    }
    if (typeof this.data.visitors.uniqueVisitorsCount !== "number") {
      this.data.visitors.uniqueVisitorsCount = Math.max(
        this.data.visitors.uniqueVisitorKeys.length,
        this.data.visitors.totalVisits
      );
    }

    if (eventType === "leave") {
      if (this.data.visitors.activeSessions[visitorHash]) {
        delete this.data.visitors.activeSessions[visitorHash];
        await this.schedulePersist();
      }
      return;
    }

    const wasActive = Boolean(this.data.visitors.activeSessions[visitorHash]);
    this.data.visitors.activeSessions[visitorHash] = now;

    if (eventType === "heartbeat") {
      if (!wasActive || now - this.lastHeartbeatPersistMs > 30000) {
        this.lastHeartbeatPersistMs = now;
        await this.schedulePersist();
      }
      return;
    }

    const todayKey = new Date(now).toISOString().slice(0, 10);
    this.data.visitors.totalPageViews += 1;
    this.data.visitors.dailyPageViews[todayKey] =
      (this.data.visitors.dailyPageViews[todayKey] || 0) + 1;

    const seenToday = this.data.visitors.seenVisitorKeys[todayKey] || [];
    if (!seenToday.includes(visitorHash)) {
      seenToday.push(visitorHash);
      if (seenToday.length > 10000) {
        seenToday.shift();
      }
      this.data.visitors.seenVisitorKeys[todayKey] = seenToday;
      this.data.visitors.totalVisits += 1;
      this.data.visitors.dailyVisits[todayKey] =
        (this.data.visitors.dailyVisits[todayKey] || 0) + 1;

      const keys = Object.keys(this.data.visitors.seenVisitorKeys).sort();
      while (keys.length > 45) {
        const oldest = keys.shift();
        if (oldest) delete this.data.visitors.seenVisitorKeys[oldest];
      }
    }

    if (!this.data.visitors.uniqueVisitorKeys.includes(visitorHash)) {
      this.data.visitors.uniqueVisitorKeys.push(visitorHash);
      if (this.data.visitors.uniqueVisitorKeys.length > 25000) {
        this.data.visitors.uniqueVisitorKeys.shift();
      }
      this.data.visitors.uniqueVisitorsCount = Math.max(
        this.data.visitors.uniqueVisitorsCount + 1,
        this.data.visitors.uniqueVisitorKeys.length
      );
    }

    await this.schedulePersist();
  }

  getVisitorAnalyticsSummary() {
    const now = Date.now();
    this.pruneActiveSessions(now);

    const v = this.data.visitors;
    const activeVisitors = Object.keys(v.activeSessions || {}).length;
    const dailyVisits = v.dailyVisits || {};
    const dailyPageViews = v.dailyPageViews || {};
    const seenMap = v.seenVisitorKeys || {};

    const todayDate = new Date(now);
    const todayKey = todayDate.toISOString().slice(0, 10);
    const monthPrefix = todayKey.slice(0, 7);

    const dailyVisitors = Number(dailyVisits[todayKey] || 0);
    const todayUniqueVisitors = Array.isArray(seenMap[todayKey])
      ? seenMap[todayKey].length
      : dailyVisitors;
    const todayPageViews = Number(dailyPageViews[todayKey] ?? dailyVisitors);

    let monthlyVisitors = 0;
    for (const [dateKey, cnt] of Object.entries(dailyVisits)) {
      if (dateKey.startsWith(monthPrefix)) {
        monthlyVisitors += Number(cnt || 0);
      }
    }

    const timeline30d: Array<{
      date: string;
      label: string;
      visitors: number;
      uniqueVisitors: number;
      pageViews: number;
    }> = [];

    const unique7Set = new Set<string>();
    const unique30Set = new Set<string>();
    let last7DaysVisitors = 0;
    let last7DaysPageViews = 0;
    let last30DaysVisitors = 0;
    let last30DaysPageViews = 0;

    for (let i = 29; i >= 0; i--) {
      const d = new Date(now - i * 86400000);
      const dateStr = d.toISOString().slice(0, 10);
      const daySeen = Array.isArray(seenMap[dateStr]) ? seenMap[dateStr] : [];
      const visitorsCount = Math.max(Number(dailyVisits[dateStr] || 0), daySeen.length);
      const uniqueCount = daySeen.length > 0 ? daySeen.length : visitorsCount;
      const pvCount = Number(dailyPageViews[dateStr] ?? visitorsCount);

      for (const k of daySeen) {
        unique30Set.add(k);
        if (i < 7) unique7Set.add(k);
      }

      last30DaysVisitors += visitorsCount;
      last30DaysPageViews += pvCount;
      if (i < 7) {
        last7DaysVisitors += visitorsCount;
        last7DaysPageViews += pvCount;
      }

      timeline30d.push({
        date: dateStr,
        label: dateStr.slice(5),
        visitors: visitorsCount,
        uniqueVisitors: uniqueCount,
        pageViews: pvCount,
      });
    }

    const last7DaysUniqueVisitors =
      unique7Set.size > 0 ? unique7Set.size : last7DaysVisitors > 0 ? Math.min(last7DaysVisitors, unique7Set.size || last7DaysVisitors) : 0;
    const last30DaysUniqueVisitors =
      unique30Set.size > 0 ? unique30Set.size : last30DaysVisitors > 0 ? Math.min(last30DaysVisitors, unique30Set.size || last30DaysVisitors) : 0;

    const uniqueVisitors = Math.max(
      Number(v.uniqueVisitorsCount || 0),
      Array.isArray(v.uniqueVisitorKeys) ? v.uniqueVisitorKeys.length : 0,
      last30DaysUniqueVisitors,
      Number(v.totalVisits || 0) > 0 && Number(v.uniqueVisitorsCount || 0) === 0 ? Number(v.totalVisits || 0) : 0
    );

    const totalVisitors = Math.max(Number(v.totalVisits || 0), last30DaysVisitors);
    const totalPageViews = Math.max(
      Number(v.totalPageViews || 0),
      last30DaysPageViews,
      totalVisitors
    );

    return {
      activeVisitors,
      totalVisitors,
      uniqueVisitors,
      totalPageViews,
      dailyVisitors,
      todayUniqueVisitors,
      todayPageViews,
      monthlyVisitors,
      last7DaysVisitors,
      last7DaysUniqueVisitors,
      last7DaysPageViews,
      last30DaysVisitors,
      last30DaysUniqueVisitors,
      last30DaysPageViews,
      timeline30d,
    };
  }

  getApkStats() {
    return this.data.apkStats;
  }

  getUploadedApk(): UploadedApkFile | null {
    return this.data.apkFile ?? null;
  }

  async setUploadedApk(apk: UploadedApkFile | null) {
    this.data.apkFile = apk;
    this.data.configUpdatedAt = Date.now();
    await this.schedulePersist();
  }

  async updateApkDownloadUrl(url: string) {
    this.data.settings.apkDownloadUrl = url;
    this.data.configUpdatedAt = Date.now();
    await this.schedulePersist();
  }

  exportCloudState() {
    const updatedAt = this.data.configUpdatedAt || 0;
    const deletedAdIds = (this.data.deletedAdIds || []).slice(-300);
    return {
      updatedAt,
      publicConfig: {
        settings: this.data.settings,
        branding: this.data.branding,
        ads: this.data.ads,
        deletedAdIds,
        adPlacements: this.data.adPlacements,
        homepage: this.data.homepage,
        theme: this.data.theme,
        seo: this.data.seo,
        platforms: this.data.platforms,
        content: this.data.content,
        uploadedApk: this.data.apkFile ?? null,
        updatedAt,
      },
      adminState: {
        ads: this.data.ads,
        deletedAdIds,
        assets: this.data.assets.slice(0, 100),
        auditLogs: this.data.auditLogs.slice(0, 350),
        visitors: {
          totalVisits: this.data.visitors.totalVisits,
          dailyVisits: this.data.visitors.dailyVisits,
          totalPageViews: this.data.visitors.totalPageViews ?? this.data.visitors.totalVisits,
          dailyPageViews: this.data.visitors.dailyPageViews ?? {},
          uniqueVisitorsCount: this.data.visitors.uniqueVisitorsCount ?? 0,
          uniqueVisitorKeys: (this.data.visitors.uniqueVisitorKeys || []).slice(-2000),
        },
        apkStats: {
          totalDownloads: this.data.apkStats.totalDownloads,
          uniqueDownloaders: this.data.apkStats.uniqueDownloaders.slice(-500),
          recentDownloads: this.data.apkStats.recentDownloads.slice(0, 150),
        },
        uploadedApk: this.data.apkFile ?? null,
        updatedAt,
      },
    };
  }

  async mergeCloudState(params: {
    publicConfig?: any;
    adminState?: any;
    apkEvents?: Array<{ id: string; source: ApkDownloadSource; apkUrl: string; timestamp: number }>;
    siteVisits?: Array<{ id: string; day: string; timestamp: number }>;
    forceRestore?: boolean;
  }): Promise<{ restoredConfig: boolean; mergedEvents: number }> {
    let changed = false;
    let restoredConfig = false;
    let mergedEvents = 0;
    const preMergeUpdatedAt = Number(this.data.configUpdatedAt || 0);

    const pub = params.publicConfig;
    const adm = params.adminState;

    const deletedSet = new Set<string>(
      Array.isArray(this.data.deletedAdIds) ? this.data.deletedAdIds : []
    );
    if (Array.isArray(pub?.deletedAdIds)) {
      for (const id of pub.deletedAdIds) {
        if (typeof id === "string" && id) deletedSet.add(id);
      }
    }
    if (Array.isArray(adm?.deletedAdIds)) {
      for (const id of adm.deletedAdIds) {
        if (typeof id === "string" && id) deletedSet.add(id);
      }
    }

    const cloudPubUpdatedAt = Number(pub?.updatedAt || 0);
    if (
      pub &&
      typeof pub === "object" &&
      (params.forceRestore || preMergeUpdatedAt === 0 || cloudPubUpdatedAt > preMergeUpdatedAt)
    ) {
      if (pub.settings && typeof pub.settings === "object") {
        this.data.settings = { ...this.data.settings, ...pub.settings };
      }
      if (pub.branding && typeof pub.branding === "object") {
        this.data.branding = { ...this.data.branding, ...pub.branding };
      }
      if (Array.isArray(pub.ads)) {
        const mergedById = new Map<string, Advertisement>();
        for (const cloudAd of pub.ads) {
          if (cloudAd && typeof cloudAd.id === "string" && !deletedSet.has(cloudAd.id)) {
            mergedById.set(cloudAd.id, cloudAd);
          }
        }
        // Preserve any newer local ads created/updated after the cloud snapshot timestamp
        for (const localAd of this.data.ads) {
          if (!localAd?.id || deletedSet.has(localAd.id)) continue;
          const localTime = Math.max(Number(localAd.updatedAt || 0), Number(localAd.createdAt || 0));
          if (!mergedById.has(localAd.id) && localTime > cloudPubUpdatedAt) {
            mergedById.set(localAd.id, localAd);
          }
        }
        this.data.ads = Array.from(mergedById.values());
      }
      if (pub.adPlacements && typeof pub.adPlacements === "object") {
        this.data.adPlacements = { ...this.data.adPlacements, ...pub.adPlacements };
      }
      if (pub.homepage && typeof pub.homepage === "object") {
        this.data.homepage = { ...this.data.homepage, ...pub.homepage };
      }
      if (pub.theme && typeof pub.theme === "object") {
        this.data.theme = { ...this.data.theme, ...pub.theme };
      }
      if (pub.seo && typeof pub.seo === "object") {
        this.data.seo = { ...this.data.seo, ...pub.seo };
      }
      if (Array.isArray(pub.platforms) && pub.platforms.length > 0) {
        this.data.platforms = pub.platforms;
      }
      if (pub.content && typeof pub.content === "object") {
        this.data.content = { ...this.data.content, ...pub.content };
      }
      if ("uploadedApk" in pub && !this.data.apkFile && pub.uploadedApk) {
        this.data.apkFile = pub.uploadedApk;
      }
      if (cloudPubUpdatedAt > 0) {
        this.data.configUpdatedAt = Math.max(preMergeUpdatedAt, cloudPubUpdatedAt);
      }
      restoredConfig = true;
      changed = true;
    }

    const effectiveUpdatedAt = Number(this.data.configUpdatedAt || 0);

    if (adm && typeof adm === "object") {
      if (Array.isArray(adm.assets)) {
        const assetIds = new Set(this.data.assets.map((a) => a.id));
        for (const a of adm.assets) {
          if (a?.id && !assetIds.has(a.id)) {
            assetIds.add(a.id);
            this.data.assets.push(a);
            changed = true;
          }
        }
        this.data.assets.sort((a, b) => b.createdAt - a.createdAt);
      }

      if (Array.isArray(adm.ads)) {
        const admUpdatedAt = Number(adm.updatedAt || 0);
        const pubWasAuthoritative = Array.isArray(pub?.ads);
        const currentById = new Map<string, Advertisement>(this.data.ads.map((a) => [a.id, a]));
        for (const cloudAd of adm.ads as Advertisement[]) {
          if (!cloudAd?.id || deletedSet.has(cloudAd.id)) continue;
          const cur = currentById.get(cloudAd.id);
          if (cur) {
            const nextImpr = Math.max(Number(cur.impressions || 0), Number(cloudAd.impressions || 0));
            const nextClicks = Math.max(Number(cur.clicks || 0), Number(cloudAd.clicks || 0));
            if (nextImpr !== cur.impressions || nextClicks !== cur.clicks) {
              cur.impressions = nextImpr;
              cur.clicks = nextClicks;
              changed = true;
            }
          } else if (!pubWasAuthoritative && admUpdatedAt > effectiveUpdatedAt) {
            this.data.ads.push(cloudAd);
            currentById.set(cloudAd.id, cloudAd);
            changed = true;
          }
        }
      }

      if (Array.isArray(adm.auditLogs)) {
        const logIds = new Set(this.data.auditLogs.map((l) => l.id));
        for (const l of adm.auditLogs) {
          if (l?.id && !logIds.has(l.id)) {
            logIds.add(l.id);
            this.data.auditLogs.push(l);
            changed = true;
          }
        }
        this.data.auditLogs.sort((a, b) => b.timestamp - a.timestamp);
        if (this.data.auditLogs.length > 2000) {
          this.data.auditLogs = this.data.auditLogs.slice(0, 2000);
        }
      }

      if (adm.visitors && typeof adm.visitors === "object") {
        const cloudDaily = adm.visitors.dailyVisits || {};
        for (const [day, cnt] of Object.entries(cloudDaily)) {
          const prev = Number(this.data.visitors.dailyVisits[day] || 0);
          const nextVal = Math.max(prev, Number(cnt || 0));
          if (nextVal > prev) {
            this.data.visitors.dailyVisits[day] = nextVal;
            changed = true;
          }
        }
        if (!this.data.visitors.dailyPageViews) this.data.visitors.dailyPageViews = {};
        const cloudPvDaily = adm.visitors.dailyPageViews || {};
        for (const [day, cnt] of Object.entries(cloudPvDaily)) {
          const prev = Number(this.data.visitors.dailyPageViews[day] || 0);
          const nextVal = Math.max(prev, Number(cnt || 0));
          if (nextVal > prev) {
            this.data.visitors.dailyPageViews[day] = nextVal;
            changed = true;
          }
        }
        if (!this.data.visitors.uniqueVisitorKeys) this.data.visitors.uniqueVisitorKeys = [];
        if (Array.isArray(adm.visitors.uniqueVisitorKeys)) {
          const uniqSet = new Set(this.data.visitors.uniqueVisitorKeys);
          for (const k of adm.visitors.uniqueVisitorKeys) {
            if (typeof k === "string" && k && !uniqSet.has(k)) {
              uniqSet.add(k);
              this.data.visitors.uniqueVisitorKeys.push(k);
              changed = true;
            }
          }
          if (this.data.visitors.uniqueVisitorKeys.length > 25000) {
            this.data.visitors.uniqueVisitorKeys = this.data.visitors.uniqueVisitorKeys.slice(-25000);
          }
        }
        const sumDaily = Object.values(this.data.visitors.dailyVisits).reduce(
          (acc, n) => acc + Number(n || 0),
          0
        );
        const cloudTotal = Number(adm.visitors.totalVisits || 0);
        const mergedTotal = Math.max(this.data.visitors.totalVisits, cloudTotal, sumDaily);
        if (mergedTotal !== this.data.visitors.totalVisits) {
          this.data.visitors.totalVisits = mergedTotal;
          changed = true;
        }

        const sumPvDaily = Object.values(this.data.visitors.dailyPageViews).reduce(
          (acc, n) => acc + Number(n || 0),
          0
        );
        const mergedPv = Math.max(
          Number(this.data.visitors.totalPageViews || 0),
          Number(adm.visitors.totalPageViews || 0),
          sumPvDaily,
          mergedTotal
        );
        if (mergedPv !== this.data.visitors.totalPageViews) {
          this.data.visitors.totalPageViews = mergedPv;
          changed = true;
        }

        const mergedUniq = Math.max(
          Number(this.data.visitors.uniqueVisitorsCount || 0),
          Number(adm.visitors.uniqueVisitorsCount || 0),
          this.data.visitors.uniqueVisitorKeys.length
        );
        if (mergedUniq !== this.data.visitors.uniqueVisitorsCount) {
          this.data.visitors.uniqueVisitorsCount = mergedUniq;
          changed = true;
        }
      }

      if (adm.apkStats && typeof adm.apkStats === "object") {
        const dlIds = new Set(this.data.apkStats.recentDownloads.map((r) => r.id));
        if (Array.isArray(adm.apkStats.recentDownloads)) {
          for (const ev of adm.apkStats.recentDownloads) {
            if (ev?.id && !dlIds.has(ev.id)) {
              dlIds.add(ev.id);
              this.data.apkStats.recentDownloads.push(ev);
              changed = true;
            }
          }
        }
        if (Array.isArray(adm.apkStats.uniqueDownloaders)) {
          const uniqSet = new Set(this.data.apkStats.uniqueDownloaders);
          for (const h of adm.apkStats.uniqueDownloaders) {
            if (typeof h === "string" && h && !uniqSet.has(h)) {
              uniqSet.add(h);
              this.data.apkStats.uniqueDownloaders.push(h);
              changed = true;
            }
          }
        }
        const maxTotal = Math.max(
          this.data.apkStats.totalDownloads,
          Number(adm.apkStats.totalDownloads || 0),
          this.data.apkStats.recentDownloads.length
        );
        if (maxTotal !== this.data.apkStats.totalDownloads) {
          this.data.apkStats.totalDownloads = maxTotal;
          changed = true;
        }
      }
    }

    if (Array.isArray(params.apkEvents) && params.apkEvents.length > 0) {
      const dlIds = new Set(this.data.apkStats.recentDownloads.map((r) => r.id));
      for (const ev of params.apkEvents) {
        if (!ev?.id || dlIds.has(ev.id)) continue;
        dlIds.add(ev.id);
        this.data.apkStats.recentDownloads.push({
          id: ev.id,
          source: ev.source || "direct",
          apkUrl: ev.apkUrl || this.data.settings.apkDownloadUrl || "",
          maskedIp: "cloud-event",
          timestamp: Number(ev.timestamp) || Date.now(),
        });
        this.data.apkStats.totalDownloads = Math.max(
          this.data.apkStats.totalDownloads + 1,
          this.data.apkStats.recentDownloads.length
        );
        mergedEvents += 1;
        changed = true;
      }
      this.data.apkStats.recentDownloads.sort((a, b) => b.timestamp - a.timestamp);
      if (this.data.apkStats.recentDownloads.length > 200) {
        this.data.apkStats.recentDownloads = this.data.apkStats.recentDownloads.slice(0, 200);
      }
    }

    if (Array.isArray(params.siteVisits) && params.siteVisits.length > 0) {
      if (!this.data.visitors.uniqueVisitorKeys) this.data.visitors.uniqueVisitorKeys = [];
      if (!this.data.visitors.dailyPageViews) this.data.visitors.dailyPageViews = {};
      if (typeof this.data.visitors.totalPageViews !== "number") {
        this.data.visitors.totalPageViews = this.data.visitors.totalVisits;
      }
      if (typeof this.data.visitors.uniqueVisitorsCount !== "number") {
        this.data.visitors.uniqueVisitorsCount = this.data.visitors.uniqueVisitorKeys.length;
      }

      for (const v of params.siteVisits as Array<{
        id: string;
        day: string;
        visitorId?: string;
        eventType?: string;
        timestamp: number;
      }>) {
        if (!v?.id || !v?.day) continue;
        const visitorKey = typeof v.visitorId === "string" && v.visitorId.trim() ? v.visitorId.trim() : v.id;
        const seenToday = this.data.visitors.seenVisitorKeys[v.day] || [];
        if (!seenToday.includes(visitorKey)) {
          seenToday.push(visitorKey);
          if (seenToday.length > 10000) seenToday.shift();
          this.data.visitors.seenVisitorKeys[v.day] = seenToday;
          this.data.visitors.totalVisits += 1;
          this.data.visitors.dailyVisits[v.day] = (this.data.visitors.dailyVisits[v.day] || 0) + 1;
          this.data.visitors.totalPageViews += 1;
          this.data.visitors.dailyPageViews[v.day] =
            (this.data.visitors.dailyPageViews[v.day] || 0) + 1;
          if (!this.data.visitors.uniqueVisitorKeys.includes(visitorKey)) {
            this.data.visitors.uniqueVisitorKeys.push(visitorKey);
            if (this.data.visitors.uniqueVisitorKeys.length > 25000) {
              this.data.visitors.uniqueVisitorKeys.shift();
            }
            this.data.visitors.uniqueVisitorsCount += 1;
          }
          mergedEvents += 1;
          changed = true;
        }
      }
    }

    if (deletedSet.size > 0) {
      const prevLen = this.data.ads.length;
      this.data.ads = this.data.ads.filter(
        (a) => a && typeof a.id === "string" && !deletedSet.has(a.id)
      );
      const nextDeleted = Array.from(deletedSet).slice(-300);
      const prevDeleted = this.data.deletedAdIds || [];
      if (
        this.data.ads.length !== prevLen ||
        nextDeleted.length !== prevDeleted.length ||
        nextDeleted.some((id, idx) => prevDeleted[idx] !== id)
      ) {
        this.data.deletedAdIds = nextDeleted;
        changed = true;
      }
    }

    if (changed) {
      await this.schedulePersist();
    }

    return { restoredConfig, mergedEvents };
  }

  async recordApkDownload(params: {
    visitorHash: string;
    source: ApkDownloadSource;
    apkUrl: string;
    maskedIp: string;
  }) {
    const stats = this.data.apkStats;
    stats.totalDownloads += 1;
    if (params.visitorHash && !stats.uniqueDownloaders.includes(params.visitorHash)) {
      stats.uniqueDownloaders.push(params.visitorHash);
      if (stats.uniqueDownloaders.length > 5000) {
        stats.uniqueDownloaders.shift();
      }
    }
    stats.recentDownloads.unshift({
      id: `apk_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      source: params.source,
      apkUrl: params.apkUrl,
      maskedIp: params.maskedIp,
      timestamp: Date.now(),
    });
    if (stats.recentDownloads.length > 200) {
      stats.recentDownloads = stats.recentDownloads.slice(0, 200);
    }
    await this.schedulePersist();
  }
}

export const store = new ViloStore();
