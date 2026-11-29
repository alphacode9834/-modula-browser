import 'dotenv/config';
import crypto from 'node:crypto';
import express from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  compileSignedApkOnHost,
  detectUbuntuToolchain,
  sanitizeBuildConfig,
} from './src/utils/apkBuilderServer.ts';
import {
  BROWSER_RELEASE_UPDATE,
  CHROME_EXT_ID_RE,
  DEFAULT_SITE_CONFIG,
  buildChromeStoreFallbackPackage,
  buildRegistryManifest,
  calculateExtensionSizeKb,
  getRegistryExtensionPackage,
  getRegistryModulePackage,
  parseChromeStoreId,
  sanitizeSafeUrl,
  type AdSpaceItem,
  type BrowserReleaseUpdate,
  type LiveRegistryStore,
  type RegistryExtensionPackage,
  type SiteConfig,
} from './src/utils/onlineRegistry.ts';
import type { ExtensionCategory } from './src/types/browser.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const cliPortIdx = process.argv.indexOf('--port');
const cliPort = cliPortIdx !== -1 ? Number(process.argv[cliPortIdx + 1]) : NaN;
const PORT = Number(process.env.PORT || (Number.isFinite(cliPort) && cliPort > 0 ? cliPort : 3000));
const IS_PROD = process.env.NODE_ENV === 'production';
const LIVE_REGISTRY_PATH = path.resolve(__dirname, 'data', 'live-registry.json');

const ALLOWED_EXT_CATEGORIES = new Set<ExtensionCategory>([
  'privacy',
  'reading',
  'media',
  'utility',
  'developer',
]);
const ALLOWED_PLACEMENTS = new Set(['header-strip', 'sidebar-card', 'footer-banner']);
const SAFE_ID_RE = /^[a-z0-9][a-z0-9-]{1,47}$/;

// Ephemeral HMAC session secret (process.env takes priority; random in-memory fallback never written to disk)
const SESSION_SECRET =
  process.env.ADMIN_SESSION_SECRET?.trim() || crypto.randomBytes(32).toString('hex');
const SESSION_TTL_MS = 4 * 60 * 60 * 1000;

// One-time first-run local admin PIN hash when MODULA_ADMIN_PIN env var is not configured
let claimedAdminCredential: { salt: string; hashHex: string } | null = null;

// IP-based login rate limiter (5 failed attempts -> 15 min lockout)
const loginAttempts = new Map<string, { count: number; lockedUntil: number }>();

function getClientIp(req: express.Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

function getEnvAdminPin(): string {
  return (process.env.MODULA_ADMIN_PIN || '').trim();
}

function isAdminPinConfigured(): boolean {
  return Boolean(getEnvAdminPin() || claimedAdminCredential);
}

function verifyPinConstantTime(submittedPin: string): boolean {
  const envPin = getEnvAdminPin();
  if (envPin) {
    const a = crypto.createHash('sha256').update(submittedPin).digest();
    const b = crypto.createHash('sha256').update(envPin).digest();
    return crypto.timingSafeEqual(a, b);
  }
  if (claimedAdminCredential) {
    const derived = crypto.scryptSync(submittedPin, claimedAdminCredential.salt, 32);
    const expected = Buffer.from(claimedAdminCredential.hashHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  }
  return false;
}

function signAdminToken(): { token: string; expiresAt: number } {
  const expiresAt = Date.now() + SESSION_TTL_MS;
  const payload = Buffer.from(
    JSON.stringify({ sub: 'modula-admin', exp: expiresAt, nonce: crypto.randomBytes(8).toString('hex') }),
    'utf8'
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  return { token: `${payload}.${sig}`, expiresAt };
}

function verifyAdminBearer(req: express.Request): boolean {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) return false;
  const token = auth.slice(7).trim();
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payloadB64, sigB64] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payloadB64)
    .digest('base64url');
  const a = Buffer.from(sigB64);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      sub?: string;
      exp?: number;
    };
    return parsed.sub === 'modula-admin' && typeof parsed.exp === 'number' && parsed.exp > Date.now();
  } catch {
    return false;
  }
}

function requireAdmin(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
): void {
  if (!verifyAdminBearer(req)) {
    res.status(401).json({ error: 'Admin authentication required.' });
    return;
  }
  next();
}

