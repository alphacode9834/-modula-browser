import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  BookOpen,
  CheckCircle2,
  Clock,
  CloudDownload,
  Download,
  ExternalLink,
  Flame,
  FolderPlus,
  GripVertical,
  HardDrive,
  Home,
  Languages,
  Layers,
  Loader2,
  Lock,
  Maximize2,
  Minimize2,
  Monitor,
  Pin,
  Plus,
  Puzzle,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Search,
  Settings,
  Share2,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Star,
  Store,
  Trash2,
  X,
} from 'lucide-react';
import {
  BROWSER_MODULES,
  DEMO_PAGES,
  EXTENSION_CATEGORIES,
  SEARCH_ENGINES,
} from '../data/modules';
import type {
  BrowserConfig,
  BrowserExtension,
  BrowserMetrics,
  BrowserTab,
  BrowserThemeMode,
  DownloadItem,
  ExtensionCategory,
  HistoryEntry,
  ModuleCategory,
  ModuleId,
  SearchEngineId,
  TabIsland,
} from '../types/browser';
import { resolveNavigationInput } from '../utils/browserEngine';
import { resolvePlatformTarget } from '../utils/desktopGenerator';
import { MODULA_LAUNCHER_ICON_PNG_B64 } from '../utils/modulaIconData';
import {
  BROWSER_RELEASE_UPDATE,
  buildChromeStoreFallbackPackage,
  buildRegistryManifest,
  calculateModuleSizeKb,
  calculateStorageSummary,
  getRegistryExtensionPackage,
  getRegistryModulePackage,
  parseChromeStoreId,
  type BrowserReleaseUpdate,
  type RegistryManifest,
} from '../utils/onlineRegistry';

interface LiveBrowserPreviewProps {
  config: BrowserConfig;
  metrics: BrowserMetrics;
  isFullscreen: boolean;
  cloudBuilderUrl?: string;
  onToggleFullscreen: () => void;
  onToggleModule?: (id: ModuleId) => void;
}

function createInitialTab(): BrowserTab {
  return {
    id: 'tab-1',
    title: 'New Tab',
    url: 'modula://start',
    history: ['modula://start'],
    historyIndex: 0,
    frozen: false,
  };
}

function highlightMatches(text: string, query: string): React.ReactNode {
  const clean = query.trim();
  if (!clean) return text;
  const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const parts = text.split(new RegExp(`(${escaped})`, 'gi'));
  return parts.map((part, idx) =>
    part.toLowerCase() === clean.toLowerCase() ? (
      <mark key={idx} className="bg-[#FDE047] text-[#0F172A] rounded-xs px-0.5">
        {part}
      </mark>
    ) : (
      part
    )
  );
}

const BROWSER_UI_VERSION_KEY = 'modula_preview_ui_version_v1';
const PREVIEW_BOOKMARKS_KEY = 'modula_preview_bookmarks_v1';
const PREVIEW_EXTENSIONS_KEY = 'modula_preview_extensions_v1';
const PREVIEW_HISTORY_KEY = 'modula_preview_history_v1';
const ISLAND_COLORS = ['#2563EB', '#059669', '#D97706', '#7C3AED', '#DC2626', '#0891B2'];

interface SavedBookmarkItem {
  id: string;
  title: string;
  url: string;
  accent: string;
  letter: string;
}

const THEME_OPTIONS: Array<{ id: BrowserThemeMode; label: string; swatch: string }> = [
  { id: 'light', label: 'Light', swatch: '#FFFFFF' },
  { id: 'sepia', label: 'Warm Paper', swatch: '#F5EFE2' },
  { id: 'graphite', label: 'Graphite', swatch: '#0F172A' },
  { id: 'midnight', label: 'Midnight', swatch: '#0B132B' },
  { id: 'amoled', label: 'AMOLED', swatch: '#000000' },
];

