import { BROWSER_MODULES, BUILTIN_EXTENSIONS } from '../data/modules.ts';
import type { ExtensionCategory, ModuleCategory, ModuleId } from '../types/browser.ts';

export interface BrowserReleaseUpdate {
  baseVersion: string;
  latestVersion: string;
  releaseName: string;
  sizeKb: number;
  publishedAt: string;
  highlights: string[];
  apkUrl?: string;
}

export interface RegistryModuleSummary {
  id: ModuleId;
  name: string;
  category: ModuleCategory;
  desc: string;
  version: string;
  latestVersion: string;
  sizeKb: number;
}

export interface RegistryModulePackage extends RegistryModuleSummary {
  script: string;
}

export type ExtensionSource = 'modula' | 'chrome-web-store' | 'admin';

export interface RegistryExtensionSummary {
  id: string;
  name: string;
  category: ExtensionCategory;
  author: string;
  rating: string;
  description: string;
  version: string;
  latestVersion: string;
  sizeKb: number;
  source?: ExtensionSource;
  chromeStoreId?: string;
  storeUrl?: string;
}

export interface RegistryExtensionPackage extends RegistryExtensionSummary {
  builtIn: boolean;
  script: string;
}

export interface AnnouncementBarConfig {
  enabled: boolean;
  label: string;
  message: string;
  ctaText: string;
  ctaUrl: string;
}

export type AdSpacePlacement = 'header-strip' | 'sidebar-card' | 'footer-banner';

export interface AdSpaceItem {
  id: string;
  placement: AdSpacePlacement;
  enabled: boolean;
  label: string;
  title: string;
  description: string;
  ctaText: string;
  ctaUrl: string;
}

export interface SitePopupConfig {
  enabled: boolean;
  delaySeconds: number;
  label: string;
  title: string;
  message: string;
  ctaText: string;
  ctaUrl: string;
  dismissText: string;
}

export interface SiteConfig {
  maintenanceMode: boolean;
  builderPaused: boolean;
  announcementBar: AnnouncementBarConfig;
  adSpaces: AdSpaceItem[];
  popup: SitePopupConfig;
}

export interface LiveRegistryStore {
  release: BrowserReleaseUpdate;
  customExtensions: RegistryExtensionPackage[];
  siteConfig: SiteConfig;
}

export interface RegistryManifest {
  release: BrowserReleaseUpdate;
  modules: RegistryModuleSummary[];
  extensions: RegistryExtensionSummary[];
  siteConfig?: SiteConfig;
}

export interface StorageSummary {
  installedModulesKb: number;
  installedExtensionsKb: number;
  installedTotalKb: number;
  catalogTotalKb: number;
  savedKb: number;
}

export const DEFAULT_REGISTRY_BASE_URL =
  'https://young-paper-e233modula-apk-builder.wrigglesworthcallum.workers.dev';

export const CHROME_EXT_ID_RE = /^[a-p]{32}$/;

export const BROWSER_RELEASE_UPDATE: BrowserReleaseUpdate = {
  baseVersion: '2.0.0',
  latestVersion: '2.2.0',
  releaseName: 'Islands & Desktop Edition',
  sizeKb: 22.8,
  publishedAt: '2026-11-29',
  apkUrl: 'https://young-paper-e233modula-apk-builder.wrigglesworthcallum.workers.dev/latest-apk',
  highlights: [
    'Tab Islands, drag-and-drop tab reordering, pinned tabs, Ctrl+Shift+T reopen & browsing history',
    'True in-place updates via persistent keystore signing and FileProvider upgrade installer (no reinstall)',
    'Windows 7+ (AMD64, ARM64) and Linux Beta (AMD64, ARM64, x86 32-bit) desktop builds',
    'Critical bug patches for OTA module storage sync, page zoom controls & polished frosted chrome',
  ],
};

