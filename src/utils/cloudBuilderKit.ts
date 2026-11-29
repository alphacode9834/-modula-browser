import type { ZipFileEntry } from './zipBuilder.ts';
import { BROWSER_MODULES, BUILTIN_EXTENSIONS } from '../data/modules.ts';
import { MODULA_LAUNCHER_ICON_PNG_B64 } from './modulaIconData.ts';
import {
  BROWSER_RELEASE_UPDATE,
  CHROME_WEB_STORE_EXTENSIONS,
  DEFAULT_REGISTRY_BASE_URL,
  DEFAULT_SITE_CONFIG,
  buildRegistryManifest,
  calculateExtensionSizeKb,
  calculateModuleSizeKb,
} from './onlineRegistry.ts';

export interface CloudBuilderKitFile extends ZipFileEntry {
  summary: string;
}

function encodeUtf8Base64(str: string): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(str, 'utf8').toString('base64');
  }
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

const ALL_MODULE_IDS_JS = JSON.stringify(BROWSER_MODULES.map((m) => m.id));
const REGISTRY_MANIFEST_B64 = encodeUtf8Base64(JSON.stringify(buildRegistryManifest()));
const BROWSER_RELEASE_JSON = JSON.stringify(BROWSER_RELEASE_UPDATE);
const DEFAULT_SITE_CONFIG_JSON = JSON.stringify(DEFAULT_SITE_CONFIG);
const MODULES_CATALOG_B64 = encodeUtf8Base64(
  JSON.stringify(
    BROWSER_MODULES.map((m) => ({
      id: m.id,
      name: m.name,
      category: m.category,
      desc: m.shortDesc,
      version: m.version,
      latestVersion: m.latestVersion,
      sizeKb: calculateModuleSizeKb(m.id),
      script: m.runtimeScript ?? '',
    }))
  )
);
const EXTENSIONS_CATALOG_B64 = encodeUtf8Base64(
  JSON.stringify([
    ...CHROME_WEB_STORE_EXTENSIONS,
    ...BUILTIN_EXTENSIONS.map((ext) => ({
      ...ext,
      source: 'modula',
      sizeKb: calculateExtensionSizeKb(ext),
    })),
  ])
);

export const CLOUDFLARE_WORKER_SOURCE = `/**
 * Modula Free Cloud APK Builder, Online Registry & Admin Control Center — Cloudflare Worker
 *
 * Keeps your GitHub token & Admin PIN strictly on Cloudflare (never exposed in public HTML).
 * Required Cloudflare Worker Secrets / Environment Variables:
 *   - GITHUB_TOKEN    (Secret: Fine-grained PAT with Actions: Read & Write, Contents: Read & Write)
 *   - GITHUB_REPO     (Variable: e.g. "alphacode9834/your-repo-name")
 *   - ADMIN_PIN       (Secret: Encrypted admin PIN for /admin.html control center)
 * Optional:
 *   - ALLOWED_ORIGIN  (Variable: e.g. "https://alphacode9834.github.io" — comma-separated list for Admin CORS)
 *   - ADMIN_SESSION_SECRET (Secret: optional custom HMAC signing key)
 */

const BUILD_ID_RE = /^[a-z0-9]{10,20}$/;
const PACKAGE_ID_RE = /^[a-z][a-z0-9_]*(\\.[a-z][a-z0-9_]*)+$/;
const APP_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9 _.-]{0,31}$/;
const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;
const CHROME_EXT_ID_RE = /^[a-p]{32}$/;
const SAFE_ID_RE = /^[a-z0-9][a-z0-9-]{1,47}$/;
const ALLOWED_THEMES = new Set(['light', 'sepia', 'graphite', 'midnight', 'amoled']);
const ALLOWED_RADII = new Set(['sharp', 'balanced', 'pill']);
const ALLOWED_DENSITIES = new Set(['compact', 'standard', 'comfortable']);
const ALLOWED_SEARCH = new Set(['duckduckgo', 'google', 'brave', 'startpage', 'kagi']);
const ALLOWED_PLATFORMS = new Set(['android', 'windows', 'linux']);
const ALLOWED_ARCHES_BY_PLATFORM = {
  android: new Set(['universal']),
  windows: new Set(['amd64', 'arm64']),
  linux: new Set(['amd64', 'arm64', 'x86']),
};
const ALLOWED_EXT_CATEGORIES = new Set(['privacy', 'reading', 'media', 'utility', 'developer']);
const ALLOWED_PLACEMENTS = new Set(['header-strip', 'sidebar-card', 'footer-banner']);
const MODULE_IDS = ${ALL_MODULE_IDS_JS};
const BROWSER_RELEASE_UPDATE = ${BROWSER_RELEASE_JSON};
const DEFAULT_SITE_CONFIG = ${DEFAULT_SITE_CONFIG_JSON};
const REGISTRY_MANIFEST_B64 = '${REGISTRY_MANIFEST_B64}';
const MODULES_PACKAGES_B64 = '${MODULES_CATALOG_B64}';
const EXTENSIONS_PACKAGES_B64 = '${EXTENSIONS_CATALOG_B64}';
const LIVE_REGISTRY_FILE = 'data/live-registry.json';
const SESSION_TTL_MS = 4 * 60 * 60 * 1000;

let cachedManifest = null;
let cachedModulePackages = null;
let cachedExtensionPackages = null;
let liveRegistryCache = { loadedAt: 0, sha: null, data: null };
const adminLoginAttempts = new Map();

function fromBase64Utf8(b64) {
  const binary = atob(String(b64).replace(/\\s+/g, ''));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

function getManifest() {
  if (!cachedManifest) {
    cachedManifest = JSON.parse(fromBase64Utf8(REGISTRY_MANIFEST_B64));
  }
  return cachedManifest;
}

function getModulePackages() {
  if (!cachedModulePackages) {
    cachedModulePackages = JSON.parse(fromBase64Utf8(MODULES_PACKAGES_B64));
  }
  return cachedModulePackages;
}

function getExtensionPackages() {
  if (!cachedExtensionPackages) {
    cachedExtensionPackages = JSON.parse(fromBase64Utf8(EXTENSIONS_PACKAGES_B64));
  }
  return cachedExtensionPackages;
}

function corsHeaders(request, env, isAdminRoute = false) {
  const reqOrigin = (request.headers.get('Origin') || '').trim();
  const configuredList = (env.ALLOWED_ORIGIN || '')
    .split(',')
    .map((s) => s.trim().replace(/\\/+$/, ''))
    .filter(Boolean);

  if (isAdminRoute) {
    const allowed = new Set([
      'https://alphacode9834.github.io',
      'http://localhost:3000',
      ...configuredList,
    ]);
    const matchedOrigin = reqOrigin && allowed.has(reqOrigin.replace(/\\/+$/, '')) ? reqOrigin : '';
    const headers = {
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Vary': 'Origin',
      'Cache-Control': 'no-store',
    };
    if (matchedOrigin) {
      headers['Access-Control-Allow-Origin'] = matchedOrigin;
    }
    return headers;
  }

  const origin = configuredList[0] || '*';
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Expose-Headers': 'Content-Disposition, X-Modula-Apk-Name',
    'Cache-Control': 'no-store',
  };
}

function jsonResponse(data, status, request, env, isAdminRoute = false) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...corsHeaders(request, env, isAdminRoute),
    },
  });
}

function sanitizeSafeUrl(raw) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim().slice(0, 512);
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.toString();
  } catch {
    return '';
  }
  return '';
}

function parseChromeStoreId(rawInput) {
  if (typeof rawInput !== 'string') return null;
  const trimmed = rawInput.trim();
  if (CHROME_EXT_ID_RE.test(trimmed)) return trimmed;
  const m = trimmed.match(/(?:\\/detail\\/(?:[^/?#]+\\/)?|[?&]id=)([a-p]{32})(?:[/?#]|$)/i);
  if (m && CHROME_EXT_ID_RE.test(m[1].toLowerCase())) return m[1].toLowerCase();
  const fb = trimmed.match(/\\b([a-p]{32})\\b/);
  return fb ? fb[1] : null;
}

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\\s+/g, ' ')
    .trim();
}

function defaultLiveRegistry() {
  return {
    release: BROWSER_RELEASE_UPDATE,
    customExtensions: [],
    siteConfig: DEFAULT_SITE_CONFIG,
  };
}

function normalizeLiveRegistry(raw) {
  const def = defaultLiveRegistry();
  if (!raw || typeof raw !== 'object') return def;
  const sc = raw.siteConfig && typeof raw.siteConfig === 'object' ? raw.siteConfig : {};
  return {
    release: raw.release && raw.release.latestVersion ? raw.release : def.release,
    customExtensions: Array.isArray(raw.customExtensions) ? raw.customExtensions : [],
    siteConfig: {
      ...def.siteConfig,
      ...sc,
      announcementBar: {
        ...def.siteConfig.announcementBar,
        ...(sc.announcementBar || {}),
      },
      adSpaces:
        Array.isArray(sc.adSpaces) && sc.adSpaces.length > 0
          ? sc.adSpaces
          : def.siteConfig.adSpaces,
      popup: {
        ...def.siteConfig.popup,
        ...(sc.popup || {}),
      },
    },
  };
}

async function loadLiveRegistry(env, forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && liveRegistryCache.data && now - liveRegistryCache.loadedAt < 30000) {
    return liveRegistryCache;
  }
  if (!env.GITHUB_TOKEN || !env.GITHUB_REPO) {
    return { loadedAt: now, sha: null, data: defaultLiveRegistry() };
  }
  try {
    const branch = (env.GITHUB_BRANCH || 'main').trim();
    const res = await ghFetch(env, \`/contents/\${LIVE_REGISTRY_FILE}?ref=\${encodeURIComponent(branch)}\`);
    if (res.ok) {
      const file = await res.json();
      const parsed = JSON.parse(fromBase64Utf8(file.content || ''));
      liveRegistryCache = {
        loadedAt: now,
        sha: file.sha || null,
        data: normalizeLiveRegistry(parsed),
      };
      return liveRegistryCache;
    }
  } catch {
    // Fall back cleanly to built-in defaults
  }
  const fallback = liveRegistryCache.data || defaultLiveRegistry();
  return { loadedAt: now, sha: liveRegistryCache.sha, data: fallback };
}

async function saveLiveRegistry(env, nextData, commitMessage) {
  const branch = (env.GITHUB_BRANCH || 'main').trim();
  const current = await loadLiveRegistry(env, true);
  const body = {
    message: commitMessage,
    content: toBase64Utf8(JSON.stringify(nextData, null, 2) + '\\n'),
    branch,
  };
  if (current.sha) {
    body.sha = current.sha;
  }
  const res = await ghFetch(env, \`/contents/\${LIVE_REGISTRY_FILE}\`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(\`GitHub write failed (\${res.status}): \${errText.slice(0, 180)}\`);
  }
  const saved = await res.json();
  liveRegistryCache = {
    loadedAt: Date.now(),
    sha: saved?.content?.sha || current.sha,
    data: normalizeLiveRegistry(nextData),
  };
  return liveRegistryCache.data;
}

function buildMergedManifest(liveData) {
  const base = getManifest();
  const seen = new Set();
  const extensions = [];
  for (const ext of liveData.customExtensions || []) {
    if (!ext || !ext.id || seen.has(ext.id)) continue;
    seen.add(ext.id);
    extensions.push({
      id: ext.id,
      name: ext.name,
      category: ext.category,
      author: ext.author,
      rating: ext.rating || '4.9',
      description: ext.description,
      version: ext.version,
      latestVersion: ext.latestVersion || ext.version,
      sizeKb: Number(ext.sizeKb) || 2.0,
      source: ext.source || 'admin',
      chromeStoreId: ext.chromeStoreId,
      storeUrl: ext.storeUrl,
    });
  }
  for (const ext of base.extensions || []) {
    if (!ext || !ext.id || seen.has(ext.id)) continue;
    seen.add(ext.id);
    extensions.push(ext);
  }
  return {
    release: liveData.release || base.release,
    modules: base.modules,
    extensions,
    siteConfig: liveData.siteConfig || DEFAULT_SITE_CONFIG,
  };
}

function buildChromeFallbackPkg(chromeStoreId, meta = {}) {
  const name = (meta.name || \`Chrome Extension (\${chromeStoreId.slice(0, 8)})\`)
    .replace(/\\s*-\\s*Chrome Web Store\\s*$/i, '')
    .trim()
    .slice(0, 64);
  const description = (
    meta.description ||
    \`Chrome Web Store extension (\${chromeStoreId}) running through Modula MV3 compatibility bridge.\`
  )
    .trim()
    .slice(0, 220);
  const script = \`window.__modulaChromeExtensions=window.__modulaChromeExtensions||{};window.__modulaChromeExtensions[\${JSON.stringify(chromeStoreId)}]={name:\${JSON.stringify(name)},active:true};\`;
  return {
    id: \`cws-\${chromeStoreId}\`,
    name,
    category: 'utility',
    author: meta.author || 'Chrome Web Store',
    rating: '4.7',
    description,
    version: meta.version || '1.0.0',
    latestVersion: meta.version || '1.0.0',
    sizeKb: Number(Math.max(1.2, (name.length + description.length + script.length) / 1024 + 1.4).toFixed(1)),
    builtIn: false,
    source: 'chrome-web-store',
    chromeStoreId,
    storeUrl: \`https://chromewebstore.google.com/detail/\${chromeStoreId}\`,
    script,
  };
}

async function resolveChromeExtPackage(chromeId, liveData) {
  const cleanId = String(chromeId || '').trim().toLowerCase();
  if (!CHROME_EXT_ID_RE.test(cleanId)) return null;
  const fromCustom = (liveData.customExtensions || []).find(
    (e) => e.id === \`cws-\${cleanId}\` || e.chromeStoreId === cleanId
  );
  if (fromCustom) return fromCustom;
  const fromBuiltIn = getExtensionPackages().find(
    (e) => e.id === \`cws-\${cleanId}\` || e.chromeStoreId === cleanId
  );
  if (fromBuiltIn) return fromBuiltIn;

  // Strictly hardcoded Chrome Web Store host + validated 32-char [a-p] ID
  try {
    const res = await fetch(\`https://chromewebstore.google.com/detail/\${cleanId}\`, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36',
        Accept: 'text/html',
      },
      redirect: 'follow',
    });
    if (res.ok) {
      const html = (await res.text()).slice(0, 120000);
      const ogTitle = html.match(/<meta\\s+property="og:title"\\s+content="([^"]{1,140})"/i);
      const titleTag = html.match(/<title>([^<]{1,140})<\\/title>/i);
      const descMeta = html.match(/<meta\\s+(?:property="og:description"|name="description")\\s+content="([^"]{1,260})"/i);
      const name = decodeHtmlEntities(ogTitle?.[1] || titleTag?.[1] || '');
      const description = decodeHtmlEntities(descMeta?.[1] || '');
      if (name && !/chrome web store$/i.test(name.trim())) {
        return buildChromeFallbackPkg(cleanId, { name, description: description || undefined });
      }
    }
  } catch {
    // Fallback cleanly
  }
  return buildChromeFallbackPkg(cleanId);
}

function timingSafeEqualBytes(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function sha256Bytes(str) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
  return new Uint8Array(buf);
}

function toBase64Url(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/, '');
}

async function getAdminSigningKey(env) {
  const secretSeed = (env.ADMIN_SESSION_SECRET || '').trim() || \`\${env.ADMIN_PIN || ''}::\${env.GITHUB_TOKEN || ''}\`;
  const keyMaterial = await sha256Bytes(secretSeed);
  return crypto.subtle.importKey('raw', keyMaterial, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

async function signAdminBearer(env) {
  const expiresAt = Date.now() + SESSION_TTL_MS;
  const payload = toBase64Url(new TextEncoder().encode(JSON.stringify({ sub: 'modula-admin', exp: expiresAt, n: randomBuildId() })));
  const key = await getAdminSigningKey(env);
  const sigBuf = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload));
  return { token: \`\${payload}.\${toBase64Url(new Uint8Array(sigBuf))}\`, expiresAt };
}

async function verifyAdminBearer(request, env) {
  const adminPin = (env.ADMIN_PIN || '').trim();
  if (!adminPin) return false;
  const auth = request.headers.get('Authorization') || '';
  if (!auth.startsWith('Bearer ')) return false;
  const token = auth.slice(7).trim();
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payloadB64, sigB64] = parts;
  const key = await getAdminSigningKey(env);
  const expectedBuf = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payloadB64));
  const expectedB64 = toBase64Url(new Uint8Array(expectedBuf));
  if (!timingSafeEqualBytes(new TextEncoder().encode(sigB64), new TextEncoder().encode(expectedB64))) {
    return false;
  }
  try {
    const padded = payloadB64.replace(/-/g, '+').replace(/_/g, '/');
    const parsed = JSON.parse(fromBase64Utf8(padded));
    return parsed.sub === 'modula-admin' && typeof parsed.exp === 'number' && parsed.exp > Date.now();
  } catch {
    return false;
  }
}

function sanitizeConfig(raw) {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Invalid browser configuration payload.' };
  }
  const appName = typeof raw.appName === 'string' ? raw.appName.trim() : 'Modula';
  if (!APP_NAME_RE.test(appName)) {
    return { ok: false, error: 'App name must be 1–32 safe characters.' };
  }
  const packageId = typeof raw.packageId === 'string' ? raw.packageId.trim() : 'com.modula.browser';
  if (!PACKAGE_ID_RE.test(packageId) || packageId.length > 64) {
    return { ok: false, error: 'Package ID must be lowercase reverse-domain format.' };
  }

  const enabledModules = {};
  const rawMods = raw.enabledModules && typeof raw.enabledModules === 'object' ? raw.enabledModules : {};
  for (const id of MODULE_IDS) {
    enabledModules[id] = Boolean(rawMods[id]);
  }

  const shortcuts = [];
  if (Array.isArray(raw.shortcuts)) {
    for (const item of raw.shortcuts.slice(0, 12)) {
      if (!item || typeof item !== 'object') continue;
      const title = typeof item.title === 'string' ? item.title.trim().slice(0, 28) : '';
      const rawUrl = typeof item.url === 'string' ? item.url.trim().slice(0, 256) : '';
      if (!title || !rawUrl) continue;
      try {
        const parsed = new URL(rawUrl);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') continue;
        if (parsed.hostname.toLowerCase().endsWith('.demo')) continue;
        shortcuts.push({
          title,
          url: parsed.toString(),
          accent: typeof item.accent === 'string' && HEX_COLOR_RE.test(item.accent) ? item.accent : '#2563EB',
          letter: title.charAt(0).toUpperCase(),
        });
      } catch {
        // Ignore invalid shortcut
      }
    }
  }

  const targetPlatform = ALLOWED_PLATFORMS.has(raw.targetPlatform) ? raw.targetPlatform : 'android';
  const defaultArch = targetPlatform === 'android' ? 'universal' : 'amd64';
  let targetArch = defaultArch;
  if (typeof raw.targetArch === 'string' && raw.targetArch.trim()) {
    const reqArch = raw.targetArch.trim().toLowerCase();
    if (targetPlatform === 'windows' && reqArch === 'x86') {
      return {
        ok: false,
        error: '32-bit Windows (x86) is not supported. Windows requires Windows 7 SP1+ (64-bit amd64 or arm64). Use Linux (Beta) for 32-bit x86.',
      };
    }
    if (!ALLOWED_ARCHES_BY_PLATFORM[targetPlatform].has(reqArch)) {
      return { ok: false, error: \`Unsupported architecture "\${reqArch}" for \${targetPlatform}.\` };
    }
    targetArch = reqArch;
  }

  const rawFont = typeof raw.fontScale === 'number' ? Math.round(raw.fontScale) : 100;
  return {
    ok: true,
    config: {
      appName,
      packageId,
      targetPlatform,
      targetArch,
      searchEngine: ALLOWED_SEARCH.has(raw.searchEngine) ? raw.searchEngine : 'duckduckgo',
      themeMode: ALLOWED_THEMES.has(raw.themeMode) ? raw.themeMode : 'graphite',
      accentColor: typeof raw.accentColor === 'string' && HEX_COLOR_RE.test(raw.accentColor) ? raw.accentColor : '#2563EB',
      cornerRadius: ALLOWED_RADII.has(raw.cornerRadius) ? raw.cornerRadius : 'balanced',
      density: ALLOWED_DENSITIES.has(raw.density) ? raw.density : 'standard',
      fontScale: Math.min(125, Math.max(85, Number.isFinite(rawFont) ? rawFont : 100)),
      customCss: typeof raw.customCss === 'string' ? raw.customCss.slice(0, 4096).replace(/<\\/style>/gi, '') : '',
      enabledModules,
      shortcuts,
    },
  };
}

function randomBuildId() {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('').slice(0, 14);
}

function toBase64Utf8(str) {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

async function ghFetch(env, apiPath, init = {}) {
  const repo = (env.GITHUB_REPO || '').trim();
  const url = apiPath.startsWith('https://')
    ? apiPath
    : \`https://api.github.com/repos/\${repo}\${apiPath}\`;
  return fetch(url, {
    ...init,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: \`Bearer \${env.GITHUB_TOKEN}\`,
      'User-Agent': 'Modula-Cloud-APK-Worker',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(init.headers || {}),
    },
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const isAdminRoute = url.pathname.startsWith('/admin');

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(request, env, isAdminRoute) });
    }

    const configured = Boolean(env.GITHUB_TOKEN && env.GITHUB_REPO);

    if (request.method === 'GET' && (url.pathname === '/' || url.pathname === '/health')) {
      const live = await loadLiveRegistry(env);
      return jsonResponse({
        ok: true,
        configured,
        adminConfigured: Boolean((env.ADMIN_PIN || '').trim()),
        service: 'modula-cloud-apk-builder',
        registryVersion: live.data.release.latestVersion,
      }, 200, request, env);
    }

    // Public On-Demand Online Module, Extension, Chrome Web Store & Site Config Registry
    if (request.method === 'GET' && url.pathname === '/registry/manifest') {
      const live = await loadLiveRegistry(env);
      return jsonResponse(buildMergedManifest(live.data), 200, request, env);
    }

    if (request.method === 'GET' && url.pathname === '/registry/browser-update') {
      const live = await loadLiveRegistry(env);
      return jsonResponse(live.data.release, 200, request, env);
    }

    if (request.method === 'GET' && url.pathname === '/registry/site-config') {
      const live = await loadLiveRegistry(env);
      return jsonResponse(live.data.siteConfig, 200, request, env);
    }

    const modPkgMatch = url.pathname.match(/^\\/registry\\/modules\\/([a-z0-9-]+)$/);
    if (request.method === 'GET' && modPkgMatch) {
      const mod = getModulePackages().find((m) => m.id === modPkgMatch[1]);
      if (!mod) {
        return jsonResponse({ error: 'Module package not found.' }, 404, request, env);
      }
      return jsonResponse({ ...mod, version: mod.latestVersion || mod.version }, 200, request, env);
    }

    const extPkgMatch = url.pathname.match(/^\\/registry\\/extensions\\/([a-z0-9-]+)$/);
    if (request.method === 'GET' && extPkgMatch) {
      const live = await loadLiveRegistry(env);
      const extId = extPkgMatch[1];
      const custom = (live.data.customExtensions || []).find((e) => e.id === extId);
      if (custom) {
        return jsonResponse(custom, 200, request, env);
      }
      const ext = getExtensionPackages().find((e) => e.id === extId);
      if (!ext) {
        return jsonResponse({ error: 'Extension package not found.' }, 404, request, env);
      }
      return jsonResponse({ ...ext, version: ext.latestVersion || ext.version }, 200, request, env);
    }

    const chromeMatch = url.pathname.match(/^\\/registry\\/chrome-ext\\/([a-p]{32})$/);
    if (request.method === 'GET' && chromeMatch) {
      const live = await loadLiveRegistry(env);
      const pkg = await resolveChromeExtPackage(chromeMatch[1], live.data);
      if (!pkg) {
        return jsonResponse({ error: 'Invalid Chrome Web Store extension ID.' }, 400, request, env);
      }
      return jsonResponse(pkg, 200, request, env);
    }

    // PIN-Protected Admin Control Center API (strict non-wildcard CORS + server-side PIN check)
    if (isAdminRoute) {
      const adminPin = (env.ADMIN_PIN || '').trim();

      if (request.method === 'GET' && url.pathname === '/admin/status') {
        const authenticated = await verifyAdminBearer(request, env);
        return jsonResponse({
          configured: Boolean(adminPin),
          needsSetup: false,
          authenticated,
          mode: 'cloudflare-worker',
        }, 200, request, env, true);
      }

      if (request.method === 'POST' && url.pathname === '/admin/login') {
        if (!adminPin) {
          return jsonResponse({ error: 'ADMIN_PIN secret is not configured on this Cloudflare Worker.' }, 503, request, env, true);
        }
        const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
        const now = Date.now();
        const attempt = adminLoginAttempts.get(ip);
        if (attempt && attempt.lockedUntil > now) {
          const waitSec = Math.ceil((attempt.lockedUntil - now) / 1000);
          return jsonResponse({ error: \`Too many failed PIN attempts. Wait \${waitSec}s.\` }, 429, request, env, true);
        }
        let body;
        try {
          body = await request.json();
        } catch {
          return jsonResponse({ error: 'Invalid JSON body.' }, 400, request, env, true);
        }
        const submitted = typeof body?.pin === 'string' ? body.pin.trim() : '';
        const a = await sha256Bytes(submitted);
        const b = await sha256Bytes(adminPin);
        if (!submitted || submitted.length > 64 || !timingSafeEqualBytes(a, b)) {
          const nextCount = (attempt?.count || 0) + 1;
          adminLoginAttempts.set(ip, {
            count: nextCount,
            lockedUntil: nextCount >= 5 ? now + 15 * 60 * 1000 : 0,
          });
          return jsonResponse({ error: 'Invalid admin PIN.' }, 401, request, env, true);
        }
        adminLoginAttempts.delete(ip);
        const session = await signAdminBearer(env);
        return jsonResponse({ ok: true, token: session.token, expiresAt: session.expiresAt }, 200, request, env, true);
      }

      // All remaining /admin/* routes require a verified Bearer token
      const authorized = await verifyAdminBearer(request, env);
      if (!authorized) {
        return jsonResponse({ error: 'Admin authentication required.' }, 401, request, env, true);
      }

      if (!configured) {
        return jsonResponse({ error: 'Worker missing GITHUB_TOKEN or GITHUB_REPO.' }, 500, request, env, true);
      }

      if (request.method === 'GET' && url.pathname === '/admin/dashboard') {
        const live = await loadLiveRegistry(env, true);
        const manifest = buildMergedManifest(live.data);
        let recentRuns = [];
        try {
          const runsRes = await ghFetch(env, '/actions/runs?per_page=10');
          if (runsRes.ok) {
            const runsJson = await runsRes.json();
            recentRuns = (runsJson.workflow_runs || []).map((r) => ({
              id: r.id,
              name: r.display_title || r.name || 'Workflow',
              status: r.status || 'unknown',
              conclusion: r.conclusion || null,
              createdAt: r.created_at || '',
              htmlUrl: r.html_url || '',
            }));
          }
        } catch {
          // Ignore run listing error
        }
        return jsonResponse({
          mode: 'cloudflare-worker',
          repo: env.GITHUB_REPO,
          release: live.data.release,
          customExtensions: live.data.customExtensions,
          siteConfig: live.data.siteConfig,
          counts: {
            modules: manifest.modules.length,
            extensions: manifest.extensions.length,
            customExtensions: live.data.customExtensions.length,
          },
          recentRuns,
        }, 200, request, env, true);
      }

      if (request.method === 'PUT' && url.pathname === '/admin/release') {
        let body;
        try {
          body = await request.json();
        } catch {
          return jsonResponse({ error: 'Invalid JSON body.' }, 400, request, env, true);
        }
        const latestVersion = typeof body?.latestVersion === 'string' ? body.latestVersion.trim() : '';
        if (!/^\\d+\\.\\d+\\.\\d+(?:-[a-z0-9.]+)?$/i.test(latestVersion)) {
          return jsonResponse({ error: 'Version must follow semver format (e.g. 2.2.0).' }, 400, request, env, true);
        }
        const releaseName = typeof body?.releaseName === 'string' ? body.releaseName.trim().slice(0, 64) : '';
        if (!releaseName) {
          return jsonResponse({ error: 'Release name is required.' }, 400, request, env, true);
        }
        const highlights = Array.isArray(body?.highlights)
          ? body.highlights.map((h) => (typeof h === 'string' ? h.trim().slice(0, 180) : '')).filter(Boolean).slice(0, 8)
          : [];
        if (highlights.length === 0) {
          return jsonResponse({ error: 'Add at least one highlight.' }, 400, request, env, true);
        }
        const current = await loadLiveRegistry(env, true);
        const apkUrl = sanitizeSafeUrl(body?.apkUrl);
        const nextRelease = {
          baseVersion: typeof body?.baseVersion === 'string' && /^\\d+\\.\\d+\\.\\d+$/.test(body.baseVersion.trim()) ? body.baseVersion.trim() : '2.0.0',
          latestVersion,
          releaseName,
          sizeKb: Number(Math.min(5000, Math.max(1, Number(body?.sizeKb) || 18.4)).toFixed(1)),
          publishedAt: new Date().toISOString().slice(0, 10),
          highlights,
          ...(apkUrl ? { apkUrl } : {}),
        };
        try {
          const saved = await saveLiveRegistry(
            env,
            { ...current.data, release: nextRelease },
            \`Publish browser update v\${latestVersion} via Modula Admin\`
          );
          return jsonResponse({ ok: true, release: saved.release }, 200, request, env, true);
        } catch (err) {
          return jsonResponse({ error: err instanceof Error ? err.message : 'GitHub commit failed.' }, 502, request, env, true);
        }
      }

      if (request.method === 'POST' && url.pathname === '/admin/extensions') {
        let body;
        try {
          body = await request.json();
        } catch {
          return jsonResponse({ error: 'Invalid JSON body.' }, 400, request, env, true);
        }
        const chromeId = body?.chromeStoreInput ? parseChromeStoreId(body.chromeStoreInput) : null;
        const name = typeof body?.name === 'string' ? body.name.trim().slice(0, 64) : '';
        const description = typeof body?.description === 'string' ? body.description.trim().slice(0, 220) : '';
        const script = typeof body?.script === 'string' ? body.script.trim().slice(0, 12000) : '';
        if (!name || !description || !script) {
          return jsonResponse({ error: 'Name, description, and runtime script are required.' }, 400, request, env, true);
        }
        const slug = chromeId
          ? \`cws-\${chromeId}\`
          : \`ext-\${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32)}\`;
        const id = SAFE_ID_RE.test(slug) ? slug : \`ext-\${randomBuildId().slice(0, 8)}\`;
        const version = typeof body?.version === 'string' && /^[0-9][0-9a-zA-Z._-]{0,19}$/.test(body.version.trim()) ? body.version.trim() : '1.0.0';
        const extObj = {
          id,
          name,
          category: ALLOWED_EXT_CATEGORIES.has(body?.category) ? body.category : 'utility',
          author: typeof body?.author === 'string' && body.author.trim() ? body.author.trim().slice(0, 48) : (chromeId ? 'Chrome Web Store' : 'Modula Admin'),
          rating: '4.9',
          description,
          version,
          latestVersion: version,
          sizeKb: Number(Math.max(0.8, (name.length + description.length + script.length) / 1024 + 1.4).toFixed(1)),
          builtIn: false,
          source: chromeId ? 'chrome-web-store' : 'admin',
          chromeStoreId: chromeId || undefined,
          storeUrl: chromeId ? \`https://chromewebstore.google.com/detail/\${chromeId}\` : undefined,
          script,
        };
        const current = await loadLiveRegistry(env, true);
        const nextExts = [extObj, ...(current.data.customExtensions || []).filter((x) => x.id !== extObj.id)];
        try {
          const saved = await saveLiveRegistry(
            env,
            { ...current.data, customExtensions: nextExts },
            \`Publish extension "\${name}" via Modula Admin\`
          );
          return jsonResponse({ ok: true, extension: extObj, customExtensions: saved.customExtensions }, 200, request, env, true);
        } catch (err) {
          return jsonResponse({ error: err instanceof Error ? err.message : 'GitHub commit failed.' }, 502, request, env, true);
        }
      }

      const delExtMatch = url.pathname.match(/^\\/admin\\/extensions\\/([a-z0-9-]+)$/);
      if (request.method === 'DELETE' && delExtMatch) {
        const targetId = delExtMatch[1];
        const current = await loadLiveRegistry(env, true);
        const nextExts = (current.data.customExtensions || []).filter((x) => x.id !== targetId);
        try {
          const saved = await saveLiveRegistry(
            env,
            { ...current.data, customExtensions: nextExts },
            \`Remove extension "\${targetId}" via Modula Admin\`
          );
          return jsonResponse({ ok: true, customExtensions: saved.customExtensions }, 200, request, env, true);
        } catch (err) {
          return jsonResponse({ error: err instanceof Error ? err.message : 'GitHub commit failed.' }, 502, request, env, true);
        }
      }

      if (request.method === 'PUT' && url.pathname === '/admin/site-config') {
        let body;
        try {
          body = await request.json();
        } catch {
          return jsonResponse({ error: 'Invalid JSON body.' }, 400, request, env, true);
        }
        const bar = body?.announcementBar && typeof body.announcementBar === 'object' ? body.announcementBar : {};
        const pop = body?.popup && typeof body.popup === 'object' ? body.popup : {};
        const rawSpaces = Array.isArray(body?.adSpaces) ? body.adSpaces : DEFAULT_SITE_CONFIG.adSpaces;
        const nextSiteConfig = {
          maintenanceMode: Boolean(body?.maintenanceMode),
          builderPaused: Boolean(body?.builderPaused),
          announcementBar: {
            enabled: Boolean(bar.enabled),
            label: typeof bar.label === 'string' ? bar.label.trim().slice(0, 28) : 'Update',
            message: typeof bar.message === 'string' ? bar.message.trim().slice(0, 180) : '',
            ctaText: typeof bar.ctaText === 'string' ? bar.ctaText.trim().slice(0, 28) : '',
            ctaUrl: sanitizeSafeUrl(bar.ctaUrl),
          },
          adSpaces: rawSpaces.slice(0, 6).map((s, idx) => ({
            id: typeof s?.id === 'string' && SAFE_ID_RE.test(s.id) ? s.id : \`space-\${idx + 1}\`,
            placement: ALLOWED_PLACEMENTS.has(s?.placement) ? s.placement : 'header-strip',
            enabled: Boolean(s?.enabled),
            label: typeof s?.label === 'string' ? s.label.trim().slice(0, 28) || 'Sponsored' : 'Sponsored',
            title: typeof s?.title === 'string' ? s.title.trim().slice(0, 80) : '',
            description: typeof s?.description === 'string' ? s.description.trim().slice(0, 220) : '',
            ctaText: typeof s?.ctaText === 'string' ? s.ctaText.trim().slice(0, 32) : '',
            ctaUrl: sanitizeSafeUrl(s?.ctaUrl),
          })),
          popup: {
            enabled: Boolean(pop.enabled),
            delaySeconds: Math.min(300, Math.max(10, Math.round(Number(pop.delaySeconds) || 18))),
            label: typeof pop.label === 'string' ? pop.label.trim().slice(0, 32) : 'Announcement',
            title: typeof pop.title === 'string' ? pop.title.trim().slice(0, 80) : '',
            message: typeof pop.message === 'string' ? pop.message.trim().slice(0, 260) : '',
            ctaText: typeof pop.ctaText === 'string' ? pop.ctaText.trim().slice(0, 32) : '',
            ctaUrl: sanitizeSafeUrl(pop.ctaUrl),
            dismissText: typeof pop.dismissText === 'string' && pop.dismissText.trim() ? pop.dismissText.trim().slice(0, 28) : 'Close',
          },
        };
        const current = await loadLiveRegistry(env, true);
        try {
          const saved = await saveLiveRegistry(
            env,
            { ...current.data, siteConfig: nextSiteConfig },
            'Update GitHub bar, ad spaces & popup via Modula Admin'
          );
          return jsonResponse({ ok: true, siteConfig: saved.siteConfig }, 200, request, env, true);
        } catch (err) {
          return jsonResponse({ error: err instanceof Error ? err.message : 'GitHub commit failed.' }, 502, request, env, true);
        }
      }

      if (request.method === 'POST' && url.pathname === '/admin/deploy-site') {
        const branch = (env.GITHUB_BRANCH || 'main').trim();
        const dispatchRes = await ghFetch(env, '/actions/workflows/deploy-pages.yml/dispatches', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ref: branch }),
        });
        if (!dispatchRes.ok) {
          if (dispatchRes.status === 404) {
            const repo = (env.GITHUB_REPO || '').trim();
            return jsonResponse(
              {
                error: \`GitHub workflow "deploy-pages.yml" not found in "\${repo}" (branch "\${branch}"). Point GITHUB_REPO to your main Modula repo (e.g. alphacode9834/-modula-browser) and ensure GITHUB_TOKEN has Actions + Contents (Read & Write) access.\`,
              },
              502,
              request,
              env,
              true
            );
          }
          const errText = await dispatchRes.text();
          return jsonResponse({ error: \`GitHub Pages trigger failed (\${dispatchRes.status}): \${errText.slice(0, 180)}\` }, 502, request, env, true);
        }
        return jsonResponse({ ok: true, message: 'Triggered live GitHub Pages rebuild workflow.' }, 202, request, env, true);
      }

      return jsonResponse({ error: 'Unknown admin endpoint.' }, 404, request, env, true);
    }

    if (!configured) {
      return jsonResponse(
        { error: 'Worker missing GITHUB_TOKEN or GITHUB_REPO environment variables.' },
        500,
        request,
        env
      );
    }

    if (request.method === 'POST' && url.pathname === '/build') {
      const live = await loadLiveRegistry(env);
      if (live.data.siteConfig?.builderPaused) {
        return jsonResponse(
          { error: 'Cloud APK compilation is temporarily paused by the site administrator.' },
          503,
          request,
          env
        );
      }
      const text = await request.text();
      if (text.length > 32768) {
        return jsonResponse({ error: 'Config payload too large.' }, 413, request, env);
      }
      let raw;
      try {
        raw = JSON.parse(text);
      } catch {
        return jsonResponse({ error: 'Invalid JSON body.' }, 400, request, env);
      }
      const parsed = sanitizeConfig(raw);
      if (!parsed.ok) {
        return jsonResponse({ error: parsed.error }, 400, request, env);
      }

      const buildId = randomBuildId();
      const configWithRegistry = {
        ...parsed.config,
        registryBaseUrl: url.origin,
      };
      const configB64 = toBase64Utf8(JSON.stringify(configWithRegistry));
      const branch = (env.GITHUB_BRANCH || 'main').trim();
      const isDesktop = parsed.config.targetPlatform === 'windows' || parsed.config.targetPlatform === 'linux';
      const workflowFile = isDesktop ? 'build-desktop.yml' : 'build-custom-apk.yml';
      const inputs = isDesktop
        ? {
            build_id: buildId,
            config_b64: configB64,
            target_platform: parsed.config.targetPlatform,
            target_arch: parsed.config.targetArch,
          }
        : {
            build_id: buildId,
            config_b64: configB64,
          };

      const dispatchRes = await ghFetch(env, \`/actions/workflows/\${workflowFile}/dispatches\`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ref: branch, inputs }),
      });

      if (!dispatchRes.ok) {
        if (dispatchRes.status === 404) {
          const repo = (env.GITHUB_REPO || '').trim();
          return jsonResponse(
            {
              error: \`GitHub Actions workflow "\${workflowFile}" not found in "\${repo}" (branch "\${branch}"). Update GITHUB_REPO in Cloudflare Worker Settings to your main Modula repo (e.g. alphacode9834/-modula-browser) and make sure GITHUB_TOKEN has Actions + Contents (Read & Write) permission on that repo.\`,
            },
            502,
            request,
            env
          );
        }
        const errText = await dispatchRes.text();
        return jsonResponse(
          { error: \`GitHub Actions trigger failed (\${dispatchRes.status}): \${errText.slice(0, 220)}\` },
          502,
          request,
          env
        );
      }

      return jsonResponse(
        {
          buildId,
          status: 'queued',
          targetPlatform: parsed.config.targetPlatform,
          targetArch: parsed.config.targetArch,
        },
        202,
        request,
        env
      );
    }

    const findBuildAsset = (rel) => {
      if (!Array.isArray(rel?.assets)) return null;
      return (
        rel.assets.find((a) => typeof a.name === 'string' && a.name.endsWith('.apk')) ||
        rel.assets.find((a) => typeof a.name === 'string' && a.name.endsWith('.exe')) ||
        rel.assets.find((a) => typeof a.name === 'string' && (a.name.endsWith('.tar.gz') || a.name.endsWith('.AppImage') || a.name.endsWith('.zip'))) ||
        null
      );
    };

    const statusMatch = url.pathname.match(/^\\/status\\/([a-z0-9]+)$/);
    if (request.method === 'GET' && statusMatch) {
      const buildId = statusMatch[1];
      if (!BUILD_ID_RE.test(buildId)) {
        return jsonResponse({ error: 'Invalid build ID.' }, 400, request, env);
      }

      const relRes = await ghFetch(env, \`/releases/tags/build-\${buildId}\`);
      if (relRes.ok) {
        const rel = await relRes.json();
        const buildAsset = findBuildAsset(rel);
        if (buildAsset) {
          return jsonResponse(
            {
              buildId,
              status: 'completed',
              conclusion: 'success',
              downloadReady: true,
              apkName: buildAsset.name,
              assetName: buildAsset.name,
            },
            200,
            request,
            env
          );
        }
      }

      const runsRes = await ghFetch(env, '/actions/runs?event=workflow_dispatch&per_page=20');
      if (!runsRes.ok) {
        return jsonResponse({ buildId, status: 'queued', downloadReady: false }, 200, request, env);
      }

      const runsData = await runsRes.json();
      const matched = (runsData.workflow_runs || []).find(
        (run) =>
          (typeof run.display_title === 'string' && run.display_title.includes(buildId)) ||
          (typeof run.name === 'string' && run.name.includes(buildId))
      );

      if (!matched) {
        return jsonResponse({ buildId, status: 'queued', downloadReady: false }, 200, request, env);
      }

      if (matched.status === 'completed' && matched.conclusion !== 'success') {
        return jsonResponse(
          {
            buildId,
            status: 'failed',
            conclusion: matched.conclusion || 'failure',
            downloadReady: false,
            error: \`Cloud build ended with status: \${matched.conclusion || 'failure'}\`,
          },
          200,
          request,
          env
        );
      }

      return jsonResponse(
        {
          buildId,
          status: matched.status === 'completed' ? 'finalizing' : matched.status,
          conclusion: matched.conclusion || null,
          downloadReady: false,
        },
        200,
        request,
        env
      );
    }

    const dlMatch = url.pathname.match(/^\\/download\\/([a-z0-9]+)$/);
    if (request.method === 'GET' && dlMatch) {
      const buildId = dlMatch[1];
      if (!BUILD_ID_RE.test(buildId)) {
        return jsonResponse({ error: 'Invalid build ID.' }, 400, request, env);
      }

      const relRes = await ghFetch(env, \`/releases/tags/build-\${buildId}\`);
      if (!relRes.ok) {
        return jsonResponse({ error: 'Build artifact is not ready yet.' }, 404, request, env);
      }
      const rel = await relRes.json();
      const buildAsset = findBuildAsset(rel);

      if (!buildAsset || !buildAsset.url) {
        return jsonResponse({ error: 'Build artifact not found in release.' }, 404, request, env);
      }

      const assetRes = await ghFetch(env, buildAsset.url, {
        headers: { Accept: 'application/octet-stream' },
        redirect: 'follow',
      });

      if (!assetRes.ok) {
        return jsonResponse({ error: 'Failed to stream build asset.' }, 502, request, env);
      }

      const safeFilename = buildAsset.name.replace(/[^a-zA-Z0-9._-]/g, '') || 'modula.apk';
      const contentType = safeFilename.endsWith('.apk')
        ? 'application/vnd.android.package-archive'
        : safeFilename.endsWith('.exe')
          ? 'application/vnd.microsoft.portable-executable'
          : safeFilename.endsWith('.zip')
            ? 'application/zip'
            : safeFilename.endsWith('.tar.gz')
              ? 'application/gzip'
              : 'application/octet-stream';
      return new Response(assetRes.body, {
        status: 200,
        headers: {
          'Content-Type': contentType,
          'Content-Disposition': \`attachment; filename="\${safeFilename}"\`,
          'X-Modula-Apk-Name': safeFilename,
          ...corsHeaders(request, env),
        },
      });
    }

    // Stream latest compiled signed Android APK for direct in-place Android upgrades
    if (request.method === 'GET' && url.pathname === '/latest-apk') {
      const relsRes = await ghFetch(env, '/releases?per_page=15');
      if (!relsRes.ok) {
        return jsonResponse({ error: 'No APK releases available yet.' }, 404, request, env);
      }
      const rels = await relsRes.json();
      let latestApk = null;
      for (const rel of Array.isArray(rels) ? rels : []) {
        const asset = Array.isArray(rel.assets)
          ? rel.assets.find((a) => typeof a.name === 'string' && a.name.endsWith('.apk') && a.url)
          : null;
        if (asset) {
          latestApk = asset;
          break;
        }
      }
      if (!latestApk) {
        return jsonResponse({ error: 'No signed APK build found yet.' }, 404, request, env);
      }
      const assetRes = await ghFetch(env, latestApk.url, {
        headers: { Accept: 'application/octet-stream' },
        redirect: 'follow',
      });
      if (!assetRes.ok) {
        return jsonResponse({ error: 'Failed to stream latest APK.' }, 502, request, env);
      }
      const safeFilename = latestApk.name.replace(/[^a-zA-Z0-9._-]/g, '') || 'modula.apk';
      return new Response(assetRes.body, {
        status: 200,
        headers: {
          'Content-Type': 'application/vnd.android.package-archive',
          'Content-Disposition': \`attachment; filename="\${safeFilename}"\`,
          'X-Modula-Apk-Name': safeFilename,
          ...corsHeaders(request, env),
        },
      });
    }

    // Stream latest compiled Windows 7+ (64-bit) portable .exe for direct in-place Windows upgrades
    if (request.method === 'GET' && url.pathname === '/latest-exe') {
      const wantArch = (url.searchParams.get('arch') || 'amd64').trim().toLowerCase();
      if (wantArch === 'x86') {
        return jsonResponse({ error: '32-bit Windows is not supported. Use amd64 or arm64.' }, 400, request, env);
      }
      const relsRes = await ghFetch(env, '/releases?per_page=20');
      if (!relsRes.ok) {
        return jsonResponse({ error: 'No Windows .exe releases available yet.' }, 404, request, env);
      }
      const rels = await relsRes.json();
      let latestExe = null;
      for (const rel of Array.isArray(rels) ? rels : []) {
        const assets = Array.isArray(rel.assets) ? rel.assets : [];
        const matched =
          assets.find((a) => typeof a.name === 'string' && a.name.endsWith('.exe') && a.name.includes(wantArch) && a.url) ||
          assets.find((a) => typeof a.name === 'string' && a.name.endsWith('.exe') && a.url);
        if (matched) {
          latestExe = matched;
          break;
        }
      }
      if (!latestExe) {
        return jsonResponse({ error: 'No compiled Windows .exe build found yet.' }, 404, request, env);
      }
      const assetRes = await ghFetch(env, latestExe.url, {
        headers: { Accept: 'application/octet-stream' },
        redirect: 'follow',
      });
      if (!assetRes.ok) {
        return jsonResponse({ error: 'Failed to stream latest Windows .exe.' }, 502, request, env);
      }
      const safeFilename = latestExe.name.replace(/[^a-zA-Z0-9._-]/g, '') || 'modula-win-amd64.exe';
      return new Response(assetRes.body, {
        status: 200,
        headers: {
          'Content-Type': 'application/vnd.microsoft.portable-executable',
          'Content-Disposition': \`attachment; filename="\${safeFilename}"\`,
          'X-Modula-Apk-Name': safeFilename,
          ...corsHeaders(request, env),
        },
      });
    }

    return jsonResponse({ error: 'Not found' }, 404, request, env);
  },
};
`;

