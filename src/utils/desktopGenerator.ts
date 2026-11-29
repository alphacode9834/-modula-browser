import type { BrowserConfig, TargetArch, TargetPlatform } from '../types/browser.ts';
import type { GeneratedProjectFile } from './apkGenerator.ts';
import { DEFAULT_REGISTRY_BASE_URL } from './onlineRegistry.ts';

export interface PlatformBuildTarget {
  platform: TargetPlatform;
  arch: TargetArch;
  label: string;
  shortLabel: string;
  osRequirement: string;
  minOsNote: string;
  channel: 'stable' | 'beta';
  isBeta: boolean;
  artifactExt: string;
  electronArch: 'x64' | 'arm64' | 'ia32' | 'universal';
}

export const PLATFORM_TARGETS: PlatformBuildTarget[] = [
  {
    platform: 'android',
    arch: 'universal',
    label: 'Android (Universal APK)',
    shortLabel: 'Android APK',
    osRequirement: 'Android 8.0+ (ARM64 + x86_64)',
    minOsNote: 'Android 8.0+ (Universal APK)',
    channel: 'stable',
    isBeta: false,
    artifactExt: '.apk',
    electronArch: 'universal',
  },
  {
    platform: 'windows',
    arch: 'amd64',
    label: 'Windows 64-bit Portable (.exe · AMD64)',
    shortLabel: 'Win AMD64 .exe',
    osRequirement: 'Windows 7 SP1, 8.1, 10, 11 (64-bit)',
    minOsNote: 'Windows 7 SP1+ (64-bit .exe)',
    channel: 'stable',
    isBeta: false,
    artifactExt: '-win-amd64.exe',
    electronArch: 'x64',
  },
  {
    platform: 'windows',
    arch: 'arm64',
    label: 'Windows 64-bit Portable (.exe · ARM64)',
    shortLabel: 'Win ARM64 .exe',
    osRequirement: 'Windows 10 / 11 on ARM (64-bit)',
    minOsNote: 'Windows 10/11 ARM64 (64-bit .exe)',
    channel: 'stable',
    isBeta: false,
    artifactExt: '-win-arm64.exe',
    electronArch: 'arm64',
  },
  {
    platform: 'linux',
    arch: 'amd64',
    label: 'Linux Beta (AMD64 / x86_64)',
    shortLabel: 'Linux AMD64',
    osRequirement: 'Ubuntu, Debian, Fedora, Arch (64-bit)',
    minOsNote: 'Linux Beta (64-bit AMD64)',
    channel: 'beta',
    isBeta: true,
    artifactExt: '-linux-amd64-beta.tar.gz',
    electronArch: 'x64',
  },
  {
    platform: 'linux',
    arch: 'arm64',
    label: 'Linux Beta (ARM64 / aarch64)',
    shortLabel: 'Linux ARM64',
    osRequirement: 'Raspberry Pi OS, ARM64 Linux (64-bit)',
    minOsNote: 'Linux Beta (64-bit ARM64)',
    channel: 'beta',
    isBeta: true,
    artifactExt: '-linux-arm64-beta.tar.gz',
    electronArch: 'arm64',
  },
  {
    platform: 'linux',
    arch: 'x86',
    label: 'Linux Beta (x86 / 32-bit)',
    shortLabel: 'Linux x86 32-bit',
    osRequirement: 'Legacy 32-bit x86 / i386 Linux distros',
    minOsNote: 'Linux Beta (32-bit x86 / i386)',
    channel: 'beta',
    isBeta: true,
    artifactExt: '-linux-x86-beta.tar.gz',
    electronArch: 'ia32',
  },
];

export function isSupportedPlatformArch(platform: TargetPlatform, arch: string): arch is TargetArch {
  return PLATFORM_TARGETS.some((t) => t.platform === platform && t.arch === arch);
}

export function getDefaultArchForPlatform(platform: TargetPlatform): TargetArch {
  if (platform === 'android') return 'universal';
  return 'amd64';
}

export function resolvePlatformTarget(
  config: Pick<BrowserConfig, 'targetPlatform' | 'targetArch'>
): PlatformBuildTarget;
export function resolvePlatformTarget(
  platform: TargetPlatform,
  arch?: TargetArch
): PlatformBuildTarget;
export function resolvePlatformTarget(
  platformOrConfig: TargetPlatform | Pick<BrowserConfig, 'targetPlatform' | 'targetArch'>,
  arch?: TargetArch
): PlatformBuildTarget {
  const platform: TargetPlatform =
    typeof platformOrConfig === 'string'
      ? platformOrConfig
      : platformOrConfig.targetPlatform || 'android';
  const desiredArch =
    (typeof platformOrConfig === 'string' ? arch : platformOrConfig.targetArch) ||
    getDefaultArchForPlatform(platform);
  const exact = PLATFORM_TARGETS.find((t) => t.platform === platform && t.arch === desiredArch);
  if (exact) return exact;
  return PLATFORM_TARGETS.find((t) => t.platform === platform) || PLATFORM_TARGETS[0];
}