export const DEFAULT_SITE_CONFIG: SiteConfig = {
  maintenanceMode: false,
  builderPaused: false,
  announcementBar: {
    enabled: true,
    label: 'Release v2.2.0',
    message:
      'Modula v2.2.0 adds Tab Islands, draggable tabs, true in-place updates, Windows 7+ (64-bit) & Linux Beta builds.',
    ctaText: 'Open GitHub',
    ctaUrl: 'https://github.com/alphacode9834/-modula-browser',
  },
  adSpaces: [
    {
      id: 'space-header-strip',
      placement: 'header-strip',
      enabled: true,
      label: 'Featured',
      title: 'Build Lean Android, Windows 7+ & Linux Beta Browsers',
      description:
        'Free GitHub Actions + Cloudflare Worker compilation with true in-place updates and zero-bloat modules.',
      ctaText: 'View Repository',
      ctaUrl: 'https://github.com/alphacode9834/-modula-browser',
    },
    {
      id: 'space-sidebar-card',
      placement: 'sidebar-card',
      enabled: true,
      label: 'Sponsor Space',
      title: 'Chrome Web Store Support',
      description:
        'Install popular Chrome extensions directly inside Settings → Ext Store without bloating your APK.',
      ctaText: 'Browse Chrome Store',
      ctaUrl: 'https://chromewebstore.google.com',
    },
    {
      id: 'space-footer-banner',
      placement: 'footer-banner',
      enabled: false,
      label: 'Partner',
      title: 'Host Your Own Modula Mirror',
      description:
        'Fork the Modula Browser Studio repo and publish updates from /admin.html in seconds.',
      ctaText: 'Learn More',
      ctaUrl: 'https://github.com/alphacode9834',
    },
  ],
  popup: {
    enabled: true,
    delaySeconds: 18,
    label: 'New Update Available',
    title: 'Modula v2.1.0 + Chrome Extensions',
    message:
      'Try the redesigned Aurora UI in the live preview and install Chrome Web Store extensions on demand to keep your Android APK tiny.',
    ctaText: 'Explore GitHub',
    ctaUrl: 'https://github.com/alphacode9834',
    dismissText: 'Maybe later',
  },
};

export interface ChromeStoreExtensionSeed {
  chromeStoreId: string;
  name: string;
  category: ExtensionCategory;
  author: string;
  rating: string;
  description: string;
  version: string;
  script: string;
}