const GITHUB_WORKFLOW_YML = `name: Build Custom Modula APK

run-name: "Modula APK [\${{ inputs.build_id }}]"

on:
  workflow_dispatch:
    inputs:
      build_id:
        description: "Unique build ID"
        required: true
        type: string
      config_b64:
        description: "Base64-encoded Modula BrowserConfig JSON"
        required: true
        type: string

permissions:
  contents: write

jobs:
  build-apk:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout builder repository
        uses: actions/checkout@v4

      - name: Setup Node.js 22
        uses: actions/setup-node@v4
        with:
          node-version: "22"

      - name: Setup Java 17
        uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: "17"

      - name: Setup Gradle 8.9
        uses: gradle/actions/setup-gradle@v4
        with:
          gradle-version: "8.9"
          cache-read-only: false

      - name: Generate modular Android Chromium project
        env:
          BUILD_ID: \${{ inputs.build_id }}
          CONFIG_B64: \${{ inputs.config_b64 }}
        run: |
          node scripts/generate-project.mjs

      - name: Restore persistent signing keystore cache (enables in-place Android updates)
        uses: actions/cache@v4
        with:
          path: ~/.modula-signing
          key: modula-signing-keystore-v1

      - name: Prepare persistent APK signing keystore & monotonic versionCode
        env:
          KEYSTORE_B64: \${{ secrets.MODULA_KEYSTORE_BASE64 }}
          KEYSTORE_PASS: \${{ secrets.MODULA_KEYSTORE_PASSWORD }}
          KEY_ALIAS: \${{ secrets.MODULA_KEY_ALIAS }}
        run: |
          mkdir -p "$HOME/.modula-signing"
          VER_CODE=$(( $(date +%s) / 60 ))
          echo "MODULA_VERSION_CODE=$VER_CODE" >> "$GITHUB_ENV"
          if [ -n "$KEYSTORE_B64" ]; then
            echo "$KEYSTORE_B64" | base64 -d > "$RUNNER_TEMP/modula-release.jks"
            echo "MODULA_KEYSTORE_PATH=$RUNNER_TEMP/modula-release.jks" >> "$GITHUB_ENV"
            echo "MODULA_KEYSTORE_PASSWORD=\${KEYSTORE_PASS:-modula123}" >> "$GITHUB_ENV"
            echo "MODULA_KEY_ALIAS=\${KEY_ALIAS:-modula}" >> "$GITHUB_ENV"
            echo "MODULA_KEY_PASSWORD=\${KEYSTORE_PASS:-modula123}" >> "$GITHUB_ENV"
          elif [ -f "$HOME/.modula-signing/modula-release.jks" ] && [ -f "$HOME/.modula-signing/.keystore-pass" ]; then
            SAVED_PASS="$(cat "$HOME/.modula-signing/.keystore-pass")"
            echo "MODULA_KEYSTORE_PATH=$HOME/.modula-signing/modula-release.jks" >> "$GITHUB_ENV"
            echo "MODULA_KEYSTORE_PASSWORD=$SAVED_PASS" >> "$GITHUB_ENV"
            echo "MODULA_KEY_ALIAS=modula" >> "$GITHUB_ENV"
            echo "MODULA_KEY_PASSWORD=$SAVED_PASS" >> "$GITHUB_ENV"
          else
            RAND_PASS="$(openssl rand -hex 16)"
            printf "%s" "$RAND_PASS" > "$HOME/.modula-signing/.keystore-pass"
            chmod 600 "$HOME/.modula-signing/.keystore-pass"
            keytool -genkeypair -noprompt \\
              -keystore "$HOME/.modula-signing/modula-release.jks" \\
              -alias modula \\
              -keyalg RSA -keysize 2048 -validity 10000 \\
              -storepass "$RAND_PASS" -keypass "$RAND_PASS" \\
              -dname "CN=Modula Browser, OU=Mobile, O=Modula, C=US"
            echo "MODULA_KEYSTORE_PATH=$HOME/.modula-signing/modula-release.jks" >> "$GITHUB_ENV"
            echo "MODULA_KEYSTORE_PASSWORD=$RAND_PASS" >> "$GITHUB_ENV"
            echo "MODULA_KEY_ALIAS=modula" >> "$GITHUB_ENV"
            echo "MODULA_KEY_PASSWORD=$RAND_PASS" >> "$GITHUB_ENV"
          fi

      - name: Compile signed release APK with R8 module stripping
        working-directory: android-build
        run: |
          gradle assembleRelease --no-daemon

      - name: Publish signed APK to GitHub Release
        env:
          GH_TOKEN: \${{ github.token }}
          BUILD_ID: \${{ inputs.build_id }}
        run: |
          SAFE_ID="$(echo "$BUILD_ID" | tr -cd 'a-z0-9')"
          APK_SLUG="$(cat android-build/.apk-slug)"
          APK_SRC="$(ls android-build/app/build/outputs/apk/release/*-release.apk | head -n 1)"
          OUT_APK="$RUNNER_TEMP/\${APK_SLUG}.apk"
          cp "$APK_SRC" "$OUT_APK"
          gh release create "build-\${SAFE_ID}" "$OUT_APK" \\
            --title "Modula APK (\${SAFE_ID})" \\
            --notes "Automatically compiled and signed Modula Chromium APK." \\
            --prerelease
`;