export function getExportArtifactFilename(
  config: Pick<BrowserConfig, 'appName' | 'targetPlatform' | 'targetArch'>
): string;
export function getExportArtifactFilename(
  appName: string,
  platform: TargetPlatform,
  arch?: TargetArch
): string;
export function getExportArtifactFilename(
  appNameOrConfig: string | Pick<BrowserConfig, 'appName' | 'targetPlatform' | 'targetArch'>,
  platform?: TargetPlatform,
  arch?: TargetArch
): string {
  const appName =
    typeof appNameOrConfig === 'string' ? appNameOrConfig : appNameOrConfig.appName || 'Modula';
  const resolvedPlatform: TargetPlatform =
    typeof appNameOrConfig === 'string'
      ? platform || 'android'
      : appNameOrConfig.targetPlatform || 'android';
  const resolvedArch: TargetArch | undefined =
    typeof appNameOrConfig === 'string' ? arch : appNameOrConfig.targetArch;
  const slug =
    (appName.trim() || 'modula')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'modula';
  const target = resolvePlatformTarget(resolvedPlatform, resolvedArch);
  return `${slug}${target.artifactExt}`;
}

export function generateDesktopProjectFiles(
  config: BrowserConfig,
  registryBaseUrl = DEFAULT_REGISTRY_BASE_URL
): GeneratedProjectFile[] {
  const target = resolvePlatformTarget(
    config.targetPlatform === 'android' ? 'windows' : config.targetPlatform,
    config.targetArch
  );
  const appSlug = (config.appName.trim() || 'modula')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'modula';
  const safeAppName = config.appName.trim() || 'Modula';

  const embeddedConfig = {
    appName: safeAppName,
    packageId: config.packageId,
    targetPlatform: target.platform,
    targetArch: target.arch,
    channel: target.channel,
    themeMode: config.themeMode,
    accentColor: config.accentColor,
    cornerRadius: config.cornerRadius,
    density: config.density,
    fontScale: config.fontScale,
    searchEngine: config.searchEngine,
    customCss: config.customCss,
    enabledModules: config.enabledModules,
    registryBaseUrl: registryBaseUrl.replace(/\/+$/, ''),
    version: '2.2.0',
  };

  // Electron 22.3.27 is the final official Chromium branch with native Windows 7 SP1+ support
  // AND Linux x64/arm64/ia32 (32-bit Linux) support. Windows builds strictly exclude ia32 (64-bit only).
  const packageJson = JSON.stringify(
    {
      name: `${appSlug}-desktop`,
      productName: safeAppName,
      version: '2.2.0',
      description: `${safeAppName} Modular Chromium Desktop Browser (Windows 7+ 64-bit & Linux Beta)`,
      main: 'main.js',
      scripts: {
        start: 'electron .',
        'build:win-amd64': 'electron-builder --win portable --x64 --publish never',
        'build:win-arm64': 'electron-builder --win portable --arm64 --publish never',
        'build:linux-amd64': 'electron-builder --linux tar.gz --x64 --publish never',
        'build:linux-arm64': 'electron-builder --linux tar.gz --arm64 --publish never',
        'build:linux-x86': 'electron-builder --linux tar.gz --ia32 --publish never',
      },
      dependencies: {},
      devDependencies: {
        electron: '22.3.27',
        'electron-builder': '^24.13.3',
      },
      build: {
        appId: config.packageId,
        productName: safeAppName,
        asar: true,
        win: {
          target: [
            { target: 'portable', arch: ['x64', 'arm64'] },
          ],
          verifyUpdateCodeSignature: false,
          signAndEditExecutable: false,
        },
        portable: {
          artifactName: `${appSlug}-win-\${arch}.exe`,
        },
        linux: {
          category: 'Network;WebBrowser',
          target: [
            { target: 'tar.gz', arch: ['x64', 'arm64', 'ia32'] },
          ],
        },
      },
    },
    null,
    2
  );

  const mainJs = `const { app, BrowserWindow, ipcMain, session, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const https = require('node:https');

const BROWSER_CONFIG = ${JSON.stringify(embeddedConfig, null, 2)};

const AD_BLOCK_HOSTS = [
  'doubleclick.net', 'googlesyndication.com', 'googleadservices.com', 'googletagmanager.com',
  'google-analytics.com', 'adservice.google.com', 'pagead2.googlesyndication.com',
  'taboola.com', 'outbrain.com', 'adnxs.com', 'rubiconproject.com', 'pubmatic.com',
  'openx.net', 'criteo.com', 'criteo.net', 'amazon-adsystem.com', 'ads-twitter.com',
  'connect.facebook.net', 'scorecardresearch.com', 'quantserve.com', 'hotjar.com',
  'mixpanel.com', 'segment.io', 'sentry.io', 'bugsnag.com', 'moatads.com', 'popads.net',
  'propellerads.com', 'mgid.com', 'revcontent.com', 'adroll.com', 'zedo.com'
];

const CMP_BLOCK_HOSTS = [
  'cdn.cookielaw.org', 'geolocation.onetrust.com', 'consent.cookiebot.com',
  'consentcdn.cookiebot.com', 'sdk.privacy-center.org', 'app.usercentrics.eu',
  'cmp.osano.com', 'quantcast.mgr.consensu.org', 'cdn.cookieyes.com', 'cdn.iubenda.com'
];

function stateFile(name) {
  return path.join(app.getPath('userData'), name);
}

function readJsonFile(name, fallback) {
  try {
    const p = stateFile(name);
    if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch {}
  return fallback;
}

function writeJsonFile(name, value) {
  try {
    fs.writeFileSync(stateFile(name), JSON.stringify(value, null, 2), 'utf8');
    return true;
  } catch {
    return false;
  }
}

function fetchJson(urlStr) {
  return new Promise((resolve, reject) => {
    const req = https.get(urlStr, { headers: { 'User-Agent': 'ModulaDesktop/2.2.0' } }, (res) => {
      if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        resolve(fetchJson(res.headers.location));
        return;
      }
      let raw = '';
      res.on('data', (c) => { raw += c; });
      res.on('end', () => {
        try { resolve(JSON.parse(raw)); } catch (e) { reject(e); }
      });
    });
    req.on('error', reject);
    req.setTimeout(12000, () => { req.destroy(new Error('Request timed out')); });
  });
}

let runtimeState = readJsonFile('modula_state.json', {
  themeMode: BROWSER_CONFIG.themeMode,
  version: BROWSER_CONFIG.version,
  enabledModules: BROWSER_CONFIG.enabledModules,
  bookmarks: [],
  history: [],
  installedExtensions: [],
  moduleScripts: {},
});

function setupNetworkShields() {
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => {
    try {
      const parsed = new URL(details.url);
      const host = parsed.hostname.toLowerCase();
      const mods = runtimeState.enabledModules || {};

      if (mods['https-upgrade'] && parsed.protocol === 'http:' && host !== 'localhost' && host !== '127.0.0.1') {
        callback({ redirectURL: details.url.replace(/^http:/i, 'https:') });
        return;
      }
      if (mods['ad-tracker-shield']) {
        for (const blocked of AD_BLOCK_HOSTS) {
          if (host === blocked || host.endsWith('.' + blocked)) {
            callback({ cancel: true });
            return;
          }
        }
      }
      if (mods['cookie-banner-zap']) {
        for (const cmp of CMP_BLOCK_HOSTS) {
          if (host === cmp || host.endsWith('.' + cmp)) {
            callback({ cancel: true });
            return;
          }
        }
      }
    } catch {}
    callback({ cancel: false });
  });
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 820,
    minHeight: 560,
    title: BROWSER_CONFIG.appName,
    backgroundColor: runtimeState.themeMode === 'light' ? '#ffffff' : runtimeState.themeMode === 'sepia' ? '#FAF6EC' : '#0B132B',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true,
      sandbox: false,
    },
  });

  win.setMenuBarVisibility(false);
  win.loadFile(path.join(__dirname, 'renderer.html'));
}

app.whenReady().then(() => {
  setupNetworkShields();

  ipcMain.handle('modula:get-state', () => ({
    config: BROWSER_CONFIG,
    state: runtimeState,
    platformInfo: {
      platform: process.platform,
      arch: process.arch,
      channel: process.platform === 'linux' ? 'beta' : 'stable',
    },
  }));

  ipcMain.handle('modula:save-state', (_ev, patch) => {
    runtimeState = { ...runtimeState, ...patch };
    writeJsonFile('modula_state.json', runtimeState);
    return { ok: true };
  });

  ipcMain.handle('modula:check-update', async () => {
    const base = BROWSER_CONFIG.registryBaseUrl;
    const rel = await fetchJson(base + '/registry/browser-update');
    return {
      currentVersion: runtimeState.version || BROWSER_CONFIG.version,
      release: rel,
      updateAvailable: Boolean(rel && rel.latestVersion && rel.latestVersion !== (runtimeState.version || BROWSER_CONFIG.version)),
    };
  });

  // In-place OTA self-updater: syncs updated module/extension scripts & hot-reloads UI without uninstalling!
  ipcMain.handle('modula:apply-update', async () => {
    const base = BROWSER_CONFIG.registryBaseUrl;
    const rel = await fetchJson(base + '/registry/browser-update');
    const modScripts = { ...(runtimeState.moduleScripts || {}) };
    const enabledIds = Object.keys(runtimeState.enabledModules || {}).filter((k) => runtimeState.enabledModules[k]);
    let syncedModules = 0;
    for (const id of enabledIds) {
      try {
        const pkg = await fetchJson(base + '/registry/modules/' + encodeURIComponent(id));
        if (pkg && typeof pkg.script === 'string') {
          modScripts[id] = pkg.script;
          syncedModules++;
        }
      } catch {}
    }
    const nextExts = [];
    let syncedExts = 0;
    for (const ext of runtimeState.installedExtensions || []) {
      try {
        const ep = ext.chromeStoreId
          ? '/registry/chrome-ext/' + encodeURIComponent(ext.chromeStoreId)
          : '/registry/extensions/' + encodeURIComponent(ext.id);
        const pkg = await fetchJson(base + ep);
        if (pkg && pkg.id) {
          nextExts.push({ ...pkg, enabled: ext.enabled !== false });
          syncedExts++;
          continue;
        }
      } catch {}
      nextExts.push(ext);
    }
    runtimeState = {
      ...runtimeState,
      version: (rel && rel.latestVersion) || runtimeState.version,
      moduleScripts: modScripts,
      installedExtensions: nextExts,
      lastUpdatedAt: new Date().toISOString(),
    };
    writeJsonFile('modula_state.json', runtimeState);
    return {
      ok: true,
      version: runtimeState.version,
      syncedModules,
      syncedExts,
      apkUrl: rel && rel.apkUrl ? rel.apkUrl : '',
    };
  });

  ipcMain.handle('modula:open-external', (_ev, targetUrl) => {
    if (typeof targetUrl === 'string' && /^https?:\\/\\//i.test(targetUrl)) {
      shell.openExternal(targetUrl);
    }
    return { ok: true };
  });

  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
`;

  const preloadJs = `const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('modulaDesktop', {
  getState: () => ipcRenderer.invoke('modula:get-state'),
  saveState: (patch) => ipcRenderer.invoke('modula:save-state', patch),
  checkUpdate: () => ipcRenderer.invoke('modula:check-update'),
  applyUpdate: () => ipcRenderer.invoke('modula:apply-update'),
  openExternal: (url) => ipcRenderer.invoke('modula:open-external', url),
});
`;

  const rendererHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeAppName} Desktop</title>
  <style>
    :root { --bg:#FFFFFF; --chrome:#F8FAFC; --surface:#F1F5F9; --border:#E2E8F0; --text:#0F172A; --muted:#64748B; --accent:${config.accentColor}; }
    [data-theme="sepia"] { --bg:#FAF6EC; --chrome:#F5EFE2; --surface:#ECE3D0; --border:#DFD4BC; --text:#2C2416; --muted:#786B55; }
    [data-theme="graphite"] { --bg:#0B1120; --chrome:#0F172A; --surface:#1E293B; --border:#334155; --text:#F8FAFC; --muted:#94A3B8; }
    [data-theme="midnight"] { --bg:#070D1F; --chrome:#0B132B; --surface:#16203D; --border:#28365A; --text:#E2E8F0; --muted:#94A3B8; }
    [data-theme="amoled"] { --bg:#000000; --chrome:#000000; --surface:#111111; --border:#262626; --text:#F8FAFC; --muted:#71717A; }
    * { box-sizing:border-box; margin:0; padding:0; }
    body { font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif; background:var(--bg); color:var(--text); height:100vh; display:flex; flex-direction:column; overflow:hidden; }
    .tab-bar { display:flex; align-items:center; gap:6px; padding:6px 10px; background:var(--chrome); border-bottom:1px solid var(--border); overflow-x:auto; }
    .island-pill { display:inline-flex; align-items:center; gap:5px; padding:4px 9px; border-radius:999px; font-size:11px; font-weight:700; cursor:pointer; border:1px solid transparent; color:#fff; flex-shrink:0; }
    .tab-item { display:inline-flex; align-items:center; gap:6px; max-width:190px; padding:5px 10px; border-radius:8px; background:var(--surface); border:1px solid var(--border); font-size:12px; cursor:grab; flex-shrink:0; user-select:none; }
    .tab-item.active { border-color:var(--accent); font-weight:600; }
    .tab-item.drag-over { outline:2px solid var(--accent); outline-offset:1px; }
    .tab-title { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; max-width:120px; }
    .tab-btn { background:transparent; border:none; color:var(--muted); cursor:pointer; font-size:11px; padding:2px 4px; border-radius:4px; }
    .tab-btn:hover { color:var(--text); background:rgba(128,128,128,0.16); }
    .toolbar { display:flex; align-items:center; gap:6px; padding:7px 10px; background:var(--chrome); border-bottom:1px solid var(--border); }
    .nav-btn { height:32px; padding:0 9px; border-radius:7px; border:1px solid var(--border); background:var(--surface); color:var(--text); font-size:12px; font-weight:600; cursor:pointer; }
    .omnibox { flex:1; height:32px; padding:0 12px; border-radius:8px; border:1px solid var(--border); background:var(--surface); color:var(--text); font-size:13px; font-family:ui-monospace,monospace; }
    .viewport { flex:1; position:relative; display:flex; }
    webview { width:100%; height:100%; border:none; }
    .overlay { position:absolute; inset:0; background:var(--bg); padding:20px; overflow:auto; display:none; z-index:20; }
    .overlay.open { display:block; }
    .card { max-width:680px; margin:0 auto 14px; padding:16px; border-radius:12px; border:1px solid var(--border); background:var(--chrome); }
    .btn-primary { background:var(--accent); color:#fff; border:none; padding:8px 14px; border-radius:8px; font-weight:600; cursor:pointer; font-size:12px; }
    .row { display:flex; gap:8px; flex-wrap:wrap; align-items:center; margin-top:10px; }
    .list-item { display:flex; justify-content:space-between; align-items:center; padding:8px 10px; border:1px solid var(--border); border-radius:8px; margin-top:6px; cursor:pointer; }
  </style>
</head>
<body data-theme="${config.themeMode}">
  <div class="tab-bar" id="tabBar"></div>
  <div class="toolbar">
    <button class="nav-btn" id="backBtn">Back</button>
    <button class="nav-btn" id="fwdBtn">Fwd</button>
    <button class="nav-btn" id="reloadBtn">Reload</button>
    <input class="omnibox" id="omnibox" placeholder="Enter URL or search..." />
    <button class="nav-btn" id="bookmarkBtn">Save</button>
    <button class="nav-btn" id="reopenBtn" title="Reopen closed tab (Ctrl+Shift+T)">Reopen</button>
    <button class="nav-btn" id="islandBtn">+ Island</button>
    <button class="nav-btn" id="settingsBtn">Settings</button>
  </div>
  <div class="viewport">
    <webview id="webview" src="https://duckduckgo.com" allowpopups></webview>
    <div class="overlay" id="settingsOverlay"></div>
  </div>
  <script>
    const ISLAND_COLORS = ['#2563EB', '#059669', '#D97706', '#7C3AED', '#DC2626'];
    let appState = null;
    let tabs = [{ id: 't1', title: 'Start', url: 'https://duckduckgo.com', pinned: false, islandId: null }];
    let activeTabId = 't1';
    let closedTabs = [];
    let islands = [];
    let draggedTabId = null;
    let settingsOpen = false;
    let updateNotice = '';

    const tabBar = document.getElementById('tabBar');
    const omnibox = document.getElementById('omnibox');
    const webview = document.getElementById('webview');
    const settingsOverlay = document.getElementById('settingsOverlay');

    function getActiveTab() { return tabs.find(t => t.id === activeTabId) || tabs[0]; }

    function closeOverlays() {
      settingsOpen = false;
      settingsOverlay.classList.remove('open');
    }

    function navigate(raw) {
      closeOverlays();
      let url = (raw || '').trim();
      if (!url) return;
      if (!/^https?:\\/\\//i.test(url)) {
        url = url.includes('.') && !url.includes(' ') ? 'https://' + url : 'https://duckduckgo.com/?q=' + encodeURIComponent(url);
      }
      const tab = getActiveTab();
      tab.url = url;
      tab.title = url.replace(/^https?:\\/\\//, '').slice(0, 26);
      omnibox.value = url;
      webview.src = url;
      if (appState) {
        const hist = [{ title: tab.title, url, visitedAt: new Date().toISOString() }, ...(appState.state.history || [])].slice(0, 80);
        appState.state.history = hist;
        window.modulaDesktop.saveState({ history: hist });
      }
      renderTabs();
    }

    function renderTabs() {
      tabBar.innerHTML = '';
      islands.forEach((isl) => {
        const count = tabs.filter(t => t.islandId === isl.id).length;
        const pill = document.createElement('button');
        pill.className = 'island-pill';
        pill.style.background = isl.color;
        pill.textContent = isl.name + ' (' + count + ')' + (isl.collapsed ? ' +' : ' -');
        pill.onclick = () => { isl.collapsed = !isl.collapsed; renderTabs(); };
        pill.ondragover = (e) => e.preventDefault();
        pill.ondrop = (e) => {
          e.preventDefault();
          if (draggedTabId) {
            const moved = tabs.find(t => t.id === draggedTabId);
            if (moved) { moved.islandId = isl.id; renderTabs(); }
          }
        };
        tabBar.appendChild(pill);
      });

      tabs.forEach((tab) => {
        const isl = islands.find(i => i.id === tab.islandId);
        if (isl && isl.collapsed && tab.id !== activeTabId) return;
        const el = document.createElement('div');
        el.className = 'tab-item' + (tab.id === activeTabId ? ' active' : '');
        el.draggable = true;
        if (isl) el.style.borderLeft = '4px solid ' + isl.color;
        el.ondragstart = () => { draggedTabId = tab.id; };
        el.ondragover = (e) => { e.preventDefault(); el.classList.add('drag-over'); };
        el.ondragleave = () => el.classList.remove('drag-over');
        el.ondrop = (e) => {
          e.preventDefault();
          el.classList.remove('drag-over');
          if (!draggedTabId || draggedTabId === tab.id) return;
          const fromIdx = tabs.findIndex(t => t.id === draggedTabId);
          const toIdx = tabs.findIndex(t => t.id === tab.id);
          if (fromIdx >= 0 && toIdx >= 0) {
            const [item] = tabs.splice(fromIdx, 1);
            item.islandId = tab.islandId;
            tabs.splice(toIdx, 0, item);
            renderTabs();
          }
        };
        const title = document.createElement('span');
        title.className = 'tab-title';
        title.textContent = (tab.pinned ? '[Pin] ' : '') + tab.title;
        title.onclick = () => { closeOverlays(); activeTabId = tab.id; omnibox.value = tab.url; webview.src = tab.url; renderTabs(); };
        el.appendChild(title);
        if (!tab.pinned) {
          const close = document.createElement('button');
          close.className = 'tab-btn';
          close.textContent = 'x';
          close.onclick = (e) => {
            e.stopPropagation();
            closedTabs.unshift({ ...tab });
            if (tabs.length === 1) {
              tabs = [{ id: 't' + Date.now(), title: 'New Tab', url: 'https://duckduckgo.com', pinned: false, islandId: null }];
              activeTabId = tabs[0].id;
            } else {
              tabs = tabs.filter(t => t.id !== tab.id);
              if (activeTabId === tab.id) activeTabId = tabs[tabs.length - 1].id;
            }
            const cur = getActiveTab();
            omnibox.value = cur.url;
            webview.src = cur.url;
            renderTabs();
          };
          el.appendChild(close);
        }
        tabBar.appendChild(el);
      });

      const addBtn = document.createElement('button');
      addBtn.className = 'nav-btn';
      addBtn.textContent = '+';
      addBtn.onclick = () => {
        closeOverlays();
        const nt = { id: 't' + Date.now(), title: 'New Tab', url: 'https://duckduckgo.com', pinned: false, islandId: null };
        tabs.push(nt);
        activeTabId = nt.id;
        omnibox.value = nt.url;
        webview.src = nt.url;
        renderTabs();
      };
      tabBar.appendChild(addBtn);
    }

    function renderSettings() {
      if (!appState) return;
      const st = appState.state;
      const themes = ['light', 'sepia', 'graphite', 'midnight', 'amoled'];
      settingsOverlay.innerHTML = '';
      const head = document.createElement('div');
      head.className = 'card';
      head.innerHTML = '<div style="display:flex;justify-content:space-between;align-items:center;"><strong>' +
        appState.config.appName + ' Desktop v' + (st.version || '2.2.0') + ' (' + appState.platformInfo.platform + ' ' + appState.platformInfo.arch + (appState.platformInfo.channel === 'beta' ? ' BETA' : '') + ')</strong>' +
        '<button class="nav-btn" id="closeSetBtn">Close</button></div>' +
        '<div class="row" id="themeRow"></div>' +
        '<div class="row"><button class="btn-primary" id="otaBtn">Check &amp; Apply In-Place Update</button><span style="font-size:12px;color:var(--muted);">' + updateNotice + '</span></div>';
      settingsOverlay.appendChild(head);
      head.querySelector('#closeSetBtn').onclick = closeOverlays;
      const tr = head.querySelector('#themeRow');
      themes.forEach(t => {
        const b = document.createElement('button');
        b.className = 'nav-btn';
        b.textContent = t;
        if (st.themeMode === t) b.style.borderColor = 'var(--accent)';
        b.onclick = () => {
          st.themeMode = t;
          document.body.setAttribute('data-theme', t);
          window.modulaDesktop.saveState({ themeMode: t });
          renderSettings();
        };
        tr.appendChild(b);
      });
      head.querySelector('#otaBtn').onclick = async () => {
        updateNotice = 'Syncing live update...';
        renderSettings();
        try {
          const res = await window.modulaDesktop.applyUpdate();
          st.version = res.version;
          updateNotice = 'Updated in-place to v' + res.version + ' (' + res.syncedModules + ' modules, ' + res.syncedExts + ' extensions synced)';
        } catch (err) {
          updateNotice = 'Update check failed: ' + err.message;
        }
        renderSettings();
      };

      const bmCard = document.createElement('div');
      bmCard.className = 'card';
      bmCard.innerHTML = '<strong>Saved Bookmarks (' + (st.bookmarks || []).length + ')</strong>';
      (st.bookmarks || []).forEach(bm => {
        const row = document.createElement('div');
        row.className = 'list-item';
        row.innerHTML = '<span>' + bm.title + ' — ' + bm.url + '</span>';
        row.onclick = () => navigate(bm.url);
        bmCard.appendChild(row);
      });
      settingsOverlay.appendChild(bmCard);

      const histCard = document.createElement('div');
      histCard.className = 'card';
      histCard.innerHTML = '<strong>Recent History (' + (st.history || []).length + ')</strong>';
      (st.history || []).slice(0, 12).forEach(h => {
        const row = document.createElement('div');
        row.className = 'list-item';
        row.innerHTML = '<span>' + h.title + ' — ' + h.url + '</span>';
        row.onclick = () => navigate(h.url);
        histCard.appendChild(row);
      });
      settingsOverlay.appendChild(histCard);
    }

    document.getElementById('backBtn').onclick = () => { closeOverlays(); if (webview.canGoBack()) webview.goBack(); };
    document.getElementById('fwdBtn').onclick = () => { closeOverlays(); if (webview.canGoForward()) webview.goForward(); };
    document.getElementById('reloadBtn').onclick = () => { closeOverlays(); webview.reload(); };
    omnibox.onkeydown = (e) => { if (e.key === 'Enter') navigate(omnibox.value); };
    document.getElementById('bookmarkBtn').onclick = () => {
      if (!appState) return;
      const cur = getActiveTab();
      const list = [{ title: cur.title, url: cur.url }, ...(appState.state.bookmarks || []).filter(b => b.url !== cur.url)];
      appState.state.bookmarks = list;
      window.modulaDesktop.saveState({ bookmarks: list });
    };
    document.getElementById('reopenBtn').onclick = () => {
      const prev = closedTabs.shift();
      if (!prev) return;
      tabs.push(prev);
      activeTabId = prev.id;
      omnibox.value = prev.url;
      webview.src = prev.url;
      renderTabs();
    };
    document.getElementById('islandBtn').onclick = () => {
      const isl = { id: 'isl-' + Date.now(), name: 'Island ' + (islands.length + 1), color: ISLAND_COLORS[islands.length % ISLAND_COLORS.length], collapsed: false };
      islands.push(isl);
      getActiveTab().islandId = isl.id;
      renderTabs();
    };
    document.getElementById('settingsBtn').onclick = () => {
      settingsOpen = !settingsOpen;
      settingsOverlay.classList.toggle('open', settingsOpen);
      if (settingsOpen) renderSettings();
    };
    window.addEventListener('keydown', (e) => {
      if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 't') document.getElementById('reopenBtn').click();
      if (e.ctrlKey && e.key.toLowerCase() === 'l') { omnibox.focus(); omnibox.select(); }
    });

    webview.addEventListener('dom-ready', () => {
      if (!appState) return;
      const scripts = Object.values(appState.state.moduleScripts || {});
      scripts.forEach(s => { if (s) webview.executeJavaScript('(function(){try{' + s + '}catch(e){}})()').catch(() => {}); });
      (appState.state.installedExtensions || []).forEach(ext => {
        if (ext.enabled && ext.script) webview.executeJavaScript('(function(){try{' + ext.script + '}catch(e){}})()').catch(() => {});
      });
    });

    window.modulaDesktop.getState().then((res) => {
      appState = res;
      document.body.setAttribute('data-theme', res.state.themeMode || 'graphite');
      omnibox.value = tabs[0].url;
      renderTabs();
    });
  </script>
</body>
</html>
`;

  const buildWindowsBat = `@echo off
setlocal
echo ==================================================
echo  Building ${safeAppName} Portable Windows .exe (Win 7+ 64-bit)
echo ==================================================
where node >nul 2>nul
if errorlevel 1 (
  echo ERROR: Node.js is required to compile locally. Download LTS from https://nodejs.org
  pause
  exit /b 1
)
set CSC_IDENTITY_AUTO_DISCOVERY=false
call npm install --no-audit --no-fund
if errorlevel 1 (
  echo ERROR: npm install failed.
  pause
  exit /b 1
)
call npm run build:win-${target.arch === 'arm64' ? 'arm64' : 'amd64'}
if errorlevel 1 (
  echo ERROR: Windows .exe build failed.
  pause
  exit /b 1
)
echo.
echo SUCCESS! Your runnable .exe is ready inside the dist\\ folder.
explorer dist
pause
`;

  const readmeDesktop = `# ${safeAppName} Desktop Browser (Windows 7+ .exe & Linux Beta)

## Supported Architectures
- **Windows (Stable — Windows 7 SP1 or higher, 64-bit Portable \`.exe\` ONLY)**:
  - \`AMD64\` (\`x64\`, 64-bit): \`npm run build:win-amd64\` -> single runnable \`.exe\`
  - \`ARM64\` (64-bit): \`npm run build:win-arm64\` -> single runnable \`.exe\`
  - *Note: 32-bit Windows is intentionally excluded.*
- **Linux (Beta)**:
  - \`AMD64\` (\`x64\`, 64-bit): \`npm run build:linux-amd64\`
  - \`ARM64\` (64-bit): \`npm run build:linux-arm64\`
  - \`x86\` (\`ia32\`, **32-bit Linux**): \`npm run build:linux-x86\`

## Included Features
- **Single-File Portable \`.exe\` on Windows** (double-click to run immediately — no installer or folder extraction)
- **Tab Islands** (collapsible color-coded tab groups) & **Drag-and-Drop Tab Reordering**
- **In-Place Auto-Updater** (syncs updated module & extension scripts while preserving profile data in %APPDATA%)
- **5 Themes** (Studio Light, Warm Paper, Graphite Dark, Midnight Navy, AMOLED Black)
- **Chromium WebRequest Ad & Cookie Shield**, **Bookmarks**, **History**, **Reopen Closed Tab (Ctrl+Shift+T)**
`;

  return [
    {
      path: 'package.json',
      language: 'json',
      summary: 'Desktop Chromium package config (Win 7+ 64-bit Portable .exe & Linux Beta AMD64/ARM64/x86 32-bit)',
      content: packageJson,
    },
    {
      path: 'main.js',
      language: 'javascript',
      summary: 'Electron Chromium main process with WebRequest ad/CMP shields and in-place OTA self-updater',
      content: mainJs,
    },
    {
      path: 'preload.js',
      language: 'javascript',
      summary: 'Context-isolated IPC preload bridge',
      content: preloadJs,
    },
    {
      path: 'renderer.html',
      language: 'html',
      summary: 'Polished desktop browser UI with Tab Islands, draggable tabs, 5 themes, bookmarks & history',
      content: rendererHtml,
    },
    {
      path: 'build-windows-exe.bat',
      language: 'bash',
      summary: 'One-click local Windows script to compile a single runnable portable .exe if building offline',
      content: buildWindowsBat,
    },
    {
      path: 'README-DESKTOP.md',
      language: 'markdown',
      summary: 'Build & install guide for Windows 7+ (64-bit .exe) and Linux Beta (AMD64/ARM64/x86 32-bit)',
      content: readmeDesktop,
    },
  ];
}