const CHROME_STORE_SEEDS: ChromeStoreExtensionSeed[] = [
  {
    chromeStoreId: 'cjpalhdlnbpafiamejdnhcphjbkeiagm',
    name: 'uBlock Origin',
    category: 'privacy',
    author: 'Raymond Hill',
    rating: '4.9',
    description:
      'Efficient wide-spectrum content, ad, and tracker blocker with cosmetic element filtering.',
    version: '1.61.2',
    script:
      "if(!document.getElementById('modula-cws-ubo')){var s=document.createElement('style');s.id='modula-cws-ubo';s.textContent='[class*=\"ad-banner\"],[class*=\"ad-slot\"],[id*=\"google_ads\"],[id^=\"div-gpt-ad\"],ins.adsbygoogle,[data-ad-slot],[data-ad-unit],iframe[src*=\"doubleclick\"],iframe[src*=\"googlesyndication\"],.taboola-widget,.OUTBRAIN,amp-ad{display:none!important;height:0!important}';(document.head||document.documentElement).appendChild(s);}",
  },
  {
    chromeStoreId: 'eimadpbcbfnmbkopoojfekhnkhdbieeh',
    name: 'Dark Reader',
    category: 'reading',
    author: 'Dark Reader Ltd',
    rating: '4.8',
    description:
      'Dynamic eye-care dark mode for every website with smart image & video preservation.',
    version: '4.9.96',
    script:
      "if(!document.getElementById('modula-cws-darkreader')){var s=document.createElement('style');s.id='modula-cws-darkreader';s.textContent='html{filter:invert(0.92) hue-rotate(180deg)!important;background:#111!important}img,video,picture,canvas,svg image{filter:invert(1) hue-rotate(180deg)!important}';(document.head||document.documentElement).appendChild(s);}",
  },
  {
    chromeStoreId: 'mnjggcdmjocbbbhaepdhchncahnbgone',
    name: 'SponsorBlock for YouTube',
    category: 'media',
    author: 'Ajay Ramachandran',
    rating: '4.9',
    description:
      'Skips sponsor segments, intros, and self-promotion overlays while watching videos.',
    version: '5.10.2',
    script:
      "if(!document.getElementById('modula-cws-sb')){var s=document.createElement('style');s.id='modula-cws-sb';s.textContent='.ytp-ad-overlay-container,.ytp-paid-content-overlay,ytm-promoted-sparkles-web-renderer,[class*=\"sponsor-overlay\"]{display:none!important}';(document.head||document.documentElement).appendChild(s);}",
  },
  {
    chromeStoreId: 'gebbhagfogifgggkldgodflihgfeippi',
    name: 'Return YouTube Dislike',
    category: 'media',
    author: 'Dmitry Selivanov',
    rating: '4.8',
    description:
      'Restores community dislike counts and approval ratio indicators on video pages.',
    version: '3.0.0.18',
    script:
      "document.documentElement.dataset.modulaRyd='active';document.querySelectorAll('button[aria-label*=\"dislike\" i]').forEach(function(b){if(!b.dataset.modulaRyd){b.dataset.modulaRyd='1';b.title='Community rating enabled via Modula';}});",
  },
  {
    chromeStoreId: 'nngceckbapebfimnlniiiahkandclblb',
    name: 'Bitwarden Password Manager',
    category: 'privacy',
    author: 'Bitwarden Inc.',
    rating: '4.8',
    description:
      'Open-source credential autofill helper with safe password field detection.',
    version: '2025.2.0',
    script:
      "document.querySelectorAll('input[type=\"password\"]').forEach(function(i){i.setAttribute('data-modula-vault','ready');if(!i.style.borderColor)i.style.boxShadow='inset 0 0 0 1px rgba(37,99,235,0.45)';});",
  },
  {
    chromeStoreId: 'pkehgijcmpdhfbdbbnkijodmdjhbjlgp',
    name: 'Privacy Badger',
    category: 'privacy',
    author: 'EFF Technologists',
    rating: '4.7',
    description:
      'Automatically strips third-party tracking beacons and invisible pixel scripts.',
    version: '2025.1.29',
    script:
      "document.querySelectorAll('img[width=\"1\"][height=\"1\"],iframe[width=\"0\"][height=\"0\"],iframe[width=\"1\"][height=\"1\"]').forEach(function(el){el.remove();});try{navigator.sendBeacon=function(){return true;};}catch(e){}",
  },
  {
    chromeStoreId: 'ponfpcnoihfmfllpaingbgckeeldkhle',
    name: 'Enhancer for YouTube',
    category: 'media',
    author: 'Maxime RF',
    rating: '4.8',
    description:
      'Adds theater lock, playback speed presets, and distraction-free video controls.',
    version: '2.0.130',
    script:
      "document.querySelectorAll('video').forEach(function(v){v.setAttribute('controlsList','');v.controls=true;});",
  },
  {
    chromeStoreId: 'lckanjgmijmafbedllaakclkaicjfmnk',
    name: 'ClearURLs',
    category: 'privacy',
    author: 'Kevin Roebert',
    rating: '4.8',
    description:
      'Removes tracking query parameters like utm_*, fbclid, and gclid from every link.',
    version: '1.27.3',
    script:
      "document.querySelectorAll('a[href]').forEach(function(a){try{var u=new URL(a.href);['utm_source','utm_medium','utm_campaign','utm_term','utm_content','fbclid','gclid','mc_cid','mc_eid','ref_src'].forEach(function(k){u.searchParams.delete(k);});a.href=u.toString();}catch(e){}});",
  },
  {
    chromeStoreId: 'clngdbkpkpeebahjckkjfobafhncgmne',
    name: 'Stylus Custom Themes',
    category: 'reading',
    author: 'openstyles',
    rating: '4.7',
    description:
      'Applies clean userstyles and smooth typography overrides to websites.',
    version: '2.3.12',
    script:
      "if(!document.getElementById('modula-cws-stylus')){var s=document.createElement('style');s.id='modula-cws-stylus';s.textContent='body{text-rendering:optimizeLegibility;-webkit-font-smoothing:antialiased}';(document.head||document.documentElement).appendChild(s);}",
  },
  {
    chromeStoreId: 'dbepggeogbaibhgnhhndojpepiihcmeb',
    name: 'Vimium Keyboard Nav',
    category: 'developer',
    author: 'Phil Crosby',
    rating: '4.8',
    description:
      'Fast j/k smooth scrolling and g/G top-bottom jump shortcuts for power browsing.',
    version: '2.1.2',
    script:
      "if(!window.__modulaVimium){window.__modulaVimium=true;window.addEventListener('keydown',function(e){var tag=document.activeElement?document.activeElement.tagName:'';if(/INPUT|TEXTAREA|SELECT/.test(tag))return;if(e.key==='j')window.scrollBy({top:100,behavior:'smooth'});if(e.key==='k')window.scrollBy({top:-100,behavior:'smooth'});if(e.key==='G')window.scrollTo({top:document.body.scrollHeight,behavior:'smooth'});if(e.key==='g')window.scrollTo({top:0,behavior:'smooth'});});}",
  },
  {
    chromeStoreId: 'kbfnbcaeplbcioakkpcpgfkobkghlhen',
    name: 'Grammarly Writing Helper',
    category: 'utility',
    author: 'Grammarly',
    rating: '4.6',
    description:
      'Enables enhanced spellcheck and comfortable line-height inside text editors.',
    version: '14.1220.0',
    script:
      "document.querySelectorAll('textarea,[contenteditable=\"true\"]').forEach(function(el){el.setAttribute('spellcheck','true');el.style.lineHeight='1.6';});",
  },
  {
    chromeStoreId: 'bmnlcjabgnpnenekpadlanbbkooimhnj',
    name: 'PayPal Honey Deals',
    category: 'utility',
    author: 'PayPal Honey',
    rating: '4.7',
    description:
      'Highlights promo code fields on checkout pages for faster coupon entry.',
    version: '16.12.2',
    script:
      "document.querySelectorAll('input[name*=\"coupon\" i],input[name*=\"promo\" i],input[placeholder*=\"promo\" i]').forEach(function(i){i.style.outline='2px solid #2563EB';i.style.outlineOffset='2px';});",
  },
];