const GENERATE_PROJECT_MJS = `import fs from 'node:fs/promises';
import path from 'node:path';

const SEARCH_URLS = {
  duckduckgo: { name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q=' },
  google: { name: 'Google', url: 'https://www.google.com/search?q=' },
  brave: { name: 'Brave Search', url: 'https://search.brave.com/search?q=' },
  startpage: { name: 'Startpage', url: 'https://www.startpage.com/do/search?q=' },
  kagi: { name: 'Kagi', url: 'https://kagi.com/search?q=' },
};

const MODULE_FLAGS = [
  ['ad-tracker-shield', 'MODULE_AD_SHIELD'],
  ['https-upgrade', 'MODULE_HTTPS_UPGRADE'],
  ['cookie-banner-zap', 'MODULE_COOKIE_ZAP'],
  ['script-lite', 'MODULE_SCRIPT_LITE'],
  ['image-lazy', 'MODULE_IMAGE_LAZY'],
  ['tab-freezer', 'MODULE_TAB_FREEZER'],
  ['bottom-omnibox', 'MODULE_BOTTOM_OMNIBOX'],
  ['multi-tab-strip', 'MODULE_MULTI_TAB_STRIP'],
  ['speed-dial', 'MODULE_SPEED_DIAL'],
  ['gesture-bar', 'MODULE_GESTURE_BAR'],
  ['floating-fab', 'MODULE_FLOATING_FAB'],
  ['qr-share', 'MODULE_QUICK_SHARE'],
  ['theme-engine', 'MODULE_THEME_ENGINE'],
  ['force-dark-web', 'MODULE_FORCE_DARK_WEB'],
  ['reader-mode', 'MODULE_READER_MODE'],
  ['custom-css-injector', 'MODULE_CUSTOM_CSS'],
  ['quick-find', 'MODULE_QUICK_FIND'],
  ['privacy-vault', 'MODULE_PRIVACY_VAULT'],
  ['desktop-ua', 'MODULE_DESKTOP_UA'],
  ['download-shelf', 'MODULE_DOWNLOAD_SHELF'],
  ['extension-engine', 'MODULE_EXTENSIONS'],
  ['page-translator', 'MODULE_TRANSLATOR'],
];

const MODULES_CATALOG_B64 = '${MODULES_CATALOG_B64}';
const DEFAULT_REGISTRY_URL = '${DEFAULT_REGISTRY_BASE_URL}';

const PACKAGE_ID_RE = /^[a-z][a-z0-9_]*(\\.[a-z][a-z0-9_]*)+$/;
const APP_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9 _.-]{0,31}$/;
const HEX_RE = /^#[0-9A-Fa-f]{6}$/;

function escKotlin(s) {
  return String(s).replace(/\\\\/g, '\\\\\\\\').replace(/"/g, '\\\\"').replace(/\\$/g, '\\\\$').replace(/\\r?\\n/g, '\\\\n');
}

function escXml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, "\\\\'");
}

const MODULA_ICON_PNG_B64 = '${MODULA_LAUNCHER_ICON_PNG_B64}';

async function writeConfined(baseDir, relPath, content) {
  const root = path.resolve(baseDir);
  const target = path.resolve(root, relPath.replace(/^\\/+/, ''));
  if (!target.startsWith(root + path.sep)) {
    throw new Error(\`Refusing to write outside build dir: \${relPath}\`);
  }
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, content, 'utf8');
}

async function writeConfinedBinary(baseDir, relPath, buffer) {
  const root = path.resolve(baseDir);
  const target = path.resolve(root, relPath.replace(/^\\/+/, ''));
  if (!target.startsWith(root + path.sep)) {
    throw new Error(\`Refusing to write outside build dir: \${relPath}\`);
  }
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, buffer);
}

async function main() {
  const b64 = process.env.CONFIG_B64 || '';
  if (!b64) throw new Error('CONFIG_B64 environment variable is required.');
  const raw = JSON.parse(Buffer.from(b64, 'base64').toString('utf8'));

  const appName = typeof raw.appName === 'string' && APP_NAME_RE.test(raw.appName.trim()) ? raw.appName.trim() : 'Modula';
  const pkg = typeof raw.packageId === 'string' && PACKAGE_ID_RE.test(raw.packageId.trim()) ? raw.packageId.trim() : 'com.modula.browser';
  const pkgPath = pkg.replace(/\\./g, '/');
  const search = SEARCH_URLS[raw.searchEngine] || SEARCH_URLS.duckduckgo;
  const themeMode = ['light', 'graphite', 'amoled'].includes(raw.themeMode) ? raw.themeMode : 'graphite';
  const accentColor = typeof raw.accentColor === 'string' && HEX_RE.test(raw.accentColor) ? raw.accentColor : '#2563EB';
  const cornerRadius = ['sharp', 'balanced', 'pill'].includes(raw.cornerRadius) ? raw.cornerRadius : 'balanced';
  const density = ['compact', 'standard', 'comfortable'].includes(raw.density) ? raw.density : 'standard';
  const fontScale = Math.min(125, Math.max(85, Number(raw.fontScale) || 100));
  const customCss = typeof raw.customCss === 'string' ? raw.customCss.slice(0, 4096) : '';
  const mods = raw.enabledModules && typeof raw.enabledModules === 'object' ? raw.enabledModules : {};

  let registryBaseUrl = DEFAULT_REGISTRY_URL;
  if (typeof raw.registryBaseUrl === 'string' && raw.registryBaseUrl.trim()) {
    try {
      const parsedReg = new URL(raw.registryBaseUrl.trim());
      if (parsedReg.protocol === 'https:') {
        registryBaseUrl = parsedReg.origin;
      }
    } catch {
      // keep default registry origin
    }
  }

  // Support both exact module IDs and any older alias keys from previous workers
  const resolveFlag = (id) => {
    if (mods[id] !== undefined) return Boolean(mods[id]);
    const aliases = {
      'multi-tab-strip': 'tab-strip',
      'gesture-bar': 'swipe-gestures',
      'theme-engine': 'amoled-theme-engine',
      'quick-find': 'find-in-page',
      'privacy-vault': 'session-burn',
      'download-shelf': 'download-queue',
      'image-lazy': 'image-lazy-defer',
    };
    const alt = aliases[id];
    return alt ? Boolean(mods[alt]) : false;
  };

  const buildConfigFlags = MODULE_FLAGS.map(([id, flag]) => {
    const enabled = resolveFlag(id);
    return \`        buildConfigField("boolean", "\${flag}", "\${enabled}")\`;
  }).join('\\n');

  // Lean Zero-Bloat APK Packaging: ONLY embed modules explicitly enabled in this build.
  // Uninstalled modules & all Extension Store scripts are fetched on demand from online!
  const fullModulesCatalog = JSON.parse(Buffer.from(MODULES_CATALOG_B64, 'base64').toString('utf8'));
  const installedModulesOnly = fullModulesCatalog
    .filter((mod) => resolveFlag(mod.id))
    .map((mod) => ({
      ...mod,
      installed: true,
    }));
  const activeCount = installedModulesOnly.length;

  const shortcuts = [];
  if (Array.isArray(raw.shortcuts)) {
    for (const sc of raw.shortcuts.slice(0, 12)) {
      if (!sc || typeof sc !== 'object') continue;
      const title = typeof sc.title === 'string' ? sc.title.trim().slice(0, 28) : '';
      const rawUrl = typeof sc.url === 'string' ? sc.url.trim().slice(0, 256) : '';
      if (!title || !rawUrl) continue;
      try {
        const u = new URL(rawUrl);
        if (u.protocol !== 'http:' && u.protocol !== 'https:') continue;
        // Strip studio preview .demo bookmarks so real APKs only keep genuine user bookmarks
        if (u.hostname.toLowerCase().endsWith('.demo')) continue;
        shortcuts.push({
          title,
          url: u.toString(),
          accent: typeof sc.accent === 'string' && HEX_RE.test(sc.accent) ? sc.accent : accentColor,
          letter: title.charAt(0).toUpperCase(),
        });
      } catch {
        // skip invalid shortcut
      }
    }
  }
  const shortcutsB64 = Buffer.from(JSON.stringify(shortcuts), 'utf8').toString('base64');
  const customCssB64 = Buffer.from(customCss, 'utf8').toString('base64');

  const outDir = path.resolve('android-build');
  await fs.rm(outDir, { recursive: true, force: true });

  const slug = appName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'modula';
  await writeConfined(outDir, '.apk-slug', slug);

  await writeConfined(outDir, 'settings.gradle.kts', \`pluginManagement {
    repositories { google(); mavenCentral(); gradlePluginPortal() }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories { google(); mavenCentral() }
}
rootProject.name = "\${escKotlin(appName)}"
include(":app")
\`);

  await writeConfined(outDir, 'build.gradle.kts', \`plugins {
    id("com.android.application") version "8.7.3" apply false
    id("org.jetbrains.kotlin.android") version "2.0.21" apply false
}
\`);

  await writeConfined(outDir, 'gradle.properties', \`org.gradle.jvmargs=-Xmx2048m -Dfile.encoding=UTF-8
android.useAndroidX=true
android.nonTransitiveRClass=true
\`);

  await writeConfined(outDir, 'app/build.gradle.kts', \`plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "\${pkg}"
    compileSdk = 35

    defaultConfig {
        applicationId = "\${pkg}"
        minSdk = 26
        targetSdk = 35
        versionCode = System.getenv("MODULA_VERSION_CODE")?.toIntOrNull() ?: 4
        versionName = "2.2.0"

\${buildConfigFlags}
        buildConfigField("int", "ACTIVE_MODULE_COUNT", "\${activeCount}")
        buildConfigField("String", "APP_DISPLAY_NAME", "\\\\"\${escKotlin(appName)}\\\\"")
        buildConfigField("String", "DEFAULT_SEARCH_ID", "\\\\"\${SEARCH_URLS[raw.searchEngine] ? raw.searchEngine : 'duckduckgo'}\\\\"")
        buildConfigField("String", "DEFAULT_SEARCH_NAME", "\\\\"\${escKotlin(search.name)}\\\\"")
        buildConfigField("String", "DEFAULT_SEARCH_URL", "\\\\"\${search.url}\\\\"")
        buildConfigField("String", "THEME_MODE", "\\\\"\${themeMode}\\\\"")
        buildConfigField("String", "ACCENT_HEX", "\\\\"\${accentColor}\\\\"")
        buildConfigField("String", "CORNER_RADIUS", "\\\\"\${cornerRadius}\\\\"")
        buildConfigField("String", "UI_DENSITY", "\\\\"\${density}\\\\"")
        buildConfigField("int", "FONT_SCALE_PCT", "\${fontScale}")
        buildConfigField("String", "SHORTCUTS_B64", "\\\\"\${shortcutsB64}\\\\"")
        buildConfigField("String", "CUSTOM_CSS_B64", "\\\\"\${customCssB64}\\\\"")
        buildConfigField("String", "REGISTRY_BASE_URL", "\\\\"\${escKotlin(registryBaseUrl)}\\\\"")
    }

    signingConfigs {
        create("release") {
            val ksPath = System.getenv("MODULA_KEYSTORE_PATH")
            if (!ksPath.isNullOrBlank()) {
                storeFile = file(ksPath)
                storePassword = System.getenv("MODULA_KEYSTORE_PASSWORD") ?: "modula123"
                keyAlias = System.getenv("MODULA_KEY_ALIAS") ?: "modula"
                keyPassword = System.getenv("MODULA_KEY_PASSWORD") ?: "modula123"
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            if (!System.getenv("MODULA_KEYSTORE_PATH").isNullOrBlank()) {
                signingConfig = signingConfigs.getByName("release")
            }
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }

    buildFeatures { buildConfig = true }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.webkit:webkit:1.12.1")
    implementation("com.google.android.material:material:1.12.0")
}
\`);

  await writeConfined(outDir, 'app/proguard-rules.pro', \`-optimizationpasses 5
-assumenosideeffects class android.util.Log { public static *** d(...); public static *** v(...); }
\`);

  await writeConfined(outDir, 'app/src/main/AndroidManifest.xml', \`<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />
    <application
        android:allowBackup="false"
        android:icon="@mipmap/ic_launcher"
        android:roundIcon="@mipmap/ic_launcher_round"
        android:label="@string/app_name"
        android:supportsRtl="true"
        android:theme="@style/Theme.Modula"
        android:hardwareAccelerated="true">
        <meta-data android:name="android.webkit.WebView.MetricsOptOut" android:value="true" />
        <meta-data android:name="android.webkit.WebView.EnableSafeBrowsing" android:value="true" />
        <provider
            android:name="androidx.core.content.FileProvider"
            android:authorities="\${pkg}.fileprovider"
            android:exported="false"
            android:grantUriPermissions="true">
            <meta-data
                android:name="android.support.FILE_PROVIDER_PATHS"
                android:resource="@xml/file_paths" />
        </provider>
        <activity
            android:name=".MainActivity"
            android:exported="true"
            android:windowSoftInputMode="adjustResize"
            android:configChanges="orientation|screenSize|keyboardHidden">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="https" />
                <data android:scheme="http" />
            </intent-filter>
        </activity>
    </application>
</manifest>
\`);

  await writeConfined(outDir, 'app/src/main/res/xml/file_paths.xml', \`<?xml version="1.0" encoding="utf-8"?>
<paths>
    <cache-path name="apk_updates" path="." />
    <external-files-path name="downloads" path="Download/" />
</paths>
\`);

  // Custom Modula Launcher Icon & Lean On-Device Raw JSON Seeds (only enabled modules; 0 bundled extensions)
  const iconPngBytes = Buffer.from(MODULA_ICON_PNG_B64, 'base64');
  await writeConfinedBinary(outDir, 'app/src/main/res/drawable-nodpi/ic_launcher_artwork.png', iconPngBytes);
  await writeConfinedBinary(outDir, 'app/src/main/res/raw/modula_logo.png', iconPngBytes);
  await writeConfined(outDir, 'app/src/main/res/raw/modula_installed_modules.json', JSON.stringify(installedModulesOnly));
  await writeConfined(outDir, 'app/src/main/res/raw/modula_installed_extensions.json', '[]');
  await writeConfinedBinary(outDir, 'app/src/main/res/mipmap-xxxhdpi/ic_launcher.png', iconPngBytes);
  await writeConfinedBinary(outDir, 'app/src/main/res/mipmap-xxxhdpi/ic_launcher_round.png', iconPngBytes);

  await writeConfined(outDir, 'app/src/main/res/values/colors.xml', \`<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">#000000</color>
</resources>
\`);

  await writeConfined(outDir, 'app/src/main/res/drawable/ic_launcher_foreground.xml', \`<?xml version="1.0" encoding="utf-8"?>
<inset xmlns:android="http://schemas.android.com/apk/res/android"
    android:drawable="@drawable/ic_launcher_artwork"
    android:inset="16%" />
\`);

  const adaptiveIconXml = \`<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_background" />
    <foreground android:drawable="@drawable/ic_launcher_foreground" />
</adaptive-icon>
\`;
  await writeConfined(outDir, 'app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml', adaptiveIconXml);
  await writeConfined(outDir, 'app/src/main/res/mipmap-anydpi-v26/ic_launcher_round.xml', adaptiveIconXml);

  await writeConfined(outDir, 'app/src/main/res/values/strings.xml', \`<?xml version="1.0" encoding="utf-8"?>
<resources>
    <string name="app_name">\${escXml(appName)}</string>
</resources>
\`);

  await writeConfined(outDir, 'app/src/main/res/values/themes.xml', \`<?xml version="1.0" encoding="utf-8"?>
<resources>
    <style name="Theme.Modula" parent="Theme.Material3.DayNight.NoActionBar" />
</resources>
\`);

  await writeConfined(outDir, \`app/src/main/java/\${pkgPath}/MainActivity.kt\`, \`package \${pkg}

import android.annotation.SuppressLint
import android.app.DownloadManager
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Bundle
import android.os.Environment
import android.print.PrintAttributes
import android.print.PrintManager
import android.text.Editable
import android.text.TextUtils
import android.text.TextWatcher
import android.util.Base64
import android.util.TypedValue
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.webkit.CookieManager
import android.webkit.URLUtil
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebStorage
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.HorizontalScrollView
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.FileProvider
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewFeature
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.util.concurrent.atomic.AtomicInteger

class MainActivity : AppCompatActivity() {

    private data class BrowserTab(
        val id: Long,
        val webView: WebView,
        var title: String = "New Tab",
        var url: String = START_URL,
        var frozen: Boolean = false,
        var pinned: Boolean = false,
        var islandId: String? = null,
        val blockedCount: AtomicInteger = AtomicInteger(0)
    )

    private data class TabIsland(
        val id: String,
        var name: String,
        var colorHex: String,
        var collapsed: Boolean = false
    )

    private data class ClosedTabRecord(
        val title: String,
        val url: String,
        val islandId: String?
    )

    private data class DownloadEntry(
        val filename: String,
        val url: String
    )

    companion object {
        private const val START_URL = "modula://start"
        private const val PREFS_NAME = "modula_browser_prefs"
        private const val DESKTOP_UA =
            "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
    }

    private lateinit var prefs: SharedPreferences

    private val tabs = mutableListOf<BrowserTab>()
    private val islands = mutableListOf<TabIsland>()
    private val recentlyClosedTabs = ArrayDeque<ClosedTabRecord>()
    private val islandColors = listOf("#2563EB", "#059669", "#D97706", "#7C3AED", "#DC2626", "#0891B2")
    private val downloads = mutableListOf<DownloadEntry>()
    private var activeTabIndex = 0
    private var nextTabId = 1L
    private var nextIslandId = 1
    private var installingNativeApk = false
    private var nativeUpdateProgress = ""

    private var desktopModeActive = false
    private var readerModeActive = false
    private var findBarVisible = false
    private var tabTrayVisible = false
    private var downloadsVisible = false
    private var fabMenuVisible = false
    private var settingsVisible = false
    private var activeSettingsTab = "general"
    private var moduleSearchQuery = ""
    private var moduleFilter = "all"
    private var storeSearchQuery = ""
    private var storeCategoryFilter = "all"
    private var storeSourceFilter = "all"

    // On-device storage caches (ONLY installed modules & extensions live on disk!)
    private var cachedInstalledModules: JSONArray? = null
    private var cachedInstalledExtensions: JSONArray? = null

    // Lightweight metadata fetched online on demand (never bundled in APK!)
    private var onlineCatalogModules: JSONArray? = null
    private var onlineCatalogExtensions: JSONArray? = null
    private var availableBrowserRelease: JSONObject? = null
    private var catalogLoading = false
    private var catalogError: String? = null
    private var busyPackageId: String? = null
    private var applyingBrowserUpdate = false
    private var updateStatusMessage = "Checking online registry for browser updates and module packages..."

    private lateinit var webContainer: FrameLayout
    private lateinit var progressBar: ProgressBar
    private lateinit var urlInput: EditText
    private lateinit var shieldText: TextView
    private lateinit var backBtn: TextView
    private var forwardBtn: TextView? = null
    private lateinit var reloadBtn: TextView
    private var bookmarkToggleBtn: TextView? = null
    private var readerBtn: TextView? = null
    private var findBtn: TextView? = null
    private var tabCountBtn: TextView? = null
    private var settingsBtn: TextView? = null
    private var tabStripContainer: LinearLayout? = null
    private var findBarView: LinearLayout? = null
    private var findInput: EditText? = null
    private var findMatchLabel: TextView? = null
    private var burnBanner: TextView? = null
    private var tabTrayOverlay: LinearLayout? = null
    private var tabTrayList: LinearLayout? = null
    private var tabTrayHeader: TextView? = null
    private var downloadsOverlay: LinearLayout? = null
    private var downloadsList: LinearLayout? = null
    private var downloadsToggleLabel: TextView? = null
    private var desktopToggleLabel: TextView? = null
    private var fabMenuCard: LinearLayout? = null
    private var settingsOverlay: LinearLayout? = null
    private var settingsContent: LinearLayout? = null
    private var settingsTabsBar: LinearLayout? = null

    private val browserUiVersion: String
        get() = if (::prefs.isInitialized) prefs.getString("browser_ui_version", "2.0.0") ?: "2.0.0" else "2.0.0"

    private val isAuroraUi: Boolean
        get() = browserUiVersion != "2.0.0"

    private val logoPngBase64: String by lazy {
        try {
            resources.openRawResource(R.raw.modula_logo).use { stream ->
                Base64.encodeToString(stream.readBytes(), Base64.NO_WRAP)
            }
        } catch (_: Exception) {
            ""
        }
    }

    private fun readRawText(resId: Int): String {
        return try {
            resources.openRawResource(resId).bufferedReader(Charsets.UTF_8).use { it.readText() }
        } catch (_: Exception) {
            "[]"
        }
    }

    private fun installedModulesFile(): File = File(filesDir, "modula_installed_modules.json")

    private fun installedExtensionsFile(): File = File(filesDir, "modula_installed_extensions.json")

    private fun historyFile(): File = File(filesDir, "modula_history.json")

    private fun loadHistory(): JSONArray {
        return try {
            val f = historyFile()
            if (f.exists()) JSONArray(f.readText(Charsets.UTF_8)) else JSONArray()
        } catch (_: Exception) {
            JSONArray()
        }
    }

    private fun recordHistory(title: String, url: String) {
        if (url.isBlank() || url == START_URL) return
        try {
            val current = loadHistory()
            val next = JSONArray()
            next.put(JSONObject().apply {
                put("title", title.ifBlank { url }.take(64))
                put("url", url)
                put("visitedAt", System.currentTimeMillis())
            })
            var count = 1
            for (i in 0 until current.length()) {
                if (count >= 60) break
                val item = current.optJSONObject(i) ?: continue
                if (item.optString("url") == url) continue
                next.put(item)
                count++
            }
            historyFile().writeText(next.toString(), Charsets.UTF_8)
        } catch (_: Exception) {
            // Ignore history write error
        }
    }

    private fun clearHistory() {
        try {
            historyFile().writeText("[]", Charsets.UTF_8)
        } catch (_: Exception) {
            // Ignore
        }
    }

    private fun loadModules(): JSONArray {
        cachedInstalledModules?.let { return it }
        val file = installedModulesFile()
        val raw = try {
            if (file.exists()) {
                file.readText(Charsets.UTF_8)
            } else {
                val seed = readRawText(R.raw.modula_installed_modules)
                file.writeText(seed, Charsets.UTF_8)
                seed
            }
        } catch (_: Exception) {
            "[]"
        }
        val arr = try { JSONArray(raw) } catch (_: Exception) { JSONArray() }
        cachedInstalledModules = arr
        return arr
    }

    private fun saveModules(arr: JSONArray) {
        cachedInstalledModules = arr
        try {
            installedModulesFile().writeText(arr.toString(), Charsets.UTF_8)
        } catch (_: Exception) {
        }
    }

    private fun findInstalledModule(id: String): JSONObject? {
        val list = loadModules()
        for (i in 0 until list.length()) {
            val obj = list.optJSONObject(i) ?: continue
            if (obj.optString("id") == id) return obj
        }
        return null
    }

    private fun isModuleInstalled(id: String, fallback: Boolean = false): Boolean {
        if (!::prefs.isInitialized) return fallback
        return findInstalledModule(id) != null
    }

    private fun uninstallModuleLocal(id: String) {
        val list = loadModules()
        val next = JSONArray()
        for (i in 0 until list.length()) {
            val obj = list.optJSONObject(i) ?: continue
            if (obj.optString("id") != id) next.put(obj)
        }
        saveModules(next)
    }

    private fun upsertInstalledModule(pkg: JSONObject) {
        val id = pkg.optString("id")
        if (id.isBlank()) return
        pkg.put("installed", true)
        val list = loadModules()
        val next = JSONArray()
        var replaced = false
        for (i in 0 until list.length()) {
            val obj = list.optJSONObject(i) ?: continue
            if (obj.optString("id") == id) {
                next.put(pkg)
                replaced = true
            } else {
                next.put(obj)
            }
        }
        if (!replaced) next.put(pkg)
        saveModules(next)
    }

    private fun setModuleInstalled(id: String, installed: Boolean) {
        if (!installed) {
            uninstallModuleLocal(id)
            return
        }
        if (findInstalledModule(id) != null) return
        val stub = JSONObject()
        stub.put("id", id)
        stub.put("name", id)
        stub.put("category", "tools")
        stub.put("desc", "Installed browser module")
        stub.put("version", "2.0.0")
        stub.put("latestVersion", "2.0.0")
        stub.put("sizeKb", 2.0)
        stub.put("script", "")
        stub.put("installed", true)
        upsertInstalledModule(stub)
        // Hydrate full script in background if online
        fetchAndInstallModule(id, id, isUpdate = false, silent = true, reopenTab = null)
    }

    private fun countInstalledModules(): Int = loadModules().length()

    private fun installedStorageKb(): Double {
        var total = 0.0
        val mods = loadModules()
        for (i in 0 until mods.length()) {
            val o = mods.optJSONObject(i) ?: continue
            total += o.optDouble("sizeKb", 2.4)
        }
        val exts = loadExtensions()
        for (i in 0 until exts.length()) {
            val o = exts.optJSONObject(i) ?: continue
            total += o.optDouble("sizeKb", 2.2)
        }
        return Math.round(total * 10.0) / 10.0
    }

    private fun savedOnlineStorageKb(): Double {
        var catalogTotal = 0.0
        val catMods = onlineCatalogModules
        if (catMods != null) {
            for (i in 0 until catMods.length()) {
                catalogTotal += catMods.optJSONObject(i)?.optDouble("sizeKb", 2.4) ?: 0.0
            }
        } else {
            catalogTotal += 165.0
        }
        val catExts = onlineCatalogExtensions
        if (catExts != null) {
            for (i in 0 until catExts.length()) {
                catalogTotal += catExts.optJSONObject(i)?.optDouble("sizeKb", 2.2) ?: 0.0
            }
        } else {
            catalogTotal += 38.0
        }
        val saved = catalogTotal - installedStorageKb()
        return if (saved > 0.0) Math.round(saved * 10.0) / 10.0 else 0.0
    }

    private fun httpGetJson(endpointPath: String): JSONObject? {
        val base = BuildConfig.REGISTRY_BASE_URL.trimEnd('/')
        val fullUrl = base + endpointPath
        var conn: HttpURLConnection? = null
        return try {
            conn = (URL(fullUrl).openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = 8000
                readTimeout = 8000
                setRequestProperty("Accept", "application/json")
            }
            if (conn.responseCode in 200..299) {
                val body = conn.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
                JSONObject(body)
            } else {
                null
            }
        } catch (_: Exception) {
            null
        } finally {
            conn?.disconnect()
        }
    }

    private fun refreshSettingsBadge() {
        val hasBrowserUpdate = !isAuroraUi && availableBrowserRelease != null
        settingsBtn?.text = if (hasBrowserUpdate) "Menu*" else "Menu"
    }

    private fun fetchBrowserUpdateCheck(onDone: (() -> Unit)? = null) {
        Thread {
            val rel = httpGetJson("/registry/browser-update")
            runOnUiThread {
                if (rel != null) {
                    availableBrowserRelease = rel
                    val latest = rel.optString("latestVersion", "2.1.0")
                    val relName = rel.optString("releaseName", "Aurora UI Overhaul")
                    updateStatusMessage = if (browserUiVersion != latest) {
                        "Browser update v" + latest + " (" + relName + ") is ready to download."
                    } else {
                        "Running Modula v" + browserUiVersion + " (" + relName + ") — up to date."
                    }
                }
                refreshSettingsBadge()
                currentTab()?.let { if (it.url == START_URL) loadStartPage(it) }
                if (settingsVisible) renderSettingsUi()
                onDone?.invoke()
            }
        }.start()
    }

    private fun fetchOnlineCatalog(force: Boolean = false, onDone: (() -> Unit)? = null) {
        if (catalogLoading) return
        if (!force && onlineCatalogModules != null && onlineCatalogExtensions != null) {
            onDone?.invoke()
            return
        }
        catalogLoading = true
        catalogError = null
        if (settingsVisible) renderSettingsUi()
        Thread {
            val data = httpGetJson("/registry/manifest")
            runOnUiThread {
                catalogLoading = false
                if (data != null) {
                    onlineCatalogModules = data.optJSONArray("modules")
                    onlineCatalogExtensions = data.optJSONArray("extensions")
                    data.optJSONObject("release")?.let { availableBrowserRelease = it }
                    catalogError = null
                } else {
                    catalogError = "Could not reach online registry (" + BuildConfig.REGISTRY_BASE_URL + "). Check internet connection."
                }
                refreshSettingsBadge()
                if (settingsVisible) renderSettingsUi()
                onDone?.invoke()
            }
        }.start()
    }

    private fun fetchAndInstallModule(
        id: String,
        name: String,
        isUpdate: Boolean,
        silent: Boolean = false,
        reopenTab: String? = "modules"
    ) {
        val structuralModules = setOf(
            "bottom-omnibox", "multi-tab-strip", "gesture-bar", "floating-fab",
            "qr-share", "reader-mode", "quick-find", "privacy-vault",
            "desktop-ua", "download-shelf", "page-translator", "print-pdf-export",
            "quick-home-pill", "theme-engine"
        )
        if (!silent) {
            busyPackageId = "mod:" + id
            renderSettingsUi()
        }
        Thread {
            val pkg = httpGetJson("/registry/modules/" + URLEncoder.encode(id, "UTF-8"))
            runOnUiThread {
                if (!silent) busyPackageId = null
                if (pkg == null) {
                    if (!silent) {
                        Toast.makeText(this, "Failed to download " + name + " from online registry", Toast.LENGTH_SHORT).show()
                        renderSettingsUi()
                    }
                    return@runOnUiThread
                }
                upsertInstalledModule(pkg)
                if (id == "hide-web-images") {
                    tabs.forEach { it.webView.settings.loadsImagesAutomatically = false }
                }
                if (id == "popup-blocker") {
                    tabs.forEach { it.webView.settings.javaScriptCanOpenWindowsAutomatically = false }
                }
                if (id == "speed-dial") {
                    currentTab()?.let { if (it.url == START_URL) loadStartPage(it) }
                }
                currentTab()?.let { tab ->
                    if (tab.url != START_URL) {
                        injectAllRuntimeHooks(tab.webView, tab)
                    }
                }
                if (!silent) {
                    val kb = pkg.optDouble("sizeKb", 2.4)
                    val verb = if (isUpdate) "Updated " else "Downloaded & installed "
                    Toast.makeText(this, verb + name + " (" + kb + " KB)", Toast.LENGTH_SHORT).show()
                    if (!isUpdate && structuralModules.contains(id) && reopenTab != null) {
                        prefs.edit().putString("reopen_settings_tab", reopenTab).commit()
                        recreate()
                    } else {
                        renderSettingsUi()
                    }
                }
            }
        }.start()
    }

    private fun fetchAndInstallExtension(id: String, name: String, isUpdate: Boolean) {
        busyPackageId = "ext:" + id
        renderSettingsUi()
        Thread {
            val pkg = httpGetJson("/registry/extensions/" + URLEncoder.encode(id, "UTF-8"))
            runOnUiThread {
                busyPackageId = null
                if (pkg == null) {
                    Toast.makeText(this, "Failed to download " + name + " from online store", Toast.LENGTH_SHORT).show()
                    renderSettingsUi()
                    return@runOnUiThread
                }
                pkg.put("installed", true)
                pkg.put("enabled", true)
                val list = loadExtensions()
                val next = JSONArray()
                var replaced = false
                for (i in 0 until list.length()) {
                    val o = list.optJSONObject(i) ?: continue
                    if (o.optString("id") == id) {
                        next.put(pkg)
                        replaced = true
                    } else {
                        next.put(o)
                    }
                }
                if (!replaced) next.put(pkg)
                saveExtensions(next)
                currentTab()?.let { tab ->
                    if (tab.url != START_URL) injectAllRuntimeHooks(tab.webView, tab)
                }
                val kb = pkg.optDouble("sizeKb", 2.2)
                val verb = if (isUpdate) "Updated " else "Fetched & installed "
                Toast.makeText(this, verb + name + " (" + kb + " KB)", Toast.LENGTH_SHORT).show()
                renderSettingsUi()
            }
        }.start()
    }

    private fun fetchAndInstallChromeExtension(rawInput: String) {
        val m = Regex("([a-p]{32})").find(rawInput.trim().lowercase())
        val chromeId = m?.groupValues?.get(1)
        if (chromeId == null) {
            Toast.makeText(this, "Paste a Chrome Web Store URL or 32-char extension ID", Toast.LENGTH_SHORT).show()
            return
        }
        busyPackageId = "chrome:" + chromeId
        renderSettingsUi()
        Thread {
            val pkg = httpGetJson("/registry/chrome-ext/" + chromeId)
            runOnUiThread {
                busyPackageId = null
                if (pkg == null) {
                    Toast.makeText(this, "Could not fetch Chrome Web Store extension", Toast.LENGTH_SHORT).show()
                    renderSettingsUi()
                    return@runOnUiThread
                }
                pkg.put("installed", true)
                pkg.put("enabled", true)
                val id = pkg.optString("id", "cws-" + chromeId)
                val list = loadExtensions()
                val next = JSONArray()
                var replaced = false
                for (i in 0 until list.length()) {
                    val o = list.optJSONObject(i) ?: continue
                    if (o.optString("id") == id) {
                        next.put(pkg)
                        replaced = true
                    } else {
                        next.put(o)
                    }
                }
                if (!replaced) next.put(pkg)
                saveExtensions(next)
                currentTab()?.let { tab ->
                    if (tab.url != START_URL) injectAllRuntimeHooks(tab.webView, tab)
                }
                Toast.makeText(this, "Installed Chrome extension: " + pkg.optString("name", chromeId), Toast.LENGTH_SHORT).show()
                renderSettingsUi()
            }
        }.start()
    }

    private fun fetchAndApplyBrowserUpdate() {
        if (applyingBrowserUpdate) return
        applyingBrowserUpdate = true
        renderSettingsUi()
        Thread {
            val rel = httpGetJson("/registry/browser-update")
            var refreshedMods = 0
            var refreshedExts = 0
            // Re-download latest JS payloads for every installed module & extension without wiping user data
            val currentMods = loadModules()
            val nextMods = JSONArray()
            for (i in 0 until currentMods.length()) {
                val m = currentMods.optJSONObject(i) ?: continue
                val mid = m.optString("id")
                val pkg = if (mid.isNotBlank()) httpGetJson("/registry/modules/" + Uri.encode(mid)) else null
                if (pkg != null) {
                    nextMods.put(pkg)
                    refreshedMods++
                } else {
                    nextMods.put(m)
                }
            }
            val currentExts = loadExtensions()
            val nextExts = JSONArray()
            for (i in 0 until currentExts.length()) {
                val ext = currentExts.optJSONObject(i) ?: continue
                val eid = ext.optString("id")
                val cwsId = ext.optString("chromeStoreId")
                val endpoint = if (cwsId.isNotBlank()) "/registry/chrome-ext/" + Uri.encode(cwsId) else "/registry/extensions/" + Uri.encode(eid)
                val pkg = if (eid.isNotBlank()) httpGetJson(endpoint) else null
                if (pkg != null) {
                    pkg.put("enabled", ext.optBoolean("enabled", true))
                    nextExts.put(pkg)
                    refreshedExts++
                } else {
                    nextExts.put(ext)
                }
            }
            runOnUiThread {
                applyingBrowserUpdate = false
                if (refreshedMods > 0) saveModules(nextMods)
                if (refreshedExts > 0) saveExtensions(nextExts)
                val targetVersion = rel?.optString("latestVersion", "2.2.0") ?: "2.2.0"
                val relName = rel?.optString("releaseName", "Modula 2.2") ?: "Modula 2.2"
                prefs.edit()
                    .putString("browser_ui_version", targetVersion)
                    .putString("reopen_settings_tab", "updates")
                    .commit()
                Toast.makeText(
                    this,
                    "Updated to v" + targetVersion + " (" + relName + ") — synced " + refreshedMods + " modules & " + refreshedExts + " extensions",
                    Toast.LENGTH_LONG
                ).show()
                recreate()
            }
        }.start()
    }

    private fun downloadAndInstallNativeApkUpdate(explicitApkUrl: String) {
        if (installingNativeApk) return
        val base = BuildConfig.REGISTRY_BASE_URL.trim().trimEnd('/')
        val targetUrl = when {
            explicitApkUrl.endsWith(".apk", ignoreCase = true) -> explicitApkUrl
            base.startsWith("https://") || base.startsWith("http://") -> base + "/latest-apk"
            else -> explicitApkUrl
        }
        if (!targetUrl.startsWith("https://") && !targetUrl.startsWith("http://")) {
            Toast.makeText(this, "No update server URL configured.", Toast.LENGTH_SHORT).show()
            return
        }
        installingNativeApk = true
        nativeUpdateProgress = "Downloading signed update APK..."
        renderSettingsUi()
        Thread {
            try {
                val conn = URL(targetUrl).openConnection() as HttpURLConnection
                conn.instanceFollowRedirects = true
                conn.connectTimeout = 15000
                conn.readTimeout = 60000
                conn.requestMethod = "GET"
                val status = conn.responseCode
                if (status !in 200..299) {
                    throw Exception("Server returned HTTP " + status)
                }
                val totalBytes = conn.contentLengthLong
                val outFile = File(cacheDir, "modula-update.apk")
                if (outFile.exists()) outFile.delete()
                var downloaded = 0L
                var lastPct = -1
                conn.inputStream.use { input ->
                    FileOutputStream(outFile).use { output ->
                        val buf = ByteArray(16384)
                        while (true) {
                            val read = input.read(buf)
                            if (read <= 0) break
                            output.write(buf, 0, read)
                            downloaded += read
                            if (totalBytes > 0) {
                                val pct = ((downloaded * 100L) / totalBytes).toInt().coerceIn(0, 100)
                                if (pct != lastPct && (pct % 10 == 0 || pct == 100)) {
                                    lastPct = pct
                                    runOnUiThread {
                                        nativeUpdateProgress = "Downloading update APK (" + pct + "%)..."
                                        renderSettingsUi()
                                    }
                                }
                            }
                        }
                    }
                }
                conn.disconnect()
                // Validate APK ZIP header (PK\x03\x04) before launching native Android in-place updater
                val header = ByteArray(4)
                outFile.inputStream().use { it.read(header) }
                val validApk = header[0].toInt() == 0x50 && header[1].toInt() == 0x4B && header[2].toInt() == 0x03 && header[3].toInt() == 0x04
                if (!validApk) {
                    outFile.delete()
                    throw Exception("Downloaded file is not a valid APK package.")
                }
                val apkUri = FileProvider.getUriForFile(this, packageName + ".fileprovider", outFile)
                val installIntent = Intent(Intent.ACTION_VIEW).apply {
                    setDataAndType(apkUri, "application/vnd.android.package-archive")
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                runOnUiThread {
                    installingNativeApk = false
                    nativeUpdateProgress = "Update APK ready — tap Update in Android installer (all bookmarks & settings stay intact)."
                    renderSettingsUi()
                    startActivity(installIntent)
                }
            } catch (err: Exception) {
                runOnUiThread {
                    installingNativeApk = false
                    nativeUpdateProgress = "In-place APK update failed: " + (err.message ?: "Unknown error")
                    renderSettingsUi()
                    Toast.makeText(this, nativeUpdateProgress, Toast.LENGTH_LONG).show()
                }
            }
        }.start()
    }

    private val effectiveTheme: String
        get() {
            val saved = if (::prefs.isInitialized) prefs.getString("theme_mode", null) else null
            if (!saved.isNullOrBlank()) return saved
            return if (isModuleInstalled("theme-engine", BuildConfig.MODULE_THEME_ENGINE)) BuildConfig.THEME_MODE else "light"
        }

    private val useBottomOmnibox: Boolean
        get() = isModuleInstalled("bottom-omnibox", BuildConfig.MODULE_BOTTOM_OMNIBOX)

    private val adShieldEnabled: Boolean
        get() = isModuleInstalled("ad-tracker-shield", BuildConfig.MODULE_AD_SHIELD)

    private val httpsUpgradeEnabled: Boolean
        get() = isModuleInstalled("https-upgrade", BuildConfig.MODULE_HTTPS_UPGRADE)

    private val cookieZapEnabled: Boolean
        get() = isModuleInstalled("cookie-banner-zap", BuildConfig.MODULE_COOKIE_ZAP)

    private val forceDarkEnabled: Boolean
        get() = isModuleInstalled("force-dark-web", BuildConfig.MODULE_FORCE_DARK_WEB)

    private val scriptLiteEnabled: Boolean
        get() = isModuleInstalled("script-lite", BuildConfig.MODULE_SCRIPT_LITE)

    private val activeFontScale: Int
        get() = if (::prefs.isInitialized) prefs.getInt("font_scale", if (BuildConfig.MODULE_THEME_ENGINE) BuildConfig.FONT_SCALE_PCT else 100) else 100

    private val activeSearchId: String
        get() = (if (::prefs.isInitialized) prefs.getString("search_engine", null) else null) ?: BuildConfig.DEFAULT_SEARCH_ID

    private fun searchMeta(id: String): Pair<String, String> = when (id) {
        "google" -> Pair("Google", "https://www.google.com/search?q=")
        "brave" -> Pair("Brave Search", "https://search.brave.com/search?q=")
        "startpage" -> Pair("Startpage", "https://www.startpage.com/do/search?q=")
        "kagi" -> Pair("Kagi", "https://kagi.com/search?q=")
        else -> Pair("DuckDuckGo", "https://duckduckgo.com/?q=")
    }

    private val isDarkTheme: Boolean
        get() = effectiveTheme != "light" && effectiveTheme != "sepia"

    private val accentColor: Int by lazy {
        val hex = if (BuildConfig.MODULE_THEME_ENGINE) BuildConfig.ACCENT_HEX else "#2563EB"
        try { Color.parseColor(hex) } catch (_: Exception) { Color.parseColor("#2563EB") }
    }

    private val chromeBgColor: Int by lazy {
        when (effectiveTheme) {
            "amoled" -> Color.parseColor("#000000")
            "midnight" -> Color.parseColor("#091124")
            "graphite" -> Color.parseColor("#0F172A")
            "sepia" -> Color.parseColor("#F7F1E3")
            else -> Color.parseColor("#FFFFFF")
        }
    }

    private val chromeTextColor: Int by lazy {
        when {
            isDarkTheme -> Color.parseColor("#F8FAFC")
            effectiveTheme == "sepia" -> Color.parseColor("#2D2418")
            else -> Color.parseColor("#0F172A")
        }
    }

    private val chromeMutedColor: Int by lazy {
        when {
            effectiveTheme == "midnight" -> Color.parseColor("#8BA3C7")
            isDarkTheme -> Color.parseColor("#94A3B8")
            effectiveTheme == "sepia" -> Color.parseColor("#78654C")
            else -> Color.parseColor("#64748B")
        }
    }

    private val chromeBorderColor: Int by lazy {
        when (effectiveTheme) {
            "amoled" -> Color.parseColor("#1F2937")
            "midnight" -> Color.parseColor("#1B2D52")
            "graphite" -> Color.parseColor("#1E293B")
            "sepia" -> Color.parseColor("#DDD0B8")
            else -> Color.parseColor("#E4E7EC")
        }
    }

    private val inputBgColor: Int by lazy {
        when (effectiveTheme) {
            "amoled" -> Color.parseColor("#111111")
            "midnight" -> Color.parseColor("#12203E")
            "graphite" -> Color.parseColor("#1E293B")
            "sepia" -> Color.parseColor("#EDE3CE")
            else -> Color.parseColor("#F1F5F9")
        }
    }

    private val inputBorderColor: Int by lazy {
        when (effectiveTheme) {
            "amoled" -> Color.parseColor("#262626")
            "midnight" -> Color.parseColor("#243B67")
            "graphite" -> Color.parseColor("#334155")
            "sepia" -> Color.parseColor("#D6C7A9")
            else -> Color.parseColor("#E2E8F0")
        }
    }

    private val pageBgHex: String
        get() {
            val pageDark = forceDarkEnabled || isDarkTheme
            return when {
                effectiveTheme == "amoled" && pageDark -> "#000000"
                effectiveTheme == "midnight" && pageDark -> "#070E1F"
                pageDark -> "#0B1120"
                effectiveTheme == "sepia" -> "#F7F1E3"
                else -> "#FFFFFF"
            }
        }

    private val cardRadiusDp: Float by lazy {
        if (!BuildConfig.MODULE_THEME_ENGINE) 10f
        else when (BuildConfig.CORNER_RADIUS) {
            "sharp" -> 4f
            "pill" -> 22f
            else -> 12f
        }
    }

    private val omniboxRadiusDp: Float by lazy {
        if (!BuildConfig.MODULE_THEME_ENGINE) 10f
        else when (BuildConfig.CORNER_RADIUS) {
            "sharp" -> 4f
            "pill" -> 99f
            else -> 12f
        }
    }

    private val customCssText: String by lazy {
        try {
            String(Base64.decode(BuildConfig.CUSTOM_CSS_B64, Base64.DEFAULT), Charsets.UTF_8)
        } catch (_: Exception) {
            ""
        }
    }

    private val blockedHosts = setOf(
        "doubleclick.net", "googlesyndication.com", "google-analytics.com",
        "googletagmanager.com", "googleadservices.com", "adservice.google.com",
        "pagead2.googlesyndication.com", "tpc.googlesyndication.com", "fundingchoicesmessages.google.com",
        "facebook.net", "connect.facebook.net", "pixel.facebook.com",
        "adnxs.com", "taboola.com", "outbrain.com", "scorecardresearch.com",
        "hotjar.com", "mixpanel.com", "amazon-adsystem.com", "criteo.com",
        "criteo.net", "pubmatic.com", "rubiconproject.com", "openx.net",
        "casalemedia.com", "adsrvr.org", "quantserve.com", "segment.io",
        "segment.com", "amplitude.com", "fullstory.com", "clarity.ms",
        "sentry.io", "newrelic.com", "js-agent.newrelic.com", "tiktokw.us",
        "analytics.tiktok.com", "ads.tiktok.com", "mediavine.com", "scripts.mediavine.com",
        "adthrive.com", "ads.adthrive.com", "raptive.com", "ezoic.net",
        "ezojs.com", "mgid.com", "servicer.mgid.com", "propellerads.com",
        "popads.net", "popcash.net", "exoclick.com", "adsterra.com",
        "moatads.com", "doubleverify.com", "adsafeprotected.com", "bidswitch.net",
        "sharethrough.com", "indexww.com", "sovrn.com", "lijit.com",
        "teads.tv", "triplelift.com", "3lift.com", "gumgum.com",
        "media.net", "carbonads.com", "adroll.com", "rtbhouse.com",
        "smartadserver.com", "yieldmo.com", "kargo.com", "zemanta.com",
        "revcontent.com", "nativo.com", "undertone.com", "sonobi.com",
        "spotxchange.com", "springserve.com", "connatix.com", "primis.tech",
        "adform.net", "adcolony.com", "applovin.com", "unityads.unity3d.com",
        "vungle.com", "inmobi.com", "mopub.com", "flurry.com",
        "branch.io", "app.link", "appsflyer.com", "adjust.com",
        "braze.com", "onesignal.com", "chartbeat.com", "chartbeat.net",
        "permutive.com", "crwdcntrl.net", "bluekai.com", "krxd.net",
        "demdex.net", "omtrdc.net", "2o7.net", "everesttech.net",
        "tapad.com", "rlcdn.com", "liveramp.com", "ads.yahoo.com",
        "advertising.com", "oath.com", "sc-static.net", "tr.snapchat.com",
        "ct.pinterest.com", "ads-twitter.com", "static.ads-twitter.com", "alb.reddit.com",
        "px.ads.linkedin.com", "bat.bing.com", "heapanalytics.com", "kissmetrics.com",
        "pendo.io", "mouseflow.com", "crazyegg.com", "luckyorange.com",
        "datadoghq-browser-agent.com", "browser-intake-datadoghq.com"
    )

    private val cmpBlockedHosts = setOf(
        "cookielaw.org", "cdn.cookielaw.org", "onetrust.com", "optanon.blob.core.windows.net",
        "cookiebot.com", "consent.cookiebot.com", "consentcdn.cookiebot.com",
        "quantcast.com", "quantcast.mgr.consensu.org", "privacy-mgmt.com",
        "fundingchoicesmessages.google.com", "trustarc.com", "consent.trustarc.com",
        "didomi.io", "sdk.privacy-center.org", "usercentrics.eu", "app.usercentrics.eu",
        "cookieyes.com", "cdn-cookieyes.com", "osano.com", "cmp.osano.com",
        "consentmanager.net", "delivery.consentmanager.net", "termly.io",
        "iubenda.com", "cdn.iubenda.com", "civiccomputing.com", "evidon.com",
        "ketchcdn.com", "transcend.io", "sourcepoint.com"
    )

    private val adUrlPathHints = listOf(
        "/pagead/", "/ads/js", "/adserver", "/gtag/js", "/gtm.js",
        "/fbevents.js", "/prebid", "popunder", "banner_ad", "/ad_status.js"
    )

    private val heavyWidgetHosts = setOf(
        "intercom.io", "widget.intercom.io", "drift.com", "js.driftt.com",
        "zendesk.com", "static.zdassets.com", "crisp.chat", "client.crisp.chat",
        "hubspot.com", "js.hs-scripts.com", "snap.licdn.com", "bat.bing.com",
        "platform.twitter.com", "connect.facebook.net"
    )

    private val cryptoMinerHosts = setOf(
        "coinhive.com", "coin-hive.com", "authedmine.com", "cryptoloot.pro",
        "jsecoin.com", "webminepool.com", "minero.cc", "deepminer.com",
        "moneroocean.stream", "minexmr.com"
    )

    private fun dp(v: Float): Int =
        TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, resources.displayMetrics).toInt()

    private fun dpF(v: Float): Float =
        TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, resources.displayMetrics)

    private fun roundedBox(fill: Int, stroke: Int = Color.TRANSPARENT, radiusDp: Float = cardRadiusDp, strokeDp: Float = 1f): GradientDrawable {
        return GradientDrawable().apply {
            shape = GradientDrawable.RECTANGLE
            setColor(fill)
            cornerRadius = dpF(radiusDp)
            if (stroke != Color.TRANSPARENT) {
                setStroke(dp(strokeDp), stroke)
            }
        }
    }

    private fun hairline(): View = View(this).apply {
        layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(1f))
        setBackgroundColor(chromeBorderColor)
    }

    private fun makeIconBtn(label: String, color: Int = chromeTextColor, sizeSp: Float = 16f, onClick: () -> Unit): TextView {
        return TextView(this).apply {
            text = label
            setTextColor(color)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, sizeSp)
            gravity = Gravity.CENTER
            minWidth = dp(34f)
            minHeight = dp(36f)
            setPadding(dp(6f), dp(4f), dp(6f), dp(4f))
            background = roundedBox(Color.TRANSPARENT, Color.TRANSPARENT, 8f)
            setOnClickListener { onClick() }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

        // Match Android system bars to the chosen Modula theme
        window.statusBarColor = chromeBgColor
        window.navigationBarColor = chromeBgColor
        val insets = WindowCompat.getInsetsController(window, window.decorView)
        insets.isAppearanceLightStatusBars = !isDarkTheme
        insets.isAppearanceLightNavigationBars = !isDarkTheme

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(chromeBgColor)
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        }

        // Respect Android 15+ edge-to-edge status bar, camera cutout, nav bar, and IME keyboard
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, windowInsets ->
            val bars = windowInsets.getInsets(
                WindowInsetsCompat.Type.systemBars() or
                    WindowInsetsCompat.Type.displayCutout() or
                    WindowInsetsCompat.Type.ime()
            )
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            WindowInsetsCompat.CONSUMED
        }

        // Loading progress hairline
        progressBar = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply {
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(2.5f))
            max = 100
            progress = 0
            visibility = View.INVISIBLE
            progressDrawable.setTint(accentColor)
        }
        root.addView(progressBar)

        // Multi-Tab Strip (if enabled)
        if (isModuleInstalled("multi-tab-strip", BuildConfig.MODULE_MULTI_TAB_STRIP)) {
            val stripScroll = HorizontalScrollView(this).apply {
                isHorizontalScrollBarEnabled = false
                setBackgroundColor(chromeBgColor)
                setPadding(dp(8f), dp(6f), dp(8f), dp(6f))
            }
            val strip = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
            }
            tabStripContainer = strip
            stripScroll.addView(strip)
            root.addView(stripScroll)
            root.addView(hairline())
        }

        val omnibox = buildOmniboxView()
        if (!useBottomOmnibox) {
            root.addView(omnibox)
            root.addView(hairline())
        }

        // Find in Page Bar (if enabled)
        if (isModuleInstalled("quick-find", BuildConfig.MODULE_QUICK_FIND)) {
            val findBar = buildFindBarView().apply { visibility = View.GONE }
            findBarView = findBar
            root.addView(findBar)
        }

        // Session Burn status banner
        val banner = TextView(this).apply {
            visibility = View.GONE
            setBackgroundColor(Color.parseColor("#DC2626"))
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            gravity = Gravity.CENTER
            setPadding(dp(12f), dp(6f), dp(12f), dp(6f))
            text = "Session cookies, cache, and tabs wiped."
        }
        burnBanner = banner
        root.addView(banner)

        // Main Viewport Container (WebViews + Floating FAB + Tab Tray + Downloads + Settings)
        val viewportStack = FrameLayout(this).apply {
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f)
            setBackgroundColor(Color.parseColor(pageBgHex))
        }

        webContainer = FrameLayout(this).apply {
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        }
        viewportStack.addView(webContainer)

        // Floating Quick Action FAB (if enabled)
        if (isModuleInstalled("floating-fab", BuildConfig.MODULE_FLOATING_FAB)) {
            viewportStack.addView(buildFloatingFabOverlay())
        }

        // Tab Tray Overlay (if enabled)
        if (isModuleInstalled("multi-tab-strip", BuildConfig.MODULE_MULTI_TAB_STRIP)) {
            val tray = buildTabTrayOverlay().apply { visibility = View.GONE }
            tabTrayOverlay = tray
            viewportStack.addView(tray)
        }

        // Downloads Drawer Overlay (if enabled)
        if (isModuleInstalled("download-shelf", BuildConfig.MODULE_DOWNLOAD_SHELF)) {
            val dlOverlay = buildDownloadsOverlay().apply { visibility = View.GONE }
            downloadsOverlay = dlOverlay
            viewportStack.addView(dlOverlay)
        }

        // Built-in Browser Settings, 60 Modules, Extension Store & Updates Overlay
        val settingsView = buildSettingsOverlay().apply { visibility = View.GONE }
        settingsOverlay = settingsView
        viewportStack.addView(settingsView)

        root.addView(viewportStack)

        // Bottom Omnibox (when enabled)
        if (useBottomOmnibox) {
            root.addView(hairline())
            root.addView(omnibox)
        }

        // Edge Swipe Gesture Bar (when enabled)
        if (isModuleInstalled("gesture-bar", BuildConfig.MODULE_GESTURE_BAR)) {
            root.addView(hairline())
            root.addView(buildGestureBar())
        }

        setContentView(root)

        // Open initial tab (either incoming intent URL or Modula Start Page)
        val incomingUrl = intent?.dataString
        openNewTab(if (!incomingUrl.isNullOrBlank()) incomingUrl else START_URL)

        // Re-open Settings seamlessly if recreated after installing/uninstalling a UI module or theme change
        val reopenTab = prefs.getString("reopen_settings_tab", null)
        if (!reopenTab.isNullOrBlank()) {
            prefs.edit().remove("reopen_settings_tab").apply()
            activeSettingsTab = reopenTab
            toggleSettings(forceOpen = true)
        }

        // Check online registry in background for browser release updates
        fetchBrowserUpdateCheck()
    }

    private fun buildOmniboxView(): LinearLayout {
        val padV = when {
            isAuroraUi -> dp(10f)
            !BuildConfig.MODULE_THEME_ENGINE -> dp(8f)
            BuildConfig.UI_DENSITY == "compact" -> dp(6f)
            BuildConfig.UI_DENSITY == "comfortable" -> dp(12f)
            else -> dp(8f)
        }
        val padH = when {
            isAuroraUi -> dp(12f)
            !BuildConfig.MODULE_THEME_ENGINE -> dp(10f)
            BuildConfig.UI_DENSITY == "compact" -> dp(8f)
            BuildConfig.UI_DENSITY == "comfortable" -> dp(14f)
            else -> dp(10f)
        }

        val wrapper = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            if (isAuroraUi) {
                background = roundedBox(chromeBgColor, chromeBorderColor, 20f, 1f)
                elevation = dpF(6f)
                setPadding(padH, padV, padH, padV)
                layoutParams = LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT
                ).apply {
                    marginStart = dp(10f)
                    marginEnd = dp(10f)
                    topMargin = dp(6f)
                    bottomMargin = dp(6f)
                }
            } else {
                setBackgroundColor(chromeBgColor)
                setPadding(padH, padV, padH, padV)
            }
        }

        val row = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }

        backBtn = makeIconBtn("<", chromeTextColor, 16f) {
            closeAllOverlays()
            currentTab()?.let { tab ->
                if (tab.webView.canGoBack()) {
                    tab.webView.goBack()
                } else if (tab.url != START_URL) {
                    loadStartPage(tab)
                }
            }
        }
        row.addView(backBtn)

        // Rounded Omnibox Capsule matching LiveBrowserPreview (elevated pill in Aurora v2.1.0)
        val capsuleRadius = if (isAuroraUi) 99f else omniboxRadiusDp
        val capsuleHeight = if (isAuroraUi) dp(42f) else dp(40f)
        val capsule = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            background = roundedBox(inputBgColor, if (isAuroraUi) accentColor else inputBorderColor, capsuleRadius, if (isAuroraUi) 1.2f else 1f)
            setPadding(dp(10f), dp(2f), dp(8f), dp(2f))
            layoutParams = LinearLayout.LayoutParams(0, capsuleHeight, 1f).apply {
                marginStart = dp(4f)
                marginEnd = dp(4f)
            }
        }

        shieldText = TextView(this).apply {
            visibility = if (adShieldEnabled) View.VISIBLE else View.GONE
            text = "SHIELD"
            setTextColor(Color.parseColor("#16A34A"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 9f)
            typeface = Typeface.create(Typeface.MONOSPACE, Typeface.BOLD)
            background = roundedBox(Color.parseColor("#1A16A34A"), Color.parseColor("#4416A34A"), 6f, 1f)
            setPadding(dp(5f), dp(2f), dp(5f), dp(2f))
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                marginEnd = dp(6f)
            }
            setOnClickListener {
                val count = currentTab()?.blockedCount?.get() ?: 0
                Toast.makeText(
                    this@MainActivity,
                    "Ad & Cookie Shield active - " + count + " trackers/banners blocked on this tab",
                    Toast.LENGTH_SHORT
                ).show()
            }
        }
        capsule.addView(shieldText)

        urlInput = EditText(this).apply {
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1f)
            background = null
            setTextColor(chromeTextColor)
            setHintTextColor(chromeMutedColor)
            hint = "Search " + searchMeta(activeSearchId).first + " or URL"
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
            typeface = Typeface.MONOSPACE
            setSingleLine(true)
            ellipsize = TextUtils.TruncateAt.END
            imeOptions = EditorInfo.IME_ACTION_GO
            setOnFocusChangeListener { _, hasFocus ->
                val tab = currentTab() ?: return@setOnFocusChangeListener
                if (hasFocus) {
                    setText(if (tab.url == START_URL) "" else tab.url)
                    setSelection(text.length)
                } else {
                    updateAddressDisplay(tab)
                }
            }
            setOnEditorActionListener { _, actionId, _ ->
                if (actionId == EditorInfo.IME_ACTION_GO || actionId == EditorInfo.IME_ACTION_DONE || actionId == EditorInfo.IME_ACTION_SEARCH) {
                    val queryText = text.toString()
                    closeAllOverlays()
                    navigateCurrent(queryText)
                    hideKeyboard()
                    clearFocus()
                    true
                } else false
            }
        }
        capsule.addView(urlInput)

        reloadBtn = TextView(this).apply {
            text = "R"
            setTextColor(chromeMutedColor)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            typeface = Typeface.create(Typeface.MONOSPACE, Typeface.BOLD)
            gravity = Gravity.CENTER
            setPadding(dp(6f), dp(4f), dp(4f), dp(4f))
            setOnClickListener {
                closeAllOverlays()
                currentTab()?.let { tab ->
                    if (tab.url == START_URL) loadStartPage(tab) else tab.webView.reload()
                }
            }
        }
        capsule.addView(reloadBtn)
        row.addView(capsule)

        // Reader Mode Button
        if (isModuleInstalled("reader-mode", BuildConfig.MODULE_READER_MODE)) {
            val btn = makeIconBtn("Rd", chromeTextColor, 12f) {
                closeAllOverlays()
                toggleReaderMode()
            }
            readerBtn = btn
            row.addView(btn)
        }

        // Quick Find Button
        if (isModuleInstalled("quick-find", BuildConfig.MODULE_QUICK_FIND)) {
            val btn = makeIconBtn("Find", chromeTextColor, 11f) {
                closeAllOverlays()
                toggleFindBar()
            }
            findBtn = btn
            row.addView(btn)
        }

        // Multi-Tab Counter Box
        if (isModuleInstalled("multi-tab-strip", BuildConfig.MODULE_MULTI_TAB_STRIP)) {
            val btn = TextView(this).apply {
                text = "1"
                setTextColor(chromeTextColor)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
                typeface = Typeface.create(Typeface.MONOSPACE, Typeface.BOLD)
                gravity = Gravity.CENTER
                layoutParams = LinearLayout.LayoutParams(dp(28f), dp(28f)).apply {
                    marginStart = dp(4f)
                    marginEnd = dp(2f)
                }
                background = roundedBox(Color.TRANSPARENT, chromeMutedColor, 6f, 1.5f)
                setOnClickListener { toggleTabTray() }
            }
            tabCountBtn = btn
            row.addView(btn)
        }

        // One-Tap Session Burn Button
        if (isModuleInstalled("privacy-vault", BuildConfig.MODULE_PRIVACY_VAULT)) {
            val burnBtn = makeIconBtn("Burn", Color.parseColor("#DC2626"), 11f) { burnSession() }
            row.addView(burnBtn)
        }

        // Built-in Browser Settings, Modules & Extension Store Button
        val gearBtn = makeIconBtn("Menu", chromeTextColor, 12f) { toggleSettings() }
        gearBtn.setTypeface(null, Typeface.BOLD)
        settingsBtn = gearBtn
        row.addView(gearBtn)

        wrapper.addView(row)

        val showDesktop = isModuleInstalled("desktop-ua", BuildConfig.MODULE_DESKTOP_UA)
        val showDownload = isModuleInstalled("download-shelf", BuildConfig.MODULE_DOWNLOAD_SHELF)
        val showShare = isModuleInstalled("qr-share", BuildConfig.MODULE_QUICK_SHARE)
        val showTranslate = isModuleInstalled("page-translator", BuildConfig.MODULE_TRANSLATOR)
        val showPrint = isModuleInstalled("print-pdf-export", false)
        val showHomePill = isModuleInstalled("quick-home-pill", false)
        val showBookmarks = isModuleInstalled("speed-dial", BuildConfig.MODULE_SPEED_DIAL)

        // Secondary compact tool row
        if (showDesktop || showDownload || showShare || showTranslate || showPrint || showHomePill || showBookmarks) {
            val sep = View(this).apply {
                layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(1f)).apply {
                    topMargin = dp(8f)
                    bottomMargin = dp(6f)
                }
                setBackgroundColor(chromeBorderColor)
            }
            wrapper.addView(sep)

            val toolRow = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
            }

            val homeLink = TextView(this).apply {
                text = "Home"
                setTextColor(chromeMutedColor)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
                setPadding(dp(4f), dp(2f), dp(10f), dp(2f))
                setOnClickListener {
                    closeAllOverlays()
                    currentTab()?.let { loadStartPage(it) }
                }
            }
            toolRow.addView(homeLink)

            if (showBookmarks) {
                val bmBtn = TextView(this).apply {
                    text = "Save"
                    setTextColor(chromeMutedColor)
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
                    setPadding(dp(4f), dp(2f), dp(10f), dp(2f))
                    setOnClickListener { toggleBookmarkCurrentPage() }
                }
                bookmarkToggleBtn = bmBtn
                toolRow.addView(bmBtn)
            }

            if (showDesktop) {
                val uaLabel = TextView(this).apply {
                    text = "Mobile"
                    setTextColor(chromeMutedColor)
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
                    setPadding(dp(4f), dp(2f), dp(10f), dp(2f))
                    setOnClickListener { toggleDesktopUa() }
                }
                desktopToggleLabel = uaLabel
                toolRow.addView(uaLabel)
            }

            if (showShare) {
                val shareLink = TextView(this).apply {
                    text = "Share"
                    setTextColor(chromeMutedColor)
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
                    setPadding(dp(4f), dp(2f), dp(10f), dp(2f))
                    setOnClickListener { shareCurrentPage() }
                }
                toolRow.addView(shareLink)
            }

            if (showTranslate) {
                val translateLink = TextView(this).apply {
                    text = "Translate"
                    setTextColor(chromeMutedColor)
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
                    setPadding(dp(4f), dp(2f), dp(10f), dp(2f))
                    setOnClickListener { translateCurrentPage() }
                }
                toolRow.addView(translateLink)
            }

            if (showPrint) {
                val pdfLink = TextView(this).apply {
                    text = "PDF"
                    setTextColor(chromeMutedColor)
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
                    setPadding(dp(4f), dp(2f), dp(10f), dp(2f))
                    setOnClickListener { printCurrentPage() }
                }
                toolRow.addView(pdfLink)
            }

            val spacer = View(this).apply {
                layoutParams = LinearLayout.LayoutParams(0, 1, 1f)
            }
            toolRow.addView(spacer)

            if (showDownload) {
                val dlLabel = TextView(this).apply {
                    text = "DL (0)"
                    setTextColor(chromeMutedColor)
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
                    typeface = Typeface.MONOSPACE
                    setPadding(dp(4f), dp(2f), dp(4f), dp(2f))
                    setOnClickListener { toggleDownloadsDrawer() }
                }
                downloadsToggleLabel = dlLabel
                toolRow.addView(dlLabel)
            }

            wrapper.addView(toolRow)
        }

        return wrapper
    }

    private fun buildFindBarView(): LinearLayout {
        val bar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setBackgroundColor(chromeBgColor)
            setPadding(dp(10f), dp(6f), dp(10f), dp(6f))
        }

        val input = EditText(this).apply {
            layoutParams = LinearLayout.LayoutParams(0, dp(34f), 1f)
            background = roundedBox(inputBgColor, inputBorderColor, 8f, 1f)
            setPadding(dp(10f), 0, dp(10f), 0)
            setTextColor(chromeTextColor)
            setHintTextColor(chromeMutedColor)
            hint = "Find in page..."
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            setSingleLine(true)
            addTextChangedListener(object : TextWatcher {
                override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
                override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {
                    val q = s?.toString() ?: ""
                    currentTab()?.webView?.let { wv ->
                        if (q.isEmpty()) {
                            wv.clearMatches()
                            findMatchLabel?.text = "0 matches"
                        } else {
                            wv.findAllAsync(q)
                        }
                    }
                }
                override fun afterTextChanged(s: Editable?) {}
            })
        }
        findInput = input
        bar.addView(input)

        val matchLabel = TextView(this).apply {
            text = "0 matches"
            setTextColor(chromeMutedColor)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
            typeface = Typeface.MONOSPACE
            setPadding(dp(8f), 0, dp(6f), 0)
        }
        findMatchLabel = matchLabel
        bar.addView(matchLabel)

        bar.addView(makeIconBtn("Next", chromeTextColor, 11f) { currentTab()?.webView?.findNext(true) })
        bar.addView(makeIconBtn("Close", chromeMutedColor, 11f) { toggleFindBar(forceClose = true) })
        return bar
    }

    private fun buildGestureBar(): LinearLayout {
        val bar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setBackgroundColor(chromeBgColor)
            setPadding(dp(16f), dp(6f), dp(16f), dp(8f))
        }

        val backLink = TextView(this).apply {
            text = "< Back"
            setTextColor(chromeMutedColor)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
            typeface = Typeface.MONOSPACE
            setOnClickListener {
                closeAllOverlays()
                currentTab()?.let { if (it.webView.canGoBack()) it.webView.goBack() else loadStartPage(it) }
            }
        }
        bar.addView(backLink)

        val handleHolder = FrameLayout(this).apply {
            layoutParams = LinearLayout.LayoutParams(0, dp(12f), 1f)
        }
        val handle = View(this).apply {
            layoutParams = FrameLayout.LayoutParams(dp(56f), dp(4f), Gravity.CENTER)
            background = roundedBox(chromeMutedColor, Color.TRANSPARENT, 99f)
            alpha = 0.45f
        }
        handleHolder.addView(handle)
        bar.addView(handleHolder)

        val fwd = TextView(this).apply {
            text = "Forward >"
            setTextColor(chromeMutedColor)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
            typeface = Typeface.MONOSPACE
            setOnClickListener {
                closeAllOverlays()
                currentTab()?.let { if (it.webView.canGoForward()) it.webView.goForward() }
            }
        }
        forwardBtn = fwd
        bar.addView(fwd)
        return bar
    }

    private fun buildFloatingFabOverlay(): LinearLayout {
        val holder = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.END
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
                Gravity.BOTTOM or Gravity.END
            ).apply {
                marginEnd = dp(14f)
                bottomMargin = dp(14f)
            }
        }

        val menuCard = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            visibility = View.GONE
            background = roundedBox(chromeBgColor, chromeBorderColor, 12f, 1f)
            elevation = dpF(6f)
            setPadding(dp(6f), dp(6f), dp(6f), dp(6f))
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            ).apply {
                bottomMargin = dp(8f)
            }
        }
        fabMenuCard = menuCard

        fun addFabAction(label: String, action: () -> Unit) {
            val item = TextView(this).apply {
                text = label
                setTextColor(chromeTextColor)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
                setPadding(dp(12f), dp(8f), dp(16f), dp(8f))
                setOnClickListener {
                    fabMenuVisible = false
                    menuCard.visibility = View.GONE
                    action()
                }
            }
            menuCard.addView(item)
        }

        addFabAction("Reload Page") { currentTab()?.webView?.reload() }
        addFabAction("New Tab") { openNewTab(START_URL) }
        addFabAction("Home") { currentTab()?.let { loadStartPage(it) } }
        holder.addView(menuCard)

        val fabBtn = TextView(this).apply {
            text = "+"
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 20f)
            setTypeface(null, Typeface.BOLD)
            gravity = Gravity.CENTER
            layoutParams = LinearLayout.LayoutParams(dp(46f), dp(46f))
            background = roundedBox(accentColor, Color.TRANSPARENT, 99f)
            elevation = dpF(8f)
            setOnClickListener {
                fabMenuVisible = !fabMenuVisible
                menuCard.visibility = if (fabMenuVisible) View.VISIBLE else View.GONE
            }
        }
        holder.addView(fabBtn)
        return holder
    }

    private fun buildTabTrayOverlay(): LinearLayout {
        val overlay = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(chromeBgColor)
            setPadding(dp(16f), dp(14f), dp(16f), dp(14f))
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
            isClickable = true
        }

        val headerRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(0, 0, 0, dp(10f))
        }

        val trayHeader = TextView(this).apply {
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
            text = "Open Tabs (1)"
            setTextColor(chromeTextColor)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
            setTypeface(null, Typeface.BOLD)
        }
        tabTrayHeader = trayHeader
        headerRow.addView(trayHeader)

        val newTabBtn = TextView(this).apply {
            text = "+ New Tab"
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            setTypeface(null, Typeface.BOLD)
            background = roundedBox(accentColor, Color.TRANSPARENT, 8f)
            setPadding(dp(12f), dp(6f), dp(12f), dp(6f))
            setOnClickListener {
                tabTrayVisible = false
                tabTrayOverlay?.visibility = View.GONE
                openNewTab(START_URL)
            }
        }
        headerRow.addView(newTabBtn)

        val closeTrayBtn = makeIconBtn("Close", chromeMutedColor, 12f) { toggleTabTray(forceClose = true) }
        headerRow.addView(closeTrayBtn)
        overlay.addView(headerRow)
        overlay.addView(hairline())

        val scroll = ScrollView(this).apply {
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f)
        }
        val trayList = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(0, dp(12f), 0, dp(12f))
        }
        tabTrayList = trayList
        scroll.addView(trayList)
        overlay.addView(scroll)
        return overlay
    }

    private fun buildDownloadsOverlay(): LinearLayout {
        val drawer = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(chromeBgColor)
            setPadding(dp(16f), dp(12f), dp(16f), dp(14f))
            elevation = dpF(10f)
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
                Gravity.BOTTOM
            )
            isClickable = true
        }

        val headerRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        val title = TextView(this).apply {
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
            text = "Download Queue"
            setTextColor(chromeTextColor)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
            setTypeface(null, Typeface.BOLD)
        }
        headerRow.addView(title)
        headerRow.addView(makeIconBtn("Close", chromeMutedColor, 12f) { toggleDownloadsDrawer(forceClose = true) })
        drawer.addView(headerRow)

        val dlList = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(0, dp(6f), 0, 0)
        }
        downloadsList = dlList
        drawer.addView(dlList)
        return drawer
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun createConfiguredWebView(tabProvider: () -> BrowserTab?): WebView {
        val webView = WebView(this).apply {
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
            setBackgroundColor(Color.parseColor(pageBgHex))
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.textZoom = activeFontScale
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            settings.safeBrowsingEnabled = true
            settings.cacheMode = WebSettings.LOAD_DEFAULT
            settings.builtInZoomControls = true
            settings.displayZoomControls = false
            settings.useWideViewPort = true
            settings.loadWithOverviewMode = true
            settings.loadsImagesAutomatically = !isModuleInstalled("hide-web-images", false)
            settings.javaScriptCanOpenWindowsAutomatically = !isModuleInstalled("popup-blocker", false)
            if (desktopModeActive) {
                settings.userAgentString = DESKTOP_UA
            }
        }

        // Privacy-hardened cookie defaults: block 3rd-party tracking cookies
        CookieManager.getInstance().apply {
            setAcceptCookie(true)
            setAcceptThirdPartyCookies(webView, false)
        }

        if (forceDarkEnabled && WebViewFeature.isFeatureSupported(WebViewFeature.ALGORITHMIC_DARKENING)) {
            WebSettingsCompat.setAlgorithmicDarkeningAllowed(webView.settings, true)
        }

        webView.setFindListener { activeMatchOrdinal, numberOfMatches, _ ->
            runOnUiThread {
                val label = if (numberOfMatches == 0) {
                    "0 matches"
                } else {
                    (activeMatchOrdinal + 1).toString() + "/" + numberOfMatches.toString()
                }
                findMatchLabel?.text = label
            }
        }

        webView.setDownloadListener { url, userAgent, contentDisposition, mimetype, _ ->
            try {
                val filename = URLUtil.guessFileName(url, contentDisposition, mimetype)
                val req = DownloadManager.Request(Uri.parse(url)).apply {
                    setMimeType(mimetype)
                    addRequestHeader("User-Agent", userAgent)
                    setTitle(filename)
                    setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                    setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, filename)
                }
                val dm = getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
                dm.enqueue(req)
                downloads.add(0, DownloadEntry(filename, url))
                refreshDownloadsUi()
                Toast.makeText(this@MainActivity, "Downloading " + filename, Toast.LENGTH_SHORT).show()
            } catch (_: Exception) {
                Toast.makeText(this@MainActivity, "Could not start download", Toast.LENGTH_SHORT).show()
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onProgressChanged(view: WebView?, newProgress: Int) {
                if (tabProvider() == currentTab()) {
                    progressBar.progress = newProgress
                    progressBar.visibility = if (newProgress in 1..99) View.VISIBLE else View.INVISIBLE
                }
            }

            override fun onReceivedTitle(view: WebView?, title: String?) {
                val tab = tabProvider() ?: return
                if (!title.isNullOrBlank() && tab.url != START_URL) {
                    tab.title = title
                    refreshTabUi()
                }
            }
        }

        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val target = request?.url?.toString() ?: return false
                if (target.startsWith("modula://search?q=")) {
                    val q = Uri.parse(target).getQueryParameter("q") ?: ""
                    navigateCurrent(q)
                    return true
                }
                if (target == "modula://settings-bookmarks") {
                    activeSettingsTab = "bookmarks"
                    toggleSettings(forceOpen = true)
                    return true
                }
                if (target == "modula://settings-updates") {
                    activeSettingsTab = "updates"
                    toggleSettings(forceOpen = true)
                    return true
                }
                if (target == START_URL) {
                    tabProvider()?.let { loadStartPage(it) }
                    return true
                }
                if (httpsUpgradeEnabled && target.startsWith("http://")) {
                    val upgraded = "https://" + target.substring(7)
                    view?.loadUrl(upgraded)
                    return true
                }
                return false
            }

            override fun shouldInterceptRequest(view: WebView?, request: WebResourceRequest?): WebResourceResponse? {
                val uri = request?.url ?: return null
                val host = uri.host?.lowercase() ?: return null
                val fullUrlLower = uri.toString().lowercase()
                val isMainFrame = request.isForMainFrame
                if (!isMainFrame && adShieldEnabled) {
                    val hostHit = blockedHosts.any { host == it || host.endsWith("." + it) }
                    val pathHit = !hostHit && adUrlPathHints.any { fullUrlLower.contains(it) }
                    if (hostHit || pathHit) {
                        tabProvider()?.let { tab ->
                            val count = tab.blockedCount.incrementAndGet()
                            if (tab == currentTab()) {
                                runOnUiThread { shieldText.text = "SHIELD " + count }
                            }
                        }
                        return WebResourceResponse("text/plain", "utf-8", ByteArrayInputStream(ByteArray(0)))
                    }
                }
                if (!isMainFrame && cookieZapEnabled) {
                    if (cmpBlockedHosts.any { host == it || host.endsWith("." + it) }) {
                        tabProvider()?.let { tab ->
                            val count = tab.blockedCount.incrementAndGet()
                            if (tab == currentTab()) {
                                runOnUiThread { shieldText.text = "SHIELD " + count }
                            }
                        }
                        return WebResourceResponse("application/javascript", "utf-8", ByteArrayInputStream(ByteArray(0)))
                    }
                }
                if (!isMainFrame && scriptLiteEnabled) {
                    if (heavyWidgetHosts.any { host == it || host.endsWith("." + it) }) {
                        return WebResourceResponse("application/javascript", "utf-8", ByteArrayInputStream(ByteArray(0)))
                    }
                }
                if (!isMainFrame && isModuleInstalled("crypto-miner-block", false)) {
                    if (cryptoMinerHosts.any { host == it || host.endsWith("." + it) }) {
                        return WebResourceResponse("application/javascript", "utf-8", ByteArrayInputStream(ByteArray(0)))
                    }
                }
                return super.shouldInterceptRequest(view, request)
            }

            override fun onPageCommitVisible(view: WebView?, url: String?) {
                super.onPageCommitVisible(view, url)
                val tab = tabProvider() ?: return
                if (!url.isNullOrBlank() && !url.startsWith("about:blank") && !url.startsWith("data:") && url != START_URL && !url.startsWith("https://modula.local")) {
                    tab.url = url
                    injectAllRuntimeHooks(view, tab)
                }
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                val tab = tabProvider() ?: return
                if (!url.isNullOrBlank() && !url.startsWith("about:blank") && !url.startsWith("data:") && !url.startsWith("https://modula.local")) {
                    tab.url = url
                    if (tab.title == "New Tab") {
                        tab.title = Uri.parse(url).host ?: url
                    }
                }
                if (tab == currentTab()) {
                    updateAddressDisplay(tab)
                    refreshTabUi()
                }
                if (tab.url != START_URL) {
                    injectAllRuntimeHooks(view, tab)
                    // Re-run hooks on dynamic SPAs & late-loading cookie/ad overlays
                    view?.postDelayed({
                        if (tab.url != START_URL) injectAllRuntimeHooks(view, tab)
                    }, 800)
                    view?.postDelayed({
                        if (tab.url != START_URL) injectAllRuntimeHooks(view, tab)
                    }, 2200)
                }
            }
        }

        return webView
    }

    private fun bookmarksFile(): File = File(filesDir, "modula_bookmarks.json")

    private fun loadSavedBookmarks(): JSONArray {
        try {
            val file = bookmarksFile()
            if (file.exists()) {
                val raw = file.readText(Charsets.UTF_8)
                if (raw.isNotBlank()) return JSONArray(raw)
            }
        } catch (_: Exception) {
        }
        val rawSaved = prefs.getString("bookmarks_json", null)
        if (rawSaved != null) {
            return try { JSONArray(rawSaved) } catch (_: Exception) { JSONArray() }
        }
        return try {
            val seed = String(Base64.decode(BuildConfig.SHORTCUTS_B64, Base64.DEFAULT), Charsets.UTF_8)
            val parsed = JSONArray(seed)
            saveBookmarks(parsed)
            parsed
        } catch (_: Exception) {
            JSONArray()
        }
    }

    private fun saveBookmarks(arr: JSONArray) {
        val json = arr.toString()
        try {
            bookmarksFile().writeText(json, Charsets.UTF_8)
        } catch (_: Exception) {
        }
        prefs.edit().putString("bookmarks_json", json).commit()
        currentTab()?.let { tab ->
            updateBookmarkIndicator(tab)
            if (tab.url == START_URL) loadStartPage(tab)
        }
    }

    private fun isUrlBookmarked(url: String): Boolean {
        if (url.isBlank() || url == START_URL) return false
        val arr = loadSavedBookmarks()
        for (i in 0 until arr.length()) {
            if (arr.optJSONObject(i)?.optString("url") == url) return true
        }
        return false
    }

    private fun updateBookmarkIndicator(tab: BrowserTab) {
        val saved = isUrlBookmarked(tab.url)
        bookmarkToggleBtn?.text = if (saved) "Saved" else "Save"
        bookmarkToggleBtn?.setTextColor(if (saved) accentColor else chromeMutedColor)
    }

    private fun toggleBookmarkCurrentPage() {
        val tab = currentTab() ?: return
        if (tab.url == START_URL || tab.url.isBlank()) {
            activeSettingsTab = "bookmarks"
            toggleSettings(forceOpen = true)
            return
        }
        val arr = loadSavedBookmarks()
        val next = JSONArray()
        var removed = false
        for (i in 0 until arr.length()) {
            val obj = arr.optJSONObject(i) ?: continue
            if (obj.optString("url") == tab.url) {
                removed = true
            } else {
                next.put(obj)
            }
        }
        if (removed) {
            saveBookmarks(next)
            Toast.makeText(this, "Removed bookmark", Toast.LENGTH_SHORT).show()
        } else {
            val host = Uri.parse(tab.url).host ?: "Site"
            val title = if (tab.title.isNotBlank() && tab.title != "New Tab") tab.title else host
            val obj = JSONObject()
            obj.put("title", title.take(32))
            obj.put("url", tab.url)
            obj.put("accent", BuildConfig.ACCENT_HEX)
            obj.put("letter", title.take(1).uppercase())
            next.put(obj)
            saveBookmarks(next)
            Toast.makeText(this, "Bookmarked " + title, Toast.LENGTH_SHORT).show()
        }
        if (settingsVisible && activeSettingsTab == "bookmarks") renderSettingsUi()
    }

    private fun loadExtensions(): JSONArray {
        cachedInstalledExtensions?.let { return it }
        val file = installedExtensionsFile()
        val raw = try {
            if (file.exists()) {
                file.readText(Charsets.UTF_8)
            } else {
                val seed = readRawText(R.raw.modula_installed_extensions)
                file.writeText(seed, Charsets.UTF_8)
                seed
            }
        } catch (_: Exception) {
            "[]"
        }
        val arr = try { JSONArray(raw) } catch (_: Exception) { JSONArray() }
        cachedInstalledExtensions = arr
        return arr
    }

    private fun saveExtensions(arr: JSONArray) {
        cachedInstalledExtensions = arr
        try {
            installedExtensionsFile().writeText(arr.toString(), Charsets.UTF_8)
        } catch (_: Exception) {
        }
    }

    private fun evaluateUserScriptDirect(view: WebView?, script: String) {
        if (view == null || script.isBlank()) return
        val nl = 10.toChar().toString()
        val wrapped = "(function(){try{" + nl + script + nl + "}catch(e){}})();"
        view.evaluateJavascript(wrapped, null)
    }

    private fun injectAllRuntimeHooks(view: WebView?, tab: BrowserTab) {
        if (view == null || tab.url == START_URL) return
        if (isModuleInstalled("image-lazy", BuildConfig.MODULE_IMAGE_LAZY)) {
            evaluateUserScriptDirect(
                view,
                "document.querySelectorAll('img:not([loading])').forEach(function(i){i.loading='lazy';});"
            )
        }
        if (adShieldEnabled) {
            evaluateUserScriptDirect(
                view,
                "if(!document.getElementById('modula-ad-shield-core')){var s=document.createElement('style');s.id='modula-ad-shield-core';s.textContent='ins.adsbygoogle,.adsbygoogle,[id^=\"google_ads_iframe\"],[id^=\"div-gpt-ad\"],[data-ad-slot],[data-ad-unit],[data-google-query-id],iframe[src*=\"doubleclick\"],iframe[src*=\"googlesyndication\"],iframe[src*=\"taboola\"],iframe[src*=\"outbrain\"],.ad-banner,.ad-slot,.ad-container,.adsbox,.sponsored-ad,.taboola-widget,.OUTBRAIN,[aria-label=\"Advertisement\"],amp-ad{display:none!important;height:0!important;overflow:hidden!important}';(document.head||document.documentElement).appendChild(s);}"
            )
        }
        if (cookieZapEnabled) {
            evaluateUserScriptDirect(
                view,
                "if(!document.getElementById('modula-cookie-zap-core')){var s=document.createElement('style');s.id='modula-cookie-zap-core';s.textContent='#onetrust-consent-sdk,#onetrust-banner-sdk,.onetrust-pc-dark-filter,#CybotCookiebotDialog,#CybotCookiebotDialogBodyUnderlay,.qc-cmp2-container,.qc-cmp-cleanslate,#didomi-host,.didomi-popup-container,#usercentrics-root,.fc-consent-root,[id^=\"sp_message_container\"],.osano-cm-window,.cky-consent-container,.cc-window,.cc-banner,#cookie-law-info-bar,#cookie-notice,#cookiebanner,#cookie-banner,.cookie-banner,.cookie-consent,.cookie-modal,.consent-banner,.gdpr-banner,[aria-label*=\"cookie\" i][role=\"dialog\"],[aria-label*=\"consent\" i][role=\"dialog\"]{display:none!important;visibility:hidden!important;opacity:0!important;pointer-events:none!important}';(document.head||document.documentElement).appendChild(s);}document.querySelectorAll('#onetrust-reject-all-handler,#CybotCookiebotDialogBodyButtonDecline,.didomi-continue-without-agreeing,.fc-cta-do-not-consent,button').forEach(function(b){if(b.dataset.modulaCz)return;var t=(b.innerText||b.textContent||'').trim().toLowerCase();if(b.id==='onetrust-reject-all-handler'||b.id==='CybotCookiebotDialogBodyButtonDecline'||t==='reject all'||t==='decline all'||t==='necessary only'||t==='essential only'||t==='refuse all'){b.dataset.modulaCz='1';try{b.click();}catch(e){}}});if(document.documentElement&&getComputedStyle(document.documentElement).overflow==='hidden')document.documentElement.style.setProperty('overflow','auto','important');if(document.body&&getComputedStyle(document.body).overflow==='hidden'){document.body.style.setProperty('overflow','auto','important');document.body.style.setProperty('position','static','important');}"
            )
        }
        if (forceDarkEnabled) {
            evaluateUserScriptDirect(
                view,
                "if(!document.getElementById('modula-force-dark-css')){var bg=getComputedStyle(document.body||document.documentElement).backgroundColor||'';var m=bg.match(/[0-9]+/g);var isLight=!m||(Number(m[0])+Number(m[1])+Number(m[2]))/3>170;if(isLight){var s=document.createElement('style');s.id='modula-force-dark-css';s.textContent='html{filter:invert(0.92) hue-rotate(180deg)!important;background:#111!important}img,video,picture,canvas,iframe{filter:invert(1) hue-rotate(180deg)!important}';(document.head||document.documentElement).appendChild(s);}}"
            )
        }
        if (isModuleInstalled("custom-css-injector", BuildConfig.MODULE_CUSTOM_CSS) && customCssText.isNotBlank()) {
            val jsCss = JSONObject.quote(customCssText)
            evaluateUserScriptDirect(
                view,
                "if(!document.getElementById('modula-custom-css')){var s=document.createElement('style');s.id='modula-custom-css';s.textContent=" + jsCss + ";(document.head||document.documentElement).appendChild(s);}"
            )
        }
        runActiveModuleScripts(view)
        if (isModuleInstalled("extension-engine", BuildConfig.MODULE_EXTENSIONS)) {
            runActiveExtensions(view)
        }
        if (readerModeActive && isModuleInstalled("reader-mode", BuildConfig.MODULE_READER_MODE)) {
            applyReaderJs(view)
        }
    }

    private fun runActiveModuleScripts(view: WebView?) {
        val list = loadModules()
        for (i in 0 until list.length()) {
            val obj = list.optJSONObject(i) ?: continue
            val script = obj.optString("script", "")
            if (script.isNotBlank()) {
                evaluateUserScriptDirect(view, script)
            }
        }
    }

    private fun runActiveExtensions(view: WebView?) {
        val list = loadExtensions()
        for (i in 0 until list.length()) {
            val obj = list.optJSONObject(i) ?: continue
            if (obj.optBoolean("enabled", true)) {
                val script = obj.optString("script", "")
                if (script.isNotBlank()) {
                    evaluateUserScriptDirect(view, script)
                }
            }
        }
    }

    private fun buildStartPageHtml(): String {
        val pageDark = forceDarkEnabled || isDarkTheme
        val bg = pageBgHex
        val fg = when {
            pageDark -> "#F8FAFC"
            effectiveTheme == "sepia" -> "#2D2418"
            else -> "#0F172A"
        }
        val muted = when {
            effectiveTheme == "midnight" && pageDark -> "#8BA3C7"
            pageDark -> "#94A3B8"
            effectiveTheme == "sepia" -> "#78654C"
            else -> "#64748B"
        }
        val cardBg = when {
            effectiveTheme == "amoled" && pageDark -> "#0D0D10"
            effectiveTheme == "midnight" && pageDark -> "#12203E"
            pageDark -> "#111827"
            effectiveTheme == "sepia" -> "#EDE3CE"
            else -> "#F8FAFC"
        }
        val cardBorder = when {
            effectiveTheme == "midnight" && pageDark -> "#243B67"
            pageDark -> "#1F2937"
            effectiveTheme == "sepia" -> "#D6C7A9"
            else -> "#E2E8F0"
        }
        val rad = when {
            isAuroraUi -> "18px"
            !BuildConfig.MODULE_THEME_ENGINE -> "10px"
            BuildConfig.CORNER_RADIUS == "sharp" -> "4px"
            BuildConfig.CORNER_RADIUS == "pill" -> "20px"
            else -> "12px"
        }
        val accentHex = if (BuildConfig.MODULE_THEME_ENGINE) BuildConfig.ACCENT_HEX else "#2563EB"
        val searchName = searchMeta(activeSearchId).first

        val shortcutsHtml = StringBuilder()
        if (isModuleInstalled("speed-dial", BuildConfig.MODULE_SPEED_DIAL)) {
            val arr = loadSavedBookmarks()
            shortcutsHtml.append("<div class='section-row'><span class='section-label'>Bookmarks</span><a class='add-link' href='modula://settings-bookmarks'>+ Manage</a></div>")
            if (arr.length() > 0) {
                shortcutsHtml.append("<div class='grid'>")
                for (i in 0 until arr.length()) {
                    val obj = arr.optJSONObject(i) ?: continue
                    val title = TextUtils.htmlEncode(obj.optString("title", "Site"))
                    val url = obj.optString("url", "")
                    if (url.isBlank()) continue
                    val host = TextUtils.htmlEncode(url.replace("https://", "").replace("http://", ""))
                    val badge = TextUtils.htmlEncode(obj.optString("letter", title.take(1).uppercase()))
                    val col = obj.optString("accent", accentHex)
                    shortcutsHtml.append(
                        "<a class='card' href='" + TextUtils.htmlEncode(url) + "'>" +
                            "<div class='badge' style='background:" + TextUtils.htmlEncode(col) + "'>" + badge + "</div>" +
                            "<div class='card-title'>" + title + "</div>" +
                            "<div class='card-url'>" + host + "</div>" +
                        "</a>"
                    )
                }
                shortcutsHtml.append("</div>")
            } else {
                shortcutsHtml.append(
                    "<a class='empty-box' href='modula://settings-bookmarks'>" +
                        "<div class='bare-title'>No bookmarks yet</div>" +
                        "<p class='bare-desc'>Tap here or open Settings → Bookmarks to add your favorite sites.</p>" +
                    "</a>"
                )
            }
        } else {
            shortcutsHtml.append(
                "<div class='bare-box'>" +
                    "<div class='bare-title'>Bare-Metal Launch Active</div>" +
                    "<p class='bare-desc'>Speed Dial module is not installed. Open Settings → Modules to fetch any of 60 browser modules online.</p>" +
                "</div>"
            )
        }

        val logoImgHtml = if (logoPngBase64.isNotEmpty()) {
            "<img class='brand-logo' src='data:image/png;base64," + logoPngBase64 + "' alt='Logo'/>"
        } else ""

        val activeModsNow = countInstalledModules()
        val versionLine = if (isAuroraUi) {
            activeModsNow.toString() + "/60 modules on device · v2.1.0 Aurora"
        } else {
            activeModsNow.toString() + "/60 modules on device · v" + browserUiVersion
        }
        val updateLinkHtml = if (!isAuroraUi) {
            "<a class='update-link' href='modula://settings-updates'>Update v2.1.0 ready →</a>"
        } else ""

        val auroraBgCss = if (isAuroraUi) {
            "background:radial-gradient(circle at 50% -12%, " + accentHex + "28 0%, transparent 58%)," + bg + ";"
        } else {
            "background:" + bg + ";"
        }
        val auroraLogoCss = if (isAuroraUi) {
            "width:58px;height:58px;border-radius:18px;border:1px solid " + accentHex + "55;box-shadow:0 10px 24px -10px " + accentHex + "66;flex-shrink:0;"
        } else {
            "width:52px;height:52px;border-radius:14px;border:1px solid " + cardBorder + ";flex-shrink:0;"
        }
        val auroraSearchCss = if (isAuroraUi) {
            "display:flex;align-items:center;gap:10px;padding:13px 14px;background:" + cardBg + ";border:1px solid " + accentHex + "44;border-radius:20px;box-shadow:0 12px 26px -16px rgba(0,0,0,0.45);margin-bottom:24px;"
        } else {
            "display:flex;align-items:center;gap:10px;padding:12px 14px;background:" + cardBg + ";border:1px solid " + cardBorder + ";border-radius:" + rad + ";margin-bottom:24px;"
        }
        val auroraCardCss = if (isAuroraUi) {
            "display:block;text-decoration:none;color:inherit;padding:15px;background:" + cardBg + ";border:1px solid " + cardBorder + ";border-radius:18px;box-shadow:0 6px 16px -12px rgba(0,0,0,0.45);"
        } else {
            "display:block;text-decoration:none;color:inherit;padding:14px;background:" + cardBg + ";border:1px solid " + cardBorder + ";border-radius:" + rad + ";"
        }

        return "<!doctype html><html><head><meta name='viewport' content='width=device-width,initial-scale=1'/>" +
            "<style>" +
            "*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}" +
            "body{margin:0;padding:24px 20px 80px;" + auroraBgCss + "color:" + fg + ";font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;min-height:100vh;}" +
            ".brand-row{display:flex;align-items:center;gap:14px;margin:8px 0 22px;}" +
            ".brand-logo{" + auroraLogoCss + "}" +
            "h1{margin:0;font-size:25px;font-weight:700;letter-spacing:-0.025em;}" +
            ".sub{margin:3px 0 0;font-size:12px;color:" + muted + ";font-family:ui-monospace,monospace;}" +
            ".update-link{display:inline-block;margin-top:6px;font-size:11px;font-weight:700;color:" + accentHex + ";text-decoration:none;}" +
            ".search-form{" + auroraSearchCss + "}" +
            ".search-form input{flex:1;border:0;outline:0;background:transparent;color:" + fg + ";font-size:14px;}" +
            ".search-form button{border:0;background:" + accentHex + ";color:#fff;font-weight:600;font-size:12px;padding:8px 15px;border-radius:" + (if (isAuroraUi) "12px" else "8px") + ";}" +
            ".section-row{display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;}" +
            ".section-label{font-size:12px;font-weight:600;color:" + muted + ";}" +
            ".add-link{font-size:12px;font-weight:600;color:" + accentHex + ";text-decoration:none;}" +
            ".grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;}" +
            ".card{" + auroraCardCss + "}" +
            ".badge{width:32px;height:32px;border-radius:" + (if (isAuroraUi) "11px" else "8px") + ";color:#fff;font-weight:700;font-size:13px;display:flex;align-items:center;justify-content:center;margin-bottom:10px;}" +
            ".card-title{font-size:13px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}" +
            ".card-url{font-size:11px;color:" + muted + ";font-family:ui-monospace,monospace;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px;}" +
            ".bare-box,.empty-box{display:block;text-decoration:none;color:inherit;padding:16px;border:1px dashed " + cardBorder + ";border-radius:" + rad + ";}" +
            ".bare-title{font-size:13px;font-weight:600;margin-bottom:4px;}" +
            ".bare-desc{margin:0;font-size:12px;color:" + muted + ";line-height:1.5;}" +
            "</style></head><body>" +
            "<div class='brand-row'>" + logoImgHtml +
            "<div><h1>" + TextUtils.htmlEncode(BuildConfig.APP_DISPLAY_NAME) + "</h1>" +
            "<p class='sub'>" + versionLine + "</p>" + updateLinkHtml + "</div></div>" +
            "<form class='search-form' action='modula://search' method='GET'>" +
            "<svg width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='" + muted + "' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'><circle cx='11' cy='11' r='8'/><path d='m21 21-4.3-4.3'/></svg>" +
            "<input name='q' type='text' placeholder='Search " + TextUtils.htmlEncode(searchName) + "...' autocomplete='off'/>" +
            "<button type='submit'>Go</button></form>" +
            shortcutsHtml.toString() +
            "</body></html>"
    }

    private fun closeAllOverlays() {
        if (settingsVisible) toggleSettings(forceClose = true)
        if (tabTrayVisible) toggleTabTray(forceClose = true)
        if (downloadsVisible) toggleDownloadsDrawer(forceClose = true)
        if (fabMenuVisible) {
            fabMenuVisible = false
            fabMenuCard?.visibility = View.GONE
        }
    }

    private fun loadStartPage(tab: BrowserTab) {
        closeAllOverlays()
        tab.url = START_URL
        tab.title = "New Tab"
        tab.blockedCount.set(0)
        tab.webView.loadDataWithBaseURL("https://modula.local/", buildStartPageHtml(), "text/html", "UTF-8", null)
        if (tab == currentTab()) {
            updateAddressDisplay(tab)
            refreshTabUi()
        }
    }

    private fun openNewTab(initialUrl: String) {
        closeAllOverlays()
        if (!isModuleInstalled("multi-tab-strip", BuildConfig.MODULE_MULTI_TAB_STRIP) && tabs.isNotEmpty()) {
            val existing = tabs[0]
            if (initialUrl == START_URL) loadStartPage(existing) else navigateTab(existing, initialUrl)
            return
        }
        lateinit var tab: BrowserTab
        val wv = createConfiguredWebView { tab }
        tab = BrowserTab(id = nextTabId++, webView = wv)
        tabs.add(tab)
        webContainer.addView(wv)
        switchToTab(tabs.size - 1)
        if (initialUrl == START_URL) {
            loadStartPage(tab)
        } else {
            navigateTab(tab, initialUrl)
        }
    }

    private fun switchToTab(index: Int) {
        if (index !in tabs.indices) return
        closeAllOverlays()
        activeTabIndex = index
        tabs.forEachIndexed { idx, tab ->
            if (idx == activeTabIndex) {
                tab.webView.visibility = View.VISIBLE
                if (tab.frozen) {
                    tab.webView.onResume()
                    tab.frozen = false
                }
            } else {
                tab.webView.visibility = View.GONE
                if (isModuleInstalled("tab-freezer", BuildConfig.MODULE_TAB_FREEZER) && !tab.frozen) {
                    tab.webView.onPause()
                    tab.frozen = true
                }
            }
        }
        currentTab()?.let { updateAddressDisplay(it) }
        refreshTabUi()
    }

    private fun closeTab(index: Int) {
        if (index !in tabs.indices) return
        if (tabs[index].pinned) {
            Toast.makeText(this, "Unpin tab before closing", Toast.LENGTH_SHORT).show()
            return
        }
        val removed = tabs[index]
        if (removed.url != START_URL) {
            recentlyClosedTabs.addFirst(ClosedTabRecord(removed.title, removed.url, removed.islandId))
            while (recentlyClosedTabs.size > 15) recentlyClosedTabs.removeLast()
        }
        if (tabs.size == 1) {
            loadStartPage(tabs[0])
            return
        }
        tabs.removeAt(index)
        webContainer.removeView(removed.webView)
        removed.webView.destroy()
        val nextIdx = if (activeTabIndex >= tabs.size) tabs.size - 1 else activeTabIndex
        switchToTab(nextIdx)
    }

    private fun reopenLastClosedTab() {
        val last = recentlyClosedTabs.removeFirstOrNull()
        if (last == null) {
            Toast.makeText(this, "No recently closed tabs", Toast.LENGTH_SHORT).show()
            return
        }
        openNewTab(last.url)
        currentTab()?.islandId = last.islandId
        refreshTabUi()
    }

    private fun moveTab(fromIdx: Int, toIdx: Int) {
        if (fromIdx !in tabs.indices || toIdx !in tabs.indices || fromIdx == toIdx) return
        val activeTab = currentTab()
        val moved = tabs.removeAt(fromIdx)
        tabs.add(toIdx, moved)
        activeTabIndex = tabs.indexOfFirst { it.id == activeTab?.id }.coerceAtLeast(0)
        refreshTabUi()
    }

    private fun togglePinTab(index: Int) {
        val tab = tabs.getOrNull(index) ?: return
        tab.pinned = !tab.pinned
        refreshTabUi()
    }

    private fun createIslandForTab(index: Int) {
        val tab = tabs.getOrNull(index) ?: return
        if (tab.islandId != null) {
            tab.islandId = null
            refreshTabUi()
            return
        }
        val colorHex = islandColors[(nextIslandId - 1) % islandColors.size]
        val island = TabIsland(
            id = "isl-" + nextIslandId,
            name = "Island " + nextIslandId,
            colorHex = colorHex,
            collapsed = false
        )
        nextIslandId++
        islands.add(island)
        tab.islandId = island.id
        refreshTabUi()
    }

    private fun toggleIslandCollapse(islandId: String) {
        val isl = islands.find { it.id == islandId } ?: return
        isl.collapsed = !isl.collapsed
        refreshTabUi()
    }

    private fun currentTab(): BrowserTab? = tabs.getOrNull(activeTabIndex)

    private fun navigateCurrent(raw: String) {
        closeAllOverlays()
        val tab = currentTab() ?: return
        navigateTab(tab, raw)
    }

    private fun navigateTab(tab: BrowserTab, raw: String) {
        closeAllOverlays()
        val trimmed = raw.trim()
        if (trimmed.isEmpty() || trimmed == START_URL) {
            loadStartPage(tab)
            return
        }
        val rawTarget = when {
            trimmed.startsWith("https://") || trimmed.startsWith("http://") -> trimmed
            trimmed.contains(".") && !trimmed.contains(" ") -> "https://" + trimmed
            else -> searchMeta(activeSearchId).second + URLEncoder.encode(trimmed, "UTF-8")
        }
        val target = if (httpsUpgradeEnabled && rawTarget.startsWith("http://")) {
            "https://" + rawTarget.substring(7)
        } else {
            rawTarget
        }
        tab.url = target
        tab.blockedCount.set(0)
        recordHistory(tab.title, target)
        tab.webView.loadUrl(target)
        updateAddressDisplay(tab)
    }

    private fun updateAddressDisplay(tab: BrowserTab) {
        if (!urlInput.hasFocus()) {
            val shown = if (tab.url == START_URL) "" else tab.url.replace("https://", "").replace("http://", "")
            urlInput.setText(shown)
        }
        val blocked = tab.blockedCount.get()
        shieldText.text = if (blocked > 0) "SHIELD " + blocked else "SHIELD"
        backBtn.alpha = if (tab.webView.canGoBack() || tab.url != START_URL) 1f else 0.35f
        updateBookmarkIndicator(tab)
    }

    private fun refreshTabUi() {
        tabCountBtn?.text = tabs.size.toString()
        tabTrayHeader?.text = "Open Tabs (" + tabs.size + ") · Islands (" + islands.size + ")"

        tabStripContainer?.let { strip ->
            strip.removeAllViews()
            val renderedIslands = mutableSetOf<String>()
            tabs.forEachIndexed { idx, tab ->
                val islId = tab.islandId
                val island = if (islId != null) islands.find { it.id == islId } else null
                if (island != null && !renderedIslands.contains(island.id)) {
                    renderedIslands.add(island.id)
                    val islColor = try { Color.parseColor(island.colorHex) } catch (_: Exception) { accentColor }
                    val islCount = tabs.count { it.islandId == island.id }
                    val islPill = TextView(this).apply {
                        text = island.name + " (" + islCount + ")" + if (island.collapsed) " +" else ""
                        setTextColor(Color.WHITE)
                        setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
                        setTypeface(null, Typeface.BOLD)
                        background = roundedBox(islColor, islColor, 99f, 1f)
                        setPadding(dp(9f), dp(4f), dp(9f), dp(4f))
                        layoutParams = LinearLayout.LayoutParams(
                            ViewGroup.LayoutParams.WRAP_CONTENT,
                            ViewGroup.LayoutParams.WRAP_CONTENT
                        ).apply { marginEnd = dp(5f) }
                        setOnClickListener { toggleIslandCollapse(island.id) }
                    }
                    strip.addView(islPill)
                }
                if (island != null && island.collapsed && idx != activeTabIndex) {
                    return@forEachIndexed
                }
                val isCurrent = idx == activeTabIndex
                val islBorder = if (island != null) {
                    try { Color.parseColor(island.colorHex) } catch (_: Exception) { accentColor }
                } else {
                    if (isCurrent) (if (isAuroraUi) accentColor else inputBorderColor) else Color.TRANSPARENT
                }
                val chip = LinearLayout(this).apply {
                    orientation = LinearLayout.HORIZONTAL
                    gravity = Gravity.CENTER_VERTICAL
                    val chipRadius = if (isAuroraUi) 99f else 8f
                    background = roundedBox(
                        if (isCurrent) inputBgColor else Color.TRANSPARENT,
                        islBorder,
                        chipRadius,
                        if (island != null) 1.5f else 1f
                    )
                    setPadding(dp(if (isAuroraUi) 12f else 10f), dp(5f), dp(8f), dp(5f))
                    layoutParams = LinearLayout.LayoutParams(
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                        ViewGroup.LayoutParams.WRAP_CONTENT
                    ).apply { marginEnd = dp(6f) }
                }
                val titleView = TextView(this).apply {
                    text = (if (tab.pinned) "[PIN] " else "") + tab.title
                    setTextColor(if (isCurrent) chromeTextColor else chromeMutedColor)
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
                    if (isCurrent) setTypeface(null, Typeface.BOLD)
                    maxWidth = dp(125f)
                    setSingleLine(true)
                    ellipsize = TextUtils.TruncateAt.END
                    setOnClickListener { switchToTab(idx) }
                }
                chip.addView(titleView)
                if (!tab.pinned) {
                    val closeView = TextView(this).apply {
                        text = " x"
                        setTextColor(chromeMutedColor)
                        setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
                        typeface = Typeface.MONOSPACE
                        setPadding(dp(5f), 0, dp(2f), 0)
                        setOnClickListener { closeTab(idx) }
                    }
                    chip.addView(closeView)
                }
                strip.addView(chip)
            }
            val addBtn = makeIconBtn("+", chromeTextColor, 16f) { openNewTab(START_URL) }
            strip.addView(addBtn)
            if (recentlyClosedTabs.isNotEmpty()) {
                val reopenBtn = makeIconBtn("Undo", accentColor, 11f) { reopenLastClosedTab() }
                strip.addView(reopenBtn)
            }
        }

        if (tabTrayVisible) {
            refreshTabTrayList()
        }
    }

    private fun refreshTabTrayList() {
        val list = tabTrayList ?: return
        list.removeAllViews()
        if (recentlyClosedTabs.isNotEmpty()) {
            val undoBtn = makeSmallButton("Reopen Closed Tab (" + recentlyClosedTabs.size + ")", false) {
                reopenLastClosedTab()
            }
            undoBtn.layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                bottomMargin = dp(8f)
            }
            list.addView(undoBtn)
        }
        tabs.forEachIndexed { idx, tab ->
            val isCurrent = idx == activeTabIndex
            val island = islands.find { it.id == tab.islandId }
            val borderColor = if (island != null) {
                try { Color.parseColor(island.colorHex) } catch (_: Exception) { accentColor }
            } else if (isCurrent) accentColor else chromeBorderColor
            val card = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                background = roundedBox(
                    if (isCurrent) inputBgColor else Color.TRANSPARENT,
                    borderColor,
                    10f,
                    if (island != null) 1.5f else 1f
                )
                setPadding(dp(12f), dp(10f), dp(10f), dp(8f))
                layoutParams = LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT
                ).apply { bottomMargin = dp(8f) }
            }
            val topRow = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
            }
            val textCol = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                setOnClickListener {
                    switchToTab(idx)
                    toggleTabTray(forceClose = true)
                }
            }
            val prefix = (if (tab.pinned) "[PIN] " else "") + (if (island != null) "[" + island.name + "] " else "")
            textCol.addView(TextView(this).apply {
                text = prefix + tab.title
                setTextColor(chromeTextColor)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
                setTypeface(null, Typeface.BOLD)
                setSingleLine(true)
                ellipsize = TextUtils.TruncateAt.END
            })
            textCol.addView(TextView(this).apply {
                text = tab.url + if (tab.frozen) " - Frozen (RAM reclaimed)" else ""
                setTextColor(chromeMutedColor)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
                typeface = Typeface.MONOSPACE
                setSingleLine(true)
                ellipsize = TextUtils.TruncateAt.END
            })
            topRow.addView(textCol)
            if (!tab.pinned) {
                topRow.addView(makeIconBtn("Close", chromeMutedColor, 11f) { closeTab(idx) })
            }
            card.addView(topRow)

            val actionsRow = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                setPadding(0, dp(6f), 0, 0)
            }
            actionsRow.addView(makeSmallButton(if (tab.pinned) "Unpin" else "Pin", tab.pinned) {
                togglePinTab(idx)
            })
            actionsRow.addView(makeSmallButton(if (island != null) "Ungroup" else "+ Island", island != null) {
                createIslandForTab(idx)
            }.apply {
                layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                    marginStart = dp(6f)
                }
            })
            if (idx > 0) {
                actionsRow.addView(makeSmallButton("< Move", false) { moveTab(idx, idx - 1) }.apply {
                    layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                        marginStart = dp(6f)
                    }
                })
            }
            if (idx < tabs.size - 1) {
                actionsRow.addView(makeSmallButton("Move >", false) { moveTab(idx, idx + 1) }.apply {
                    layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                        marginStart = dp(6f)
                    }
                })
            }
            card.addView(actionsRow)
            list.addView(card)
        }
    }

    private fun refreshDownloadsUi() {
        downloadsToggleLabel?.text = "DL (" + downloads.size + ")"
        val list = downloadsList ?: return
        list.removeAllViews()
        if (downloads.isEmpty()) {
            list.addView(TextView(this).apply {
                text = "No downloads yet. Tap any downloadable file on the web to save it here."
                setTextColor(chromeMutedColor)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
                setPadding(0, dp(6f), 0, dp(6f))
            })
        } else {
            downloads.take(8).forEach { dl ->
                val item = TextView(this).apply {
                    text = "[Saved] " + dl.filename
                    setTextColor(chromeTextColor)
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
                    typeface = Typeface.MONOSPACE
                    setPadding(0, dp(4f), 0, dp(4f))
                }
                list.addView(item)
            }
        }
    }

    private fun toggleReaderMode() {
        readerModeActive = !readerModeActive
        readerBtn?.background = roundedBox(
            if (readerModeActive) accentColor else Color.TRANSPARENT,
            Color.TRANSPARENT,
            8f
        )
        readerBtn?.setTextColor(if (readerModeActive) Color.WHITE else chromeTextColor)
        val tab = currentTab() ?: return
        if (tab.url == START_URL) return
        if (readerModeActive) {
            applyReaderJs(tab.webView)
        } else {
            tab.webView.reload()
        }
    }

    private fun applyReaderJs(view: WebView?) {
        val bg = if (isDarkTheme) "#0B1120" else "#FFFFFF"
        val fg = if (isDarkTheme) "#E2E8F0" else "#0F172A"
        view?.evaluateJavascript(
            "(function(){var a=document.querySelector('article,main')||document.body;var d=document.createElement('div');d.style.cssText='max-width:660px;margin:0 auto;padding:24px 18px;font:17px/1.75 Georgia,serif;background:" + bg + ";color:" + fg + "';d.innerHTML=a.innerHTML;document.body.innerHTML='';document.body.appendChild(d);document.body.style.background='" + bg + "';})();",
            null
        )
    }

    private fun toggleFindBar(forceClose: Boolean = false) {
        findBarVisible = if (forceClose) false else !findBarVisible
        findBarView?.visibility = if (findBarVisible) View.VISIBLE else View.GONE
        findBtn?.background = roundedBox(
            if (findBarVisible) accentColor else Color.TRANSPARENT,
            Color.TRANSPARENT,
            8f
        )
        findBtn?.setTextColor(if (findBarVisible) Color.WHITE else chromeTextColor)
        if (!findBarVisible) {
            findInput?.setText("")
            currentTab()?.webView?.clearMatches()
            hideKeyboard()
        } else {
            findInput?.requestFocus()
        }
    }

    private fun toggleTabTray(forceClose: Boolean = false) {
        tabTrayVisible = if (forceClose) false else !tabTrayVisible
        tabTrayOverlay?.visibility = if (tabTrayVisible) View.VISIBLE else View.GONE
        if (tabTrayVisible) refreshTabTrayList()
    }

    private fun toggleDownloadsDrawer(forceClose: Boolean = false) {
        downloadsVisible = if (forceClose) false else !downloadsVisible
        downloadsOverlay?.visibility = if (downloadsVisible) View.VISIBLE else View.GONE
        if (downloadsVisible) refreshDownloadsUi()
    }

    private fun buildSettingsOverlay(): LinearLayout {
        val overlay = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(chromeBgColor)
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
            isClickable = true
        }

        val header = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(16f), dp(12f), dp(12f), dp(10f))
        }
        val logoView = ImageView(this).apply {
            setImageResource(R.drawable.ic_launcher_artwork)
            layoutParams = LinearLayout.LayoutParams(dp(26f), dp(26f)).apply { marginEnd = dp(10f) }
            scaleType = ImageView.ScaleType.CENTER_CROP
        }
        header.addView(logoView)
        val headerTitle = TextView(this).apply {
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
            text = BuildConfig.APP_DISPLAY_NAME + " Settings"
            setTextColor(chromeTextColor)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
            setTypeface(null, Typeface.BOLD)
        }
        header.addView(headerTitle)
        header.addView(makeIconBtn("Close", chromeMutedColor, 12f) { toggleSettings(forceClose = true) })
        overlay.addView(header)

        val tabsScroll = HorizontalScrollView(this).apply {
            isHorizontalScrollBarEnabled = false
            setPadding(dp(12f), dp(2f), dp(12f), dp(8f))
        }
        val tabsBar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
        }
        settingsTabsBar = tabsBar
        tabsScroll.addView(tabsBar)
        overlay.addView(tabsScroll)
        overlay.addView(hairline())

        val scroll = ScrollView(this).apply {
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f)
        }
        val content = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(16f), dp(14f), dp(16f), dp(28f))
        }
        settingsContent = content
        scroll.addView(content)
        overlay.addView(scroll)
        return overlay
    }

    private fun toggleSettings(forceClose: Boolean = false, forceOpen: Boolean = false) {
        settingsVisible = when {
            forceClose -> false
            forceOpen -> true
            else -> !settingsVisible
        }
        settingsOverlay?.visibility = if (settingsVisible) View.VISIBLE else View.GONE
        settingsBtn?.background = roundedBox(
            if (settingsVisible) accentColor else Color.TRANSPARENT,
            Color.TRANSPARENT,
            if (isAuroraUi) 12f else 8f
        )
        settingsBtn?.setTextColor(if (settingsVisible) Color.WHITE else chromeTextColor)
        if (settingsVisible) {
            if (activeSettingsTab == "modules" || activeSettingsTab == "store" || activeSettingsTab == "updates") {
                fetchOnlineCatalog()
            }
            renderSettingsUi()
        } else {
            hideKeyboard()
        }
    }

    private fun makeSmallButton(label: String, filled: Boolean, color: Int = accentColor, onClick: () -> Unit): TextView {
        return TextView(this).apply {
            text = label
            setTextColor(if (filled) Color.WHITE else chromeTextColor)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            setTypeface(null, Typeface.BOLD)
            gravity = Gravity.CENTER
            background = roundedBox(
                if (filled) color else inputBgColor,
                if (filled) color else inputBorderColor,
                if (isAuroraUi) 12f else 8f,
                1f
            )
            setPadding(dp(12f), dp(7f), dp(12f), dp(7f))
            setOnClickListener { onClick() }
        }
    }

    private fun addSectionHeading(parent: LinearLayout, title: String) {
        parent.addView(TextView(this).apply {
            text = title
            setTextColor(chromeMutedColor)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            setTypeface(null, Typeface.BOLD)
            setPadding(0, dp(10f), 0, dp(6f))
        })
    }

    private fun addStorageBanner(parent: LinearLayout) {
        val usedKb = installedStorageKb()
        val savedKb = savedOnlineStorageKb()
        val banner = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = roundedBox(inputBgColor, if (isAuroraUi) accentColor else inputBorderColor, if (isAuroraUi) 14f else 10f, 1f)
            setPadding(dp(12f), dp(10f), dp(12f), dp(10f))
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                bottomMargin = dp(10f)
            }
        }
        banner.addView(TextView(this).apply {
            text = "On-Device Storage: " + usedKb + " KB  ·  Saved Online: " + savedKb + " KB"
            setTextColor(chromeTextColor)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            setTypeface(null, Typeface.BOLD)
        })
        banner.addView(TextView(this).apply {
            text = "Only installed packages stay on your phone. Uninstalling frees space immediately and re-fetches from online when needed."
            setTextColor(chromeMutedColor)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
            setPadding(0, dp(2f), 0, 0)
        })
        parent.addView(banner)
    }

    private fun addToggleRow(parent: LinearLayout, title: String, subtitle: String, checked: Boolean, onToggle: (Boolean) -> Unit) {
        val row = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            background = roundedBox(inputBgColor, inputBorderColor, if (isAuroraUi) 14f else 10f, 1f)
            setPadding(dp(12f), dp(10f), dp(10f), dp(10f))
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                bottomMargin = dp(8f)
            }
        }
        val col = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        }
        col.addView(TextView(this).apply {
            text = title
            setTextColor(chromeTextColor)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
            setTypeface(null, Typeface.BOLD)
        })
        col.addView(TextView(this).apply {
            text = subtitle
            setTextColor(chromeMutedColor)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
        })
        row.addView(col)
        val toggleBtn = makeSmallButton(if (checked) "ON" else "OFF", checked) {
            onToggle(!checked)
        }
        row.addView(toggleBtn)
        parent.addView(row)
    }

    private fun renderSettingsUi() {
        val tabsBar = settingsTabsBar ?: return
        val content = settingsContent ?: return
        tabsBar.removeAllViews()
        content.removeAllViews()

        val hasBrowserUpdate = !isAuroraUi && availableBrowserRelease != null
        val tabSpecs = listOf(
            Pair("general", "General"),
            Pair("modules", "Modules (" + countInstalledModules() + "/60)"),
            Pair("store", "Ext Store (" + loadExtensions().length() + ")"),
            Pair("bookmarks", "Bookmarks"),
            Pair("history", "History"),
            Pair("updates", if (hasBrowserUpdate) "Updates (1)" else "Updates")
        )
        tabSpecs.forEach { (id, label) ->
            val selected = activeSettingsTab == id
            val chip = TextView(this).apply {
                text = label
                setTextColor(if (selected) Color.WHITE else chromeMutedColor)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
                setTypeface(null, Typeface.BOLD)
                background = roundedBox(
                    if (selected) accentColor else Color.TRANSPARENT,
                    if (selected) accentColor else chromeBorderColor,
                    if (isAuroraUi) 99f else 8f,
                    1f
                )
                setPadding(dp(11f), dp(6f), dp(11f), dp(6f))
                layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                    marginEnd = dp(6f)
                }
                setOnClickListener {
                    activeSettingsTab = id
                    if (id == "modules" || id == "store" || id == "updates") {
                        fetchOnlineCatalog()
                    }
                    renderSettingsUi()
                }
            }
            tabsBar.addView(chip)
        }

        when (activeSettingsTab) {
            "general" -> renderGeneralSettings(content)
            "modules" -> renderModulesSettings(content)
            "store" -> renderExtensionsSettings(content)
            "bookmarks" -> renderBookmarksSettings(content)
            "history" -> renderHistorySettings(content)
            else -> renderUpdatesSettings(content)
        }
    }

    private fun renderHistorySettings(content: LinearLayout) {
        val hist = loadHistory()
        addSectionHeading(content, "Browsing History (" + hist.length() + ")")
        if (hist.length() > 0) {
            val clearBtn = makeSmallButton("Clear Browsing History", false) {
                clearHistory()
                Toast.makeText(this, "History cleared", Toast.LENGTH_SHORT).show()
                renderSettingsUi()
            }
            clearBtn.layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                bottomMargin = dp(10f)
            }
            content.addView(clearBtn)
        }
        if (hist.length() == 0) {
            content.addView(TextView(this).apply {
                text = "No browsing history yet. Sites you visit will appear here."
                setTextColor(chromeMutedColor)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            })
            return
        }
        for (i in 0 until hist.length()) {
            val item = hist.optJSONObject(i) ?: continue
            val url = item.optString("url")
            val title = item.optString("title", url)
            val card = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                background = roundedBox(inputBgColor, inputBorderColor, 10f, 1f)
                setPadding(dp(12f), dp(10f), dp(12f), dp(10f))
                layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                    bottomMargin = dp(6f)
                }
                setOnClickListener {
                    closeAllOverlays()
                    navigateCurrent(url)
                }
            }
            card.addView(TextView(this).apply {
                text = title
                setTextColor(chromeTextColor)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
                setTypeface(null, Typeface.BOLD)
                setSingleLine(true)
                ellipsize = TextUtils.TruncateAt.END
            })
            card.addView(TextView(this).apply {
                text = url
                setTextColor(chromeMutedColor)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
                typeface = Typeface.MONOSPACE
                setSingleLine(true)
                ellipsize = TextUtils.TruncateAt.END
            })
            content.addView(card)
        }
    }

    private fun renderGeneralSettings(content: LinearLayout) {
        addSectionHeading(content, "Theme Mode (5 Palettes)")
        val themeRow1 = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                bottomMargin = dp(6f)
            }
        }
        listOf(Pair("light", "Light"), Pair("sepia", "Warm Paper"), Pair("graphite", "Graphite")).forEach { (id, label) ->
            val btn = makeSmallButton(label, effectiveTheme == id) {
                prefs.edit().putString("theme_mode", id).putString("reopen_settings_tab", "general").commit()
                recreate()
            }
            btn.layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { marginEnd = dp(6f) }
            themeRow1.addView(btn)
        }
        content.addView(themeRow1)

        val themeRow2 = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                bottomMargin = dp(8f)
            }
        }
        listOf(Pair("midnight", "Midnight Navy"), Pair("amoled", "AMOLED Black")).forEach { (id, label) ->
            val btn = makeSmallButton(label, effectiveTheme == id) {
                prefs.edit().putString("theme_mode", id).putString("reopen_settings_tab", "general").commit()
                recreate()
            }
            btn.layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { marginEnd = dp(6f) }
            themeRow2.addView(btn)
        }
        content.addView(themeRow2)

        addSectionHeading(content, "Address Bar Position")
        val barRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                bottomMargin = dp(8f)
            }
        }
        val bottomBtn = makeSmallButton("Bottom Bar", useBottomOmnibox) {
            setModuleInstalled("bottom-omnibox", true)
            prefs.edit().putString("reopen_settings_tab", "general").commit()
            recreate()
        }
        bottomBtn.layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { marginEnd = dp(6f) }
        val topBtn = makeSmallButton("Top Bar", !useBottomOmnibox) {
            setModuleInstalled("bottom-omnibox", false)
            prefs.edit().putString("reopen_settings_tab", "general").commit()
            recreate()
        }
        topBtn.layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        barRow.addView(bottomBtn)
        barRow.addView(topBtn)
        content.addView(barRow)

        addSectionHeading(content, "Default Search Engine")
        val searchRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                bottomMargin = dp(8f)
            }
        }
        listOf(Pair("duckduckgo", "DDG"), Pair("google", "Google"), Pair("brave", "Brave"), Pair("startpage", "Start"), Pair("kagi", "Kagi")).forEach { (id, label) ->
            val btn = makeSmallButton(label, activeSearchId == id) {
                prefs.edit().putString("search_engine", id).commit()
                urlInput.hint = "Search " + searchMeta(id).first + " or URL"
                currentTab()?.let { if (it.url == START_URL) loadStartPage(it) }
                renderSettingsUi()
            }
            btn.layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { marginEnd = dp(4f) }
            searchRow.addView(btn)
        }
        content.addView(searchRow)

        addSectionHeading(content, "Page Text Zoom (" + activeFontScale + "%)")
        val zoomRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                bottomMargin = dp(8f)
            }
        }
        listOf(85, 100, 115, 125).forEach { pct ->
            val btn = makeSmallButton(pct.toString() + "%", activeFontScale == pct) {
                prefs.edit().putInt("font_scale", pct).commit()
                tabs.forEach { it.webView.settings.textZoom = pct }
                renderSettingsUi()
            }
            btn.layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { marginEnd = dp(6f) }
            zoomRow.addView(btn)
        }
        content.addView(zoomRow)

        addSectionHeading(content, "Quick Privacy & Protection")
        addToggleRow(content, "Ad & Tracker Shield", "Block 120+ ad networks & collapse ad banners", adShieldEnabled) { next ->
            setModuleInstalled("ad-tracker-shield", next)
            shieldText.visibility = if (next) View.VISIBLE else View.GONE
            currentTab()?.let { tab ->
                if (tab.url != START_URL) {
                    if (next) injectAllRuntimeHooks(tab.webView, tab) else tab.webView.reload()
                }
            }
            renderSettingsUi()
        }
        addToggleRow(content, "HTTPS-Only Guard", "Automatically upgrade http:// to https://", httpsUpgradeEnabled) { next ->
            setModuleInstalled("https-upgrade", next)
            renderSettingsUi()
        }
        addToggleRow(content, "Cookie Banner Zapper", "Block CMP scripts, decline cookies & unlock scroll", cookieZapEnabled) { next ->
            setModuleInstalled("cookie-banner-zap", next)
            currentTab()?.let { tab ->
                if (tab.url != START_URL) {
                    if (next) injectAllRuntimeHooks(tab.webView, tab) else tab.webView.reload()
                }
            }
            renderSettingsUi()
        }
        addToggleRow(content, "Force Dark Web Pages", "Darken bright websites automatically", forceDarkEnabled) { next ->
            setModuleInstalled("force-dark-web", next)
            tabs.forEach { tab ->
                if (WebViewFeature.isFeatureSupported(WebViewFeature.ALGORITHMIC_DARKENING)) {
                    WebSettingsCompat.setAlgorithmicDarkeningAllowed(tab.webView.settings, next)
                }
            }
            currentTab()?.let { if (it.url == START_URL) loadStartPage(it) else it.webView.reload() }
            renderSettingsUi()
        }
        addToggleRow(content, "JavaScript Diet Mode", "Block heavy third-party chat & widget scripts", scriptLiteEnabled) { next ->
            setModuleInstalled("script-lite", next)
            renderSettingsUi()
        }
    }

    private fun renderModulesSettings(content: LinearLayout) {
        val structuralModules = setOf(
            "bottom-omnibox", "multi-tab-strip", "gesture-bar", "floating-fab",
            "qr-share", "reader-mode", "quick-find", "privacy-vault",
            "desktop-ua", "download-shelf", "page-translator", "print-pdf-export",
            "quick-home-pill", "theme-engine"
        )

        addStorageBanner(content)

        val searchRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                bottomMargin = dp(8f)
            }
        }
        val searchBox = EditText(this).apply {
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { marginEnd = dp(6f) }
            hint = "Search 60 modules (online catalog)..."
            setText(moduleSearchQuery)
            background = roundedBox(inputBgColor, inputBorderColor, if (isAuroraUi) 12f else 8f, 1f)
            setTextColor(chromeTextColor)
            setHintTextColor(chromeMutedColor)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
            setPadding(dp(10f), dp(8f), dp(10f), dp(8f))
            setSingleLine(true)
            imeOptions = EditorInfo.IME_ACTION_SEARCH
            setOnEditorActionListener { _, _, _ ->
                moduleSearchQuery = text.toString().trim()
                hideKeyboard()
                renderSettingsUi()
                true
            }
        }
        searchRow.addView(searchBox)
        searchRow.addView(makeSmallButton("Find", true) {
            moduleSearchQuery = searchBox.text.toString().trim()
            hideKeyboard()
            renderSettingsUi()
        })
        content.addView(searchRow)

        val filterScroll = HorizontalScrollView(this).apply {
            isHorizontalScrollBarEnabled = false
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                bottomMargin = dp(10f)
            }
        }
        val filterRow = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        listOf(
            Pair("all", "All (60)"),
            Pair("installed", "On Device (" + countInstalledModules() + ")"),
            Pair("available", "Online Catalog"),
            Pair("performance", "Perf"),
            Pair("interface", "UI"),
            Pair("customization", "Visual"),
            Pair("tools", "Tools")
        ).forEach { (fid, label) ->
            val sel = moduleFilter == fid
            val chip = makeSmallButton(label, sel) {
                moduleFilter = fid
                renderSettingsUi()
            }
            chip.layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                marginEnd = dp(6f)
            }
            filterRow.addView(chip)
        }
        filterScroll.addView(filterRow)
        content.addView(filterScroll)

        if (catalogLoading && onlineCatalogModules == null) {
            content.addView(TextView(this).apply {
                text = "Fetching online module catalog..."
                setTextColor(chromeMutedColor)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
                setPadding(0, dp(4f), 0, dp(8f))
            })
        } else if (catalogError != null && onlineCatalogModules == null) {
            content.addView(TextView(this).apply {
                text = catalogError
                setTextColor(Color.parseColor("#DC2626"))
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
                setPadding(0, dp(4f), 0, dp(6f))
            })
            val retryBtn = makeSmallButton("Retry Online Catalog", false) { fetchOnlineCatalog(force = true) }
            retryBtn.layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                bottomMargin = dp(10f)
            }
            content.addView(retryBtn)
        }

        // Merge installed on-device modules with online catalog metadata
        val merged = mutableListOf<JSONObject>()
        val installedList = loadModules()
        val seenIds = mutableSetOf<String>()
        val onlineList = onlineCatalogModules

        if (onlineList != null) {
            for (i in 0 until onlineList.length()) {
                val meta = onlineList.optJSONObject(i) ?: continue
                val id = meta.optString("id", "")
                if (id.isBlank()) continue
                seenIds.add(id)
                val localObj = findInstalledModule(id)
                val row = JSONObject()
                row.put("id", id)
                row.put("name", meta.optString("name", localObj?.optString("name") ?: "Module"))
                row.put("desc", meta.optString("desc", localObj?.optString("desc") ?: ""))
                row.put("category", meta.optString("category", localObj?.optString("category") ?: "tools"))
                row.put("version", localObj?.optString("version") ?: meta.optString("version", "1.0.0"))
                row.put("latestVersion", meta.optString("latestVersion", "1.0.0"))
                row.put("sizeKb", meta.optDouble("sizeKb", localObj?.optDouble("sizeKb", 2.4) ?: 2.4))
                row.put("installed", localObj != null)
                merged.add(row)
            }
        }
        for (i in 0 until installedList.length()) {
            val localObj = installedList.optJSONObject(i) ?: continue
            val id = localObj.optString("id", "")
            if (id.isBlank() || seenIds.contains(id)) continue
            val row = JSONObject(localObj.toString())
            row.put("installed", true)
            merged.add(row)
        }

        var shown = 0
        val q = moduleSearchQuery.lowercase()
        for (obj in merged) {
            val id = obj.optString("id", "")
            val name = obj.optString("name", "Module")
            val desc = obj.optString("desc", "")
            val cat = obj.optString("category", "tools")
            val ver = obj.optString("version", "1.0.0")
            val latest = obj.optString("latestVersion", ver)
            val sizeKb = obj.optDouble("sizeKb", 2.4)
            val installed = obj.optBoolean("installed", false)
            val hasUpdate = installed && ver != latest
            val isBusy = busyPackageId == ("mod:" + id)

            if (moduleFilter == "installed" && !installed) continue
            if (moduleFilter == "available" && installed) continue
            if (moduleFilter != "all" && moduleFilter != "installed" && moduleFilter != "available" && cat != moduleFilter) continue
            if (q.isNotEmpty() && !name.lowercase().contains(q) && !desc.lowercase().contains(q)) continue

            shown += 1
            val card = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                background = roundedBox(inputBgColor, inputBorderColor, if (isAuroraUi) 14f else 10f, 1f)
                setPadding(dp(12f), dp(10f), dp(10f), dp(10f))
                layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                    bottomMargin = dp(8f)
                }
            }
            val topRow = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
            }
            val infoCol = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { marginEnd = dp(8f) }
            }
            infoCol.addView(TextView(this).apply {
                text = name
                setTextColor(chromeTextColor)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
                setTypeface(null, Typeface.BOLD)
            })
            infoCol.addView(TextView(this).apply {
                text = desc
                setTextColor(chromeMutedColor)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
            })
            val statusMeta = if (installed) {
                cat + " · v" + ver + " · " + sizeKb + " KB on device" + (if (hasUpdate) " → v" + latest else "")
            } else {
                cat + " · " + sizeKb + " KB online download"
            }
            infoCol.addView(TextView(this).apply {
                text = statusMeta
                setTextColor(chromeMutedColor)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 10f)
                typeface = Typeface.MONOSPACE
                setPadding(0, dp(2f), 0, 0)
            })
            topRow.addView(infoCol)

            val btnLabel = when {
                isBusy -> "Fetching..."
                installed -> "Uninstall"
                else -> "Fetch & Install"
            }
            val actionBtn = makeSmallButton(
                btnLabel,
                !installed && !isBusy,
                if (installed) Color.parseColor("#DC2626") else accentColor
            ) {
                if (isBusy) return@makeSmallButton
                if (installed) {
                    uninstallModuleLocal(id)
                    Toast.makeText(this, "Uninstalled " + name + " (freed " + sizeKb + " KB)", Toast.LENGTH_SHORT).show()
                    if (id == "hide-web-images") {
                        tabs.forEach { it.webView.settings.loadsImagesAutomatically = true }
                    }
                    if (id == "popup-blocker") {
                        tabs.forEach { it.webView.settings.javaScriptCanOpenWindowsAutomatically = true }
                    }
                    if (id == "speed-dial") {
                        currentTab()?.let { if (it.url == START_URL) loadStartPage(it) }
                    }
                    if (structuralModules.contains(id)) {
                        prefs.edit().putString("reopen_settings_tab", "modules").commit()
                        recreate()
                    } else {
                        currentTab()?.let { if (it.url != START_URL) it.webView.reload() }
                        renderSettingsUi()
                    }
                } else {
                    fetchAndInstallModule(id, name, isUpdate = false, silent = false, reopenTab = "modules")
                }
            }
            if (installed) {
                actionBtn.setTextColor(Color.parseColor("#DC2626"))
            }
            topRow.addView(actionBtn)
            card.addView(topRow)

            if (hasUpdate) {
                val updBtn = makeSmallButton("Download Update v" + latest, true) {
                    fetchAndInstallModule(id, name, isUpdate = true, silent = false, reopenTab = null)
                }
                updBtn.layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                    topMargin = dp(8f)
                }
                card.addView(updBtn)
            }
            content.addView(card)
        }

        if (shown == 0) {
            content.addView(TextView(this).apply {
                text = "No modules match your search filter."
                setTextColor(chromeMutedColor)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            })
        }
    }

    private fun renderBookmarksSettings(content: LinearLayout) {
        val current = currentTab()
        if (current != null && current.url != START_URL) {
            val alreadySaved = isUrlBookmarked(current.url)
            val addCurrentBtn = makeSmallButton(
                if (alreadySaved) "Remove Current Page from Bookmarks" else "+ Bookmark Current Page",
                !alreadySaved
            ) {
                toggleBookmarkCurrentPage()
                renderSettingsUi()
            }
            addCurrentBtn.layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                bottomMargin = dp(10f)
            }
            content.addView(addCurrentBtn)
        }

        addSectionHeading(content, "Add New Bookmark")
        val titleInput = EditText(this).apply {
            hint = "Bookmark title (optional)"
            background = roundedBox(inputBgColor, inputBorderColor, 8f, 1f)
            setTextColor(chromeTextColor)
            setHintTextColor(chromeMutedColor)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
            setPadding(dp(10f), dp(8f), dp(10f), dp(8f))
            setSingleLine(true)
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                bottomMargin = dp(6f)
            }
        }
        val linkInput = EditText(this).apply {
            hint = "example.com or https://example.com"
            background = roundedBox(inputBgColor, inputBorderColor, 8f, 1f)
            setTextColor(chromeTextColor)
            setHintTextColor(chromeMutedColor)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
            setPadding(dp(10f), dp(8f), dp(10f), dp(8f))
            setSingleLine(true)
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                bottomMargin = dp(8f)
            }
        }
        content.addView(titleInput)
        content.addView(linkInput)
        val saveBmBtn = makeSmallButton("+ Save Bookmark", true) {
            val rawU = linkInput.text.toString().trim()
            if (rawU.isEmpty()) {
                Toast.makeText(this, "Enter a website URL or domain", Toast.LENGTH_SHORT).show()
                return@makeSmallButton
            }
            val normalized = if (rawU.startsWith("http://") || rawU.startsWith("https://")) rawU else "https://" + rawU
            val derivedHost = (Uri.parse(normalized).host ?: rawU).removePrefix("www.")
            val t = titleInput.text.toString().trim().ifEmpty { derivedHost }
            val arr = loadSavedBookmarks()
            val next = JSONArray()
            for (i in 0 until arr.length()) {
                val existing = arr.optJSONObject(i) ?: continue
                if (existing.optString("url") != normalized) next.put(existing)
            }
            val obj = JSONObject()
            obj.put("title", t.take(32))
            obj.put("url", normalized)
            obj.put("accent", BuildConfig.ACCENT_HEX)
            obj.put("letter", t.take(1).uppercase())
            next.put(obj)
            saveBookmarks(next)
            hideKeyboard()
            Toast.makeText(this, "Saved bookmark: " + t.take(32), Toast.LENGTH_SHORT).show()
            renderSettingsUi()
        }
        saveBmBtn.layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
            bottomMargin = dp(12f)
        }
        content.addView(saveBmBtn)

        val arr = loadSavedBookmarks()
        addSectionHeading(content, "Saved Bookmarks (" + arr.length() + ") - Tap to Open")
        if (arr.length() == 0) {
            content.addView(TextView(this).apply {
                text = "No bookmarks saved yet."
                setTextColor(chromeMutedColor)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            })
        } else {
            for (i in 0 until arr.length()) {
                val obj = arr.optJSONObject(i) ?: continue
                val bmUrl = obj.optString("url", "")
                val row = LinearLayout(this).apply {
                    orientation = LinearLayout.HORIZONTAL
                    gravity = Gravity.CENTER_VERTICAL
                    background = roundedBox(inputBgColor, inputBorderColor, 10f, 1f)
                    setPadding(dp(12f), dp(8f), dp(6f), dp(8f))
                    layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                        bottomMargin = dp(6f)
                    }
                }
                val col = LinearLayout(this).apply {
                    orientation = LinearLayout.VERTICAL
                    layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                    setOnClickListener {
                        if (bmUrl.isNotBlank()) {
                            navigateCurrent(bmUrl)
                        }
                    }
                }
                col.addView(TextView(this).apply {
                    text = obj.optString("title", "Site")
                    setTextColor(chromeTextColor)
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
                    setTypeface(null, Typeface.BOLD)
                })
                col.addView(TextView(this).apply {
                    text = bmUrl
                    setTextColor(chromeMutedColor)
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
                    typeface = Typeface.MONOSPACE
                    setSingleLine(true)
                    ellipsize = TextUtils.TruncateAt.END
                })
                row.addView(col)
                row.addView(makeIconBtn("Remove", Color.parseColor("#DC2626"), 11f) {
                    val next = JSONArray()
                    for (j in 0 until arr.length()) {
                        if (j != i) next.put(arr.get(j))
                    }
                    saveBookmarks(next)
                    renderSettingsUi()
                })
                content.addView(row)
            }
        }
    }

    private fun renderExtensionsSettings(content: LinearLayout) {
        if (!isModuleInstalled("extension-engine", BuildConfig.MODULE_EXTENSIONS)) {
            content.addView(TextView(this).apply {
                text = "Extension Store & Runtime module is not installed on this device yet."
                setTextColor(chromeMutedColor)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
                setPadding(0, 0, 0, dp(10f))
            })
            val enableBtn = makeSmallButton("Fetch & Install Extension Store Module", true) {
                fetchAndInstallModule("extension-engine", "Extension Store & Runtime", isUpdate = false, silent = false, reopenTab = "store")
            }
            enableBtn.layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
            content.addView(enableBtn)
            return
        }

        addStorageBanner(content)

        val searchRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                bottomMargin = dp(8f)
            }
        }
        val searchBox = EditText(this).apply {
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { marginEnd = dp(6f) }
            hint = "Search Online Extension Store..."
            setText(storeSearchQuery)
            background = roundedBox(inputBgColor, inputBorderColor, if (isAuroraUi) 12f else 8f, 1f)
            setTextColor(chromeTextColor)
            setHintTextColor(chromeMutedColor)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
            setPadding(dp(10f), dp(8f), dp(10f), dp(8f))
            setSingleLine(true)
            imeOptions = EditorInfo.IME_ACTION_SEARCH
            setOnEditorActionListener { _, _, _ ->
                storeSearchQuery = text.toString().trim()
                hideKeyboard()
                renderSettingsUi()
                true
            }
        }
        searchRow.addView(searchBox)
        searchRow.addView(makeSmallButton("Find", true) {
            storeSearchQuery = searchBox.text.toString().trim()
            hideKeyboard()
            renderSettingsUi()
        })
        content.addView(searchRow)

        val chromeRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                bottomMargin = dp(8f)
            }
        }
        val chromeBox = EditText(this).apply {
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { marginEnd = dp(6f) }
            hint = "Chrome Web Store URL or 32-char ID..."
            background = roundedBox(inputBgColor, inputBorderColor, if (isAuroraUi) 12f else 8f, 1f)
            setTextColor(chromeTextColor)
            setHintTextColor(chromeMutedColor)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            setPadding(dp(10f), dp(8f), dp(10f), dp(8f))
            setSingleLine(true)
        }
        chromeRow.addView(chromeBox)
        chromeRow.addView(makeSmallButton("Get Chrome", true) {
            val raw = chromeBox.text.toString().trim()
            hideKeyboard()
            fetchAndInstallChromeExtension(raw)
        })
        content.addView(chromeRow)

        val srcScroll = HorizontalScrollView(this).apply {
            isHorizontalScrollBarEnabled = false
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                bottomMargin = dp(6f)
            }
        }
        val srcRow = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        listOf(
            Pair("all", "All Sources"),
            Pair("chrome-web-store", "Chrome Web Store"),
            Pair("modula", "Modula Native")
        ).forEach { (sid, label) ->
            val sel = storeSourceFilter == sid
            val chip = makeSmallButton(label, sel) {
                storeSourceFilter = sid
                renderSettingsUi()
            }
            chip.layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                marginEnd = dp(6f)
            }
            srcRow.addView(chip)
        }
        srcScroll.addView(srcRow)
        content.addView(srcScroll)

        val catScroll = HorizontalScrollView(this).apply {
            isHorizontalScrollBarEnabled = false
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                bottomMargin = dp(8f)
            }
        }
        val catRow = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        listOf(
            Pair("all", "All"),
            Pair("privacy", "Privacy"),
            Pair("reading", "Reading"),
            Pair("media", "Media"),
            Pair("utility", "Utility"),
            Pair("developer", "Dev")
        ).forEach { (cid, label) ->
            val sel = storeCategoryFilter == cid
            val chip = makeSmallButton(label, sel) {
                storeCategoryFilter = cid
                renderSettingsUi()
            }
            chip.layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                marginEnd = dp(6f)
            }
            catRow.addView(chip)
        }
        catScroll.addView(catRow)
        content.addView(catScroll)

        val installedList = loadExtensions()
        val installedIds = mutableSetOf<String>()
        for (i in 0 until installedList.length()) {
            installedList.optJSONObject(i)?.optString("id")?.let { if (it.isNotBlank()) installedIds.add(it) }
        }
        val sq = storeSearchQuery.lowercase()

        addSectionHeading(content, "Installed on Device (" + installedList.length() + ")")
        var installedShown = 0
        for (i in 0 until installedList.length()) {
            val obj = installedList.optJSONObject(i) ?: continue
            val id = obj.optString("id", "")
            val name = obj.optString("name", "Extension")
            val desc = obj.optString("description", "")
            val cat = obj.optString("category", "utility")
            val author = obj.optString("author", "Modula")
            val sizeKb = obj.optDouble("sizeKb", 2.2)
            val src = obj.optString("source", if (id.startsWith("cws-")) "chrome-web-store" else "modula")
            if (storeSourceFilter != "all" && src != storeSourceFilter) continue
            if (storeCategoryFilter != "all" && cat != storeCategoryFilter) continue
            if (sq.isNotEmpty() && !name.lowercase().contains(sq) && !desc.lowercase().contains(sq)) continue
            installedShown += 1
            val ver = obj.optString("version", "1.0.0")
            val latest = obj.optString("latestVersion", ver)
            val enabled = obj.optBoolean("enabled", true)
            val hasUpdate = ver != latest
            val srcTag = if (src == "chrome-web-store") "[Chrome Store] " else ""

            val card = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                background = roundedBox(inputBgColor, inputBorderColor, if (isAuroraUi) 14f else 10f, 1f)
                setPadding(dp(12f), dp(10f), dp(10f), dp(10f))
                layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                    bottomMargin = dp(8f)
                }
            }
            val topRow = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
            }
            val infoCol = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
            }
            infoCol.addView(TextView(this).apply {
                text = name
                setTextColor(chromeTextColor)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
                setTypeface(null, Typeface.BOLD)
            })
            infoCol.addView(TextView(this).apply {
                text = srcTag + "v" + ver + " - " + sizeKb + " KB - " + author + (if (hasUpdate) " -> v" + latest else "")
                setTextColor(chromeMutedColor)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
                typeface = Typeface.MONOSPACE
            })
            topRow.addView(infoCol)

            val toggleBtn = makeSmallButton(if (enabled) "ON" else "OFF", enabled) {
                val nextEnabled = !enabled
                obj.put("enabled", nextEnabled)
                saveExtensions(installedList)
                currentTab()?.let { tab ->
                    if (tab.url != START_URL) {
                        if (nextEnabled) injectAllRuntimeHooks(tab.webView, tab) else tab.webView.reload()
                    }
                }
                renderSettingsUi()
            }
            topRow.addView(toggleBtn)

            topRow.addView(makeIconBtn("Remove", Color.parseColor("#DC2626"), 11f) {
                val next = JSONArray()
                for (j in 0 until installedList.length()) {
                    if (j != i) next.put(installedList.get(j))
                }
                saveExtensions(next)
                currentTab()?.let { if (it.url != START_URL) it.webView.reload() }
                Toast.makeText(this, "Removed " + name + " (freed " + sizeKb + " KB)", Toast.LENGTH_SHORT).show()
                renderSettingsUi()
            })
            card.addView(topRow)

            if (hasUpdate) {
                val updBtn = makeSmallButton("Fetch Update v" + latest, true) {
                    fetchAndInstallExtension(id, name, isUpdate = true)
                }
                updBtn.layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                    topMargin = dp(8f)
                }
                card.addView(updBtn)
            }
            content.addView(card)
        }
        if (installedShown == 0) {
            content.addView(TextView(this).apply {
                text = "No matching extensions on device yet. Fetch any Chrome Store or Modula add-on below."
                setTextColor(chromeMutedColor)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            })
        }

        // Online Extension Store Catalog (never pre-bundled in APK)
        addSectionHeading(content, "Online Extension Store (Fetched on Demand)")
        val onlineExts = onlineCatalogExtensions
        if (catalogLoading && onlineExts == null) {
            content.addView(TextView(this).apply {
                text = "Loading online Extension Store..."
                setTextColor(chromeMutedColor)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            })
        } else if (onlineExts == null) {
            content.addView(TextView(this).apply {
                text = catalogError ?: "Connect to the internet to browse and fetch extensions."
                setTextColor(Color.parseColor("#DC2626"))
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
                setPadding(0, 0, 0, dp(6f))
            })
            val retryBtn = makeSmallButton("Retry Online Store", false) { fetchOnlineCatalog(force = true) }
            retryBtn.layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
            content.addView(retryBtn)
        } else {
            var storeShown = 0
            for (i in 0 until onlineExts.length()) {
                val obj = onlineExts.optJSONObject(i) ?: continue
                val id = obj.optString("id", "")
                if (id.isBlank() || installedIds.contains(id)) continue
                val name = obj.optString("name", "Extension")
                val desc = obj.optString("description", "")
                val cat = obj.optString("category", "utility")
                val author = obj.optString("author", "Modula")
                val rating = obj.optString("rating", "4.8")
                val latest = obj.optString("latestVersion", "1.0.0")
                val sizeKb = obj.optDouble("sizeKb", 2.2)
                val src = obj.optString("source", if (id.startsWith("cws-")) "chrome-web-store" else "modula")
                if (storeSourceFilter != "all" && src != storeSourceFilter) continue
                if (storeCategoryFilter != "all" && cat != storeCategoryFilter) continue
                if (sq.isNotEmpty() && !name.lowercase().contains(sq) && !desc.lowercase().contains(sq)) continue
                storeShown += 1
                val isBusy = busyPackageId == ("ext:" + id)
                val srcLabel = if (src == "chrome-web-store") "Chrome Store" else "Modula"

                val row = LinearLayout(this).apply {
                    orientation = LinearLayout.HORIZONTAL
                    gravity = Gravity.CENTER_VERTICAL
                    background = roundedBox(inputBgColor, inputBorderColor, if (isAuroraUi) 14f else 10f, 1f)
                    setPadding(dp(12f), dp(10f), dp(10f), dp(10f))
                    layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                        bottomMargin = dp(8f)
                    }
                }
                val col = LinearLayout(this).apply {
                    orientation = LinearLayout.VERTICAL
                    layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { marginEnd = dp(8f) }
                }
                col.addView(TextView(this).apply {
                    text = name
                    setTextColor(chromeTextColor)
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
                    setTypeface(null, Typeface.BOLD)
                })
                col.addView(TextView(this).apply {
                    text = desc
                    setTextColor(chromeMutedColor)
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
                })
                col.addView(TextView(this).apply {
                    text = srcLabel + " - Rating " + rating + " - " + sizeKb + " KB - " + author + " - v" + latest
                    setTextColor(chromeMutedColor)
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 10f)
                    typeface = Typeface.MONOSPACE
                    setPadding(0, dp(2f), 0, 0)
                })
                row.addView(col)
                row.addView(makeSmallButton(if (isBusy) "Fetching..." else "Install", !isBusy) {
                    if (!isBusy) fetchAndInstallExtension(id, name, isUpdate = false)
                })
                content.addView(row)
            }
            if (storeShown == 0) {
                content.addView(TextView(this).apply {
                    text = "All matching online store extensions are already installed."
                    setTextColor(chromeMutedColor)
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
                })
            }
        }

        // Custom Extension Installer
        addSectionHeading(content, "Install Custom JS Extension")
        val nameInput = EditText(this).apply {
            hint = "Extension name (e.g. Auto Dark CSS)"
            background = roundedBox(inputBgColor, inputBorderColor, if (isAuroraUi) 12f else 8f, 1f)
            setTextColor(chromeTextColor)
            setHintTextColor(chromeMutedColor)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
            setPadding(dp(10f), dp(8f), dp(10f), dp(8f))
            setSingleLine(true)
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                bottomMargin = dp(6f)
            }
        }
        val codeInput = EditText(this).apply {
            hint = "JavaScript code to run on pages..."
            background = roundedBox(inputBgColor, inputBorderColor, if (isAuroraUi) 12f else 8f, 1f)
            setTextColor(chromeTextColor)
            setHintTextColor(chromeMutedColor)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            typeface = Typeface.MONOSPACE
            minLines = 3
            gravity = Gravity.TOP or Gravity.START
            setPadding(dp(10f), dp(8f), dp(10f), dp(8f))
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                bottomMargin = dp(8f)
            }
        }
        content.addView(nameInput)
        content.addView(codeInput)
        val installCustomBtn = makeSmallButton("+ Install Custom Extension", true) {
            val n = nameInput.text.toString().trim()
            val c = codeInput.text.toString().trim()
            if (n.isEmpty() || c.isEmpty()) {
                Toast.makeText(this, "Enter an extension name and JavaScript snippet", Toast.LENGTH_SHORT).show()
                return@makeSmallButton
            }
            val next = loadExtensions()
            val obj = JSONObject()
            obj.put("id", "custom-" + System.currentTimeMillis())
            obj.put("name", n.take(36))
            obj.put("category", "utility")
            obj.put("author", "Custom")
            obj.put("rating", "5.0")
            obj.put("description", "Custom user extension")
            obj.put("version", "1.0.0")
            obj.put("latestVersion", "1.0.0")
            obj.put("sizeKb", Math.max(0.8, Math.round((c.length / 1024.0 + 0.8) * 10.0) / 10.0))
            obj.put("installed", true)
            obj.put("enabled", true)
            obj.put("builtIn", false)
            obj.put("source", "modula")
            obj.put("script", c.take(4096))
            next.put(obj)
            saveExtensions(next)
            currentTab()?.let { tab ->
                if (tab.url != START_URL) injectAllRuntimeHooks(tab.webView, tab)
            }
            Toast.makeText(this, "Installed & activated " + n, Toast.LENGTH_SHORT).show()
            renderSettingsUi()
        }
        installCustomBtn.layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        content.addView(installCustomBtn)
    }

    private fun renderUpdatesSettings(content: LinearLayout) {
        val modList = loadModules()
        val extList = loadExtensions()
        val onlineMods = onlineCatalogModules
        val latestModVerMap = mutableMapOf<String, String>()
        if (onlineMods != null) {
            for (i in 0 until onlineMods.length()) {
                val o = onlineMods.optJSONObject(i) ?: continue
                latestModVerMap[o.optString("id")] = o.optString("latestVersion", o.optString("version"))
            }
        }

        val pendingModIds = mutableListOf<Pair<String, String>>()
        for (i in 0 until modList.length()) {
            val o = modList.optJSONObject(i) ?: continue
            val id = o.optString("id")
            val latest = latestModVerMap[id] ?: o.optString("latestVersion", o.optString("version"))
            if (o.optString("version") != latest) {
                pendingModIds.add(Pair(id, o.optString("name", id)))
            }
        }
        var pendingExts = 0
        for (i in 0 until extList.length()) {
            val o = extList.optJSONObject(i) ?: continue
            if (o.optString("version") != o.optString("latestVersion")) {
                pendingExts += 1
            }
        }
        val totalPending = pendingModIds.size + pendingExts

        val rel = availableBrowserRelease
        val latestBrowserVer = rel?.optString("latestVersion", "2.1.0") ?: "2.1.0"
        val releaseName = rel?.optString("releaseName", "Aurora UI Overhaul") ?: "Aurora UI Overhaul"
        val releaseSizeKb = rel?.optDouble("sizeKb", 18.4) ?: 18.4
        val browserUpdateReady = browserUiVersion != latestBrowserVer

        // Browser Release Update Card (v2.0.0 -> v2.1.0 Aurora UI Overhaul)
        val releaseCard = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = roundedBox(inputBgColor, if (browserUpdateReady) accentColor else inputBorderColor, if (isAuroraUi) 16f else 12f, if (browserUpdateReady) 1.5f else 1f)
            setPadding(dp(14f), dp(14f), dp(14f), dp(14f))
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                bottomMargin = dp(10f)
            }
        }
        releaseCard.addView(TextView(this).apply {
            text = if (browserUpdateReady) {
                "Browser Update Ready · v" + latestBrowserVer
            } else {
                BuildConfig.APP_DISPLAY_NAME + " v" + browserUiVersion + " (" + releaseName + ")"
            }
            setTextColor(if (browserUpdateReady) accentColor else chromeTextColor)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
            setTypeface(null, Typeface.BOLD)
        })
        releaseCard.addView(TextView(this).apply {
            text = if (browserUpdateReady) {
                releaseName + " · " + releaseSizeKb + " KB online package"
            } else {
                "Latest UI overhaul active · " + countInstalledModules() + "/60 modules on device (" + installedStorageKb() + " KB)"
            }
            setTextColor(chromeTextColor)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            setPadding(0, dp(3f), 0, dp(6f))
        })

        val highlights = rel?.optJSONArray("highlights")
        if (browserUpdateReady) {
            val defaultHighlights = listOf(
                "Floating frosted-style omnibox dock & elevated pill capsule",
                "Redesigned Start Page with ambient accent glow & tactile cards",
                "Refined pill tab strip & rounded Settings cards",
                "On-demand online module & extension fetching to save storage"
            )
            if (highlights != null && highlights.length() > 0) {
                for (i in 0 until highlights.length()) {
                    releaseCard.addView(TextView(this).apply {
                        text = "• " + highlights.optString(i)
                        setTextColor(chromeMutedColor)
                        setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
                        setPadding(0, dp(2f), 0, dp(2f))
                    })
                }
            } else {
                defaultHighlights.forEach { item ->
                    releaseCard.addView(TextView(this).apply {
                        text = "• " + item
                        setTextColor(chromeMutedColor)
                        setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
                        setPadding(0, dp(2f), 0, dp(2f))
                    })
                }
            }
            val applyBtn = makeSmallButton(
                if (applyingBrowserUpdate) "Syncing v" + latestBrowserVer + " & packages..." else "Apply OTA Update v" + latestBrowserVer + " (Sync Scripts)",
                true
            ) {
                fetchAndApplyBrowserUpdate()
            }
            applyBtn.layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                topMargin = dp(10f)
            }
            releaseCard.addView(applyBtn)
        } else {
            val revertBtn = makeSmallButton("Switch back to v2.0.0 Classic UI", false) {
                prefs.edit()
                    .putString("browser_ui_version", "2.0.0")
                    .putString("reopen_settings_tab", "updates")
                    .commit()
                recreate()
            }
            revertBtn.layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                topMargin = dp(8f)
            }
            releaseCard.addView(revertBtn)
        }
        val apkDownloadUrl = rel?.optString("apkUrl", "")?.trim().orEmpty()
        val installApkBtn = makeSmallButton(
            if (installingNativeApk) "Downloading in-place APK..." else "Install In-Place APK Update (Keep Data)",
            true
        ) {
            downloadAndInstallNativeApkUpdate(apkDownloadUrl)
        }
        installApkBtn.layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
            topMargin = dp(8f)
        }
        releaseCard.addView(installApkBtn)
        if (nativeUpdateProgress.isNotBlank()) {
            releaseCard.addView(TextView(this).apply {
                text = nativeUpdateProgress
                setTextColor(chromeMutedColor)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
                setPadding(0, dp(6f), 0, 0)
            })
        }
        content.addView(releaseCard)

        val statusCard = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = roundedBox(inputBgColor, inputBorderColor, if (isAuroraUi) 14f else 10f, 1f)
            setPadding(dp(14f), dp(12f), dp(14f), dp(12f))
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                bottomMargin = dp(10f)
            }
        }
        statusCard.addView(TextView(this).apply {
            text = "Package: " + BuildConfig.APPLICATION_ID
            setTextColor(chromeMutedColor)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
            typeface = Typeface.MONOSPACE
        })
        statusCard.addView(TextView(this).apply {
            text = "On-device: " + installedStorageKb() + " KB · Saved online: " + savedOnlineStorageKb() + " KB"
            setTextColor(chromeMutedColor)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
            typeface = Typeface.MONOSPACE
            setPadding(0, dp(2f), 0, dp(6f))
        })
        statusCard.addView(TextView(this).apply {
            text = updateStatusMessage
            setTextColor(chromeTextColor)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
        })
        content.addView(statusCard)

        val checkBtn = makeSmallButton("Check Online for Updates", false) {
            updateStatusMessage = "Contacting online registry..."
            renderSettingsUi()
            fetchOnlineCatalog(force = true) {
                fetchBrowserUpdateCheck {
                    updateStatusMessage = if (browserUiVersion != latestBrowserVer) {
                        "Browser v" + latestBrowserVer + " (" + releaseName + ") & " + totalPending + " package update(s) available."
                    } else if (totalPending > 0) {
                        pendingModIds.size.toString() + " module update(s) & " + pendingExts.toString() + " extension update(s) ready."
                    } else {
                        "Modula v" + browserUiVersion + " and all installed packages are up to date."
                    }
                    renderSettingsUi()
                }
            }
        }
        checkBtn.layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
            bottomMargin = dp(8f)
        }
        content.addView(checkBtn)

        if (totalPending > 0) {
            val updateAllBtn = makeSmallButton("Download All Package Updates (" + totalPending + ")", true) {
                pendingModIds.forEach { (id, name) ->
                    fetchAndInstallModule(id, name, isUpdate = true, silent = false, reopenTab = null)
                }
                for (i in 0 until extList.length()) {
                    val o = extList.optJSONObject(i) ?: continue
                    if (o.optString("version") != o.optString("latestVersion")) {
                        fetchAndInstallExtension(o.optString("id"), o.optString("name", "Extension"), isUpdate = true)
                    }
                }
            }
            updateAllBtn.layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
            content.addView(updateAllBtn)
        }
    }

    private fun shareCurrentPage() {
        val tab = currentTab() ?: return
        val shareText = if (tab.url == START_URL) BuildConfig.APP_DISPLAY_NAME else tab.url
        val intent = Intent(Intent.ACTION_SEND).apply {
            type = "text/plain"
            putExtra(Intent.EXTRA_SUBJECT, tab.title)
            putExtra(Intent.EXTRA_TEXT, shareText)
        }
        startActivity(Intent.createChooser(intent, "Share via"))
    }

    private fun printCurrentPage() {
        val tab = currentTab() ?: return
        val printManager = getSystemService(Context.PRINT_SERVICE) as? PrintManager ?: return
        val jobName = BuildConfig.APP_DISPLAY_NAME + " - " + tab.title
        val adapter = tab.webView.createPrintDocumentAdapter(jobName)
        printManager.print(jobName, adapter, PrintAttributes.Builder().build())
    }

    private fun translateCurrentPage() {
        val tab = currentTab() ?: return
        if (tab.url == START_URL) {
            Toast.makeText(this, "Open a webpage first to translate it", Toast.LENGTH_SHORT).show()
            return
        }
        val translatedUrl = "https://translate.google.com/translate?sl=auto&tl=en&u=" + URLEncoder.encode(tab.url, "UTF-8")
        navigateTab(tab, translatedUrl)
    }

    private fun toggleDesktopUa() {
        desktopModeActive = !desktopModeActive
        desktopToggleLabel?.text = if (desktopModeActive) "Desktop" else "Mobile"
        desktopToggleLabel?.setTextColor(if (desktopModeActive) accentColor else chromeMutedColor)
        tabs.forEach { tab ->
            tab.webView.settings.userAgentString = if (desktopModeActive) DESKTOP_UA else null
        }
        currentTab()?.let { if (it.url != START_URL) it.webView.reload() }
    }

    private fun burnSession() {
        CookieManager.getInstance().removeAllCookies(null)
        CookieManager.getInstance().flush()
        WebStorage.getInstance().deleteAllData()
        tabs.forEach {
            it.webView.clearHistory()
            it.webView.clearCache(true)
            webContainer.removeView(it.webView)
            it.webView.destroy()
        }
        tabs.clear()
        downloads.clear()
        refreshDownloadsUi()
        readerModeActive = false
        toggleFindBar(forceClose = true)
        toggleTabTray(forceClose = true)
        toggleDownloadsDrawer(forceClose = true)
        toggleSettings(forceClose = true)
        openNewTab(START_URL)

        burnBanner?.visibility = View.VISIBLE
        burnBanner?.postDelayed({ burnBanner?.visibility = View.GONE }, 2400)
    }

    private fun hideKeyboard() {
        val imm = getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager
        imm.hideSoftInputFromWindow(window.decorView.windowToken, 0)
    }

    override fun onKeyDown(keyCode: Int, event: KeyEvent?): Boolean {
        if (isModuleInstalled("volume-key-scroll", false) && !settingsVisible) {
            val wv = currentTab()?.webView
            if (keyCode == KeyEvent.KEYCODE_VOLUME_DOWN && wv != null) {
                wv.pageDown(false)
                return true
            }
            if (keyCode == KeyEvent.KEYCODE_VOLUME_UP && wv != null) {
                wv.pageUp(false)
                return true
            }
        }
        return super.onKeyDown(keyCode, event)
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        when {
            settingsVisible -> toggleSettings(forceClose = true)
            tabTrayVisible -> toggleTabTray(forceClose = true)
            downloadsVisible -> toggleDownloadsDrawer(forceClose = true)
            findBarVisible -> toggleFindBar(forceClose = true)
            currentTab()?.webView?.canGoBack() == true -> currentTab()?.webView?.goBack()
            currentTab()?.url != START_URL -> currentTab()?.let { loadStartPage(it) }
            else -> super.onBackPressed()
        }
    }
}
\`);

  console.log(\`Generated full modular Android project for \${appName} (\${pkg}) -> android-build\`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
`;