async function readLiveRegistry(): Promise<LiveRegistryStore> {
  try {
    const raw = await fs.readFile(LIVE_REGISTRY_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<LiveRegistryStore>;
    return {
      release: parsed.release?.latestVersion ? parsed.release : BROWSER_RELEASE_UPDATE,
      customExtensions: Array.isArray(parsed.customExtensions) ? parsed.customExtensions : [],
      siteConfig: parsed.siteConfig
        ? {
            ...DEFAULT_SITE_CONFIG,
            ...parsed.siteConfig,
            announcementBar: {
              ...DEFAULT_SITE_CONFIG.announcementBar,
              ...(parsed.siteConfig.announcementBar || {}),
            },
            adSpaces:
              Array.isArray(parsed.siteConfig.adSpaces) && parsed.siteConfig.adSpaces.length > 0
                ? parsed.siteConfig.adSpaces
                : DEFAULT_SITE_CONFIG.adSpaces,
            popup: {
              ...DEFAULT_SITE_CONFIG.popup,
              ...(parsed.siteConfig.popup || {}),
            },
          }
        : DEFAULT_SITE_CONFIG,
    };
  } catch {
    return {
      release: BROWSER_RELEASE_UPDATE,
      customExtensions: [],
      siteConfig: DEFAULT_SITE_CONFIG,
    };
  }
}

async function writeLiveRegistry(store: LiveRegistryStore): Promise<void> {
  await fs.mkdir(path.dirname(LIVE_REGISTRY_PATH), { recursive: true });
  await fs.writeFile(LIVE_REGISTRY_PATH, JSON.stringify(store, null, 2) + '\n', 'utf8');
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

async function resolveChromeStoreExtension(
  rawId: string,
  customExtensions: RegistryExtensionPackage[]
): Promise<RegistryExtensionPackage | null> {
  const cleanId = rawId.trim().toLowerCase();
  if (!CHROME_EXT_ID_RE.test(cleanId)) return null;

  const existing = getRegistryExtensionPackage(cleanId, customExtensions);
  if (existing) return existing;

  // Strictly hardcoded Chrome Web Store host + validated 32-char [a-p] ID (zero SSRF risk)
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(`https://chromewebstore.google.com/detail/${cleanId}`, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
        Accept: 'text/html',
      },
      redirect: 'follow',
      signal: controller.signal,
    });
    if (res.ok) {
      const html = (await res.text()).slice(0, 120000);
      const ogTitleMatch = html.match(/<meta\s+property="og:title"\s+content="([^"]{1,140})"/i);
      const titleMatch = html.match(/<title>([^<]{1,140})<\/title>/i);
      const descMatch = html.match(/<meta\s+(?:property="og:description"|name="description")\s+content="([^"]{1,260})"/i);
      const name = decodeHtmlEntities(ogTitleMatch?.[1] || titleMatch?.[1] || '');
      const description = decodeHtmlEntities(descMatch?.[1] || '');
      if (name && !/chrome web store$/i.test(name.trim())) {
        return buildChromeStoreFallbackPackage(cleanId, {
          name,
          description: description || undefined,
        });
      }
    }
  } catch {
    // Fall back cleanly if sandbox/network blocks outbound Chrome Web Store listing fetch
  } finally {
    clearTimeout(timer);
  }

  return buildChromeStoreFallbackPackage(cleanId);
}

function sanitizeReleaseInput(body: unknown): { ok: true; release: BrowserReleaseUpdate } | { ok: false; error: string } {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Invalid release payload.' };
  }
  const b = body as Record<string, unknown>;
  const latestVersion = typeof b.latestVersion === 'string' ? b.latestVersion.trim() : '';
  if (!/^\d+\.\d+\.\d+(?:-[a-z0-9.]+)?$/i.test(latestVersion)) {
    return { ok: false, error: 'Version must follow semver format (e.g. 2.2.0).' };
  }
  const baseVersion =
    typeof b.baseVersion === 'string' && /^\d+\.\d+\.\d+$/.test(b.baseVersion.trim())
      ? b.baseVersion.trim()
      : '2.0.0';
  const releaseName = typeof b.releaseName === 'string' ? b.releaseName.trim().slice(0, 64) : '';
  if (!releaseName) {
    return { ok: false, error: 'Release name is required.' };
  }
  const sizeKb = Math.min(5000, Math.max(1, Number(b.sizeKb) || 18.4));
  const rawHighlights = Array.isArray(b.highlights) ? b.highlights : [];
  const highlights = rawHighlights
    .map((h) => (typeof h === 'string' ? h.trim().slice(0, 180) : ''))
    .filter(Boolean)
    .slice(0, 8);
  if (highlights.length === 0) {
    return { ok: false, error: 'Add at least one release highlight.' };
  }
  const publishedAt =
    typeof b.publishedAt === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.publishedAt.trim())
      ? b.publishedAt.trim()
      : new Date().toISOString().slice(0, 10);
  const apkUrl = sanitizeSafeUrl(b.apkUrl);

  return {
    ok: true,
    release: {
      baseVersion,
      latestVersion,
      releaseName,
      sizeKb: Number(sizeKb.toFixed(1)),
      publishedAt,
      highlights,
      ...(apkUrl ? { apkUrl } : {}),
    },
  };
}