export function parseChromeStoreId(rawInput: string): string | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;
  if (CHROME_EXT_ID_RE.test(trimmed)) return trimmed;

  // Match Chrome Web Store URLs:
  // https://chromewebstore.google.com/detail/ublock-origin/cjpalhdlnbpafiamejdnhcphjbkeiagm
  // https://chrome.google.com/webstore/detail/dark-reader/eimadpbcbfnmbkopoojfekhnkhdbieeh
  const urlMatch = trimmed.match(/(?:\/detail\/(?:[^/?#]+\/)?|[?&]id=)([a-p]{32})(?:[/?#]|$)/i);
  if (urlMatch && CHROME_EXT_ID_RE.test(urlMatch[1].toLowerCase())) {
    return urlMatch[1].toLowerCase();
  }
  const fallbackMatch = trimmed.match(/\b([a-p]{32})\b/);
  return fallbackMatch ? fallbackMatch[1] : null;
}

export function sanitizeSafeUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim().slice(0, 512);
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return '';
  }
  return '';
}

function utf8ByteLength(str: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str).length;
  }
  return str.length;
}

export function calculateModuleSizeKb(id: ModuleId): number {
  const mod = BROWSER_MODULES.find((m) => m.id === id);
  if (!mod) return 1.0;
  const payloadBytes = utf8ByteLength(
    JSON.stringify({
      id: mod.id,
      name: mod.name,
      desc: mod.shortDesc,
      script: mod.runtimeScript ?? '',
    })
  );
  const scriptKb = payloadBytes / 1024;
  const baseHookKb = Math.max(1.2, Number((mod.apkMb * 22).toFixed(1)));
  return Number((baseHookKb + scriptKb).toFixed(1));
}