const SETUP_GUIDE_MD = `# Modula Automatic Free Cloud APK Builder (No Credit Card!)

Follow these 3 one-time steps so anyone visiting your BONTO page can customize Modula, click **Export modula.apk**, and automatically download a real signed **.apk**:

## Step 1 — Create a free GitHub repo (2 minutes)
1. Go to https://github.com/new and create a new repository named \`modula-apk-builder\` (Public or Private).
2. Upload the \`.github/\` folder and \`scripts/\` folder from this ZIP into your repository and click **Commit changes**.
3. Create a GitHub token so Cloudflare can start builds for you:
   - Go to **GitHub Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**.
   - Under **Repository access**, select **Only select repositories** → pick \`modula-apk-builder\`.
   - Under **Repository permissions**, set:
     - **Actions**: Read and write
     - **Contents**: Read and write
   - Click **Generate token** and copy it.

## Step 2 — Paste the free Cloudflare Worker (2 minutes, no card needed)
1. Go to https://dash.cloudflare.com (free account, no credit card needed) → **Workers & Pages → Create → Create Worker**.
2. Name it \`modula-apk-builder\`, click **Deploy**, then click **Edit code**.
3. Replace the default code with \`cloudflare-worker/worker.js\` from this ZIP and click **Deploy**.
4. Go to your Worker's **Settings → Variables and Secrets** and add:
   - \`GITHUB_TOKEN\` (click **Encrypt / Secret**): paste your GitHub token from Step 1.
   - \`GITHUB_REPO\` (plain text): \`YOUR_GITHUB_USERNAME/modula-apk-builder\`
5. Copy your Worker URL (e.g. \`https://modula-apk-builder.yourname.workers.dev\`).

## Step 3 — Connect to Modula & update your BONTO page (30 seconds)
1. Open **Modula Browser Studio → APK Build**.
2. Paste your Cloudflare Worker URL into **Automatic Free Cloud APK Builder** and click **Save & Test**.
3. Click **Download Public BONTO HTML** — your Worker URL is automatically saved inside \`modula-studio.html\` with all setup guides hidden.
4. Put that \`modula-studio.html\` onto your BONTO page.
`;