function sanitizeExtensionInput(body: unknown): { ok: true; ext: RegistryExtensionPackage } | { ok: false; error: string } {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Invalid extension payload.' };
  }
  const b = body as Record<string, unknown>;
  const chromeId =
    typeof b.chromeStoreInput === 'string' && b.chromeStoreInput.trim()
      ? parseChromeStoreId(b.chromeStoreInput)
      : typeof b.chromeStoreId === 'string' && CHROME_EXT_ID_RE.test(b.chromeStoreId.trim())
      ? b.chromeStoreId.trim()
      : null;

  const name = typeof b.name === 'string' ? b.name.trim().slice(0, 64) : '';
  if (!name) {
    return { ok: false, error: 'Extension name is required.' };
  }
  const rawId = typeof b.id === 'string' ? b.id.trim().toLowerCase() : '';
  const generatedSlug = chromeId
    ? `cws-${chromeId}`
    : `ext-${name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 32)}`;
  const id = SAFE_ID_RE.test(rawId) ? rawId : generatedSlug;
  if (!SAFE_ID_RE.test(id)) {
    return { ok: false, error: 'Extension ID must be lowercase alphanumeric with hyphens.' };
  }
  const category = ALLOWED_EXT_CATEGORIES.has(b.category as ExtensionCategory)
    ? (b.category as ExtensionCategory)
    : 'utility';
  const author = typeof b.author === 'string' && b.author.trim()
    ? b.author.trim().slice(0, 48)
    : chromeId
    ? 'Chrome Web Store'
    : 'Modula Admin';
  const description = typeof b.description === 'string' ? b.description.trim().slice(0, 220) : '';
  if (!description) {
    return { ok: false, error: 'Extension description is required.' };
  }
  const version =
    typeof b.version === 'string' && /^[0-9][0-9a-zA-Z._-]{0,19}$/.test(b.version.trim())
      ? b.version.trim()
      : '1.0.0';
  const script = typeof b.script === 'string' ? b.script.trim().slice(0, 12000) : '';
  if (!script) {
    return { ok: false, error: 'Extension runtime script is required.' };
  }

  return {
    ok: true,
    ext: {
      id,
      name,
      category,
      author,
      rating: '4.9',
      description,
      version,
      latestVersion: version,
      sizeKb: calculateExtensionSizeKb({ name, description, script }),
      builtIn: false,
      source: chromeId ? 'chrome-web-store' : 'admin',
      chromeStoreId: chromeId ?? undefined,
      storeUrl: chromeId ? `https://chromewebstore.google.com/detail/${chromeId}` : undefined,
      script,
    },
  };
}

