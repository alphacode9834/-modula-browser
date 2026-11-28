import {
  BROWSER_MODULES,
  DEMO_PAGES,
  PLATFORM_META,
  PRESET_DEFINITIONS,
  SEARCH_ENGINES,
  createEnabledMap,
} from '../data/modules.ts';
import type {
  BenchmarkReport,
  BrowserConfig,
  BrowserMetrics,
  ModuleId,
  PresetId,
  SearchEngineId,
  TargetPlatform,
} from '../types/browser.ts';

/** Base footprint of the minimal AndroidX WebView Chromium shell (no optional modules) */
export const BASE_SHELL_STARTUP_MS = 142;
export const BASE_SHELL_RAM_MB = 38.0;
export const BASE_SHELL_APK_MB = 7.8;
export const BASE_PAGE_LOAD_MS = 1280;

/** Stock mainstream Chromium-based Android browser reference metrics */
export const STOCK_CHROME_STARTUP_MS = 485;
export const STOCK_CHROME_RAM_MB = 164.0;
export const STOCK_CHROME_APK_MB = 148.0;
export const STOCK_CHROME_PAGE_LOAD_MS = 1460;

export function calculateMetrics(
  enabledModules: Record<ModuleId, boolean>,
  targetPlatform: TargetPlatform = 'android'
): BrowserMetrics {
  const plat = PLATFORM_META[targetPlatform] ?? PLATFORM_META.android;
  let startupMs = plat.baseStartupMs;
  let ramMb = plat.baseRamMb;
  let apkMb = plat.baseSizeMb;
  let pageLoadMs = BASE_PAGE_LOAD_MS;
  let enabledCount = 0;

  let maxStartupMs = plat.baseStartupMs;
  let maxRamMb = plat.baseRamMb;
  let maxApkMb = plat.baseSizeMb;

  for (const mod of BROWSER_MODULES) {
    maxStartupMs += mod.startupMs;
    maxRamMb += mod.ramMb;
    maxApkMb += mod.apkMb;

    if (enabledModules[mod.id]) {
      enabledCount += 1;
      startupMs += mod.startupMs;
      ramMb += mod.ramMb;
      apkMb += mod.apkMb;
      pageLoadMs += mod.pageLoadDeltaMs;
    }
  }

  // Clamp average page load time to realistic minimum
  pageLoadMs = Math.max(240, Math.round(pageLoadMs));
  const roundedRam = Math.round(ramMb * 10) / 10;
  const roundedApk = Math.round(apkMb * 100) / 100;

  const startupDelta = startupMs - plat.baseStartupMs;
  let speedRating: BrowserMetrics['speedRating'] = 'Balanced';
  if (startupDelta <= 75 && pageLoadMs <= 650) {
    speedRating = 'Ultra-Fast';
  } else if (startupDelta <= 170 && pageLoadMs <= 920) {
    speedRating = 'Fast';
  } else if (startupDelta > 260 || enabledCount >= 32) {
    speedRating = 'Feature-Heavy';
  }

  return {
    coldStartMs: Math.round(startupMs),
    baseRamMb: roundedRam,
    apkSizeMb: roundedApk,
    avgPageLoadMs: pageLoadMs,
    enabledCount,
    totalCount: BROWSER_MODULES.length,
    startupSavedMs: Math.max(0, Math.round(maxStartupMs - startupMs)),
    ramSavedMb: Math.max(0, Math.round((maxRamMb - ramMb) * 10) / 10),
    apkSavedMb: Math.max(0, Math.round((maxApkMb - apkMb) * 100) / 100),
    speedRating,
  };
}

export function detectActivePreset(enabledModules: Record<ModuleId, boolean>): PresetId | null {
  for (const preset of Object.values(PRESET_DEFINITIONS)) {
    const presetSet = new Set(preset.enabledIds);
    const matches = BROWSER_MODULES.every((m) => Boolean(enabledModules[m.id]) === presetSet.has(m.id));
    if (matches) {
      return preset.id;
    }
  }
  return null;
}

export function applyPreset(config: BrowserConfig, presetId: PresetId): BrowserConfig {
  const preset = PRESET_DEFINITIONS[presetId];
  return {
    ...config,
    enabledModules: createEnabledMap(preset.enabledIds),
  };
}

export interface ResolvedNavigation {
  kind: 'start' | 'demo' | 'search' | 'external';
  url: string;
  title: string;
  query?: string;
}

