import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  BROWSER_MODULES,
  DEFAULT_BROWSER_CONFIG,
  SEARCH_ENGINES,
} from '../data/modules.ts';
import type {
  BrowserConfig,
  BrowserThemeMode,
  CornerRadiusPreset,
  DensityPreset,
  ModuleId,
  SearchEngineId,
  SpeedDialShortcut,
  TargetArch,
  TargetPlatform,
} from '../types/browser.ts';
import { generateAndroidProjectFiles } from './apkGenerator.ts';
import {
  getDefaultArchForPlatform,
  isSupportedPlatformArch,
} from './desktopGenerator.ts';

export interface ToolchainStatus {
  canBuildApk: boolean;
  javaAvailable: boolean;
  javaVersion: string | null;
  keytoolAvailable: boolean;
  gradleAvailable: boolean;
  gradleVersion: string | null;
  androidSdkPath: string | null;
  androidPlatform35Ready: boolean;
  missing: string[];
  platform: string;
}

const ALLOWED_THEMES = new Set<BrowserThemeMode>(['light', 'sepia', 'graphite', 'midnight', 'amoled']);
const ALLOWED_RADII = new Set<CornerRadiusPreset>(['sharp', 'balanced', 'pill']);
const ALLOWED_DENSITIES = new Set<DensityPreset>(['compact', 'standard', 'comfortable']);
const ALLOWED_PLATFORMS = new Set<TargetPlatform>(['android', 'windows', 'linux']);
const ALLOWED_SEARCH_ENGINES = new Set<SearchEngineId>(
  Object.keys(SEARCH_ENGINES) as SearchEngineId[]
);
const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;
const PACKAGE_ID_RE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/;
const APP_NAME_SAFE_RE = /^[A-Za-z0-9][A-Za-z0-9 _.-]{0,31}$/;

/**
 * Strictly validates and sanitizes an untrusted BrowserConfig payload from HTTP POST /api/build-apk.
 */