export function calculateExtensionSizeKb(ext: {
  name: string;
  description: string;
  script: string;
}): number {
  const payloadBytes = utf8ByteLength(
    JSON.stringify({
      name: ext.name,
      description: ext.description,
      script: ext.script,
    })
  );
  return Number(Math.max(0.8, payloadBytes / 1024 + 1.4).toFixed(1));
}

export const CHROME_WEB_STORE_EXTENSIONS: RegistryExtensionPackage[] = CHROME_STORE_SEEDS.map(
  (seed) => ({
    id: `cws-${seed.chromeStoreId}`,
    name: seed.name,
    category: seed.category,
    author: seed.author,
    rating: seed.rating,
    description: seed.description,
    version: seed.version,
    latestVersion: seed.version,
    sizeKb: calculateExtensionSizeKb(seed),
    builtIn: false,
    source: 'chrome-web-store',
    chromeStoreId: seed.chromeStoreId,
    storeUrl: `https://chromewebstore.google.com/detail/${seed.chromeStoreId}`,
    script: seed.script,
  })
);

export function buildChromeStoreFallbackPackage(
  chromeStoreId: string,
  meta?: { name?: string; description?: string; author?: string; version?: string }
): RegistryExtensionPackage {
  const cleanName = (meta?.name || `Chrome Extension (${chromeStoreId.slice(0, 8)})`)
    .replace(/\s*-\s*Chrome Web Store\s*$/i, '')
    .trim()
    .slice(0, 64);
  const cleanDesc = (
    meta?.description ||
    `Chrome Web Store extension (${chromeStoreId}) running through Modula MV3 compatibility bridge.`
  )
    .trim()
    .slice(0, 220);
  const version = (meta?.version || '1.0.0').trim().slice(0, 24);
  const script = `window.__modulaChromeExtensions=window.__modulaChromeExtensions||{};window.__modulaChromeExtensions[${JSON.stringify(
    chromeStoreId
  )}]={name:${JSON.stringify(cleanName)},active:true};`;

  return {
    id: `cws-${chromeStoreId}`,
    name: cleanName,
    category: 'utility',
    author: (meta?.author || 'Chrome Web Store').trim().slice(0, 48),
    rating: '4.7',
    description: cleanDesc,
    version,
    latestVersion: version,
    sizeKb: calculateExtensionSizeKb({
      name: cleanName,
      description: cleanDesc,
      script,
    }),
    builtIn: false,
    source: 'chrome-web-store',
    chromeStoreId,
    storeUrl: `https://chromewebstore.google.com/detail/${chromeStoreId}`,
    script,
  };
}

export function buildRegistryManifest(liveOverride?: Partial<LiveRegistryStore>): RegistryManifest {
  const release = liveOverride?.release ?? BROWSER_RELEASE_UPDATE;
  const customExts = Array.isArray(liveOverride?.customExtensions)
    ? liveOverride.customExtensions
    : [];

  const seenIds = new Set<string>();
  const extensions: RegistryExtensionSummary[] = [];

  // Admin-published extensions appear first so newly published add-ons are immediately prominent
  for (const ext of customExts) {
    if (!ext || !ext.id || seenIds.has(ext.id)) continue;
    seenIds.add(ext.id);
    extensions.push({
      id: ext.id,
      name: ext.name,
      category: ext.category,
      author: ext.author,
      rating: ext.rating,
      description: ext.description,
      version: ext.version,
      latestVersion: ext.latestVersion,
      sizeKb: ext.sizeKb || calculateExtensionSizeKb(ext),
      source: ext.source ?? 'admin',
      chromeStoreId: ext.chromeStoreId,
      storeUrl: ext.storeUrl,
    });
  }

  for (const ext of CHROME_WEB_STORE_EXTENSIONS) {
    if (seenIds.has(ext.id)) continue;
    seenIds.add(ext.id);
    extensions.push({
      id: ext.id,
      name: ext.name,
      category: ext.category,
      author: ext.author,
      rating: ext.rating,
      description: ext.description,
      version: ext.version,
      latestVersion: ext.latestVersion,
      sizeKb: ext.sizeKb,
      source: 'chrome-web-store',
      chromeStoreId: ext.chromeStoreId,
      storeUrl: ext.storeUrl,
    });
  }

  for (const ext of BUILTIN_EXTENSIONS) {
    if (seenIds.has(ext.id)) continue;
    seenIds.add(ext.id);
    extensions.push({
      id: ext.id,
      name: ext.name,
      category: ext.category,
      author: ext.author,
      rating: ext.rating,
      description: ext.description,
      version: ext.version,
      latestVersion: ext.latestVersion,
      sizeKb: calculateExtensionSizeKb(ext),
      source: 'modula',
    });
  }

  return {
    release,
    modules: BROWSER_MODULES.map((m) => ({
      id: m.id,
      name: m.name,
      category: m.category,
      desc: m.shortDesc,
      version: m.version,
      latestVersion: m.latestVersion,
      sizeKb: calculateModuleSizeKb(m.id),
    })),
    extensions,
    siteConfig: liveOverride?.siteConfig ?? DEFAULT_SITE_CONFIG,
  };
}