export function resolveNavigationInput(
  rawInput: string,
  searchEngine: SearchEngineId
): ResolvedNavigation {
  const trimmed = rawInput.trim();
  if (!trimmed || trimmed === 'modula://start' || trimmed === 'about:blank') {
    return {
      kind: 'start',
      url: 'modula://start',
      title: 'New Tab',
    };
  }

  // Exact match to built-in demo pages
  const matchedDemo = DEMO_PAGES.find(
    (p) =>
      p.url.toLowerCase() === trimmed.toLowerCase() ||
      p.domain.toLowerCase() === trimmed.toLowerCase() ||
      `https://${p.domain}`.toLowerCase() === trimmed.toLowerCase()
  );
  if (matchedDemo) {
    return {
      kind: 'demo',
      url: matchedDemo.url,
      title: matchedDemo.title,
    };
  }

  // Search URL format
  if (trimmed.startsWith('modula://search?q=')) {
    const q = decodeURIComponent(trimmed.slice('modula://search?q='.length));
    return {
      kind: 'search',
      url: trimmed,
      title: `${q} — ${SEARCH_ENGINES[searchEngine].name}`,
      query: q,
    };
  }

  // Looks like a domain or URL (no spaces and has a dot or protocol)
  const hasProtocol = /^https?:\/\//i.test(trimmed);
  const looksLikeDomain = !/\s/.test(trimmed) && /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/.*)?$/i.test(trimmed);

  if (hasProtocol || looksLikeDomain) {
    const normalizedUrl = hasProtocol ? trimmed : `https://${trimmed}`;
    // Re-check demo match after protocol normalization
    const demoAfterNorm = DEMO_PAGES.find(
      (p) => normalizedUrl.toLowerCase().startsWith(`https://${p.domain}`)
    );
    if (demoAfterNorm) {
      return {
        kind: 'demo',
        url: demoAfterNorm.url,
        title: demoAfterNorm.title,
      };
    }
    try {
      const parsed = new URL(normalizedUrl);
      return {
        kind: 'external',
        url: parsed.toString(),
        title: parsed.hostname,
      };
    } catch {
      // Fall through to search
    }
  }

  // Treat as search query
  const encoded = encodeURIComponent(trimmed);
  return {
    kind: 'search',
    url: `modula://search?q=${encoded}`,
    title: `${trimmed} — ${SEARCH_ENGINES[searchEngine].name}`,
    query: trimmed,
  };
}

export function validateConfig(config: BrowserConfig): {
  valid: boolean;
  errors: Record<string, string>;
} {
  const errors: Record<string, string> = {};
  if (!config.appName.trim()) {
    errors.appName = 'App name is required for the Android manifest.';
  } else if (config.appName.trim().length > 32) {
    errors.appName = 'Keep app name under 32 characters for Android launcher labels.';
  }

  const pkgPattern = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/;
  if (!pkgPattern.test(config.packageId.trim())) {
    errors.packageId = 'Use reverse-domain lowercase format (e.g. com.modula.browser).';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

export function runBenchmarkSimulation(enabledModules: Record<ModuleId, boolean>): BenchmarkReport {
  const custom = calculateMetrics(enabledModules);
  const bareMetal = calculateMetrics(createEnabledMap(PRESET_DEFINITIONS['bare-metal'].enabledIds));

  const networkCustom = Math.round(custom.avgPageLoadMs * 0.52);
  const networkBare = Math.round(bareMetal.avgPageLoadMs * 0.52);
  const networkStock = Math.round(STOCK_CHROME_PAGE_LOAD_MS * 0.58);

  const scriptParseCustom = Math.round(custom.avgPageLoadMs * 0.31);
  const scriptParseBare = Math.round(bareMetal.avgPageLoadMs * 0.31);
  const scriptParseStock = Math.round(STOCK_CHROME_PAGE_LOAD_MS * 0.28);

  const layoutPaintCustom = Math.max(45, custom.avgPageLoadMs - networkCustom - scriptParseCustom);
  const layoutPaintBare = Math.max(40, bareMetal.avgPageLoadMs - networkBare - scriptParseBare);
  const layoutPaintStock = Math.max(80, STOCK_CHROME_PAGE_LOAD_MS - networkStock - scriptParseStock);

  const stages = [
    {
      id: 'cold-boot',
      label: 'Android Cold Boot + WebView Init',
      customMs: custom.coldStartMs,
      bareMetalMs: bareMetal.coldStartMs,
      stockChromeMs: STOCK_CHROME_STARTUP_MS,
    },
    {
      id: 'network-filter',
      label: 'Network Request & Tracker Interception',
      customMs: networkCustom,
      bareMetalMs: networkBare,
      stockChromeMs: networkStock,
    },
    {
      id: 'script-eval',
      label: 'V8 JavaScript Parse & Execution',
      customMs: scriptParseCustom,
      bareMetalMs: scriptParseBare,
      stockChromeMs: scriptParseStock,
    },
    {
      id: 'blink-paint',
      label: 'Blink Style, Layout & First Paint',
      customMs: layoutPaintCustom,
      bareMetalMs: layoutPaintBare,
      stockChromeMs: layoutPaintStock,
    },
  ];

  const totalCustomMs = stages.reduce((acc, s) => acc + s.customMs, 0);
  const totalBareMetalMs = stages.reduce((acc, s) => acc + s.bareMetalMs, 0);
  const totalStockChromeMs = stages.reduce((acc, s) => acc + s.stockChromeMs, 0);

  const speedupVsStockPct = Math.round(
    ((totalStockChromeMs - totalCustomMs) / totalStockChromeMs) * 100
  );

  return {
    timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
    stages,
    totalCustomMs,
    totalBareMetalMs,
    totalStockChromeMs,
    speedupVsStockPct,
  };
}

export function getHeaviestEnabledModules(
  enabledModules: Record<ModuleId, boolean>,
  limit = 5
) {
  return BROWSER_MODULES.filter((m) => enabledModules[m.id] && m.category !== 'performance')
    .sort((a, b) => b.startupMs + b.ramMb * 2 - (a.startupMs + a.ramMb * 2))
    .slice(0, limit);
}