export function sanitizeBuildConfig(raw: unknown): {
  ok: true;
  config: BrowserConfig;
} | {
  ok: false;
  error: string;
} {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Request body must be a valid JSON configuration object.' };
  }
  const body = raw as Record<string, unknown>;

  const appName = typeof body.appName === 'string' ? body.appName.trim() : DEFAULT_BROWSER_CONFIG.appName;
  if (!APP_NAME_SAFE_RE.test(appName)) {
    return {
      ok: false,
      error: 'App name must be 1–32 characters using letters, numbers, spaces, hyphens, or dots.',
    };
  }

  const packageId = typeof body.packageId === 'string' ? body.packageId.trim() : DEFAULT_BROWSER_CONFIG.packageId;
  if (!PACKAGE_ID_RE.test(packageId) || packageId.length > 64) {
    return {
      ok: false,
      error: 'Android package ID must be lowercase reverse-domain format (e.g. com.modula.browser).',
    };
  }

  const searchEngine =
    typeof body.searchEngine === 'string' && ALLOWED_SEARCH_ENGINES.has(body.searchEngine as SearchEngineId)
      ? (body.searchEngine as SearchEngineId)
      : DEFAULT_BROWSER_CONFIG.searchEngine;

  const themeMode =
    typeof body.themeMode === 'string' && ALLOWED_THEMES.has(body.themeMode as BrowserThemeMode)
      ? (body.themeMode as BrowserThemeMode)
      : DEFAULT_BROWSER_CONFIG.themeMode;

  const cornerRadius =
    typeof body.cornerRadius === 'string' && ALLOWED_RADII.has(body.cornerRadius as CornerRadiusPreset)
      ? (body.cornerRadius as CornerRadiusPreset)
      : DEFAULT_BROWSER_CONFIG.cornerRadius;

  const density =
    typeof body.density === 'string' && ALLOWED_DENSITIES.has(body.density as DensityPreset)
      ? (body.density as DensityPreset)
      : DEFAULT_BROWSER_CONFIG.density;

  const accentColor =
    typeof body.accentColor === 'string' && HEX_COLOR_RE.test(body.accentColor)
      ? body.accentColor
      : DEFAULT_BROWSER_CONFIG.accentColor;

  const rawFontScale = typeof body.fontScale === 'number' ? Math.round(body.fontScale) : 100;
  const fontScale = Math.min(125, Math.max(85, Number.isFinite(rawFontScale) ? rawFontScale : 100));

  const rawCustomCss = typeof body.customCss === 'string' ? body.customCss : '';
  const customCss = rawCustomCss.slice(0, 4096).replace(/<\/style>/gi, '');

  const rawModules =
    body.enabledModules && typeof body.enabledModules === 'object'
      ? (body.enabledModules as Record<string, unknown>)
      : {};
  const enabledModules = {} as Record<ModuleId, boolean>;
  for (const mod of BROWSER_MODULES) {
    enabledModules[mod.id] = Boolean(rawModules[mod.id]);
  }

  const shortcuts: SpeedDialShortcut[] = [];
  if (Array.isArray(body.shortcuts)) {
    for (const item of body.shortcuts.slice(0, 12)) {
      if (!item || typeof item !== 'object') continue;
      const sc = item as Record<string, unknown>;
      const title = typeof sc.title === 'string' ? sc.title.trim().slice(0, 28) : '';
      const rawUrl = typeof sc.url === 'string' ? sc.url.trim().slice(0, 256) : '';
      if (!title || !rawUrl) continue;
      try {
        const parsed = new URL(rawUrl);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') continue;
        if (parsed.hostname.toLowerCase().endsWith('.demo')) continue;
        shortcuts.push({
          id: `sc-${shortcuts.length + 1}`,
          title,
          url: parsed.toString(),
          accent:
            typeof sc.accent === 'string' && HEX_COLOR_RE.test(sc.accent)
              ? sc.accent
              : accentColor,
          letter: title.charAt(0).toUpperCase(),
        });
      } catch {
        // Ignore invalid shortcut URLs
      }
    }
  }

  const targetPlatform: TargetPlatform =
    typeof body.targetPlatform === 'string' && ALLOWED_PLATFORMS.has(body.targetPlatform as TargetPlatform)
      ? (body.targetPlatform as TargetPlatform)
      : 'android';

  let targetArch: TargetArch = getDefaultArchForPlatform(targetPlatform);
  if (typeof body.targetArch === 'string' && body.targetArch.trim()) {
    const requestedArch = body.targetArch.trim().toLowerCase();
    if (targetPlatform === 'windows' && requestedArch === 'x86') {
      return {
        ok: false,
        error:
          '32-bit Windows (x86) is not supported. Windows builds require Windows 7 SP1 or higher (64-bit amd64 or arm64). Select Linux (Beta) for 32-bit x86.',
      };
    }
    if (!isSupportedPlatformArch(targetPlatform, requestedArch)) {
      return {
        ok: false,
        error: `Unsupported architecture "${requestedArch}" for platform "${targetPlatform}".`,
      };
    }
    targetArch = requestedArch;
  }

  return {
    ok: true,
    config: {
      appName,
      packageId,
      targetPlatform,
      targetArch,
      searchEngine,
      enabledModules,
      themeMode,
      accentColor,
      cornerRadius,
      density,
      fontScale,
      customCss,
      shortcuts,
    },
  };
}

function probeBinary(bin: string, args: string[]): { ok: boolean; output: string } {
  try {
    const res = spawnSync(bin, args, {
      encoding: 'utf8',
      timeout: 5000,
      shell: false,
    });
    const combined = `${res.stdout || ''}\n${res.stderr || ''}`.trim();
    return { ok: res.status === 0, output: combined };
  } catch {
    return { ok: false, output: '' };
  }
}

export function detectAndroidSdkPath(): string | null {
  const candidates = [
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    '/opt/android-sdk',
    path.join(os.homedir(), 'Android', 'Sdk'),
    '/usr/lib/android-sdk',
  ].filter((p): p is string => Boolean(p && p.trim()));

  for (const dir of candidates) {
    if (fsSync.existsSync(dir)) {
      return dir;
    }
  }
  return null;
}