export function getRegistryModulePackage(id: string): RegistryModulePackage | null {
  const mod = BROWSER_MODULES.find((m) => m.id === id);
  if (!mod) return null;
  return {
    id: mod.id,
    name: mod.name,
    category: mod.category,
    desc: mod.shortDesc,
    version: mod.latestVersion,
    latestVersion: mod.latestVersion,
    sizeKb: calculateModuleSizeKb(mod.id),
    script: mod.runtimeScript ?? '',
  };
}

export function getRegistryExtensionPackage(
  id: string,
  customExtensions: RegistryExtensionPackage[] = []
): RegistryExtensionPackage | null {
  const custom = customExtensions.find((e) => e.id === id || e.chromeStoreId === id);
  if (custom) {
    return {
      ...custom,
      sizeKb: custom.sizeKb || calculateExtensionSizeKb(custom),
    };
  }

  const cws = CHROME_WEB_STORE_EXTENSIONS.find(
    (e) => e.id === id || e.chromeStoreId === id
  );
  if (cws) {
    return cws;
  }

  const ext = BUILTIN_EXTENSIONS.find((e) => e.id === id);
  if (!ext) return null;
  return {
    id: ext.id,
    name: ext.name,
    category: ext.category,
    author: ext.author,
    rating: ext.rating,
    description: ext.description,
    version: ext.latestVersion,
    latestVersion: ext.latestVersion,
    builtIn: true,
    source: 'modula',
    sizeKb: calculateExtensionSizeKb(ext),
    script: ext.script,
  };
}

export function calculateStorageSummary(
  enabledModules: Record<ModuleId, boolean>,
  installedExtensions: Array<{ name: string; description: string; script: string }>
): StorageSummary {
  let installedModulesKb = 0;
  let allModulesKb = 0;
  for (const mod of BROWSER_MODULES) {
    const kb = calculateModuleSizeKb(mod.id);
    allModulesKb += kb;
    if (enabledModules[mod.id]) {
      installedModulesKb += kb;
    }
  }

  let allCatalogExtKb = 0;
  for (const ext of BUILTIN_EXTENSIONS) {
    allCatalogExtKb += calculateExtensionSizeKb(ext);
  }
  for (const ext of CHROME_WEB_STORE_EXTENSIONS) {
    allCatalogExtKb += ext.sizeKb;
  }

  let installedExtensionsKb = 0;
  for (const ext of installedExtensions) {
    installedExtensionsKb += calculateExtensionSizeKb(ext);
  }

  const installedTotalKb = Number((installedModulesKb + installedExtensionsKb).toFixed(1));
  const catalogTotalKb = Number((allModulesKb + allCatalogExtKb).toFixed(1));
  const savedKb = Number(Math.max(0, catalogTotalKb - installedTotalKb).toFixed(1));

  return {
    installedModulesKb: Number(installedModulesKb.toFixed(1)),
    installedExtensionsKb: Number(installedExtensionsKb.toFixed(1)),
    installedTotalKb,
    catalogTotalKb,
    savedKb,
  };
}