const DESKTOP_WORKFLOW_YML = `name: Build Modula Desktop (Windows 7+ & Linux Beta)

run-name: "Modula Desktop [\${{ inputs.target_platform }}-\${{ inputs.target_arch }}] [\${{ inputs.build_id }}]"

on:
  workflow_dispatch:
    inputs:
      build_id:
        description: "Unique build ID"
        required: true
        type: string
      config_b64:
        description: "Base64-encoded Modula BrowserConfig JSON"
        required: true
        type: string
      target_platform:
        description: "Target OS: windows (7+ 64-bit) or linux (Beta)"
        required: true
        type: string
      target_arch:
        description: "Target CPU arch: amd64, arm64, or x86 (Linux 32-bit only)"
        required: true
        type: string

permissions:
  contents: write

jobs:
  build-desktop:
    runs-on: \${{ inputs.target_platform == 'windows' && 'windows-latest' || 'ubuntu-latest' }}
    steps:
      - name: Checkout builder repository
        uses: actions/checkout@v4

      - name: Setup Node.js 22
        uses: actions/setup-node@v4
        with:
          node-version: "22"

      - name: Generate modular Desktop Chromium project
        shell: bash
        env:
          BUILD_ID: \${{ inputs.build_id }}
          CONFIG_B64: \${{ inputs.config_b64 }}
          TARGET_PLATFORM: \${{ inputs.target_platform }}
          TARGET_ARCH: \${{ inputs.target_arch }}
        run: |
          npx --yes tsx scripts/generate-desktop.mjs

      - name: Install Electron 22 (Win 7+ Portable .exe & Linux 32/64-bit LTS) & package build
        shell: bash
        working-directory: desktop-build
        env:
          TARGET_PLATFORM: \${{ inputs.target_platform }}
          TARGET_ARCH: \${{ inputs.target_arch }}
          CSC_IDENTITY_AUTO_DISCOVERY: "false"
        run: |
          npm install --no-audit --no-fund
          ARCH_FLAG="--x64"
          if [ "$TARGET_ARCH" = "arm64" ]; then
            ARCH_FLAG="--arm64"
          elif [ "$TARGET_ARCH" = "x86" ]; then
            ARCH_FLAG="--ia32"
          fi
          if [ "$TARGET_PLATFORM" = "windows" ]; then
            if [ "$TARGET_ARCH" = "x86" ]; then
              echo "ERROR: 32-bit Windows is not supported. Windows requires 64-bit (amd64 or arm64)." >&2
              exit 1
            fi
            npx electron-builder --win portable "$ARCH_FLAG" --publish never
            ls -lh dist/*.exe
          else
            npx electron-builder --linux tar.gz "$ARCH_FLAG" --publish never
            ls -lh dist/*.tar.gz
          fi

      - name: Publish Desktop build to GitHub Release
        shell: bash
        env:
          GH_TOKEN: \${{ github.token }}
          BUILD_ID: \${{ inputs.build_id }}
          TARGET_PLATFORM: \${{ inputs.target_platform }}
          TARGET_ARCH: \${{ inputs.target_arch }}
        run: |
          SAFE_ID="$(echo "$BUILD_ID" | tr -cd 'a-z0-9')"
          OUT_NAME="$(cat desktop-build/.desktop-filename | tr -d '\\r\\n')"
          if [ "$TARGET_PLATFORM" = "windows" ]; then
            ART_SRC="$(ls desktop-build/dist/*.exe | head -n 1)"
            LABEL="Windows 7+ Portable .exe (\${TARGET_ARCH})"
          else
            ART_SRC="$(ls desktop-build/dist/*.tar.gz | head -n 1)"
            LABEL="Linux Beta (\${TARGET_ARCH})"
          fi
          if [ -z "$ART_SRC" ] || [ ! -f "$ART_SRC" ]; then
            echo "ERROR: Compiled binary not found in desktop-build/dist/" >&2
            ls -la desktop-build/dist/ || true
            exit 1
          fi
          OUT_FILE="$RUNNER_TEMP/\${OUT_NAME}"
          cp "$ART_SRC" "$OUT_FILE"
          gh release create "build-\${SAFE_ID}" "$OUT_FILE" \\
            --title "Modula \${LABEL} (\${SAFE_ID})" \\
            --notes "Automatically compiled Modula Desktop build for \${LABEL}. Double-click the .exe on Windows 7+ (64-bit) to run immediately." \\
            --prerelease
`;