export function detectUbuntuToolchain(): ToolchainStatus {
  const javaProbe = probeBinary('java', ['-version']);
  const keytoolProbe = probeBinary('keytool', ['-help']);
  const gradleProbe = probeBinary('gradle', ['-v']);
  const sdkPath = detectAndroidSdkPath();
  const androidPlatform35Ready = Boolean(
    sdkPath && fsSync.existsSync(path.join(sdkPath, 'platforms', 'android-35'))
  );

  const javaVersionMatch = javaProbe.output.match(/version "([^"]+)"/);
  const gradleVersionMatch = gradleProbe.output.match(/Gradle ([0-9.]+)/);

  const missing: string[] = [];
  if (!javaProbe.ok) missing.push('OpenJDK 17 (java)');
  if (!keytoolProbe.ok) missing.push('JDK keytool');
  if (!gradleProbe.ok) missing.push('Gradle 8.9+');
  if (!sdkPath) {
    missing.push('Android SDK (ANDROID_HOME)');
  } else if (!androidPlatform35Ready) {
    missing.push('Android SDK Platform 35 (platforms;android-35)');
  }

  return {
    canBuildApk: missing.length === 0,
    javaAvailable: javaProbe.ok,
    javaVersion: javaVersionMatch ? javaVersionMatch[1] : null,
    keytoolAvailable: keytoolProbe.ok,
    gradleAvailable: gradleProbe.ok,
    gradleVersion: gradleVersionMatch ? gradleVersionMatch[1] : null,
    androidSdkPath: sdkPath,
    androidPlatform35Ready,
    missing,
    platform: `${os.platform()} ${os.arch()}`,
  };
}

/**
 * Safely writes generated project files inside baseDir with strict path-traversal confinement.
 */
export async function writeConfinedProjectFiles(
  baseDir: string,
  files: Array<{ path: string; content: string; binaryBytes?: Uint8Array }>
): Promise<void> {
  const resolvedBase = path.resolve(baseDir);
  for (const file of files) {
    const cleanRel = file.path.replace(/^\/+/, '');
    const resolvedTarget = path.resolve(resolvedBase, cleanRel);
    if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
      throw new Error(`Refusing to write outside build directory: ${file.path}`);
    }
    await fs.mkdir(path.dirname(resolvedTarget), { recursive: true });
    if (file.binaryBytes) {
      await fs.writeFile(resolvedTarget, file.binaryBytes);
    } else {
      await fs.writeFile(resolvedTarget, file.content, 'utf8');
    }
  }
}

function runProcess(
  command: string,
  args: string[],
  options: { cwd: string; env: NodeJS.ProcessEnv; timeoutMs: number }
): Promise<{ code: number; logs: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: options.env,
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let logs = '';
    const append = (chunk: Buffer) => {
      if (logs.length < 32_000) {
        logs += chunk.toString('utf8');
      }
    };
    child.stdout.on('data', append);
    child.stderr.on('data', append);

    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`Build timed out after ${Math.round(options.timeoutMs / 1000)}s`));
    }, options.timeoutMs);

    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });

    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? 1, logs });
    });
  });
}

