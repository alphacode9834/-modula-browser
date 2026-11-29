export type ModuleCategory = 'performance' | 'interface' | 'customization' | 'tools';

export type ModuleId =
  // Performance & Privacy (15)
  | 'ad-tracker-shield'
  | 'https-upgrade'
  | 'cookie-banner-zap'
  | 'script-lite'
  | 'image-lazy'
  | 'tab-freezer'
  | 'crypto-miner-block'
  | 'fingerprint-guard'
  | 'referrer-strip'
  | 'autoplay-block'
  | 'popup-blocker'
  | 'amp-bypass'
  | 'dns-prefetch-trim'
  | 'memory-trimmer'
  | 'annoyance-shield'
  // Interface & Layout (15)
  | 'bottom-omnibox'
  | 'multi-tab-strip'
  | 'speed-dial'
  | 'gesture-bar'
  | 'floating-fab'
  | 'qr-share'
  | 'reading-progress-bar'
  | 'scroll-to-top-btn'
  | 'compact-status-bar'
  | 'sticky-header-hide'
  | 'pull-to-refresh'
  | 'tab-audio-mute'
  | 'volume-key-scroll'
  | 'landscape-split-bar'
  | 'quick-home-pill'
  // Customization & Visuals (15)
  | 'theme-engine'
  | 'force-dark-web'
  | 'reader-mode'
  | 'custom-css-injector'
  | 'blue-light-filter'
  | 'high-contrast-web'
  | 'grayscale-focus'
  | 'dyslexia-font'
  | 'reduce-motion'
  | 'hide-web-images'
  | 'oled-dimmer'
  | 'link-underline-force'
  | 'serif-article-font'
  | 'hide-social-feeds'
  | 'rounded-media-cards'
  // Power Tools (15)
  | 'quick-find'
  | 'privacy-vault'
  | 'desktop-ua'
  | 'download-shelf'
  | 'extension-engine'
  | 'page-translator'
  | 'anti-copy-unlock'
  | 'url-param-cleaner'
  | 'password-reveal'
  | 'page-word-counter'
  | 'dev-console-lite'
  | 'print-pdf-export'
  | 'pip-video-boost'
  | 'link-domain-badges'
  | 'autofill-guard';

export type ExtensionCategory = 'privacy' | 'reading' | 'media' | 'utility' | 'developer';

export interface BrowserExtension {
  id: string;
  name: string;
  category: ExtensionCategory;
  author: string;
  rating: string;
  description: string;
  version: string;
  latestVersion: string;
  installed: boolean;
  enabled: boolean;
  builtIn?: boolean;
  source?: 'modula' | 'chrome-web-store' | 'admin';
  chromeStoreId?: string;
  storeUrl?: string;
  script: string;
}

export interface BrowserModuleDefinition {
  id: ModuleId;
  name: string;
  category: ModuleCategory;
  shortDesc: string;
  chromiumLayer: string;
  /** Additional cold start overhead in milliseconds when enabled */
  startupMs: number;
  /** Additional base RAM usage in MB when enabled */
  ramMb: number;
  /** Compiled APK footprint in MB when included (stripped via R8 when disabled) */
  apkMb: number;
  /** Impact on average web page load time in ms (negative = faster browsing!) */
  pageLoadDeltaMs: number;
  /** Gradle BuildConfig flag name */
  buildFlag: string;
  /** Installed module version for in-app module update manager */
  version: string;
  /** Latest available module version */
  latestVersion: string;
  /** Optional lightweight JS/CSS runtime hook injected on real webpages in Android WebView */
  runtimeScript?: string;
}

export type PresetId = 'bare-metal' | 'balanced' | 'max-custom' | 'minimal-focus';

export type SearchEngineId = 'duckduckgo' | 'google' | 'brave' | 'startpage' | 'kagi';

export type BrowserThemeMode = 'light' | 'sepia' | 'graphite' | 'midnight' | 'amoled';

export type CornerRadiusPreset = 'sharp' | 'balanced' | 'pill';

export type DensityPreset = 'compact' | 'standard' | 'comfortable';

export type TargetPlatform = 'android' | 'windows' | 'linux';

export type TargetArch = 'universal' | 'amd64' | 'arm64' | 'x86';

export type StudioView = 'modules' | 'customize' | 'benchmark' | 'apk-code';

export interface SpeedDialShortcut {
  id: string;
  title: string;
  url: string;
  accent: string;
  letter: string;
}

export interface BrowserConfig {
  appName: string;
  packageId: string;
  targetPlatform: TargetPlatform;
  targetArch?: TargetArch;
  searchEngine: SearchEngineId;
  enabledModules: Record<ModuleId, boolean>;
  themeMode: BrowserThemeMode;
  accentColor: string;
  cornerRadius: CornerRadiusPreset;
  density: DensityPreset;
  fontScale: number;
  customCss: string;
  shortcuts: SpeedDialShortcut[];
}

export interface BrowserMetrics {
  coldStartMs: number;
  baseRamMb: number;
  apkSizeMb: number;
  avgPageLoadMs: number;
  enabledCount: number;
  totalCount: number;
  /** Savings compared to having all customization modules enabled */
  startupSavedMs: number;
  ramSavedMb: number;
  apkSavedMb: number;
  speedRating: 'Ultra-Fast' | 'Fast' | 'Balanced' | 'Feature-Heavy';
}

export interface TabIsland {
  id: string;
  name: string;
  color: string;
  collapsed: boolean;
}

export interface BrowserTab {
  id: string;
  title: string;
  url: string;
  history: string[];
  historyIndex: number;
  frozen?: boolean;
  pinned?: boolean;
  islandId?: string | null;
}

export interface HistoryEntry {
  id: string;
  title: string;
  url: string;
  visitedAt: number | string;
}

export interface DownloadItem {
  id: string;
  filename: string;
  sizeLabel: string;
  progress: number;
  status: 'downloading' | 'completed';
}

export interface BenchmarkStageResult {
  id: string;
  label: string;
  customMs: number;
  bareMetalMs: number;
  stockChromeMs: number;
}

export interface BenchmarkReport {
  timestamp: string;
  stages: BenchmarkStageResult[];
  totalCustomMs: number;
  totalBareMetalMs: number;
  totalStockChromeMs: number;
  speedupVsStockPct: number;
}

export interface DemoPage {
  url: string;
  domain: string;
  title: string;
  subtitle: string;
  author: string;
  readTime: string;
  trackerCount: number;
  adBannerText: string;
  sections: Array<{
    heading: string;
    body: string;
  }>;
  downloadSample?: {
    filename: string;
    sizeLabel: string;
  };
}