const GENERATE_DESKTOP_MJS = `import fs from 'node:fs/promises';
import path from 'node:path';
import {
  generateDesktopProjectFiles,
  getExportArtifactFilename,
  isSupportedPlatformArch,
} from '../src/utils/desktopGenerator.ts';
import { DEFAULT_BROWSER_CONFIG } from '../src/data/modules.ts';

async function writeConfined(baseDir, relPath, content) {
  const resolvedBase = path.resolve(baseDir);
  const cleanRel = relPath.replace(/^\\/+/, '');
  const target = path.resolve(resolvedBase, cleanRel);
  if (!target.startsWith(resolvedBase + path.sep)) {
    throw new Error(\`Refusing to write outside build dir: \${relPath}\`);
  }
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, content, 'utf8');
}

async function main() {
  const b64 = process.env.CONFIG_B64 || '';
  if (!b64) {
    throw new Error('Missing CONFIG_B64 environment variable');
  }
  const raw = JSON.parse(Buffer.from(b64, 'base64').toString('utf8'));
  const targetPlatform = (process.env.TARGET_PLATFORM || raw.targetPlatform || 'windows').trim().toLowerCase();
  const targetArch = (process.env.TARGET_ARCH || raw.targetArch || 'amd64').trim().toLowerCase();

  if (targetPlatform === 'windows' && targetArch === 'x86') {
    throw new Error('32-bit Windows (x86) is not supported. Windows builds require Windows 7+ 64-bit (amd64 or arm64).');
  }
  if ((targetPlatform !== 'windows' && targetPlatform !== 'linux') || !isSupportedPlatformArch(targetPlatform, targetArch)) {
    throw new Error(\`Unsupported desktop target: \${targetPlatform}/\${targetArch}\`);
  }

  const config = {
    ...DEFAULT_BROWSER_CONFIG,
    ...raw,
    targetPlatform,
    targetArch,
  };

  const outDir = path.resolve(process.env.OUT_DIR || path.resolve(process.cwd(), 'desktop-build'));
  await fs.rm(outDir, { recursive: true, force: true });
  await fs.mkdir(outDir, { recursive: true });

  const files = generateDesktopProjectFiles(config);
  for (const file of files) {
    await writeConfined(outDir, file.path, file.content);
  }

  const filename = getExportArtifactFilename(config.appName, targetPlatform, targetArch);
  await writeConfined(outDir, '.desktop-filename', filename + '\\n');
  console.log(\`Generated Modula Desktop project (\${targetPlatform}/\${targetArch}) -> \${outDir} (\${filename})\`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
`;