async function ensureSigningKeystore(): Promise<{
  keystorePath: string;
  storePassword: string;
  keyAlias: string;
  keyPassword: string;
}> {
  const envKs = process.env.MODULA_KEYSTORE_PATH?.trim();
  const envStorePass = process.env.MODULA_KEYSTORE_PASSWORD?.trim();
  const envAlias = process.env.MODULA_KEY_ALIAS?.trim() || 'modula';
  const envKeyPass = process.env.MODULA_KEY_PASSWORD?.trim();

  if (envKs && envStorePass && fsSync.existsSync(envKs)) {
    return {
      keystorePath: envKs,
      storePassword: envStorePass,
      keyAlias: envAlias,
      keyPassword: envKeyPass || envStorePass,
    };
  }

  // Generate or reuse a local machine-only signing keystore in ~/.modula-builder/
  const storeDir = path.join(os.homedir(), '.modula-builder');
  const keystorePath = path.join(storeDir, 'modula-release.jks');
  const passFile = path.join(storeDir, '.keystore-pass');
  await fs.mkdir(storeDir, { recursive: true, mode: 0o700 });

  let password: string;
  if (fsSync.existsSync(keystorePath) && fsSync.existsSync(passFile)) {
    password = (await fs.readFile(passFile, 'utf8')).trim();
    return { keystorePath, storePassword: password, keyAlias: 'modula', keyPassword: password };
  }

  password = crypto.randomBytes(18).toString('base64url');
  await fs.writeFile(passFile, password, { mode: 0o600 });

  const ksResult = await runProcess(
    'keytool',
    [
      '-genkeypair',
      '-noprompt',
      '-keystore',
      keystorePath,
      '-alias',
      'modula',
      '-keyalg',
      'RSA',
      '-keysize',
      '2048',
      '-validity',
      '10000',
      '-storepass',
      password,
      '-keypass',
      password,
      '-dname',
      'CN=Modula Browser, OU=Mobile, O=Modula, C=US',
    ],
    { cwd: storeDir, env: process.env, timeoutMs: 30_000 }
  );

  if (ksResult.code !== 0) {
    throw new Error(`Failed to create signing keystore:\n${ksResult.logs}`);
  }

  return { keystorePath, storePassword: password, keyAlias: 'modula', keyPassword: password };
}

export async function compileSignedApkOnHost(
  config: BrowserConfig
): Promise<{ apkBuffer: Buffer; filename: string; buildMs: number }> {
  const toolchain = detectUbuntuToolchain();
  if (!toolchain.canBuildApk || !toolchain.androidSdkPath) {
    throw new Error(`Missing Ubuntu build tools: ${toolchain.missing.join(', ')}`);
  }

  const startedAt = Date.now();
  const buildId = crypto.randomBytes(8).toString('hex');
  const buildDir = await fs.mkdtemp(path.join(os.tmpdir(), `modula-apk-${buildId}-`));

  try {
    const files = generateAndroidProjectFiles(config);
    await writeConfinedProjectFiles(buildDir, files);
    await fs.writeFile(
      path.join(buildDir, 'local.properties'),
      `sdk.dir=${toolchain.androidSdkPath.replace(/\\/g, '\\\\')}\n`,
      'utf8'
    );

    const signing = await ensureSigningKeystore();

    const env: NodeJS.ProcessEnv = {
      ...process.env,
      ANDROID_HOME: toolchain.androidSdkPath,
      ANDROID_SDK_ROOT: toolchain.androidSdkPath,
      MODULA_KEYSTORE_PATH: signing.keystorePath,
      MODULA_KEYSTORE_PASSWORD: signing.storePassword,
      MODULA_KEY_ALIAS: signing.keyAlias,
      MODULA_KEY_PASSWORD: signing.keyPassword,
    };

    const result = await runProcess('gradle', ['assembleRelease', '--no-daemon'], {
      cwd: buildDir,
      env,
      timeoutMs: 5 * 60 * 1000,
    });

    if (result.code !== 0) {
      throw new Error(`Gradle APK build failed (exit ${result.code}):\n${result.logs.slice(-2500)}`);
    }

    const releaseDir = path.join(buildDir, 'app', 'build', 'outputs', 'apk', 'release');
    const candidates = await fs.readdir(releaseDir);
    const apkFile =
      candidates.find((f) => f.endsWith('-release.apk') && !f.includes('unsigned')) ??
      candidates.find((f) => f.endsWith('.apk'));

    if (!apkFile) {
      throw new Error('Gradle succeeded but no .apk artifact was found in release outputs.');
    }

    const apkBuffer = await fs.readFile(path.join(releaseDir, apkFile));
    const slug = config.appName
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'modula';

    return {
      apkBuffer,
      filename: `${slug}.apk`,
      buildMs: Date.now() - startedAt,
    };
  } finally {
    await fs.rm(buildDir, { recursive: true, force: true }).catch(() => undefined);
  }
}