function sanitizeSiteConfigInput(body: unknown): { ok: true; siteConfig: SiteConfig } | { ok: false; error: string } {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Invalid site configuration payload.' };
  }
  const b = body as Record<string, unknown>;
  const bar = (b.announcementBar && typeof b.announcementBar === 'object'
    ? b.announcementBar
    : {}) as Record<string, unknown>;
  const pop = (b.popup && typeof b.popup === 'object' ? b.popup : {}) as Record<string, unknown>;
  const rawSpaces = Array.isArray(b.adSpaces) ? b.adSpaces : DEFAULT_SITE_CONFIG.adSpaces;

  const adSpaces: AdSpaceItem[] = rawSpaces.slice(0, 6).map((item, idx) => {
    const s = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    const placement = ALLOWED_PLACEMENTS.has(String(s.placement))
      ? (String(s.placement) as AdSpaceItem['placement'])
      : 'header-strip';
    const rawId = typeof s.id === 'string' && SAFE_ID_RE.test(s.id) ? s.id : `space-${idx + 1}`;
    return {
      id: rawId,
      placement,
      enabled: Boolean(s.enabled),
      label: typeof s.label === 'string' ? s.label.trim().slice(0, 28) || 'Sponsored' : 'Sponsored',
      title: typeof s.title === 'string' ? s.title.trim().slice(0, 80) : '',
      description: typeof s.description === 'string' ? s.description.trim().slice(0, 220) : '',
      ctaText: typeof s.ctaText === 'string' ? s.ctaText.trim().slice(0, 32) : '',
      ctaUrl: sanitizeSafeUrl(s.ctaUrl),
    };
  });

  const delaySeconds = Math.min(300, Math.max(10, Math.round(Number(pop.delaySeconds) || 18)));

  return {
    ok: true,
    siteConfig: {
      maintenanceMode: Boolean(b.maintenanceMode),
      builderPaused: Boolean(b.builderPaused),
      announcementBar: {
        enabled: Boolean(bar.enabled),
        label: typeof bar.label === 'string' ? bar.label.trim().slice(0, 28) : 'Update',
        message: typeof bar.message === 'string' ? bar.message.trim().slice(0, 180) : '',
        ctaText: typeof bar.ctaText === 'string' ? bar.ctaText.trim().slice(0, 28) : '',
        ctaUrl: sanitizeSafeUrl(bar.ctaUrl),
      },
      adSpaces,
      popup: {
        enabled: Boolean(pop.enabled),
        delaySeconds,
        label: typeof pop.label === 'string' ? pop.label.trim().slice(0, 32) : 'Announcement',
        title: typeof pop.title === 'string' ? pop.title.trim().slice(0, 80) : '',
        message: typeof pop.message === 'string' ? pop.message.trim().slice(0, 260) : '',
        ctaText: typeof pop.ctaText === 'string' ? pop.ctaText.trim().slice(0, 32) : '',
        ctaUrl: sanitizeSafeUrl(pop.ctaUrl),
        dismissText:
          typeof pop.dismissText === 'string' && pop.dismissText.trim()
            ? pop.dismissText.trim().slice(0, 28)
            : 'Close',
      },
    },
  };
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '128kb' }));

  let buildInProgress = false;

  app.get('/api/builder-status', (_req, res) => {
    const status = detectUbuntuToolchain();
    res.json({
      ...status,
      busy: buildInProgress,
    });
  });

  app.get(['/modula-studio.html', '/api/standalone-html'], async (_req, res) => {
    try {
      const htmlPath = path.resolve(__dirname, 'public', 'modula-studio.html');
      const content = await fs.readFile(htmlPath, 'utf8');
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(content);
    } catch {
      res.status(404).send('Standalone HTML build not generated yet.');
    }
  });

  app.get('/api/ubuntu-setup-script', async (_req, res) => {
    try {
      const scriptPath = path.resolve(__dirname, 'setup-ubuntu-builder.sh');
      const content = await fs.readFile(scriptPath, 'utf8');
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(content);
    } catch {
      res.status(404).json({ error: 'Setup script not found on server.' });
    }
  });

  // Public Online Registry endpoints (live-merged with /data/live-registry.json & Chrome Web Store)
  app.get('/api/registry/manifest', async (_req, res) => {
    const live = await readLiveRegistry();
    res.setHeader('Cache-Control', 'no-store');
    res.json(buildRegistryManifest(live));
  });

  app.get('/api/registry/browser-update', async (_req, res) => {
    const live = await readLiveRegistry();
    res.setHeader('Cache-Control', 'no-store');
    res.json(live.release);
  });

  app.get('/api/registry/site-config', async (_req, res) => {
    const live = await readLiveRegistry();
    res.setHeader('Cache-Control', 'no-store');
    res.json(live.siteConfig);
  });

  app.get('/api/registry/modules/:id', (req, res) => {
    const pkg = getRegistryModulePackage(req.params.id);
    if (!pkg) {
      res.status(404).json({ error: 'Module not found in online registry.' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json(pkg);
  });

  app.get('/api/registry/extensions/:id', async (req, res) => {
    const live = await readLiveRegistry();
    const pkg = getRegistryExtensionPackage(req.params.id, live.customExtensions);
    if (!pkg) {
      res.status(404).json({ error: 'Extension not found in online registry.' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json(pkg);
  });

  app.get('/api/registry/chrome-ext/:id', async (req, res) => {
    const live = await readLiveRegistry();
    const pkg = await resolveChromeStoreExtension(req.params.id, live.customExtensions);
    if (!pkg) {
      res.status(400).json({
        error: 'Provide a valid 32-character Chrome Web Store extension ID (a-p).',
      });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json(pkg);
  });

  // Admin Control Center API (server-side PIN verification + HMAC Bearer tokens)
  app.get('/api/admin/status', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      configured: isAdminPinConfigured(),
      needsSetup: !isAdminPinConfigured(),
      authenticated: verifyAdminBearer(req),
      mode: 'local-server',
    });
  });

  app.post('/api/admin/setup', (req, res) => {
    if (isAdminPinConfigured()) {
      res.status(409).json({ error: 'Admin PIN is already configured.' });
      return;
    }
    const pin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : '';
    if (!/^[0-9A-Za-z]{6,32}$/.test(pin)) {
      res.status(400).json({ error: 'PIN must be 6–32 alphanumeric characters.' });
      return;
    }
    const salt = crypto.randomBytes(16).toString('hex');
    const hashHex = crypto.scryptSync(pin, salt, 32).toString('hex');
    claimedAdminCredential = { salt, hashHex };
    const session = signAdminToken();
    res.json({ ok: true, token: session.token, expiresAt: session.expiresAt });
  });

  app.post('/api/admin/login', (req, res) => {
    if (!isAdminPinConfigured()) {
      res.status(400).json({ error: 'Admin PIN not configured yet. Complete first-run setup.' });
      return;
    }
    const ip = getClientIp(req);
    const now = Date.now();
    const record = loginAttempts.get(ip);
    if (record && record.lockedUntil > now) {
      const waitSec = Math.ceil((record.lockedUntil - now) / 1000);
      res.status(429).json({
        error: `Too many failed PIN attempts. Try again in ${waitSec}s.`,
      });
      return;
    }

    const pin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : '';
    if (!pin || pin.length > 64 || !verifyPinConstantTime(pin)) {
      const nextCount = (record?.count || 0) + 1;
      loginAttempts.set(ip, {
        count: nextCount,
        lockedUntil: nextCount >= 5 ? now + 15 * 60 * 1000 : 0,
      });
      res.status(401).json({ error: 'Invalid admin PIN.' });
      return;
    }

    loginAttempts.delete(ip);
    const session = signAdminToken();
    res.json({ ok: true, token: session.token, expiresAt: session.expiresAt });
  });

  app.get('/api/admin/dashboard', requireAdmin, async (_req, res) => {
    const live = await readLiveRegistry();
    const manifest = buildRegistryManifest(live);
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      mode: 'local-server',
      repo: 'Local Workspace (data/live-registry.json)',
      release: live.release,
      customExtensions: live.customExtensions,
      siteConfig: live.siteConfig,
      counts: {
        modules: manifest.modules.length,
        extensions: manifest.extensions.length,
        customExtensions: live.customExtensions.length,
      },
      recentRuns: [],
    });
  });

  app.put('/api/admin/release', requireAdmin, async (req, res) => {
    const parsed = sanitizeReleaseInput(req.body);
    if (!parsed.ok) {
      res.status(400).json({ error: parsed.error });
      return;
    }
    const live = await readLiveRegistry();
    live.release = parsed.release;
    await writeLiveRegistry(live);
    res.json({ ok: true, release: live.release });
  });

  app.post('/api/admin/extensions', requireAdmin, async (req, res) => {
    const parsed = sanitizeExtensionInput(req.body);
    if (!parsed.ok) {
      res.status(400).json({ error: parsed.error });
      return;
    }
    const live = await readLiveRegistry();
    live.customExtensions = [
      parsed.ext,
      ...live.customExtensions.filter((x) => x.id !== parsed.ext.id),
    ];
    await writeLiveRegistry(live);
    res.json({ ok: true, extension: parsed.ext, customExtensions: live.customExtensions });
  });

  app.delete('/api/admin/extensions/:id', requireAdmin, async (req, res) => {
    const targetId = req.params.id.trim().toLowerCase();
    const live = await readLiveRegistry();
    live.customExtensions = live.customExtensions.filter((x) => x.id !== targetId);
    await writeLiveRegistry(live);
    res.json({ ok: true, customExtensions: live.customExtensions });
  });

  app.put('/api/admin/site-config', requireAdmin, async (req, res) => {
    const parsed = sanitizeSiteConfigInput(req.body);
    if (!parsed.ok) {
      res.status(400).json({ error: parsed.error });
      return;
    }
    const live = await readLiveRegistry();
    live.siteConfig = parsed.siteConfig;
    await writeLiveRegistry(live);
    res.json({ ok: true, siteConfig: live.siteConfig });
  });

  app.post('/api/admin/deploy-site', requireAdmin, (_req, res) => {
    res.json({
      ok: true,
      message:
        'Saved locally to data/live-registry.json. Press Push to GitHub in AI Studio (or open /admin.html on your live GitHub Pages site) to trigger live GitHub Pages redeployment.',
    });
  });

  app.post('/api/build-apk', async (req, res) => {
    const live = await readLiveRegistry();
    if (live.siteConfig.builderPaused) {
      res.status(503).json({
        code: 'BUILDER_PAUSED',
        error: 'Cloud APK compilation is temporarily paused by the site administrator.',
      });
      return;
    }

    const parsed = sanitizeBuildConfig(req.body);
    if (!parsed.ok) {
      res.status(400).json({ code: 'INVALID_CONFIG', error: parsed.error });
      return;
    }

    const status = detectUbuntuToolchain();
    if (!status.canBuildApk) {
      res.status(503).json({
        code: 'TOOLCHAIN_MISSING',
        error: `This host does not have the Android APK toolchain installed (${status.missing.join(', ')}). Run setup-ubuntu-builder.sh on Ubuntu to compile signed modula.apk files directly.`,
        missing: status.missing,
      });
      return;
    }

    if (buildInProgress) {
      res.status(429).json({
        code: 'BUILD_IN_PROGRESS',
        error: 'An APK compilation is already running on this server. Wait a moment and try again.',
      });
      return;
    }

    buildInProgress = true;
    try {
      const { apkBuffer, filename, buildMs } = await compileSignedApkOnHost(parsed.config);
      res.setHeader('Content-Type', 'application/vnd.android.package-archive');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('X-Modula-Build-Ms', String(buildMs));
      res.setHeader('Content-Length', String(apkBuffer.length));
      res.send(apkBuffer);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'APK build failed.';
      res.status(500).json({ code: 'BUILD_FAILED', error: message });
    } finally {
      buildInProgress = false;
    }
  });

  // Friendly aliases for /admin-html and /admin -> /admin.html
  app.get(['/admin-html', '/admin-html/', '/admin', '/admin/'], (_req, res) => {
    res.redirect(302, '/admin.html');
  });

  let viteServer: { close: () => Promise<void> } | null = null;
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : undefined,
        watch: process.env.DISABLE_HMR === 'true' ? null : undefined,
      },
      appType: 'mpa',
    });
    viteServer = vite;
    app.use(vite.middlewares);
    app.get('*', async (req, res, next) => {
      try {
        const htmlFile = req.path.includes('admin') ? 'admin.html' : 'index.html';
        const rawHtml = await fs.readFile(path.resolve(__dirname, htmlFile), 'utf8');
        const transformed = await vite.transformIndexHtml(req.originalUrl, rawHtml);
        res.status(200).set({ 'Content-Type': 'text/html' }).end(transformed);
      } catch (err) {
        next(err);
      }
    });
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/admin.html', (_req, res) => {
      res.sendFile(path.join(distDir, 'admin.html'));
    });
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const httpServer = app.listen(PORT, '0.0.0.0', () => {
    console.log(`[Modula] Server running on http://0.0.0.0:${PORT}`);
    setImmediate(() => {
      try {
        const status = detectUbuntuToolchain();
        console.log(
          `[Modula] Ubuntu APK Compiler: ${
            status.canBuildApk ? 'READY' : 'Standby (missing: ' + status.missing.join(', ') + ')'
          }`
        );
      } catch {
        // Ignore toolchain probe errors on startup
      }
    });
  });

  const shutdown = () => {
    httpServer.close(() => {
      void Promise.resolve(viteServer?.close()).finally(() => process.exit(0));
    });
    setTimeout(() => process.exit(0), 2000).unref();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

startServer().catch((err) => {
  console.error('[Modula] Failed to start server:', err);
  process.exit(1);
});