const WRANGLER_TOML = `name = "young-paper-e233modula-apk-builder"
main = "cloudflare-worker/worker.js"
compatibility_date = "2025-01-01"
keep_vars = true

[vars]
GITHUB_REPO = "alphacode9834/-modula-browser"
`;

export function generateCloudBuilderKitFiles(): CloudBuilderKitFile[] {
  return [
    {
      path: '.github/workflows/build-custom-apk.yml',
      content: GITHUB_WORKFLOW_YML,
      summary: 'GitHub Actions workflow that compiles and signs custom modula.apk builds with persistent in-place update signing',
    },
    {
      path: '.github/workflows/build-desktop.yml',
      content: DESKTOP_WORKFLOW_YML,
      summary: 'GitHub Actions workflow that builds Windows 7+ (64-bit amd64/arm64) and Linux Beta (amd64/arm64/x86 32-bit) packages',
    },
    {
      path: 'scripts/generate-project.mjs',
      content: GENERATE_PROJECT_MJS,
      summary: 'Zero-dependency generator turning each visitor config into a full preview-matched Android Chromium APK',
    },
    {
      path: 'scripts/generate-desktop.mjs',
      content: GENERATE_DESKTOP_MJS,
      summary: 'Generator turning each visitor config into a Windows 7+ or Linux Beta Electron 22 Chromium build',
    },
    {
      path: 'cloudflare-worker/worker.js',
      content: CLOUDFLARE_WORKER_SOURCE,
      summary: 'Free Cloudflare Worker bridge that triggers Android, Windows 7+, and Linux Beta builds and serves OTA updates',
    },
    {
      path: 'wrangler.toml',
      content: WRANGLER_TOML,
      summary: 'Cloudflare Workers Builds config for automatic GitHub-to-Cloudflare deployment',
    },
    {
      path: 'SETUP-GUIDE.md',
      content: SETUP_GUIDE_MD,
      summary: '3-step setup guide for GitHub Actions + Cloudflare Workers + BONTO',
    },
  ];
}

export function isValidCloudBuilderUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || (parsed.protocol === 'http:' && parsed.hostname === 'localhost');
  } catch {
    return false;
  }
}