export function LiveBrowserPreview({
  config,
  metrics,
  isFullscreen,
  cloudBuilderUrl,
  onToggleFullscreen,
  onToggleModule,
}: LiveBrowserPreviewProps) {
  const m = config.enabledModules;
  const platformTarget = useMemo(() => resolvePlatformTarget(config), [config]);
  const isDesktopTarget = config.targetPlatform === 'windows' || config.targetPlatform === 'linux';

  const [tabs, setTabs] = useState<BrowserTab[]>([createInitialTab()]);
  const [islands, setIslands] = useState<TabIsland[]>([]);
  const [closedTabs, setClosedTabs] = useState<Array<{ title: string; url: string; islandId?: string | null }>>([]);
  const [dragTabId, setDragTabId] = useState<string | null>(null);
  const [dropTargetTabId, setDropTargetTabId] = useState<string | null>(null);
  const [dropTargetIslandId, setDropTargetIslandId] = useState<string | null>(null);
  const [activeTabId, setActiveTabId] = useState<string>('tab-1');
  const [addressInput, setAddressInput] = useState<string>('');
  const [isLoading, setIsLoading] = useState(false);
  const [readerActive, setReaderActive] = useState(false);
  const [desktopModeActive, setDesktopModeActive] = useState(false);
  const [findBarOpen, setFindBarOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [tabTrayOpen, setTabTrayOpen] = useState(false);
  const [downloadsOpen, setDownloadsOpen] = useState(false);
  const [downloads, setDownloads] = useState<DownloadItem[]>([]);
  const [fabMenuOpen, setFabMenuOpen] = useState(false);
  const [burnMessage, setBurnMessage] = useState<string | null>(null);
  const [omniboxFocused, setOmniboxFocused] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<
    'general' | 'bookmarks' | 'history' | 'modules' | 'store' | 'updates'
  >('general');
  const [localThemeOverride, setLocalThemeOverride] = useState<BrowserThemeMode | null>(null);
  const [localSearchOverride, setLocalSearchOverride] = useState<SearchEngineId | null>(null);
  const [localFontOverride, setLocalFontOverride] = useState<number | null>(null);
  const [localBottomOverride, setLocalBottomOverride] = useState<boolean | null>(null);
  const [updateProgressPct, setUpdateProgressPct] = useState<number>(0);
  const [updateStageLabel, setUpdateStageLabel] = useState<string | null>(null);
  const [savedBookmarks, setSavedBookmarks] = useState<SavedBookmarkItem[]>(() => {
    try {
      const raw = window.localStorage.getItem(PREVIEW_BOOKMARKS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore
    }
    return [];
  });
  const [browsingHistory, setBrowsingHistory] = useState<HistoryEntry[]>(() => {
    try {
      const raw = window.localStorage.getItem(PREVIEW_HISTORY_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore
    }
    return [];
  });
  const [bookmarkTitleInput, setBookmarkTitleInput] = useState('');
  const [bookmarkUrlInput, setBookmarkUrlInput] = useState('');
  const [cookieDismissedUrls, setCookieDismissedUrls] = useState<Record<string, boolean>>({});
  const [browserVersion, setBrowserVersion] = useState<string>(() => {
    try {
      const saved = window.localStorage.getItem(BROWSER_UI_VERSION_KEY);
      return saved && /^\d+\.\d+\.\d+/.test(saved) ? saved : '2.0.0';
    } catch {
      return '2.0.0';
    }
  });
  const [availableRelease, setAvailableRelease] = useState<BrowserReleaseUpdate | null>(null);
  const [isUpdatingBrowser, setIsUpdatingBrowser] = useState(false);
  const [registryManifest, setRegistryManifest] = useState<RegistryManifest | null>(null);
  const [isLoadingCatalog, setIsLoadingCatalog] = useState(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [fetchingIds, setFetchingIds] = useState<Record<string, boolean>>({});
  const [moduleVersions, setModuleVersions] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    for (const mod of BROWSER_MODULES) init[mod.id] = mod.version;
    return init;
  });
  const [moduleSearch, setModuleSearch] = useState('');
  const [moduleFilter, setModuleFilter] = useState<'all' | 'installed' | 'available' | ModuleCategory>('all');
  const [storeSearch, setStoreSearch] = useState('');
  const [storeCategory, setStoreCategory] = useState<'all' | ExtensionCategory>('all');
  const [storeSourceFilter, setStoreSourceFilter] = useState<'all' | 'chrome-web-store' | 'modula'>('all');
  const [chromeStoreInput, setChromeStoreInput] = useState('');
  const [isFetchingChromeExt, setIsFetchingChromeExt] = useState(false);
  // Start with ZERO pre-installed extensions unless user already installed some in localStorage
  const [installedExtensions, setInstalledExtensions] = useState<BrowserExtension[]>(() => {
    try {
      const raw = window.localStorage.getItem(PREVIEW_EXTENSIONS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore
    }
    return [];
  });
  const [customExtName, setCustomExtName] = useState('');
  const [customExtCode, setCustomExtCode] = useState('');
  const [updateCheckStatus, setUpdateCheckStatus] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const isAuroraUi = browserVersion !== '2.0.0';
  const hasBrowserUpdate =
    availableRelease !== null && availableRelease.latestVersion !== browserVersion;

  useEffect(() => {
    try {
      window.localStorage.setItem(PREVIEW_BOOKMARKS_KEY, JSON.stringify(savedBookmarks));
    } catch {
      // ignore storage error
    }
  }, [savedBookmarks]);

  useEffect(() => {
    try {
      window.localStorage.setItem(PREVIEW_EXTENSIONS_KEY, JSON.stringify(installedExtensions));
    } catch {
      // ignore storage error
    }
  }, [installedExtensions]);

  useEffect(() => {
    try {
      window.localStorage.setItem(PREVIEW_HISTORY_KEY, JSON.stringify(browsingHistory));
    } catch {
      // ignore storage error
    }
  }, [browsingHistory]);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => setToastMsg(null), 2400);
  }, []);

  const resolveRegistryEndpoint = useCallback(
    (path: string): string => {
      const workerBase = cloudBuilderUrl?.trim().replace(/\/+$/, '') || '';
      if (typeof window !== 'undefined') {
        const publicMeta =
          document
            .querySelector('meta[name="modula-public-mode"]')
            ?.getAttribute('content')
            ?.trim() === 'true';
        const host = window.location.hostname.toLowerCase();
        const isStaticHost =
          window.location.protocol === 'file:' ||
          publicMeta ||
          host.endsWith('.github.io') ||
          host.endsWith('.bonto.page') ||
          host.endsWith('.pages.dev');
        if (isStaticHost) {
          return workerBase ? `${workerBase}/registry${path}` : '';
        }
        return `/api/registry${path}`;
      }
      return workerBase ? `${workerBase}/registry${path}` : '';
    },
    [cloudBuilderUrl]
  );

  const fetchOnlineManifest = useCallback(async () => {
    setIsLoadingCatalog(true);
    setCatalogError(null);
    const endpoint = resolveRegistryEndpoint('/manifest');
    try {
      if (endpoint) {
        const res = await fetch(endpoint, { cache: 'no-store' });
        if (!res.ok) throw new Error(`Registry HTTP ${res.status}`);
        const data = (await res.json()) as RegistryManifest;
        setRegistryManifest(data);
        setAvailableRelease(data.release);
        return data;
      }
      // Standalone file:// fallback when no remote worker URL is configured
      const fallback = buildRegistryManifest();
      setRegistryManifest(fallback);
      setAvailableRelease(fallback.release);
      return fallback;
    } catch {
      const fallback = buildRegistryManifest();
      setRegistryManifest(fallback);
      setAvailableRelease(fallback.release);
      setCatalogError('Using cached registry index (remote server unreachable).');
      return fallback;
    } finally {
      setIsLoadingCatalog(false);
    }
  }, [resolveRegistryEndpoint]);

  // Check online registry for available browser updates on mount
  useEffect(() => {
    let active = true;
    const endpoint = resolveRegistryEndpoint('/browser-update');
    if (endpoint) {
      fetch(endpoint, { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((rel: BrowserReleaseUpdate | null) => {
          if (active && rel) setAvailableRelease(rel);
        })
        .catch(() => {
          if (active) setAvailableRelease(BROWSER_RELEASE_UPDATE);
        });
    } else {
      setAvailableRelease(BROWSER_RELEASE_UPDATE);
    }
    return () => {
      active = false;
    };
  }, [resolveRegistryEndpoint]);

  // Lazy-fetch the online catalog only when user opens Modules, Ext Store, or Updates
  useEffect(() => {
    if (
      settingsOpen &&
      (settingsTab === 'modules' || settingsTab === 'store' || settingsTab === 'updates') &&
      !registryManifest &&
      !isLoadingCatalog
    ) {
      void fetchOnlineManifest();
    }
  }, [settingsOpen, settingsTab, registryManifest, isLoadingCatalog, fetchOnlineManifest]);

  const handleFetchAndInstallModule = async (modId: ModuleId, modName: string, isUpdate = false) => {
    setFetchingIds((prev) => ({ ...prev, [`mod:${modId}`]: true }));
    try {
      const endpoint = resolveRegistryEndpoint(`/modules/${encodeURIComponent(modId)}`);
      let pkg = getRegistryModulePackage(modId);
      if (endpoint) {
        const res = await fetch(endpoint, { cache: 'no-store' });
        if (res.ok) {
          pkg = await res.json();
        }
      }
      if (!pkg) throw new Error('Module package unavailable');
      setModuleVersions((prev) => ({ ...prev, [modId]: pkg!.latestVersion }));
      if (!isUpdate && onToggleModule && !m[modId]) {
        onToggleModule(modId);
      }
      showToast(
        isUpdate
          ? `Fetched & updated ${modName} to v${pkg.latestVersion}`
          : `Fetched ${modName} (${pkg.sizeKb.toFixed(1)} KB) from online`
      );
    } catch {
      showToast(`Failed to fetch ${modName} from online registry`);
    } finally {
      setFetchingIds((prev) => ({ ...prev, [`mod:${modId}`]: false }));
    }
  };

  const handleUninstallModule = (modId: ModuleId, modName: string) => {
    if (onToggleModule && m[modId]) {
      onToggleModule(modId);
      const freedKb = calculateModuleSizeKb(modId);
      showToast(`Uninstalled ${modName} (freed ${freedKb.toFixed(1)} KB)`);
    }
  };

  const handleFetchAndInstallExtension = async (extId: string, extName: string, isUpdate = false) => {
    setFetchingIds((prev) => ({ ...prev, [`ext:${extId}`]: true }));
    try {
      const endpoint = resolveRegistryEndpoint(`/extensions/${encodeURIComponent(extId)}`);
      let pkg = getRegistryExtensionPackage(extId);
      if (endpoint) {
        const res = await fetch(endpoint, { cache: 'no-store' });
        if (res.ok) {
          pkg = await res.json();
        }
      }
      if (!pkg) throw new Error('Extension package unavailable');
      const hydrated: BrowserExtension = {
        id: pkg.id,
        name: pkg.name,
        category: pkg.category,
        author: pkg.author,
        rating: pkg.rating,
        description: pkg.description,
        version: pkg.latestVersion,
        latestVersion: pkg.latestVersion,
        installed: true,
        enabled: true,
        builtIn: pkg.builtIn,
        source: pkg.source,
        chromeStoreId: pkg.chromeStoreId,
        storeUrl: pkg.storeUrl,
        script: pkg.script,
      };
      setInstalledExtensions((prev) => {
        const exists = prev.some((x) => x.id === hydrated.id);
        return exists
          ? prev.map((x) => (x.id === hydrated.id ? { ...hydrated, enabled: x.enabled } : x))
          : [hydrated, ...prev];
      });
      showToast(
        isUpdate
          ? `Fetched & updated ${extName} to v${pkg.latestVersion}`
          : `Fetched ${extName} (${pkg.sizeKb.toFixed(1)} KB) from store`
      );
    } catch {
      showToast(`Failed to fetch ${extName} from online store`);
    } finally {
      setFetchingIds((prev) => ({ ...prev, [`ext:${extId}`]: false }));
    }
  };

  const handleInstallChromeExtensionByInput = async () => {
    const chromeId = parseChromeStoreId(chromeStoreInput);
    if (!chromeId) {
      showToast('Paste a Chrome Web Store URL or 32-char extension ID');
      return;
    }
    setIsFetchingChromeExt(true);
    try {
      const endpoint = resolveRegistryEndpoint(`/chrome-ext/${chromeId}`);
      let pkg = getRegistryExtensionPackage(chromeId);
      if (endpoint) {
        const res = await fetch(endpoint, { cache: 'no-store' });
        if (res.ok) {
          pkg = await res.json();
        }
      }
      if (!pkg) {
        pkg = buildChromeStoreFallbackPackage(chromeId);
      }
      const hydrated: BrowserExtension = {
        id: pkg.id,
        name: pkg.name,
        category: pkg.category,
        author: pkg.author,
        rating: pkg.rating,
        description: pkg.description,
        version: pkg.latestVersion,
        latestVersion: pkg.latestVersion,
        installed: true,
        enabled: true,
        builtIn: false,
        source: 'chrome-web-store',
        chromeStoreId: chromeId,
        storeUrl: pkg.storeUrl,
        script: pkg.script,
      };
      setInstalledExtensions((prev) => [
        hydrated,
        ...prev.filter((x) => x.id !== hydrated.id),
      ]);
      setChromeStoreInput('');
      showToast(`Fetched Chrome extension: ${hydrated.name} (${pkg.sizeKb.toFixed(1)} KB)`);
    } catch {
      showToast('Could not fetch Chrome Web Store extension');
    } finally {
      setIsFetchingChromeExt(false);
    }
  };

  const handleApplyBrowserUpdate = async () => {
    setIsUpdatingBrowser(true);
    setUpdateProgressPct(18);
    setUpdateStageLabel('Checking signed release & syncing module scripts...');
    try {
      const endpoint = resolveRegistryEndpoint('/browser-update');
      let release = availableRelease ?? BROWSER_RELEASE_UPDATE;
      if (endpoint) {
        const res = await fetch(endpoint, { cache: 'no-store' });
        if (res.ok) {
          release = (await res.json()) as BrowserReleaseUpdate;
        }
      }
      setUpdateProgressPct(58);
      setUpdateStageLabel('Downloading in-place package (preserving bookmarks, history & islands)...');
      await new Promise((r) => window.setTimeout(r, 320));
      setUpdateProgressPct(92);
      setUpdateStageLabel('Applying in-place update without reinstalling...');
      await new Promise((r) => window.setTimeout(r, 260));
      setAvailableRelease(release);
      setBrowserVersion(release.latestVersion);
      try {
        window.localStorage.setItem(BROWSER_UI_VERSION_KEY, release.latestVersion);
      } catch {
        // ignore storage error
      }
      setUpdateProgressPct(100);
      setUpdateStageLabel(null);
      setUpdateCheckStatus(
        `Updated in-place to v${release.latestVersion} (${release.releaseName}) — all bookmarks, history, and Tab Islands preserved.`
      );
      showToast(`In-place update applied: v${release.latestVersion}`);
    } catch {
      setUpdateStageLabel(null);
      setUpdateProgressPct(0);
      showToast('Could not download browser update');
    } finally {
      setIsUpdatingBrowser(false);
    }
  };

  const storageSummary = useMemo(
    () => calculateStorageSummary(m, installedExtensions),
    [m, installedExtensions]
  );

  // Clear preview-only overrides when studio config changes
  useEffect(() => {
    setLocalThemeOverride(null);
  }, [config.themeMode]);
  useEffect(() => {
    setLocalSearchOverride(null);
  }, [config.searchEngine]);
  useEffect(() => {
    setLocalFontOverride(null);
  }, [config.fontScale]);
  useEffect(() => {
    setLocalBottomOverride(null);
  }, [m['bottom-omnibox']]);

  const activeTab = tabs.find((t) => t.id === activeTabId) ?? tabs[0];
  const activeSearchEngine = localSearchOverride ?? config.searchEngine;
  const activeFontScale = localFontOverride ?? (m['theme-engine'] ? config.fontScale : 100);
  const isBottomOmnibox = isDesktopTarget ? false : (localBottomOverride ?? m['bottom-omnibox']);

  const displayAddressValue = useMemo(() => {
    if (omniboxFocused || activeTab.url === 'modula://start') {
      return addressInput;
    }
    return activeTab.url.replace(/^https?:\/\//i, '');
  }, [omniboxFocused, activeTab.url, addressInput]);

  // Keep address bar text synced with active tab URL
  useEffect(() => {
    setAddressInput(activeTab.url === 'modula://start' ? '' : activeTab.url);
  }, [activeTab.id, activeTab.url]);

  // If a module is disabled while its drawer/mode is open, gracefully reset that UI state
  useEffect(() => {
    if (!m['reader-mode']) setReaderActive(false);
    if (!m['quick-find']) {
      setFindBarOpen(false);
      setFindQuery('');
    }
    if (!m['multi-tab-strip']) {
      setTabTrayOpen(false);
      setTabs((prev) => (prev.length > 1 ? [prev.find((t) => t.id === activeTabId) ?? prev[0]] : prev));
    }
    if (!m['download-shelf']) setDownloadsOpen(false);
    if (!m['floating-fab']) setFabMenuOpen(false);
    if (!m['desktop-ua']) setDesktopModeActive(false);
  }, [m, activeTabId]);

  const effectiveTheme = localThemeOverride ?? (m['theme-engine'] ? config.themeMode : 'light');
  const effectiveAccent = m['theme-engine'] ? config.accentColor : '#2563EB';
  const effectiveRadius = !m['theme-engine']
    ? 'rounded-lg'
    : config.cornerRadius === 'sharp'
      ? 'rounded-sm'
      : config.cornerRadius === 'pill'
        ? 'rounded-full'
        : 'rounded-xl';

  const densityPad = !m['theme-engine']
    ? 'py-2 px-2.5'
    : config.density === 'compact'
      ? 'py-1.5 px-2'
      : config.density === 'comfortable'
        ? 'py-3 px-3.5'
        : 'py-2 px-2.5';

  const activeEnabledExtensions = useMemo(
    () => (m['extension-engine'] ? installedExtensions.filter((e) => e.enabled) : []),
    [m, installedExtensions]
  );

  const activeExtIds = useMemo(
    () => new Set(activeEnabledExtensions.map((e) => e.id)),
    [activeEnabledExtensions]
  );

  const isAdShieldActive =
    Boolean(m['ad-tracker-shield']) ||
    activeExtIds.has('cws-cjpalhdlnbpafiamejdnhcphjbkeiagm') ||
    activeExtIds.has('ext-ad-collapse');

  const isCookieZapActive =
    Boolean(m['cookie-banner-zap']) || activeExtIds.has('ext-cookie-reject');

  const isDarkReaderExtActive =
    activeExtIds.has('cws-eimadpbcbfnmbkopoojfekhnkhdbieeh') ||
    activeExtIds.has('ext-dark-invert');

  const isSepiaExtActive = activeExtIds.has('ext-night-sepia');
  const isOutlineExtActive = activeExtIds.has('ext-css-grid-debug');
  const isFocusReadExtActive = activeExtIds.has('ext-bionic-read');

  const chromeBg =
    effectiveTheme === 'amoled'
      ? 'bg-[#000000] text-[#F8FAFC] border-[#1F2937]'
      : effectiveTheme === 'midnight'
        ? 'bg-[#0B132B] text-[#E2E8F0] border-[#1C2541]'
        : effectiveTheme === 'graphite'
          ? 'bg-[#0F172A] text-[#F8FAFC] border-[#1E293B]'
          : effectiveTheme === 'sepia'
            ? 'bg-[#F5EFE2] text-[#2C2416] border-[#DFD4BC]'
            : 'bg-[#FFFFFF] text-[#0F172A] border-[#E4E7EC]';

  const chromeInputBg =
    effectiveTheme === 'amoled'
      ? 'bg-[#111111] text-[#F8FAFC] placeholder:text-[#64748B] border-[#262626]'
      : effectiveTheme === 'midnight'
        ? 'bg-[#16203D] text-[#E2E8F0] placeholder:text-[#94A3B8] border-[#28365A]'
        : effectiveTheme === 'graphite'
          ? 'bg-[#1E293B] text-[#F8FAFC] placeholder:text-[#94A3B8] border-[#334155]'
          : effectiveTheme === 'sepia'
            ? 'bg-[#ECE3D0] text-[#2C2416] placeholder:text-[#786B55] border-[#D8CBB0]'
            : 'bg-[#F1F5F9] text-[#0F172A] placeholder:text-[#64748B] border-[#E2E8F0]';

  const isDarkTheme =
    effectiveTheme === 'graphite' || effectiveTheme === 'midnight' || effectiveTheme === 'amoled';
  const resolvedNav = useMemo(
    () => resolveNavigationInput(activeTab.url, activeSearchEngine),
    [activeTab.url, activeSearchEngine]
  );

  const pageDark =
    resolvedNav.kind === 'start'
      ? isDarkTheme
      : Boolean(m['force-dark-web']) || isDarkReaderExtActive || isDarkTheme;

  const pageSurfaceBg =
    effectiveTheme === 'amoled' && pageDark
      ? 'bg-[#000000] text-[#E5E7EB]'
      : effectiveTheme === 'midnight' && pageDark
        ? 'bg-[#070D1F] text-[#E2E8F0]'
        : pageDark
          ? 'bg-[#0B1120] text-[#E2E8F0]'
          : effectiveTheme === 'sepia'
            ? 'bg-[#FAF6EC] text-[#2C2416]'
            : 'bg-[#FFFFFF] text-[#0F172A]';

  const cardSurfaceCls = pageDark
    ? effectiveTheme === 'midnight'
      ? 'bg-[#111A36] border-[#1F2D52]'
      : 'bg-[#111827] border-[#1F2937]'
    : effectiveTheme === 'sepia'
      ? 'bg-[#F2E9D7] border-[#DFD4BC]'
      : 'bg-[#F8FAFC] border-[#E2E8F0]';

  const currentDemoPage = useMemo(
    () => DEMO_PAGES.find((p) => p.url === resolvedNav.url) ?? null,
    [resolvedNav.url]
  );

  const normalizeBookmarkUrl = (raw: string): string => {
    const trimmed = raw.trim();
    if (!trimmed) return '';
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    return `https://${trimmed}`;
  };

  const isCurrentPageBookmarked = useMemo(() => {
    if (!activeTab.url || activeTab.url === 'modula://start') return false;
    return savedBookmarks.some((b) => b.url.toLowerCase() === activeTab.url.toLowerCase());
  }, [activeTab.url, savedBookmarks]);

  const handleSaveBookmark = (rawTitle: string, rawUrl: string) => {
    const cleanUrl = normalizeBookmarkUrl(rawUrl);
    if (!cleanUrl || cleanUrl.startsWith('modula://')) {
      showToast('Enter a valid website URL to save');
      return;
    }
    let derivedTitle = rawTitle.trim();
    if (!derivedTitle) {
      try {
        derivedTitle = new URL(cleanUrl).hostname.replace(/^www\./, '');
      } catch {
        derivedTitle = cleanUrl.slice(0, 28);
      }
    }
    const letter = (derivedTitle.charAt(0) || 'B').toUpperCase();
    const newItem: SavedBookmarkItem = {
      id: `bm-${Date.now()}`,
      title: derivedTitle,
      url: cleanUrl,
      accent: effectiveAccent,
      letter,
    };
    setSavedBookmarks((prev) => [
      newItem,
      ...prev.filter((b) => b.url.toLowerCase() !== cleanUrl.toLowerCase()),
    ]);
    showToast(`Saved bookmark: ${derivedTitle}`);
  };

  const handleToggleCurrentBookmark = () => {
    if (!activeTab.url || activeTab.url === 'modula://start') {
      setSettingsTab('bookmarks');
      setSettingsOpen(true);
      return;
    }
    if (isCurrentPageBookmarked) {
      setSavedBookmarks((prev) =>
        prev.filter((b) => b.url.toLowerCase() !== activeTab.url.toLowerCase())
      );
      showToast('Removed bookmark');
    } else {
      handleSaveBookmark(activeTab.title || '', activeTab.url);
    }
  };

  const handleDeleteBookmark = (url: string) => {
    setSavedBookmarks((prev) => prev.filter((b) => b.url !== url));
    showToast('Bookmark removed');
  };

  const closeAllOverlays = () => {
    setSettingsOpen(false);
    setTabTrayOpen(false);
    setDownloadsOpen(false);
    setFabMenuOpen(false);
  };

  // Count Find-in-Page matches on active demo page
  const findMatchCount = useMemo(() => {
    const q = findQuery.trim().toLowerCase();
    if (!q || !currentDemoPage) return 0;
    const corpus = [
      currentDemoPage.title,
      currentDemoPage.subtitle,
      ...currentDemoPage.sections.flatMap((s) => [s.heading, s.body]),
    ]
      .join(' ')
      .toLowerCase();
    const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return (corpus.match(new RegExp(escaped, 'gi')) || []).length;
  }, [findQuery, currentDemoPage]);

  const navigateTo = (rawUrl: string) => {
    closeAllOverlays();
    const resolved = resolveNavigationInput(rawUrl, activeSearchEngine);
    setIsLoading(true);
    const loadDelay = Math.max(90, Math.min(480, Math.round(metrics.avgPageLoadMs / 3.5)));

    setTabs((prev) =>
      prev.map((tab) => {
        if (tab.id !== activeTab.id) return tab;
        const nextHistory = tab.history.slice(0, tab.historyIndex + 1);
        if (nextHistory[nextHistory.length - 1] !== resolved.url) {
          nextHistory.push(resolved.url);
        }
        return {
          ...tab,
          url: resolved.url,
          title: resolved.title,
          history: nextHistory,
          historyIndex: nextHistory.length - 1,
          frozen: false,
        };
      })
    );

    if (resolved.url !== 'modula://start') {
      setBrowsingHistory((prev) => [
        {
          id: `hist-${Date.now()}`,
          title: resolved.title,
          url: resolved.url,
          visitedAt: Date.now(),
        },
        ...prev.filter((h) => h.url !== resolved.url).slice(0, 49),
      ]);
    }

    window.setTimeout(() => {
      setIsLoading(false);
    }, loadDelay);
  };

  const handleGoBack = () => {
    closeAllOverlays();
    if (activeTab.historyIndex <= 0) return;
    const prevUrl = activeTab.history[activeTab.historyIndex - 1];
    const resolved = resolveNavigationInput(prevUrl, activeSearchEngine);
    setTabs((prev) =>
      prev.map((tab) =>
        tab.id === activeTab.id
          ? {
              ...tab,
              historyIndex: tab.historyIndex - 1,
              url: resolved.url,
              title: resolved.title,
            }
          : tab
      )
    );
  };

  const handleGoForward = () => {
    closeAllOverlays();
    if (activeTab.historyIndex >= activeTab.history.length - 1) return;
    const nextUrl = activeTab.history[activeTab.historyIndex + 1];
    const resolved = resolveNavigationInput(nextUrl, activeSearchEngine);
    setTabs((prev) =>
      prev.map((tab) =>
        tab.id === activeTab.id
          ? {
              ...tab,
              historyIndex: tab.historyIndex + 1,
              url: resolved.url,
              title: resolved.title,
            }
          : tab
      )
    );
  };

  const handleNewTab = (initialUrl?: string, islandId?: string | null) => {
    closeAllOverlays();
    if (!m['multi-tab-strip']) {
      navigateTo(initialUrl || 'modula://start');
      return;
    }
    const id = `tab-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    const resolved = initialUrl ? resolveNavigationInput(initialUrl, activeSearchEngine) : null;
    const targetUrl = resolved ? resolved.url : 'modula://start';
    const newTab: BrowserTab = {
      id,
      title: resolved ? resolved.title : 'New Tab',
      url: targetUrl,
      history: [targetUrl],
      historyIndex: 0,
      frozen: false,
      pinned: false,
      islandId: islandId ?? null,
    };
    setTabs((prev) => [
      ...prev.map((t) => (m['tab-freezer'] ? { ...t, frozen: true } : t)),
      newTab,
    ]);
    setActiveTabId(id);
  };

  const handleSwitchTab = (id: string) => {
    closeAllOverlays();
    setTabs((prev) =>
      prev.map((t) =>
        t.id === id ? { ...t, frozen: false } : m['tab-freezer'] ? { ...t, frozen: true } : t
      )
    );
    setActiveTabId(id);
  };

  const handleCloseTab = (id: string) => {
    const target = tabs.find((t) => t.id === id);
    if (!target) return;
    if (target.pinned) {
      showToast('Unpin tab before closing');
      return;
    }
    if (target.url !== 'modula://start') {
      setClosedTabs((prev) => [
        { title: target.title, url: target.url, islandId: target.islandId ?? null },
        ...prev.slice(0, 14),
      ]);
    }
    if (tabs.length <= 1) {
      const fresh = createInitialTab();
      setTabs([fresh]);
      setActiveTabId(fresh.id);
      return;
    }
    const remaining = tabs.filter((t) => t.id !== id);
    setTabs(remaining);
    if (activeTabId === id) {
      setActiveTabId(remaining[remaining.length - 1].id);
    }
  };

  const handleReopenClosedTab = useCallback(() => {
    setClosedTabs((prev) => {
      if (prev.length === 0) return prev;
      const [latest, ...rest] = prev;
      const id = `tab-${Date.now()}`;
      const resolved = resolveNavigationInput(latest.url, activeSearchEngine);
      const restored: BrowserTab = {
        id,
        title: latest.title || resolved.title,
        url: resolved.url,
        history: [resolved.url],
        historyIndex: 0,
        frozen: false,
        pinned: false,
        islandId: latest.islandId ?? null,
      };
      setTabs((cur) => [...cur, restored]);
      setActiveTabId(id);
      showToast(`Reopened tab: ${restored.title}`);
      return rest;
    });
  }, [activeSearchEngine, showToast]);

  // Support Ctrl+Shift+T / Cmd+Shift+T to reopen last closed tab
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 't') {
        if (closedTabs.length > 0) {
          e.preventDefault();
          handleReopenClosedTab();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [closedTabs.length, handleReopenClosedTab]);

  const handleTogglePinTab = (id: string) => {
    setTabs((prev) => {
      const updated = prev.map((t) => (t.id === id ? { ...t, pinned: !t.pinned } : t));
      const pinned = updated.filter((t) => t.pinned);
      const regular = updated.filter((t) => !t.pinned);
      return [...pinned, ...regular];
    });
  };

  const handleCreateTabIsland = (tabId?: string) => {
    const targetId = tabId ?? activeTab.id;
    const nextNum = islands.length + 1;
    const newIsland: TabIsland = {
      id: `isl-${Date.now()}-${nextNum}`,
      name: `Island ${nextNum}`,
      color: ISLAND_COLORS[(nextNum - 1) % ISLAND_COLORS.length],
      collapsed: false,
    };
    setIslands((prev) => [...prev, newIsland]);
    setTabs((prev) =>
      prev.map((t) => (t.id === targetId ? { ...t, islandId: newIsland.id } : t))
    );
    showToast(`Created Tab Island "${newIsland.name}" — drag tabs onto it to group`);
  };

  const handleAssignTabToIsland = (tabId: string, islandId: string | null) => {
    setTabs((prev) => prev.map((t) => (t.id === tabId ? { ...t, islandId } : t)));
  };

  const handleToggleIslandCollapse = (islandId: string) => {
    setIslands((prev) =>
      prev.map((isl) => (isl.id === islandId ? { ...isl, collapsed: !isl.collapsed } : isl))
    );
  };

  const handleCloseIsland = (islandId: string) => {
    setTabs((prev) =>
      prev.map((t) => (t.islandId === islandId ? { ...t, islandId: null } : t))
    );
    setIslands((prev) => prev.filter((isl) => isl.id !== islandId));
    showToast('Ungrouped Tab Island');
  };

  const handleReorderTab = (sourceId: string, targetId: string) => {
    if (!sourceId || !targetId || sourceId === targetId) return;
    setTabs((prev) => {
      const fromIdx = prev.findIndex((t) => t.id === sourceId);
      const toIdx = prev.findIndex((t) => t.id === targetId);
      if (fromIdx < 0 || toIdx < 0) return prev;
      const next = [...prev];
      const [moved] = next.splice(fromIdx, 1);
      // Inherit target tab's island if dragged directly onto an island member
      const targetIsland = prev[toIdx]?.islandId ?? null;
      next.splice(toIdx, 0, { ...moved, islandId: targetIsland });
      return next;
    });
  };

  const handleMoveTabByOffset = (tabId: string, delta: number) => {
    setTabs((prev) => {
      const idx = prev.findIndex((t) => t.id === tabId);
      const nextIdx = idx + delta;
      if (idx < 0 || nextIdx < 0 || nextIdx >= prev.length) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(idx, 1);
      copy.splice(nextIdx, 0, moved);
      return copy;
    });
  };

  const handleBurnSession = () => {
    closeAllOverlays();
    const fresh = createInitialTab();
    setTabs([fresh]);
    setIslands([]);
    setClosedTabs([]);
    setBrowsingHistory([]);
    setActiveTabId(fresh.id);
    setDownloads([]);
    setFindQuery('');
    setFindBarOpen(false);
    setReaderActive(false);
    setCookieDismissedUrls({});
    setBurnMessage('Session cookies, history, islands, and tabs wiped.');
    window.setTimeout(() => setBurnMessage(null), 2200);
  };

  const handleTriggerDownload = (filename: string, sizeLabel: string) => {
    const id = `dl-${Date.now()}`;
    setDownloads((prev) => [
      { id, filename, sizeLabel, progress: 35, status: 'downloading' },
      ...prev,
    ]);
    if (m['download-shelf']) {
      setDownloadsOpen(true);
    }
    window.setTimeout(() => {
      setDownloads((prev) =>
        prev.map((d) => (d.id === id ? { ...d, progress: 100, status: 'completed' } : d))
      );
    }, 500);
  };

  const handleOmniboxSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    navigateTo(addressInput);
  };

  // Safe scoped custom CSS injection inside the simulated browser viewport
  const scopedCustomCss = useMemo(() => {
    if (!m['custom-css-injector'] || !config.customCss.trim()) return '';
    // Prefix simple selectors safely under .modula-page-surface
    return `.modula-page-surface { ${config.customCss.replace(/<\/style>/gi, '')} }`;
  }, [m, config.customCss]);

  const omniboxBlock = (
    <div
      className={`border-y first:border-t-0 last:border-b-0 transition-all duration-200 ${chromeBg} ${
        isAuroraUi ? 'px-3 py-2.5 backdrop-blur-md' : densityPad
      }`}
    >
      <form onSubmit={handleOmniboxSubmit} className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={handleGoBack}
          disabled={activeTab.historyIndex <= 0}
          aria-label="Browser Back"
          className={`w-7 h-8 flex items-center justify-center opacity-80 hover:opacity-100 disabled:opacity-30 cursor-pointer shrink-0 transition-colors ${
            isAuroraUi ? 'rounded-xl hover:bg-current/10' : 'rounded-md'
          }`}
        >
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
        </button>

        <div
          className={`flex-1 min-w-0 flex items-center gap-1.5 border transition-all duration-150 ${chromeInputBg} ${
            isAuroraUi
              ? 'h-10 px-3 rounded-2xl shadow-sm ring-1 ring-inset ring-white/5'
              : `h-9 px-2.5 ${effectiveRadius}`
          }`}
          style={
            isAuroraUi && omniboxFocused
              ? { borderColor: effectiveAccent, boxShadow: `0 0 0 2px ${effectiveAccent}26` }
              : undefined
          }
        >
          {activeTab.url.startsWith('https://') && (
            <Lock
              className="w-3 h-3 text-[#16A34A] shrink-0"
              aria-hidden="true"
            />
          )}
          {isAdShieldActive && (
            <span
              title="Ad & Tracker Shield active"
              className="inline-flex items-center gap-0.5 text-[11px] font-mono text-[#16A34A] shrink-0"
            >
              <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
              {currentDemoPage ? (
                <span className="tabular-nums">{currentDemoPage.trackerCount}</span>
              ) : null}
            </span>
          )}
          <label htmlFor="preview-omnibox-input" className="sr-only">
            Address or search bar
          </label>
          <input
            id="preview-omnibox-input"
            type="text"
            value={displayAddressValue}
            onFocus={() => setOmniboxFocused(true)}
            onBlur={() => setOmniboxFocused(false)}
            onChange={(e) => setAddressInput(e.target.value)}
            placeholder={`Search ${SEARCH_ENGINES[activeSearchEngine].name} or URL`}
            className="w-full min-w-0 bg-transparent text-xs font-mono focus:outline-none truncate"
          />
          <button
            type="button"
            onClick={handleToggleCurrentBookmark}
            aria-label={isCurrentPageBookmarked ? 'Remove bookmark' : 'Bookmark page'}
            title={isCurrentPageBookmarked ? 'Saved in Bookmarks' : 'Save Bookmark'}
            style={isCurrentPageBookmarked ? { color: effectiveAccent } : undefined}
            className="opacity-75 hover:opacity-100 cursor-pointer shrink-0"
          >
            <Bookmark
              className="w-3.5 h-3.5"
              fill={isCurrentPageBookmarked ? 'currentColor' : 'none'}
              aria-hidden="true"
            />
          </button>
          <button
            type="button"
            onClick={() => navigateTo(activeTab.url)}
            aria-label="Reload page"
            className="opacity-70 hover:opacity-100 cursor-pointer shrink-0"
          >
            <RotateCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
          </button>
        </div>

        {/* Modular Toolbar Controls */}
        {m['reader-mode'] && currentDemoPage && (
          <button
            type="button"
            onClick={() => setReaderActive((v) => !v)}
            aria-label="Toggle Reader Mode"
            aria-pressed={readerActive}
            style={readerActive ? { backgroundColor: effectiveAccent, color: '#FFFFFF' } : undefined}
            className={`w-7 h-8 flex items-center justify-center opacity-85 hover:opacity-100 cursor-pointer shrink-0 ${
              isAuroraUi ? 'rounded-xl hover:bg-current/10' : 'rounded-md'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        )}

        {m['quick-find'] && (
          <button
            type="button"
            onClick={() => setFindBarOpen((v) => !v)}
            aria-label="Find in page"
            aria-pressed={findBarOpen}
            style={findBarOpen ? { backgroundColor: effectiveAccent, color: '#FFFFFF' } : undefined}
            className={`w-7 h-8 flex items-center justify-center opacity-85 hover:opacity-100 cursor-pointer shrink-0 ${
              isAuroraUi ? 'rounded-xl hover:bg-current/10' : 'rounded-md'
            }`}
          >
            <Search className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        )}

        {m['multi-tab-strip'] && (
          <button
            type="button"
            onClick={() => setTabTrayOpen((v) => !v)}
            aria-label={`Open tabs (${tabs.length})`}
            className={`w-7 h-7 flex items-center justify-center border border-current/25 font-mono text-[11px] font-semibold tabular-nums cursor-pointer shrink-0 ${
              isAuroraUi ? 'rounded-lg' : 'rounded-md'
            }`}
          >
            {tabs.length}
          </button>
        )}

        {m['privacy-vault'] && (
          <button
            type="button"
            onClick={handleBurnSession}
            aria-label="Burn browser session"
            title="One-Tap Session Burn"
            className={`w-7 h-8 flex items-center justify-center text-[#DC2626] hover:bg-[#DC2626]/10 cursor-pointer shrink-0 ${
              isAuroraUi ? 'rounded-xl' : 'rounded-md'
            }`}
          >
            <Flame className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        )}

        <button
          type="button"
          onClick={() => setSettingsOpen((v) => !v)}
          aria-label="Browser settings and extensions"
          aria-pressed={settingsOpen}
          title={hasBrowserUpdate ? 'Browser Settings (Update v2.1.0 available)' : 'Browser Settings & Extensions'}
          style={settingsOpen ? { backgroundColor: effectiveAccent, color: '#FFFFFF' } : undefined}
          className={`relative w-7 h-8 flex items-center justify-center opacity-85 hover:opacity-100 cursor-pointer shrink-0 ${
            isAuroraUi ? 'rounded-xl hover:bg-current/10' : 'rounded-md'
          }`}
        >
          <Settings className="w-3.5 h-3.5" aria-hidden="true" />
          {hasBrowserUpdate && !settingsOpen && (
            <span
              aria-hidden="true"
              style={{ backgroundColor: effectiveAccent }}
              className="absolute -top-0.5 -right-0.5 w-3.5 h-3.5 rounded-full text-[8px] font-bold text-white flex items-center justify-center"
            >
              1
            </span>
          )}
        </button>
      </form>

      {/* Secondary compact tool row when Desktop UA, Share, Translate, or Download Shelf are enabled */}
      {(m['desktop-ua'] || m['download-shelf'] || m['qr-share'] || m['page-translator']) && (
        <div className="mt-1.5 pt-1.5 border-t border-current/10 flex items-center justify-between gap-2 text-[11px]">
          <div className="flex items-center gap-2.5 overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={() => navigateTo('modula://start')}
              aria-label="Browser Home"
              className="inline-flex items-center gap-1 opacity-75 hover:opacity-100 cursor-pointer shrink-0"
            >
              <Home className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Home</span>
            </button>
            {m['desktop-ua'] && (
              <button
                type="button"
                onClick={() => setDesktopModeActive((v) => !v)}
                aria-pressed={desktopModeActive}
                className="inline-flex items-center gap-1 opacity-80 hover:opacity-100 cursor-pointer shrink-0"
                style={desktopModeActive ? { color: effectiveAccent } : undefined}
              >
                {desktopModeActive ? (
                  <Monitor className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <Smartphone className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>{desktopModeActive ? 'Desktop' : 'Mobile'}</span>
              </button>
            )}
            {m['qr-share'] && (
              <button
                type="button"
                onClick={() => showToast(`Link ready to share: ${activeTab.url}`)}
                className="inline-flex items-center gap-1 opacity-80 hover:opacity-100 cursor-pointer shrink-0"
              >
                <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Share</span>
              </button>
            )}
            {m['page-translator'] && (
              <button
                type="button"
                onClick={() => showToast('Page Translator ready on real websites')}
                className="inline-flex items-center gap-1 opacity-80 hover:opacity-100 cursor-pointer shrink-0"
              >
                <Languages className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Translate</span>
              </button>
            )}
          </div>

          {m['download-shelf'] && (
            <button
              type="button"
              onClick={() => setDownloadsOpen((v) => !v)}
              aria-label="Toggle Downloads Tray"
              className="inline-flex items-center gap-1 opacity-80 hover:opacity-100 cursor-pointer tabular-nums shrink-0"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>({downloads.length})</span>
            </button>
          )}
        </div>
      )}
    </div>
  );

  const tabStripBlock = m['multi-tab-strip'] ? (
    <div
      data-testid="preview-tab-strip"
      className={`border-b flex items-center gap-1.5 overflow-x-auto no-scrollbar ${chromeBg} ${
        isAuroraUi ? 'px-3 py-2' : 'px-2 py-1.5'
      }`}
    >
      {(() => {
        const renderedIslandIds = new Set<string>();
        const nodes: React.ReactNode[] = [];
        for (const tab of tabs) {
          const isl = tab.islandId ? islands.find((i) => i.id === tab.islandId) : undefined;
          if (isl && !renderedIslandIds.has(isl.id)) {
            renderedIslandIds.add(isl.id);
            const islCount = tabs.filter((t) => t.islandId === isl.id).length;
            const isDropTarget = dropTargetIslandId === isl.id;
            nodes.push(
              <button
                key={`isl-chip-${isl.id}`}
                type="button"
                data-testid={`tab-island-pill-${isl.id}`}
                onClick={() => handleToggleIslandCollapse(isl.id)}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDropTargetIslandId(isl.id);
                  setDropTargetTabId(null);
                }}
                onDragLeave={() => setDropTargetIslandId((cur) => (cur === isl.id ? null : cur))}
                onDrop={(e) => {
                  e.preventDefault();
                  if (dragTabId) {
                    handleAssignTabToIsland(dragTabId, isl.id);
                    showToast(`Moved tab into ${isl.name}`);
                  }
                  setDragTabId(null);
                  setDropTargetIslandId(null);
                }}
                style={{
                  backgroundColor: isl.color,
                  boxShadow: isDropTarget ? `0 0 0 2px #FFFFFF, 0 0 0 4px ${isl.color}` : undefined,
                }}
                title={`${isl.name} (${islCount} tab${islCount === 1 ? '' : 's'}) — click to ${isl.collapsed ? 'expand' : 'collapse'}, or drag tabs here`}
                className="px-2 py-0.5 rounded-full text-[10px] font-semibold text-white whitespace-nowrap shrink-0 cursor-pointer transition-transform active:scale-95"
              >
                {isl.name} ({islCount}){isl.collapsed ? ' +' : ''}
              </button>
            );
          }

          if (isl && isl.collapsed && tab.id !== activeTab.id) {
            continue;
          }

          const isCurrent = tab.id === activeTab.id;
          const isBeingDragged = dragTabId === tab.id;
          const isDropOver = dropTargetTabId === tab.id && dragTabId !== tab.id;

          nodes.push(
            <div
              key={tab.id}
              data-testid={`browser-tab-${tab.id}`}
              draggable
              onDragStart={(e) => {
                setDragTabId(tab.id);
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', tab.id);
              }}
              onDragOver={(e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                if (dragTabId && dragTabId !== tab.id) {
                  setDropTargetTabId(tab.id);
                  setDropTargetIslandId(null);
                }
              }}
              onDragLeave={() => {
                setDropTargetTabId((cur) => (cur === tab.id ? null : cur));
              }}
              onDrop={(e) => {
                e.preventDefault();
                const src = dragTabId || e.dataTransfer.getData('text/plain');
                if (src && src !== tab.id) {
                  handleReorderTab(src, tab.id);
                }
                setDragTabId(null);
                setDropTargetTabId(null);
                setDropTargetIslandId(null);
              }}
              onDragEnd={() => {
                setDragTabId(null);
                setDropTargetTabId(null);
                setDropTargetIslandId(null);
              }}
              style={{
                borderColor: isDropOver
                  ? effectiveAccent
                  : isl
                    ? isl.color
                    : isAuroraUi && isCurrent
                      ? `${effectiveAccent}66`
                      : undefined,
                boxShadow: isDropOver ? `-2px 0 0 0 ${effectiveAccent}` : undefined,
              }}
              title="Drag to reorder tab or drop onto a Tab Island"
              className={`group flex items-center gap-1 text-[11px] shrink-0 transition-all cursor-grab active:cursor-grabbing ${
                tab.pinned ? 'max-w-[78px]' : 'max-w-[144px]'
              } ${isBeingDragged ? 'opacity-45 scale-95' : ''} ${
                isAuroraUi
                  ? isCurrent
                    ? 'pl-2 pr-1.5 py-1 rounded-full bg-current/10 border font-semibold shadow-xs'
                    : 'pl-2 pr-1.5 py-1 rounded-full border border-transparent opacity-70 hover:opacity-100'
                  : isCurrent
                    ? 'pl-2 pr-1 py-1 rounded-md bg-current/12 border font-semibold'
                    : 'pl-2 pr-1 py-1 rounded-md border border-transparent opacity-70 hover:opacity-100'
              }`}
            >
              <GripVertical className="w-2.5 h-2.5 opacity-40 shrink-0" aria-hidden="true" />
              {tab.pinned && (
                <Pin className="w-2.5 h-2.5 shrink-0" style={{ color: effectiveAccent }} aria-hidden="true" />
              )}
              <button
                type="button"
                onClick={() => handleSwitchTab(tab.id)}
                className="truncate text-left cursor-pointer"
              >
                {tab.title}
              </button>
              {!tab.pinned && (
                <button
                  type="button"
                  onClick={() => handleCloseTab(tab.id)}
                  aria-label={`Close tab ${tab.title}`}
                  className="p-0.5 rounded-full hover:bg-current/15 cursor-pointer shrink-0"
                >
                  <X className="w-3 h-3" aria-hidden="true" />
                </button>
              )}
            </div>
          );
        }
        return nodes;
      })()}

      <button
        type="button"
        onClick={() => handleNewTab()}
        aria-label="Open new browser tab"
        title="New Tab"
        className={`w-6 h-6 flex items-center justify-center hover:bg-current/10 cursor-pointer shrink-0 ${
          isAuroraUi ? 'rounded-full border border-current/15' : 'rounded-md'
        }`}
      >
        <Plus className="w-3.5 h-3.5" aria-hidden="true" />
      </button>

      <button
        type="button"
        onClick={() => handleCreateTabIsland(activeTab.id)}
        aria-label="Create Tab Island for current tab"
        title="Group active tab into a new Tab Island"
        className={`px-1.5 h-6 inline-flex items-center gap-1 text-[10px] font-semibold hover:bg-current/10 cursor-pointer shrink-0 ${
          isAuroraUi ? 'rounded-full border border-current/15' : 'rounded-md border border-current/15'
        }`}
      >
        <FolderPlus className="w-3 h-3" aria-hidden="true" />
        <span>Island</span>
      </button>

      {closedTabs.length > 0 && (
        <button
          type="button"
          onClick={handleReopenClosedTab}
          aria-label="Reopen last closed tab"
          title="Reopen Closed Tab (Ctrl+Shift+T)"
          style={{ color: effectiveAccent }}
          className="px-1.5 h-6 inline-flex items-center gap-1 text-[10px] font-semibold hover:bg-current/10 rounded-md cursor-pointer shrink-0"
        >
          <RotateCcw className="w-3 h-3" aria-hidden="true" />
          <span>Undo</span>
        </button>
      )}
    </div>
  ) : null;

  const findBarBlock =
    m['quick-find'] && findBarOpen ? (
      <div className={`px-3 py-1.5 border-b flex items-center gap-2 text-xs ${chromeBg}`}>
        <label htmlFor="find-in-page-input" className="sr-only">
          Find text in page
        </label>
        <input
          id="find-in-page-input"
          type="text"
          value={findQuery}
          onChange={(e) => setFindQuery(e.target.value)}
          placeholder="Find in page (try 'Chromium')..."
          className={`flex-1 px-2 py-1 text-xs rounded border ${chromeInputBg} focus:outline-none`}
        />
        <span className="font-mono text-[11px] tabular-nums opacity-75 shrink-0">
          {findMatchCount} matches
        </span>
        <button
          type="button"
          onClick={() => {
            setFindBarOpen(false);
            setFindQuery('');
          }}
          aria-label="Close find bar"
          className="p-1 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
    ) : null;

  const deviceShell = (
    <div
      data-testid="live-browser-preview"
      className={`flex flex-col overflow-hidden border border-[#1E293B] bg-[#0B1120] shadow-xl transition-all ${
        isDesktopTarget
          ? isFullscreen
            ? 'w-full max-w-[920px] h-[86vh] rounded-2xl p-1.5'
            : 'w-full max-w-[440px] h-[560px] xl:h-[580px] rounded-2xl p-1.5'
          : isFullscreen
            ? 'w-full max-w-[460px] h-[86vh] rounded-[32px] p-2.5'
            : 'w-full max-w-[388px] h-[560px] xl:h-[580px] rounded-[30px] p-2.5'
      }`}
    >
      {/* Screen Interior */}
      <div
        className={`relative flex-1 flex flex-col overflow-hidden bg-white ${
          isDesktopTarget ? 'rounded-xl' : 'rounded-[22px]'
        }`}
      >
        {/* Status / Window Title Bar */}
        {isDesktopTarget ? (
          <div
            className={`px-3 py-1.5 flex items-center justify-between text-[11px] font-mono select-none border-b ${chromeBg}`}
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="font-semibold truncate">{config.appName}</span>
              <span className="text-[9px] px-1.5 py-0.5 rounded bg-current/10 uppercase shrink-0">
                {platformTarget.shortLabel}
              </span>
              {platformTarget.isBeta && (
                <span className="text-[9px] px-1.5 py-0.5 rounded bg-[#D97706] text-white font-bold uppercase shrink-0">
                  Beta
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 opacity-60 shrink-0" aria-hidden="true">
              <span className="w-2.5 h-2.5 rounded-full bg-current/40 inline-block" />
              <span className="w-2.5 h-2.5 rounded-full bg-current/40 inline-block" />
              <span className="w-2.5 h-2.5 rounded-full bg-[#EF4444]/80 inline-block" />
            </div>
          </div>
        ) : (
          <div
            className={`px-4 py-1.5 flex items-center justify-between text-[11px] font-mono tabular-nums select-none ${
              effectiveTheme === 'light'
                ? 'bg-white text-[#0F172A]'
                : effectiveTheme === 'sepia'
                  ? 'bg-[#F5EFE2] text-[#2C2416]'
                  : effectiveTheme === 'midnight'
                    ? 'bg-[#0B132B] text-[#E2E8F0]'
                    : effectiveTheme === 'amoled'
                      ? 'bg-black text-white'
                      : 'bg-[#0F172A] text-white'
            }`}
          >
            <span>14:40</span>
            <span className="text-[10px] opacity-75 truncate max-w-[160px]">{config.appName}</span>
            <span>5G · 94%</span>
          </div>
        )}

        {/* Loading Progress Hairline */}
        <div className="h-0.5 w-full bg-transparent overflow-hidden">
          {isLoading && (
            <div
              className="h-full w-2/3 animate-pulse"
              style={{ backgroundColor: effectiveAccent }}
            />
          )}
        </div>

        {/* Multi-Tab Strip (if enabled) */}
        {tabStripBlock}

        {/* Top Omnibox (when bottom-omnibox is OFF) */}
        {!isBottomOmnibox && omniboxBlock}

        {/* Find in Page Bar */}
        {findBarBlock}

        {/* Burn Confirmation Banner */}
        {burnMessage && (
          <div
            role="status"
            className="px-3 py-1.5 bg-[#DC2626] text-white text-[11px] font-medium text-center"
          >
            {burnMessage}
          </div>
        )}

        {/* Toast feedback banner */}
        {toastMsg && (
          <div
            role="status"
            style={{ backgroundColor: effectiveAccent }}
            className="px-3 py-1.5 text-white text-[11px] font-medium text-center truncate"
          >
            {toastMsg}
          </div>
        )}

        {/* Main WebView Viewport */}
        <div
          className={`relative flex-1 overflow-y-auto modula-page-surface transition-colors ${pageSurfaceBg} ${
            m['dyslexia-font'] || isFocusReadExtActive ? 'tracking-wide leading-relaxed' : ''
          } ${m['serif-article-font'] ? 'font-serif' : ''} ${
            isOutlineExtActive ? '[&_*]:outline [&_*]:outline-1 [&_*]:outline-sky-400/50' : ''
          } ${m['link-underline-force'] ? '[&_a]:underline [&_button]:underline-offset-2' : ''}`}
          style={{
            fontSize: `${activeFontScale}%`,
            filter: [
              m['blue-light-filter'] || isSepiaExtActive ? 'sepia(0.24)' : '',
              m['grayscale-focus'] ? 'grayscale(1)' : '',
              m['high-contrast-web'] ? 'contrast(1.15)' : '',
              m['oled-dimmer'] ? 'brightness(0.78)' : '',
            ]
              .filter(Boolean)
              .join(' ') || undefined,
          }}
        >
          {m['reading-progress-bar'] && resolvedNav.kind === 'demo' && (
            <div className="sticky top-0 left-0 right-0 h-0.5 z-10 bg-current/10">
              <div className="h-full w-1/2" style={{ backgroundColor: effectiveAccent }} />
            </div>
          )}
          {scopedCustomCss && <style>{scopedCustomCss}</style>}

          {/* START PAGE (modula://start) */}
          {resolvedNav.kind === 'start' && (
            <div
              className="p-5 flex flex-col min-h-full relative"
              style={
                isAuroraUi
                  ? {
                      backgroundImage: `radial-gradient(ellipse 90% 42% at 50% -6%, ${effectiveAccent}${
                        pageDark ? '29' : '1A'
                      }, transparent 72%)`,
                    }
                  : undefined
              }
            >
              <div className={`mt-2.5 mb-5 flex items-center gap-3.5 ${isAuroraUi ? 'mt-4 mb-6' : ''}`}>
                <img
                  src={`data:image/png;base64,${MODULA_LAUNCHER_ICON_PNG_B64}`}
                  alt={`${config.appName} logo`}
                  className={
                    isAuroraUi
                      ? 'w-12 h-12 rounded-2xl border border-current/15 shadow-md shrink-0'
                      : 'w-11 h-11 rounded-xl border border-current/15 shrink-0'
                  }
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <h3
                      className={`font-display font-bold tracking-tight truncate ${
                        isAuroraUi ? 'text-[22px]' : 'text-xl'
                      }`}
                    >
                      {config.appName}
                    </h3>
                    <span className="text-[10px] font-mono opacity-60 shrink-0">
                      v{browserVersion}
                    </span>
                  </div>
                  <p className="text-[11px] opacity-65 mt-0.5 font-mono tabular-nums">
                    {metrics.enabledCount}/60 modules · {storageSummary.savedKb.toFixed(0)} KB saved online
                  </p>
                  {hasBrowserUpdate && (
                    <button
                      type="button"
                      onClick={() => {
                        setSettingsTab('updates');
                        setSettingsOpen(true);
                      }}
                      style={{ color: effectiveAccent }}
                      className="mt-1 text-[11px] font-semibold hover:underline cursor-pointer text-left"
                    >
                      Update v{availableRelease.latestVersion} ({availableRelease.releaseName}) available →
                    </button>
                  )}
                </div>
              </div>

              {/* Quick Start Search Box */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const form = e.currentTarget;
                  const input = form.elements.namedItem('startQuery') as HTMLInputElement;
                  if (input?.value.trim()) {
                    navigateTo(input.value);
                  }
                }}
                className="mb-6"
              >
                <label htmlFor="start-page-search" className="sr-only">
                  Search the web
                </label>
                <div
                  className={`flex items-center gap-2 border transition-all ${
                    isAuroraUi
                      ? `pl-3.5 pr-1.5 py-1.5 rounded-2xl shadow-sm ${
                          pageDark
                            ? 'bg-[#111827]/90 border-white/10 text-white'
                            : 'bg-white border-[#CBD5E1] text-[#0F172A]'
                        }`
                      : `px-3 py-2.5 ${effectiveRadius} ${
                          pageDark
                            ? 'bg-[#111827] border-[#1F2937] text-white'
                            : 'bg-[#F8FAFC] border-[#E2E8F0] text-[#0F172A]'
                        }`
                  }`}
                >
                  <Search className="w-4 h-4 opacity-50 shrink-0" aria-hidden="true" />
                  <input
                    id="start-page-search"
                    name="startQuery"
                    type="text"
                    placeholder={`Search ${SEARCH_ENGINES[activeSearchEngine].name}...`}
                    className="w-full bg-transparent text-xs focus:outline-none py-1"
                  />
                  {isAuroraUi && (
                    <button
                      type="submit"
                      style={{ backgroundColor: effectiveAccent }}
                      className="px-3 py-1.5 rounded-xl text-[11px] font-semibold text-white shrink-0 cursor-pointer"
                    >
                      Go
                    </button>
                  )}
                </div>
              </form>

              {/* Speed Dial Grid (ONLY when speed-dial module is ON) */}
              {m['speed-dial'] ? (
                <div data-testid="preview-speed-dial" className="space-y-3">
                  <div className="flex items-center justify-between text-[11px] opacity-60">
                    <span className="font-medium">
                      Speed Dial{savedBookmarks.length > 0 ? ` (${savedBookmarks.length} saved)` : ''}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setSettingsTab('bookmarks');
                        setSettingsOpen(true);
                      }}
                      style={{ color: effectiveAccent }}
                      className="text-[10px] font-semibold hover:underline cursor-pointer"
                    >
                      Manage Bookmarks
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    {[
                      ...savedBookmarks,
                      ...config.shortcuts.filter(
                        (sc) => !savedBookmarks.some((b) => b.url.toLowerCase() === sc.url.toLowerCase())
                      ),
                    ].map((sc) => (
                      <button
                        key={sc.id}
                        type="button"
                        onClick={() => navigateTo(sc.url)}
                        className={`border text-left transition-all duration-150 cursor-pointer ${
                          isAuroraUi
                            ? `p-3.5 rounded-2xl shadow-xs hover:-translate-y-0.5 ${cardSurfaceCls}`
                            : `p-3 ${effectiveRadius} ${cardSurfaceCls}`
                        }`}
                      >
                        <span
                          className={`${
                            isAuroraUi ? 'w-8 h-8 rounded-xl shadow-xs mb-2.5' : 'w-7 h-7 rounded-md mb-2'
                          } text-white text-xs font-bold flex items-center justify-center`}
                          style={{ backgroundColor: sc.accent }}
                        >
                          {sc.letter}
                        </span>
                        <div className="text-xs font-semibold truncate">{sc.title}</div>
                        <div className="text-[10px] font-mono opacity-60 truncate mt-0.5">
                          {sc.url.replace(/^https?:\/\//, '')}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div
                  data-testid="preview-bare-start"
                  className={`p-4 border border-dashed text-xs leading-relaxed opacity-75 ${effectiveRadius} ${
                    pageDark ? 'border-[#1F2937]' : 'border-[#CBD5E1]'
                  }`}
                >
                  <p className="font-semibold">Bare-Metal Launch Active</p>
                  <p className="mt-1">
                    Speed Dial & Bookmarks module is disabled, saving 28 ms at startup and 9.4 MB RAM. Enter any search or tap a quick test page below:
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => navigateTo(DEMO_PAGES[0].url)}
                      style={{ color: effectiveAccent }}
                      className="text-xs font-semibold underline cursor-pointer"
                    >
                      Open TechPulse Demo
                    </button>
                    <button
                      type="button"
                      onClick={() => navigateTo(DEMO_PAGES[3].url)}
                      style={{ color: effectiveAccent }}
                      className="text-xs font-semibold underline cursor-pointer"
                    >
                      Open Speed Lab
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* BUILT-IN DEMO PAGE VIEW */}
          {resolvedNav.kind === 'demo' && currentDemoPage && (
            <article
              data-testid="preview-demo-article"
              className={`p-4 space-y-4 ${
                readerActive ? 'max-w-[34ch] mx-auto font-serif leading-relaxed' : ''
              }`}
            >
              {/* Sponsored Ad Banner — AUTOMATICALLY STRIPPED WHEN AD SHIELD OR UBLOCK IS ON */}
              {!readerActive && !isAdShieldActive && (
                <div
                  data-testid="preview-ad-banner"
                  className="p-3 rounded-lg bg-[#FEF3C7] border border-[#F59E0B]/40 text-[#92400E] text-[11px]"
                >
                  <div className="font-semibold">Ad Banner (Unblocked)</div>
                  <p className="mt-0.5">{currentDemoPage.adBannerText}</p>
                </div>
              )}

              {/* Cookie Consent Banner — AUTOMATICALLY ZAPPED WHEN COOKIE BANNER ZAPPER IS ON */}
              {!readerActive && !isCookieZapActive && !cookieDismissedUrls[currentDemoPage.url] && (
                <div
                  data-testid="preview-cookie-banner"
                  className={`p-3 rounded-lg border text-[11px] space-y-2 ${cardSurfaceCls}`}
                >
                  <div className="font-semibold">Cookie Consent Notice</div>
                  <p className="opacity-75">
                    This site uses tracking cookies for ad personalization. Enable Cookie Banner Zapper to auto-reject and hide banners.
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setCookieDismissedUrls((prev) => ({
                          ...prev,
                          [currentDemoPage.url]: true,
                        }))
                      }
                      className="px-2.5 py-1 rounded border border-current/20 text-[10px] font-semibold cursor-pointer"
                    >
                      Reject All
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setCookieDismissedUrls((prev) => ({
                          ...prev,
                          [currentDemoPage.url]: true,
                        }))
                      }
                      style={{ backgroundColor: effectiveAccent }}
                      className="px-2.5 py-1 rounded text-[10px] font-semibold text-white cursor-pointer"
                    >
                      Accept Cookies
                    </button>
                  </div>
                </div>
              )}

              {readerActive && (
                <div
                  data-testid="preview-reader-indicator"
                  className="text-[11px] font-sans font-medium opacity-70 pb-2 border-b border-current/15 flex items-center justify-between"
                >
                  <span>Reader Mode Active</span>
                  <button
                    type="button"
                    onClick={() => setReaderActive(false)}
                    style={{ color: effectiveAccent }}
                    className="font-semibold cursor-pointer"
                  >
                    Exit Reader
                  </button>
                </div>
              )}

              <header className="space-y-1.5">
                <div className="text-[11px] font-mono opacity-60">
                  {currentDemoPage.domain} · {currentDemoPage.readTime}
                  {m['page-word-counter']
                    ? ` · ${currentDemoPage.sections.reduce((acc, s) => acc + s.body.split(/\s+/).length, 0)} words`
                    : ''}
                </div>
                <h1 className="font-display text-lg font-bold leading-snug">
                  {highlightMatches(currentDemoPage.title, findQuery)}
                </h1>
                <p className="text-xs opacity-75 leading-relaxed">
                  {highlightMatches(currentDemoPage.subtitle, findQuery)}
                </p>
              </header>

              {/* Engine Optimization & Active Extensions Summary inside page */}
              {!readerActive && (
                <div
                  className={`p-2.5 border text-[11px] font-mono tabular-nums space-y-1.5 ${effectiveRadius} ${cardSurfaceCls}`}
                >
                  <div className="flex flex-wrap gap-x-2 gap-y-1">
                    <span className={isAdShieldActive ? 'text-[#16A34A] font-semibold' : ''}>
                      {isAdShieldActive
                        ? `${currentDemoPage.trackerCount} ads/trackers blocked`
                        : `${currentDemoPage.trackerCount} trackers running`}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className={isCookieZapActive ? 'text-[#16A34A] font-semibold' : ''}>
                      {isCookieZapActive ? 'Cookie Zapper ON' : 'Cookie Popups ON'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{m['script-lite'] ? 'JS Diet ON' : 'Full JS'}</span>
                  </div>
                  {activeEnabledExtensions.length > 0 && (
                    <div
                      data-testid="preview-active-extensions"
                      className="pt-1 border-t border-current/10 text-[10px] opacity-85 truncate"
                    >
                      Active Extensions ({activeEnabledExtensions.length}):{' '}
                      {activeEnabledExtensions.map((e) => e.name).join(', ')}
                    </div>
                  )}
                </div>
              )}

              <div
                className={
                  desktopModeActive && !readerActive
                    ? 'grid grid-cols-2 gap-3 text-[11px]'
                    : 'space-y-3.5 text-xs'
                }
              >
                {currentDemoPage.sections.map((sec) => (
                  <section key={sec.heading} className="space-y-1">
                    <h2 className="font-semibold text-[13px]">
                      {highlightMatches(sec.heading, findQuery)}
                    </h2>
                    <p className="opacity-85 leading-relaxed">
                      {highlightMatches(sec.body, findQuery)}
                    </p>
                  </section>
                ))}
              </div>

              {/* Sample Downloadable File */}
              {currentDemoPage.downloadSample && !readerActive && (
                <div
                  className={`p-3 border flex items-center justify-between gap-2 ${effectiveRadius} ${
                    pageDark
                      ? 'bg-[#111827] border-[#1F2937]'
                      : 'bg-[#F8FAFC] border-[#E2E8F0]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-medium truncate">
                      {currentDemoPage.downloadSample.filename}
                    </div>
                    <div className="text-[10px] font-mono opacity-60">
                      {currentDemoPage.downloadSample.sizeLabel}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      handleTriggerDownload(
                        currentDemoPage.downloadSample!.filename,
                        currentDemoPage.downloadSample!.sizeLabel
                      )
                    }
                    style={{ backgroundColor: effectiveAccent }}
                    className="px-2.5 py-1.5 text-[11px] font-semibold text-white rounded-md cursor-pointer shrink-0"
                  >
                    Download
                  </button>
                </div>
              )}
            </article>
          )}

          {/* SEARCH RESULTS PAGE */}
          {resolvedNav.kind === 'search' && (
            <div className="p-4 space-y-4">
              <div className="border-b border-current/10 pb-2.5">
                <div className="text-[11px] font-mono opacity-60">
                  {SEARCH_ENGINES[config.searchEngine].name} · Simulated fast results
                </div>
                <h3 className="text-sm font-semibold mt-0.5">
                  Results for "{resolvedNav.query}"
                </h3>
              </div>

              <div className="space-y-3">
                {DEMO_PAGES.map((page) => (
                  <button
                    key={page.url}
                    type="button"
                    onClick={() => navigateTo(page.url)}
                    className="block w-full text-left space-y-0.5 cursor-pointer group"
                  >
                    <div className="text-[10px] font-mono opacity-60">{page.url}</div>
                    <div
                      style={{ color: effectiveAccent }}
                      className="text-xs font-semibold group-hover:underline"
                    >
                      {page.title}
                    </div>
                    <p className="text-[11px] opacity-75 line-clamp-2">{page.subtitle}</p>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* EXTERNAL URL FALLBACK VIEW */}
          {resolvedNav.kind === 'external' && (
            <div className="p-5 space-y-3 text-xs">
              <div className="font-mono text-[11px] opacity-60 truncate">{resolvedNav.url}</div>
              <h3 className="text-sm font-semibold">Live External URL Ready on Android APK</h3>
              <p className="opacity-75 leading-relaxed">
                In the compiled Android APK, AndroidX Chromium WebView loads{' '}
                <span className="font-mono">{resolvedNav.title}</span> natively with your active speed modules. Many external sites block web-in-web iframes via X-Frame-Options.
              </p>
              <div className="flex flex-wrap gap-2 pt-2">
                <a
                  href={resolvedNav.url}
                  target="_blank"
                  rel="noreferrer"
                  style={{ backgroundColor: effectiveAccent }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white rounded-lg"
                >
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Open in System Tab</span>
                </a>
                <button
                  type="button"
                  onClick={() => navigateTo(DEMO_PAGES[0].url)}
                  className="px-3 py-2 text-xs font-medium border border-current/20 rounded-lg cursor-pointer"
                >
                  Try Built-in Demo Page
                </button>
              </div>
            </div>
          )}

          {/* FLOATING QUICK ACTION BUTTON MODULE */}
          {m['floating-fab'] && (
            <div className="sticky bottom-3 float-right mr-3 mb-2 z-10 flex flex-col items-end gap-1.5">
              {fabMenuOpen && (
                <div
                  className={`p-1.5 rounded-xl border shadow-lg flex flex-col gap-1 text-[11px] font-medium ${chromeBg}`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      navigateTo(activeTab.url);
                      setFabMenuOpen(false);
                    }}
                    className="px-2.5 py-1.5 text-left rounded hover:bg-current/10 cursor-pointer whitespace-nowrap"
                  >
                    Reload Page
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      handleNewTab();
                      setFabMenuOpen(false);
                    }}
                    className="px-2.5 py-1.5 text-left rounded hover:bg-current/10 cursor-pointer whitespace-nowrap"
                  >
                    New Tab
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      navigateTo('modula://start');
                      setFabMenuOpen(false);
                    }}
                    className="px-2.5 py-1.5 text-left rounded hover:bg-current/10 cursor-pointer whitespace-nowrap"
                  >
                    Home
                  </button>
                </div>
              )}
              <button
                type="button"
                onClick={() => setFabMenuOpen((v) => !v)}
                aria-label="Floating quick actions"
                style={{ backgroundColor: effectiveAccent }}
                className="w-10 h-10 rounded-full text-white shadow-lg flex items-center justify-center cursor-pointer active:scale-95 transition-transform"
              >
                <Sparkles className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          )}

          {/* TAB TRAY OVERLAY */}
          {m['multi-tab-strip'] && tabTrayOpen && (
            <div className={`absolute inset-0 z-20 p-4 flex flex-col ${chromeBg}`}>
              <div className="flex items-center justify-between pb-3 border-b border-current/10">
                <span className="text-xs font-semibold flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5" aria-hidden="true" />
                  Tabs ({tabs.length}) · Islands ({islands.length})
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleCreateTabIsland(activeTab.id)}
                    className="px-2 py-1 text-[10px] font-semibold border border-current/20 rounded-md cursor-pointer"
                  >
                    + Island
                  </button>
                  <button
                    type="button"
                    onClick={() => handleNewTab()}
                    style={{ backgroundColor: effectiveAccent }}
                    className="px-2.5 py-1 text-[11px] font-semibold text-white rounded-md cursor-pointer"
                  >
                    New Tab
                  </button>
                  <button
                    type="button"
                    onClick={() => setTabTrayOpen(false)}
                    aria-label="Close tab tray"
                    className="p-1 cursor-pointer"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {closedTabs.length > 0 && (
                <button
                  type="button"
                  onClick={handleReopenClosedTab}
                  style={{ borderColor: `${effectiveAccent}55`, color: effectiveAccent }}
                  className="mt-2.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Reopen Closed Tab ({closedTabs.length}) · Ctrl+Shift+T</span>
                </button>
              )}

              {islands.length > 0 && (
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {islands.map((isl) => (
                    <div
                      key={isl.id}
                      style={{ backgroundColor: isl.color }}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold text-white"
                    >
                      <button
                        type="button"
                        onClick={() => handleToggleIslandCollapse(isl.id)}
                        className="cursor-pointer"
                      >
                        {isl.name} ({tabs.filter((t) => t.islandId === isl.id).length}){isl.collapsed ? ' +' : ''}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCloseIsland(isl.id)}
                        aria-label={`Ungroup ${isl.name}`}
                        className="hover:opacity-75 cursor-pointer"
                      >
                        <X className="w-2.5 h-2.5" aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="mt-3 space-y-2 overflow-y-auto flex-1">
                {tabs.map((tab, idx) => {
                  const isl = tab.islandId ? islands.find((i) => i.id === tab.islandId) : undefined;
                  return (
                    <div
                      key={tab.id}
                      style={isl ? { borderColor: isl.color } : undefined}
                      className={`p-2.5 rounded-lg border space-y-2 ${
                        tab.id === activeTab.id
                          ? 'border-current/40 bg-current/5'
                          : 'border-current/15'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => handleSwitchTab(tab.id)}
                          className="text-left min-w-0 flex-1 cursor-pointer"
                        >
                          <div className="text-xs font-semibold truncate flex items-center gap-1">
                            {tab.pinned && <Pin className="w-3 h-3 shrink-0" style={{ color: effectiveAccent }} />}
                            {isl && (
                              <span
                                style={{ backgroundColor: isl.color }}
                                className="px-1.5 py-0.5 rounded text-[9px] text-white shrink-0"
                              >
                                {isl.name}
                              </span>
                            )}
                            <span className="truncate">{tab.title}</span>
                          </div>
                          <div className="text-[10px] font-mono opacity-60 truncate">
                            {tab.url}
                            {tab.frozen ? ' · Frozen (RAM reclaimed)' : ''}
                          </div>
                        </button>
                        {!tab.pinned && (
                          <button
                            type="button"
                            onClick={() => handleCloseTab(tab.id)}
                            aria-label={`Close ${tab.title}`}
                            className="p-1 opacity-70 hover:opacity-100 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                        <button
                          type="button"
                          onClick={() => handleTogglePinTab(tab.id)}
                          className="px-2 py-0.5 rounded border border-current/20 font-medium cursor-pointer"
                        >
                          {tab.pinned ? 'Unpin' : 'Pin'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            tab.islandId
                              ? handleAssignTabToIsland(tab.id, null)
                              : islands.length > 0
                                ? handleAssignTabToIsland(tab.id, islands[0].id)
                                : handleCreateTabIsland(tab.id)
                          }
                          className="px-2 py-0.5 rounded border border-current/20 font-medium cursor-pointer"
                        >
                          {tab.islandId ? 'Ungroup' : islands.length > 0 ? `Add to ${islands[0].name}` : '+ Island'}
                        </button>
                        {idx > 0 && (
                          <button
                            type="button"
                            onClick={() => handleMoveTabByOffset(tab.id, -1)}
                            className="px-2 py-0.5 rounded border border-current/20 font-medium cursor-pointer"
                          >
                            Move Left
                          </button>
                        )}
                        {idx < tabs.length - 1 && (
                          <button
                            type="button"
                            onClick={() => handleMoveTabByOffset(tab.id, 1)}
                            className="px-2 py-0.5 rounded border border-current/20 font-medium cursor-pointer"
                          >
                            Move Right
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* DOWNLOADS DRAWER OVERLAY */}
          {m['download-shelf'] && downloadsOpen && (
            <div className={`absolute inset-x-0 bottom-0 z-20 p-3.5 border-t shadow-lg ${chromeBg}`}>
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold">Download Queue</span>
                <button
                  type="button"
                  onClick={() => setDownloadsOpen(false)}
                  aria-label="Close downloads tray"
                  className="p-1 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
              {downloads.length === 0 ? (
                <p className="text-[11px] opacity-65 py-2">
                  No downloads yet. Open any demo article and tap Download to test the queue.
                </p>
              ) : (
                <ul className="space-y-2 max-h-32 overflow-y-auto">
                  {downloads.map((dl) => (
                    <li key={dl.id} className="text-[11px] space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium truncate">{dl.filename}</span>
                        <span className="font-mono opacity-70 shrink-0">
                          {dl.status === 'completed' ? dl.sizeLabel : `${dl.progress}%`}
                        </span>
                      </div>
                      <div className="h-1 bg-current/10 rounded-full overflow-hidden">
                        <div
                          className="h-full transition-all duration-300"
                          style={{
                            width: `${dl.progress}%`,
                            backgroundColor: effectiveAccent,
                          }}
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          {/* IN-BROWSER SETTINGS, EXTENSIONS & UPDATES OVERLAY */}
          {settingsOpen && (
            <div className={`absolute inset-0 z-30 flex flex-col ${chromeBg}`}>
              <div className="px-3.5 py-2.5 border-b border-current/10 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <img
                    src={`data:image/png;base64,${MODULA_LAUNCHER_ICON_PNG_B64}`}
                    alt="Modula"
                    className="w-5 h-5 rounded shrink-0"
                  />
                  <span className="text-xs font-semibold truncate">{config.appName} Settings</span>
                </div>
                <button
                  type="button"
                  onClick={() => setSettingsOpen(false)}
                  aria-label="Close browser settings"
                  className="p-1 cursor-pointer"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>

              {/* Settings Sub-tabs */}
              <div className="px-2.5 pt-2 border-b border-current/10 flex items-center gap-2.5 text-[11px] font-medium overflow-x-auto no-scrollbar">
                {(
                  [
                    { id: 'general', label: 'General' },
                    { id: 'bookmarks', label: `Bookmarks (${savedBookmarks.length})` },
                    { id: 'history', label: `History (${browsingHistory.length})` },
                    { id: 'modules', label: `Modules (${metrics.enabledCount})` },
                    { id: 'store', label: 'Ext Store' },
                    { id: 'updates', label: 'Updates' },
                  ] as const
                ).map((tabSpec) => {
                  const active = settingsTab === tabSpec.id;
                  return (
                    <button
                      key={tabSpec.id}
                      type="button"
                      onClick={() => setSettingsTab(tabSpec.id)}
                      style={active ? { borderColor: effectiveAccent, color: effectiveAccent } : undefined}
                      className={`pb-2 border-b-2 whitespace-nowrap cursor-pointer ${
                        active ? 'font-semibold' : 'border-transparent opacity-65 hover:opacity-100'
                      }`}
                    >
                      {tabSpec.label}
                    </button>
                  );
                })}
              </div>

              <div key={settingsTab} className="flex-1 overflow-y-auto p-3.5 space-y-3 text-xs">
                {settingsTab === 'general' && (
                  <>
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-semibold opacity-75">Theme (5 Palettes)</div>
                      <div className="grid grid-cols-3 gap-1.5">
                        {THEME_OPTIONS.map((t) => (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => setLocalThemeOverride(t.id)}
                            style={effectiveTheme === t.id ? { borderColor: effectiveAccent } : undefined}
                            className={`py-1.5 px-2 rounded-md border text-[11px] flex items-center gap-1.5 cursor-pointer ${
                              effectiveTheme === t.id ? 'font-semibold' : 'border-current/15 opacity-80'
                            }`}
                          >
                            <span
                              className="w-2.5 h-2.5 rounded-full border border-current/25 shrink-0"
                              style={{ backgroundColor: t.swatch }}
                              aria-hidden="true"
                            />
                            <span className="truncate">{t.label}</span>
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="text-[11px] font-semibold opacity-75">Omnibox Position</div>
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() => setLocalBottomOverride(true)}
                          style={isBottomOmnibox ? { borderColor: effectiveAccent } : undefined}
                          className={`py-1.5 rounded-md border text-[11px] cursor-pointer ${
                            isBottomOmnibox ? 'font-semibold' : 'border-current/15 opacity-75'
                          }`}
                        >
                          Bottom Bar
                        </button>
                        <button
                          type="button"
                          onClick={() => setLocalBottomOverride(false)}
                          style={!isBottomOmnibox ? { borderColor: effectiveAccent } : undefined}
                          className={`py-1.5 rounded-md border text-[11px] cursor-pointer ${
                            !isBottomOmnibox ? 'font-semibold' : 'border-current/15 opacity-75'
                          }`}
                        >
                          Top Bar
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="text-[11px] font-semibold opacity-75">Search Engine</div>
                      <select
                        value={activeSearchEngine}
                        onChange={(e) => setLocalSearchOverride(e.target.value as SearchEngineId)}
                        className={`w-full px-2.5 py-1.5 rounded-md border text-[11px] ${chromeInputBg}`}
                      >
                        {Object.values(SEARCH_ENGINES).map((eng) => (
                          <option key={eng.id} value={eng.id} className="text-black">
                            {eng.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-semibold opacity-75">Page Zoom</span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setLocalFontOverride(Math.max(85, activeFontScale - 5))}
                            className="px-1.5 py-0.5 rounded border border-current/20 font-mono text-[10px] cursor-pointer"
                          >
                            -
                          </button>
                          <button
                            type="button"
                            onClick={() => setLocalFontOverride(100)}
                            className="px-1.5 py-0.5 rounded border border-current/20 font-mono tabular-nums text-[10px] cursor-pointer"
                          >
                            {activeFontScale}%
                          </button>
                          <button
                            type="button"
                            onClick={() => setLocalFontOverride(Math.min(125, activeFontScale + 5))}
                            className="px-1.5 py-0.5 rounded border border-current/20 font-mono text-[10px] cursor-pointer"
                          >
                            +
                          </button>
                        </div>
                      </div>
                      <input
                        type="range"
                        min={85}
                        max={125}
                        step={5}
                        value={activeFontScale}
                        onChange={(e) => setLocalFontOverride(Number(e.target.value))}
                        className="w-full"
                      />
                    </div>
                  </>
                )}

                {settingsTab === 'history' && (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-[11px] font-semibold flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Browsing History ({browsingHistory.length})</span>
                      </div>
                      {browsingHistory.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setBrowsingHistory([]);
                            showToast('Browsing history cleared');
                          }}
                          className="text-[10px] font-semibold text-[#DC2626] hover:underline cursor-pointer"
                        >
                          Clear History
                        </button>
                      )}
                    </div>
                    {browsingHistory.length === 0 ? (
                      <p className="text-[11px] opacity-65">
                        No visited pages yet. Navigate to any site or demo article and it will appear here automatically.
                      </p>
                    ) : (
                      <div className="space-y-1.5">
                        {browsingHistory.map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => navigateTo(item.url)}
                            className={`w-full text-left p-2.5 border border-current/15 hover:border-current/35 transition-colors cursor-pointer ${
                              isAuroraUi ? 'rounded-xl' : 'rounded-lg'
                            }`}
                          >
                            <div className="text-[11px] font-semibold truncate">{item.title}</div>
                            <div className="text-[10px] font-mono opacity-60 truncate">{item.url}</div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {settingsTab === 'bookmarks' && (
                  <div className="space-y-3">
                    <div className={`p-2.5 border border-current/15 space-y-2 ${isAuroraUi ? 'rounded-xl' : 'rounded-lg'}`}>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold">Add Bookmark</span>
                        {activeTab.url !== 'modula://start' && (
                          <button
                            type="button"
                            onClick={() => handleSaveBookmark(activeTab.title, activeTab.url)}
                            style={{ color: effectiveAccent }}
                            className="text-[10px] font-semibold hover:underline cursor-pointer"
                          >
                            Save Current Page
                          </button>
                        )}
                      </div>
                      <input
                        type="text"
                        value={bookmarkTitleInput}
                        onChange={(e) => setBookmarkTitleInput(e.target.value)}
                        placeholder="Title (optional — auto-fills from domain)"
                        className={`w-full px-2.5 py-1.5 border text-[11px] ${
                          isAuroraUi ? 'rounded-lg' : 'rounded-md'
                        } ${chromeInputBg}`}
                      />
                      <input
                        type="text"
                        value={bookmarkUrlInput}
                        onChange={(e) => setBookmarkUrlInput(e.target.value)}
                        placeholder="https://wikipedia.org"
                        className={`w-full px-2.5 py-1.5 border text-[11px] font-mono ${
                          isAuroraUi ? 'rounded-lg' : 'rounded-md'
                        } ${chromeInputBg}`}
                      />
                      <button
                        type="button"
                        onClick={() => {
                          handleSaveBookmark(bookmarkTitleInput, bookmarkUrlInput);
                          setBookmarkTitleInput('');
                          setBookmarkUrlInput('');
                        }}
                        style={{ backgroundColor: effectiveAccent }}
                        className={`w-full py-1.5 text-[11px] font-semibold text-white cursor-pointer ${
                          isAuroraUi ? 'rounded-lg' : 'rounded-md'
                        }`}
                      >
                        Save Bookmark
                      </button>
                    </div>

                    <div className="space-y-1.5">
                      <div className="text-[11px] font-semibold opacity-75">
                        Saved Bookmarks ({savedBookmarks.length})
                      </div>
                      {savedBookmarks.length === 0 ? (
                        <p className="text-[10px] opacity-65">
                          No bookmarks saved yet. Tap the Bookmark icon in the address bar or add one above.
                        </p>
                      ) : (
                        savedBookmarks.map((bm) => (
                          <div
                            key={bm.id}
                            className={`p-2.5 border border-current/15 flex items-center justify-between gap-2 ${
                              isAuroraUi ? 'rounded-xl' : 'rounded-lg'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => navigateTo(bm.url)}
                              className="min-w-0 flex-1 text-left cursor-pointer group"
                            >
                              <div className="text-[11px] font-semibold truncate group-hover:underline">
                                {bm.title}
                              </div>
                              <div className="text-[10px] font-mono opacity-60 truncate">
                                {bm.url}
                              </div>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteBookmark(bm.url)}
                              aria-label={`Delete bookmark ${bm.title}`}
                              className="p-1 text-[#DC2626] cursor-pointer shrink-0"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}

                {settingsTab === 'modules' && (
                  <div className="space-y-2.5">
                    {/* Storage Savings Summary */}
                    <div
                      className={`p-2.5 border border-current/15 flex items-center justify-between gap-2 ${
                        isAuroraUi ? 'rounded-xl bg-current/5' : 'rounded-lg'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-[11px] font-semibold flex items-center gap-1.5">
                          <HardDrive className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>
                            {metrics.enabledCount}/{BROWSER_MODULES.length} Installed · {storageSummary.installedModulesKb.toFixed(1)} KB
                          </span>
                        </div>
                        <div className="text-[10px] font-mono opacity-65 mt-0.5">
                          Uninstalled modules stay online ({storageSummary.savedKb.toFixed(1)} KB saved)
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void fetchOnlineManifest()}
                        aria-label="Refresh online module registry"
                        className="p-1.5 rounded-md border border-current/15 opacity-75 hover:opacity-100 cursor-pointer shrink-0"
                      >
                        <RefreshCw
                          className={`w-3 h-3 ${isLoadingCatalog ? 'animate-spin' : ''}`}
                          aria-hidden="true"
                        />
                      </button>
                    </div>

                    <input
                      type="text"
                      value={moduleSearch}
                      onChange={(e) => setModuleSearch(e.target.value)}
                      placeholder="Search 60 online & installed modules..."
                      className={`w-full px-2.5 py-1.5 border text-[11px] ${
                        isAuroraUi ? 'rounded-xl' : 'rounded-md'
                      } ${chromeInputBg}`}
                    />

                    <div className="flex items-center gap-1 overflow-x-auto no-scrollbar pb-0.5">
                      {(
                        [
                          { id: 'all', label: 'All (60)' },
                          { id: 'installed', label: 'Installed' },
                          { id: 'available', label: 'Online' },
                          { id: 'performance', label: 'Perf' },
                          { id: 'interface', label: 'UI' },
                          { id: 'customization', label: 'Visual' },
                          { id: 'tools', label: 'Tools' },
                        ] as const
                      ).map((flt) => {
                        const sel = moduleFilter === flt.id;
                        return (
                          <button
                            key={flt.id}
                            type="button"
                            onClick={() => setModuleFilter(flt.id)}
                            style={sel ? { backgroundColor: effectiveAccent, color: '#FFFFFF' } : undefined}
                            className={`px-2 py-0.5 text-[10px] font-medium whitespace-nowrap border cursor-pointer ${
                              isAuroraUi ? 'rounded-lg' : 'rounded'
                            } ${sel ? 'border-transparent' : 'border-current/15 opacity-75'}`}
                          >
                            {flt.label}
                          </button>
                        );
                      })}
                    </div>

                    {isLoadingCatalog && !registryManifest ? (
                      <div className="py-6 text-center text-[11px] opacity-70 flex items-center justify-center gap-1.5">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                        <span>Fetching online module registry...</span>
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        {catalogError && (
                          <p className="text-[10px] opacity-65">{catalogError}</p>
                        )}
                        {(registryManifest?.modules ?? buildRegistryManifest().modules)
                          .filter((mod) => {
                            const installed = Boolean(m[mod.id]);
                            if (moduleFilter === 'installed' && !installed) return false;
                            if (moduleFilter === 'available' && installed) return false;
                            if (
                              moduleFilter !== 'all' &&
                              moduleFilter !== 'installed' &&
                              moduleFilter !== 'available' &&
                              mod.category !== moduleFilter
                            ) {
                              return false;
                            }
                            const q = moduleSearch.trim().toLowerCase();
                            if (
                              q &&
                              !mod.name.toLowerCase().includes(q) &&
                              !mod.desc.toLowerCase().includes(q)
                            ) {
                              return false;
                            }
                            return true;
                          })
                          .map((mod) => {
                            const installed = Boolean(m[mod.id]);
                            const curVer = moduleVersions[mod.id] ?? mod.version;
                            const hasUpdate = installed && curVer !== mod.latestVersion;
                            const isFetching = Boolean(fetchingIds[`mod:${mod.id}`]);
                            return (
                              <div
                                key={mod.id}
                                className={`p-2.5 border border-current/15 space-y-1.5 ${
                                  isAuroraUi ? 'rounded-xl' : 'rounded-lg'
                                }`}
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <div className="text-[11px] font-semibold truncate">{mod.name}</div>
                                    <div className="text-[10px] opacity-65 line-clamp-2">{mod.desc}</div>
                                    <div className="text-[9px] font-mono opacity-60 mt-0.5">
                                      {mod.category} · {mod.sizeKb.toFixed(1)} KB ·{' '}
                                      {installed ? `v${curVer}` : 'Online'}
                                      {hasUpdate ? ` → v${mod.latestVersion}` : ''}
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    disabled={isFetching}
                                    onClick={() => {
                                      if (installed) {
                                        handleUninstallModule(mod.id, mod.name);
                                      } else {
                                        void handleFetchAndInstallModule(mod.id, mod.name, false);
                                      }
                                    }}
                                    style={
                                      !installed
                                        ? { backgroundColor: effectiveAccent, color: '#FFFFFF' }
                                        : undefined
                                    }
                                    className={`px-2 py-1 text-[10px] font-semibold shrink-0 inline-flex items-center gap-1 cursor-pointer disabled:opacity-60 ${
                                      isAuroraUi ? 'rounded-lg' : 'rounded'
                                    } ${
                                      installed ? 'border border-[#DC2626]/40 text-[#DC2626]' : ''
                                    }`}
                                  >
                                    {isFetching ? (
                                      <>
                                        <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                                        <span>Fetching</span>
                                      </>
                                    ) : installed ? (
                                      <span>Uninstall</span>
                                    ) : (
                                      <>
                                        <CloudDownload className="w-3 h-3" aria-hidden="true" />
                                        <span>Install</span>
                                      </>
                                    )}
                                  </button>
                                </div>
                                {hasUpdate && (
                                  <button
                                    type="button"
                                    disabled={isFetching}
                                    onClick={() =>
                                      void handleFetchAndInstallModule(mod.id, mod.name, true)
                                    }
                                    style={{ backgroundColor: effectiveAccent }}
                                    className={`w-full py-1 text-[10px] font-semibold text-white cursor-pointer disabled:opacity-60 ${
                                      isAuroraUi ? 'rounded-lg' : 'rounded'
                                    }`}
                                  >
                                    Fetch Update v{mod.latestVersion}
                                  </button>
                                )}
                              </div>
                            );
                          })}
                      </div>
                    )}
                  </div>
                )}

                {settingsTab === 'store' && (
                  <>
                    {!m['extension-engine'] ? (
                      <div className="p-3 rounded-xl border border-dashed border-current/20 text-[11px] opacity-75 space-y-2">
                        <p>
                          Install the <strong>Extension Store &amp; Runtime</strong> module from the{' '}
                          <strong>Modules</strong> tab to fetch and run extensions on demand.
                        </p>
                        {onToggleModule && (
                          <button
                            type="button"
                            onClick={() =>
                              void handleFetchAndInstallModule(
                                'extension-engine',
                                'Extension Store & Runtime',
                                false
                              )
                            }
                            style={{ backgroundColor: effectiveAccent }}
                            className="px-2.5 py-1.5 rounded-lg text-[10px] font-semibold text-white cursor-pointer"
                          >
                            Fetch &amp; Install Extension Store
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <div className="text-[11px] font-semibold flex items-center gap-1.5">
                            <Store className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Online Extension Store</span>
                          </div>
                          <span className="text-[10px] font-mono opacity-65">
                            {installedExtensions.length} installed · {storageSummary.installedExtensionsKb.toFixed(1)} KB
                          </span>
                        </div>

                        <input
                          type="text"
                          value={storeSearch}
                          onChange={(e) => setStoreSearch(e.target.value)}
                          placeholder="Search online Extension Store..."
                          className={`w-full px-2.5 py-1.5 border text-[11px] ${
                            isAuroraUi ? 'rounded-xl' : 'rounded-md'
                          } ${chromeInputBg}`}
                        />

                        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                          {(
                            [
                              { id: 'all', label: 'All Sources' },
                              { id: 'chrome-web-store', label: 'Chrome Web Store' },
                              { id: 'modula', label: 'Modula Store' },
                            ] as const
                          ).map((src) => {
                            const sel = storeSourceFilter === src.id;
                            return (
                              <button
                                key={src.id}
                                type="button"
                                onClick={() => setStoreSourceFilter(src.id)}
                                style={sel ? { backgroundColor: effectiveAccent, color: '#FFFFFF' } : undefined}
                                className={`px-2 py-0.5 text-[10px] font-semibold whitespace-nowrap border cursor-pointer ${
                                  isAuroraUi ? 'rounded-lg' : 'rounded'
                                } ${sel ? 'border-transparent' : 'border-current/15 opacity-80'}`}
                              >
                                {src.label}
                              </button>
                            );
                          })}
                        </div>

                        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                          {EXTENSION_CATEGORIES.map((cat) => {
                            const sel = storeCategory === cat.id;
                            return (
                              <button
                                key={cat.id}
                                type="button"
                                onClick={() => setStoreCategory(cat.id)}
                                style={sel ? { backgroundColor: effectiveAccent, color: '#FFFFFF' } : undefined}
                                className={`px-2 py-0.5 text-[10px] font-medium whitespace-nowrap border cursor-pointer ${
                                  isAuroraUi ? 'rounded-lg' : 'rounded'
                                } ${sel ? 'border-transparent' : 'border-current/15 opacity-75'}`}
                              >
                                {cat.label}
                              </button>
                            );
                          })}
                        </div>

                        {/* Install ANY Chrome Web Store Extension by URL or 32-char ID */}
                        <div className={`p-2.5 border border-current/15 space-y-1.5 ${isAuroraUi ? 'rounded-xl' : 'rounded-lg'}`}>
                          <div className="text-[10px] font-semibold">
                            Get Chrome Web Store Extension (URL or ID)
                          </div>
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={chromeStoreInput}
                              onChange={(e) => setChromeStoreInput(e.target.value)}
                              placeholder="Paste chromewebstore.google.com link or ID..."
                              className={`flex-1 min-w-0 px-2 py-1 border text-[10px] font-mono ${
                                isAuroraUi ? 'rounded-lg' : 'rounded'
                              } ${chromeInputBg}`}
                            />
                            <button
                              type="button"
                              disabled={isFetchingChromeExt}
                              onClick={() => void handleInstallChromeExtensionByInput()}
                              style={{ backgroundColor: effectiveAccent }}
                              className={`px-2.5 py-1 text-[10px] font-semibold text-white whitespace-nowrap cursor-pointer disabled:opacity-60 ${
                                isAuroraUi ? 'rounded-lg' : 'rounded'
                              }`}
                            >
                              {isFetchingChromeExt ? 'Fetching...' : 'Fetch CRX'}
                            </button>
                          </div>
                        </div>

                        {/* Installed Extensions (stored locally) */}
                        <div className="space-y-1.5">
                          <div className="text-[11px] font-semibold opacity-75 flex items-center gap-1.5">
                            <Puzzle className="w-3 h-3" aria-hidden="true" />
                            <span>Installed on Device ({installedExtensions.length})</span>
                          </div>
                          {installedExtensions.length === 0 ? (
                            <p className="text-[10px] opacity-65">
                              0 extensions stored locally. Tap Get below to fetch extensions online only when you want them.
                            </p>
                          ) : (
                            installedExtensions
                              .filter((e) => {
                                if (storeCategory !== 'all' && e.category !== storeCategory) return false;
                                const q = storeSearch.trim().toLowerCase();
                                return (
                                  !q ||
                                  e.name.toLowerCase().includes(q) ||
                                  e.description.toLowerCase().includes(q)
                                );
                              })
                              .map((ext) => {
                                const hasUpdate = ext.version !== ext.latestVersion;
                                const isFetching = Boolean(fetchingIds[`ext:${ext.id}`]);
                                return (
                                  <div
                                    key={ext.id}
                                    className={`p-2.5 border border-current/15 space-y-1.5 ${
                                      isAuroraUi ? 'rounded-xl' : 'rounded-lg'
                                    }`}
                                  >
                                    <div className="flex items-start justify-between gap-2">
                                      <div className="min-w-0">
                                        <div className="text-[11px] font-semibold truncate">{ext.name}</div>
                                        <div className="text-[10px] font-mono opacity-65">
                                          v{ext.version} · {ext.author}
                                          {hasUpdate ? ` → v${ext.latestVersion}` : ''}
                                        </div>
                                      </div>
                                      <div className="flex items-center gap-1 shrink-0">
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setInstalledExtensions((prev) =>
                                              prev.map((x) =>
                                                x.id === ext.id ? { ...x, enabled: !x.enabled } : x
                                              )
                                            )
                                          }
                                          style={
                                            ext.enabled
                                              ? { backgroundColor: effectiveAccent, color: '#FFFFFF' }
                                              : undefined
                                          }
                                          className="px-2 py-0.5 rounded border border-current/20 text-[10px] font-semibold cursor-pointer"
                                        >
                                          {ext.enabled ? 'ON' : 'OFF'}
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setInstalledExtensions((prev) =>
                                              prev.filter((x) => x.id !== ext.id)
                                            );
                                            showToast(`Deleted ${ext.name} from storage`);
                                          }}
                                          aria-label={`Remove ${ext.name}`}
                                          className="p-1 text-[#DC2626] cursor-pointer"
                                        >
                                          <Trash2 className="w-3 h-3" aria-hidden="true" />
                                        </button>
                                      </div>
                                    </div>
                                    {hasUpdate && (
                                      <button
                                        type="button"
                                        disabled={isFetching}
                                        onClick={() =>
                                          void handleFetchAndInstallExtension(ext.id, ext.name, true)
                                        }
                                        style={{ backgroundColor: effectiveAccent }}
                                        className="w-full py-1 rounded text-[10px] font-semibold text-white cursor-pointer"
                                      >
                                        Fetch Update v{ext.latestVersion}
                                      </button>
                                    )}
                                  </div>
                                );
                              })
                          )}
                        </div>

                        {/* Online Store Catalog (fetched on demand) */}
                        <div className="space-y-1.5 pt-1">
                          <div className="text-[11px] font-semibold opacity-75">
                            Online Store Catalog (Fetch on Demand)
                          </div>
                          {isLoadingCatalog && !registryManifest ? (
                            <div className="py-4 text-center text-[11px] opacity-70 flex items-center justify-center gap-1.5">
                              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                              <span>Fetching online Extension Store...</span>
                            </div>
                          ) : (
                            (registryManifest?.extensions ?? buildRegistryManifest().extensions)
                              .filter((e) => {
                                if (installedExtensions.some((inst) => inst.id === e.id)) return false;
                                if (storeSourceFilter === 'chrome-web-store' && e.source !== 'chrome-web-store') return false;
                                if (storeSourceFilter === 'modula' && e.source === 'chrome-web-store') return false;
                                if (storeCategory !== 'all' && e.category !== storeCategory) return false;
                                const q = storeSearch.trim().toLowerCase();
                                return (
                                  !q ||
                                  e.name.toLowerCase().includes(q) ||
                                  e.description.toLowerCase().includes(q) ||
                                  (e.chromeStoreId ? e.chromeStoreId.includes(q) : false)
                                );
                              })
                              .map((ext) => {
                                const isFetching = Boolean(fetchingIds[`ext:${ext.id}`]);
                                return (
                                  <div
                                    key={ext.id}
                                    className={`p-2.5 border border-current/15 flex items-start justify-between gap-2 ${
                                      isAuroraUi ? 'rounded-xl' : 'rounded-lg'
                                    }`}
                                  >
                                    <div className="min-w-0">
                                      <div className="text-[11px] font-semibold truncate">{ext.name}</div>
                                      <div className="text-[10px] opacity-65 line-clamp-2">
                                        {ext.description}
                                      </div>
                                      <div className="text-[9px] font-mono opacity-60 mt-0.5 flex items-center gap-1 flex-wrap">
                                        <Star className="w-2.5 h-2.5 inline text-amber-400" aria-hidden="true" />
                                        <span>
                                          {ext.rating} · {ext.source === 'chrome-web-store' ? 'Chrome Store' : ext.author} · {ext.sizeKb.toFixed(1)} KB
                                        </span>
                                      </div>
                                    </div>
                                    <button
                                      type="button"
                                      disabled={isFetching}
                                      onClick={() =>
                                        void handleFetchAndInstallExtension(ext.id, ext.name, false)
                                      }
                                      style={{ backgroundColor: effectiveAccent }}
                                      className={`px-2.5 py-1 text-[10px] font-semibold text-white shrink-0 inline-flex items-center gap-1 cursor-pointer disabled:opacity-60 ${
                                        isAuroraUi ? 'rounded-lg' : 'rounded'
                                      }`}
                                    >
                                      {isFetching ? (
                                        <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                                      ) : (
                                        <CloudDownload className="w-3 h-3" aria-hidden="true" />
                                      )}
                                      <span>{isFetching ? 'Fetching' : 'Get'}</span>
                                    </button>
                                  </div>
                                );
                              })
                          )}
                        </div>

                        {/* Install Custom Userscript Extension */}
                        <div className="pt-2 border-t border-current/10 space-y-1.5">
                          <div className="text-[11px] font-semibold opacity-75">
                            Install Custom JS Extension
                          </div>
                          <input
                            type="text"
                            value={customExtName}
                            onChange={(e) => setCustomExtName(e.target.value)}
                            placeholder="Extension name (e.g. Auto Scroll)"
                            className={`w-full px-2 py-1.5 rounded border text-[11px] ${chromeInputBg}`}
                          />
                          <textarea
                            rows={2}
                            value={customExtCode}
                            onChange={(e) => setCustomExtCode(e.target.value)}
                            placeholder="JavaScript code to run on pages..."
                            className={`w-full px-2 py-1.5 rounded border text-[10px] font-mono ${chromeInputBg}`}
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const name = customExtName.trim();
                              const script = customExtCode.trim();
                              if (!name || !script) return;
                              setInstalledExtensions((prev) => [
                                {
                                  id: `custom-${Date.now()}`,
                                  name,
                                  category: 'utility',
                                  author: 'Custom',
                                  rating: '5.0',
                                  description: 'Custom user extension',
                                  version: '1.0.0',
                                  latestVersion: '1.0.0',
                                  installed: true,
                                  enabled: true,
                                  builtIn: false,
                                  script,
                                },
                                ...prev,
                              ]);
                              setCustomExtName('');
                              setCustomExtCode('');
                              showToast(`Installed custom extension: ${name}`);
                            }}
                            style={{ backgroundColor: effectiveAccent }}
                            className={`w-full py-1.5 text-[11px] font-semibold text-white cursor-pointer ${
                              isAuroraUi ? 'rounded-xl' : 'rounded'
                            }`}
                          >
                            + Install Custom Extension
                          </button>
                        </div>
                      </div>
                    )}
                  </>
                )}

                {settingsTab === 'updates' && (() => {
                  const outdatedModules = BROWSER_MODULES.filter(
                    (mod) => m[mod.id] && (moduleVersions[mod.id] ?? mod.version) !== mod.latestVersion
                  );
                  const outdatedExts = installedExtensions.filter(
                    (e) => e.installed && e.version !== e.latestVersion
                  );
                  const totalOutdated = outdatedModules.length + outdatedExts.length;
                  const rel = availableRelease ?? BROWSER_RELEASE_UPDATE;
                  return (
                    <div className="space-y-3">
                      {/* Browser UI Update Rollout Card */}
                      {hasBrowserUpdate ? (
                        <div
                          style={{ borderColor: `${effectiveAccent}80` }}
                          className={`p-3 border space-y-2 ${
                            isAuroraUi ? 'rounded-2xl' : 'rounded-xl'
                          } bg-current/5`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="text-[11px] font-bold">
                                Browser Update Ready · v{rel.latestVersion}
                              </div>
                              <div className="text-[10px] font-mono opacity-70">
                                {rel.releaseName} · {rel.sizeKb} KB online bundle
                              </div>
                            </div>
                            <Sparkles
                              className="w-4 h-4 shrink-0"
                              style={{ color: effectiveAccent }}
                              aria-hidden="true"
                            />
                          </div>
                          <ul className="space-y-1 text-[10px] opacity-80 list-disc pl-4">
                            {rel.highlights.map((item) => (
                              <li key={item}>{item}</li>
                            ))}
                          </ul>
                          <button
                            type="button"
                            disabled={isUpdatingBrowser}
                            onClick={() => void handleApplyBrowserUpdate()}
                            style={{ backgroundColor: effectiveAccent }}
                            className="w-full py-2 rounded-lg text-[11px] font-semibold text-white flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                          >
                            {isUpdatingBrowser ? (
                              <>
                                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                                <span>Updating in-place ({updateProgressPct}%)...</span>
                              </>
                            ) : (
                              <>
                                <CloudDownload className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Update In-Place to v{rel.latestVersion} (Keep All Data)</span>
                              </>
                            )}
                          </button>
                          {updateStageLabel && (
                            <div className="space-y-1 pt-1">
                              <div className="h-1.5 rounded-full bg-current/15 overflow-hidden">
                                <div
                                  className="h-full transition-all duration-300"
                                  style={{ width: `${updateProgressPct}%`, backgroundColor: effectiveAccent }}
                                />
                              </div>
                              <div className="text-[10px] font-mono opacity-75">{updateStageLabel}</div>
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="p-3 rounded-xl border border-current/15 space-y-1.5">
                          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#16A34A]">
                            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>
                              {config.appName} v{browserVersion} ({rel.releaseName}) Installed
                            </span>
                          </div>
                          <div className="text-[10px] font-mono opacity-65">
                            {metrics.enabledCount}/{BROWSER_MODULES.length} modules · {installedExtensions.length} extensions · {storageSummary.savedKb.toFixed(1)} KB saved
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setBrowserVersion('2.0.0');
                              try {
                                window.localStorage.setItem(BROWSER_UI_VERSION_KEY, '2.0.0');
                              } catch {
                                // ignore
                              }
                              showToast('Reverted UI to v2.0.0 baseline');
                            }}
                            className="text-[10px] opacity-65 underline cursor-pointer pt-0.5"
                          >
                            Switch back to v2.0.0 classic UI
                          </button>
                        </div>
                      )}

                      <div className="p-2.5 rounded-xl border border-current/15 space-y-1">
                        <div className="text-[10px] font-mono opacity-75">
                          {updateCheckStatus ??
                            'Online registry synced. Modules & extensions download only when installed.'}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={async () => {
                          await fetchOnlineManifest();
                          setUpdateCheckStatus(
                            totalOutdated > 0 || hasBrowserUpdate
                              ? `${hasBrowserUpdate ? '1 browser update, ' : ''}${outdatedModules.length} module update(s) & ${outdatedExts.length} extension update(s) ready.`
                              : `Browser v${browserVersion}, installed modules, and extensions are up to date.`
                          );
                        }}
                        className="w-full py-2 rounded-lg border border-current/20 text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5 ${isLoadingCatalog ? 'animate-spin' : ''}`}
                          aria-hidden="true"
                        />
                        <span>Check Online Registry for Updates</span>
                      </button>

                      {totalOutdated > 0 && (
                        <button
                          type="button"
                          onClick={async () => {
                            for (const mod of outdatedModules) {
                              await handleFetchAndInstallModule(mod.id, mod.name, true);
                            }
                            for (const ext of outdatedExts) {
                              await handleFetchAndInstallExtension(ext.id, ext.name, true);
                            }
                            setUpdateCheckStatus(
                              `Fetched & updated ${outdatedModules.length} modules & ${outdatedExts.length} extensions.`
                            );
                          }}
                          style={{ backgroundColor: effectiveAccent }}
                          className="w-full py-2 rounded-lg text-[11px] font-semibold text-white cursor-pointer"
                        >
                          Fetch &amp; Update All Modules/Exts ({totalOutdated})
                        </button>
                      )}
                    </div>
                  );
                })()}
              </div>
            </div>
          )}
        </div>

        {/* Bottom Omnibox (when bottom-omnibox is ON) */}
        {isBottomOmnibox && omniboxBlock}

        {/* Edge Swipe Gesture Bar Module */}
        {m['gesture-bar'] && (
          <div
            data-testid="preview-gesture-bar"
            className={`px-4 py-1.5 border-t flex items-center justify-between text-[10px] font-mono ${chromeBg}`}
          >
            <button
              type="button"
              onClick={handleGoBack}
              disabled={activeTab.historyIndex <= 0}
              className="inline-flex items-center gap-1 opacity-75 hover:opacity-100 disabled:opacity-30 cursor-pointer"
            >
              <ArrowLeft className="w-3 h-3" aria-hidden="true" />
              <span>Swipe Back</span>
            </button>
            <span className="w-16 h-1 rounded-full bg-current/30" aria-hidden="true" />
            <button
              type="button"
              onClick={handleGoForward}
              disabled={activeTab.historyIndex >= activeTab.history.length - 1}
              className="inline-flex items-center gap-1 opacity-75 hover:opacity-100 disabled:opacity-30 cursor-pointer"
            >
              <span>Forward</span>
              <ArrowRight className="w-3 h-3" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
    </div>
  );

  if (isFullscreen) {
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Fullscreen interactive Modula Browser preview"
        className="fixed inset-0 z-50 bg-[#0F172A]/85 backdrop-blur-xs flex flex-col items-center justify-center p-4"
      >
        <div className="w-full max-w-[460px] flex items-center justify-between mb-3 text-white">
          <span className="text-sm font-semibold">Live Browser Test Mode</span>
          <button
            type="button"
            onClick={onToggleFullscreen}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white/10 hover:bg-white/20 rounded-lg transition-colors cursor-pointer"
          >
            <Minimize2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Exit Fullscreen</span>
          </button>
        </div>
        {deviceShell}
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center">
      <div className={`w-full flex items-center justify-between mb-3 ${isDesktopTarget ? 'max-w-[440px]' : 'max-w-[388px]'}`}>
        <div>
          <div className="flex items-center gap-1.5">
            <h2 className="text-sm font-semibold text-[#0F172A]">
              Live {platformTarget.platform === 'windows' ? 'Windows 7+' : platformTarget.platform === 'linux' ? 'Linux' : 'Android'} Preview
            </h2>
            {platformTarget.isBeta && (
              <span className="text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded bg-[#FEF3C7] text-[#92400E] border border-[#FDE68A]">
                Beta
              </span>
            )}
          </div>
          <p className="text-xs text-[#64748B]">
            {platformTarget.shortLabel} · Drag tabs &amp; create Tab Islands live
          </p>
        </div>
        <button
          type="button"
          onClick={onToggleFullscreen}
          aria-label="Expand browser preview fullscreen"
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[36px] text-xs font-medium text-[#475569] hover:text-[#0F172A] bg-white border border-[#E4E7EC] rounded-lg transition-colors cursor-pointer"
        >
          <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Expand</span>
        </button>
      </div>
      {deviceShell}
    </div>
  );
}
