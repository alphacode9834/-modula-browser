import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BROWSER_MODULES,
  BUILTIN_EXTENSIONS,
  DEFAULT_BROWSER_CONFIG,
  EXTENSION_CATEGORIES,
  PRESET_DEFINITIONS,
  createEnabledMap,
} from '../data/modules';
import {
  applyPreset,
  calculateMetrics,
  detectActivePreset,
  resolveNavigationInput,
  runBenchmarkSimulation,
  validateConfig,
} from './browserEngine';
import { generateAndroidProjectFiles } from './apkGenerator';
import { buildZipBytes, crc32 } from './zipBuilder';

test('catalog defines exactly 60 unique browser modules (15 per category) and 16 categorized store extensions', () => {
  assert.equal(BROWSER_MODULES.length, 60, 'Expected exactly 60 browser modules');

  const ids = new Set(BROWSER_MODULES.map((m) => m.id));
  const flags = new Set(BROWSER_MODULES.map((m) => m.buildFlag));
  assert.equal(ids.size, 60, 'All 60 module IDs must be unique');
  assert.equal(flags.size, 60, 'All 60 module BuildConfig flags must be unique');

  const counts = { performance: 0, interface: 0, customization: 0, tools: 0 };
  for (const mod of BROWSER_MODULES) {
    counts[mod.category]++;
    assert.ok(mod.version && mod.latestVersion, `Module ${mod.id} must define version & latestVersion`);
  }
  assert.deepEqual(counts, { performance: 15, interface: 15, customization: 15, tools: 15 });

  assert.equal(BUILTIN_EXTENSIONS.length, 16, 'Expected 16 Extension Store items');
  assert.ok(EXTENSION_CATEGORIES.length >= 5, 'Expected categorized Extension Store');
  const validCategories = new Set(EXTENSION_CATEGORIES.map((c) => c.id));
  for (const ext of BUILTIN_EXTENSIONS) {
    assert.ok(validCategories.has(ext.category), `Extension ${ext.id} has invalid category ${ext.category}`);
    assert.ok(ext.author.length > 0, `Extension ${ext.id} must have an author`);
    const numRating = parseFloat(ext.rating);
    assert.ok(numRating >= 4.0 && numRating <= 5.0, `Extension ${ext.id} must have a valid rating`);
    assert.ok(ext.script.length > 10, `Extension ${ext.id} must include runtime script`);
  }
});

test('disabling customization modules reduces cold start, RAM, and APK size', () => {
  const fullEnabled = createEnabledMap(PRESET_DEFINITIONS['max-custom'].enabledIds);
  const bareEnabled = createEnabledMap(PRESET_DEFINITIONS['bare-metal'].enabledIds);

  const fullMetrics = calculateMetrics(fullEnabled);
  const bareMetrics = calculateMetrics(bareEnabled);

  assert.ok(bareMetrics.coldStartMs < fullMetrics.coldStartMs, 'bare-metal should boot faster');
  assert.ok(bareMetrics.baseRamMb < fullMetrics.baseRamMb, 'bare-metal should use less RAM');
  assert.ok(bareMetrics.apkSizeMb < fullMetrics.apkSizeMb, 'bare-metal should produce smaller APK');
  assert.equal(bareMetrics.speedRating, 'Ultra-Fast');
  assert.equal(fullMetrics.speedRating, 'Feature-Heavy');
});

test('enabling Ad & Tracker Shield improves average page load speed', () => {
  const base = createEnabledMap([]);
  const withShield = createEnabledMap(['ad-tracker-shield']);

  const baseMetrics = calculateMetrics(base);
  const shieldMetrics = calculateMetrics(withShield);

  assert.ok(
    shieldMetrics.avgPageLoadMs < baseMetrics.avgPageLoadMs,
    'Ad & Tracker Shield must lower average page load latency'
  );
});

test('applyPreset and detectActivePreset stay synchronized', () => {
  const updated = applyPreset(DEFAULT_BROWSER_CONFIG, 'minimal-focus');
  assert.equal(detectActivePreset(updated.enabledModules), 'minimal-focus');

  // Toggle one module manually -> no longer matches exact preset
  const customModules = { ...updated.enabledModules, 'floating-fab': true };
  assert.equal(detectActivePreset(customModules), null);
});

test('resolveNavigationInput accurately routes start page, demo pages, domains, and searches', () => {
  const start = resolveNavigationInput('', 'duckduckgo');
  assert.equal(start.kind, 'start');
  assert.equal(start.url, 'modula://start');

  const demo = resolveNavigationInput('techpulse.demo', 'duckduckgo');
  assert.equal(demo.kind, 'demo');
  assert.equal(demo.url, 'https://techpulse.demo/modular-chromium');

  const external = resolveNavigationInput('wikipedia.org/wiki/Chromium', 'google');
  assert.equal(external.kind, 'external');
  assert.equal(external.url, 'https://wikipedia.org/wiki/Chromium');

  const query = resolveNavigationInput('fastest android browser', 'brave');
  assert.equal(query.kind, 'search');
  assert.equal(query.query, 'fastest android browser');
  assert.ok(query.title.includes('Brave Search'));
});

test('validateConfig catches invalid package IDs and empty app names', () => {
  const ok = validateConfig(DEFAULT_BROWSER_CONFIG);
  assert.equal(ok.valid, true);

  const bad = validateConfig({
    ...DEFAULT_BROWSER_CONFIG,
    appName: '   ',
    packageId: 'Not Valid Package',
  });
  assert.equal(bad.valid, false);
  assert.ok(bad.errors.appName);
  assert.ok(bad.errors.packageId);
});

test('runBenchmarkSimulation produces consistent stage totals and speedup percentage', () => {
  const bare = createEnabledMap(PRESET_DEFINITIONS['bare-metal'].enabledIds);
  const report = runBenchmarkSimulation(bare);

  const stageSum = report.stages.reduce((acc, s) => acc + s.customMs, 0);
  assert.equal(stageSum, report.totalCustomMs);
  assert.ok(report.totalCustomMs < report.totalStockChromeMs);
  assert.ok(report.speedupVsStockPct > 30);
});

test('generateAndroidProjectFiles embeds exact BuildConfig module flags and builds a valid ZIP archive', () => {
  const config = applyPreset(
    {
      ...DEFAULT_BROWSER_CONFIG,
      appName: 'TurboLite',
      packageId: 'io.turbolite.browser',
    },
    'bare-metal'
  );

  const files = generateAndroidProjectFiles(config);
  const gradleFile = files.find((f) => f.path === 'app/build.gradle.kts');
  const registryFile = files.find((f) => f.path.endsWith('ModuleRegistry.kt'));
  const workflowFile = files.find((f) => f.path === '.github/workflows/build-apk.yml');
  const stringsFile = files.find((f) => f.path === 'app/src/main/res/values/strings.xml');

  assert.ok(gradleFile, 'app/build.gradle.kts must exist');
  assert.ok(registryFile, 'ModuleRegistry.kt must exist');
  assert.ok(workflowFile, 'GitHub Actions cloud APK workflow must exist');
  assert.ok(stringsFile, 'Android strings.xml resource must exist');
  assert.ok(workflowFile.content.includes('gradle assembleRelease'));
  assert.ok(stringsFile.content.includes('TurboLite'));
  assert.ok(gradleFile.content.includes('applicationId = "io.turbolite.browser"'));
  assert.ok(gradleFile.content.includes('buildConfigField("boolean", "MODULE_AD_SHIELD", "true")'));
  assert.ok(gradleFile.content.includes('buildConfigField("boolean", "MODULE_THEME_ENGINE", "false")'));
  assert.ok(registryFile.content.includes('package io.turbolite.browser.modules'));

  const zipBytes = buildZipBytes(files);
  // PK\x03\x04 local file header signature
  assert.equal(zipBytes[0], 0x50);
  assert.equal(zipBytes[1], 0x4b);
  assert.equal(zipBytes[2], 0x03);
  assert.equal(zipBytes[3], 0x04);
  // PK\x05\x06 EOCD signature at -22 bytes
  const eocdOffset = zipBytes.length - 22;
  assert.equal(zipBytes[eocdOffset], 0x50);
  assert.equal(zipBytes[eocdOffset + 1], 0x4b);
  assert.equal(zipBytes[eocdOffset + 2], 0x05);
  assert.equal(zipBytes[eocdOffset + 3], 0x06);

  // Known IEEE CRC32 check for "123456789" -> 0xCBF43926
  const check = crc32(new TextEncoder().encode('123456789'));
  assert.equal(check, 0xcbf43926);
});

test('sanitizeBuildConfig rejects unsafe package IDs, invalid app names, and javascript: shortcuts', async () => {
  const { sanitizeBuildConfig, writeConfinedProjectFiles } = await import('./apkBuilderServer.ts');

  const badPkg = sanitizeBuildConfig({
    ...DEFAULT_BROWSER_CONFIG,
    packageId: 'com.modula; rm -rf /',
  });
  assert.equal(badPkg.ok, false);

  const badName = sanitizeBuildConfig({
    ...DEFAULT_BROWSER_CONFIG,
    appName: 'Modula$(whoami)',
  });
  assert.equal(badName.ok, false);

  const sanitized = sanitizeBuildConfig({
    ...DEFAULT_BROWSER_CONFIG,
    appName: 'Modula',
    shortcuts: [
      { id: '1', title: 'XSS', url: 'javascript:alert(1)', accent: '#000000', letter: 'X' },
      { id: '2', title: 'Docs', url: 'https://example.com', accent: '#2563EB', letter: 'D' },
    ],
  });
  assert.equal(sanitized.ok, true);
  if (sanitized.ok) {
    assert.equal(sanitized.config.shortcuts.length, 1);
    assert.equal(sanitized.config.shortcuts[0].url, 'https://example.com/');
  }

  await assert.rejects(
    () => writeConfinedProjectFiles('/tmp/modula-test-base', [{ path: '../../etc/evil', content: 'x' }]),
    /Refusing to write outside build directory/
  );
});

test('Cloud Builder Kit generates valid workflow, secure Worker, and runnable generate-project.mjs', async () => {
  const { generateCloudBuilderKitFiles, isValidCloudBuilderUrl } = await import('./cloudBuilderKit.ts');
  const fs = await import('node:fs/promises');
  const os = await import('node:os');
  const path = await import('node:path');
  const { spawnSync } = await import('node:child_process');

  assert.equal(isValidCloudBuilderUrl('https://modula-apk.example.workers.dev'), true);
  assert.equal(isValidCloudBuilderUrl('javascript:alert(1)'), false);
  assert.equal(isValidCloudBuilderUrl('http://insecure.example.com'), false);

  const kitFiles = generateCloudBuilderKitFiles();
  const workflow = kitFiles.find((f) => f.path === '.github/workflows/build-custom-apk.yml');
  const generator = kitFiles.find((f) => f.path === 'scripts/generate-project.mjs');
  const worker = kitFiles.find((f) => f.path === 'cloudflare-worker/worker.js');
  const guide = kitFiles.find((f) => f.path === 'SETUP-GUIDE.md');

  assert.ok(workflow && generator && worker && guide);
  assert.ok(workflow.content.includes('CONFIG_B64: ${{ inputs.config_b64 }}'));
  assert.ok(!worker.content.includes('ghp_'));

  // Actually run scripts/generate-project.mjs in a temp folder and verify generated Android files
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'modula-kit-test-'));
  try {
    const scriptPath = path.join(tmpDir, 'generate-project.mjs');
    const workerPath = path.join(tmpDir, 'worker.js');
    await fs.writeFile(scriptPath, generator.content, 'utf8');
    await fs.writeFile(workerPath, worker.content, 'utf8');

    // Verify both JS files parse cleanly under Node
    const checkScript = spawnSync(process.execPath, ['--check', scriptPath], { encoding: 'utf8' });
    assert.equal(checkScript.status, 0, `generate-project.mjs syntax error: ${checkScript.stderr}`);
    const checkWorker = spawnSync(process.execPath, ['--check', workerPath], { encoding: 'utf8' });
    assert.equal(checkWorker.status, 0, `worker.js syntax error: ${checkWorker.stderr}`);

    const cfgB64 = Buffer.from(JSON.stringify(DEFAULT_BROWSER_CONFIG), 'utf8').toString('base64');
    const res = spawnSync(process.execPath, [scriptPath], {
      cwd: tmpDir,
      env: { ...process.env, CONFIG_B64: cfgB64 },
      encoding: 'utf8',
    });
    assert.equal(res.status, 0, `generate-project.mjs failed: ${res.stderr}`);

    const manifest = await fs.readFile(
      path.join(tmpDir, 'android-build', 'app', 'src', 'main', 'AndroidManifest.xml'),
      'utf8'
    );
    const gradleKts = await fs.readFile(
      path.join(tmpDir, 'android-build', 'app', 'build.gradle.kts'),
      'utf8'
    );
    const mainKt = await fs.readFile(
      path.join(tmpDir, 'android-build', 'app', 'src', 'main', 'java', 'com', 'modula', 'browser', 'MainActivity.kt'),
      'utf8'
    );

    assert.ok(manifest.includes('EnableSafeBrowsing'));
    assert.ok(manifest.includes('android:icon="@mipmap/ic_launcher"'));
    assert.ok(manifest.includes('android:roundIcon="@mipmap/ic_launcher_round"'));

    const iconPng = await fs.readFile(
      path.join(tmpDir, 'android-build', 'app', 'src', 'main', 'res', 'drawable-nodpi', 'ic_launcher_artwork.png')
    );
    const rawLogoPng = await fs.readFile(
      path.join(tmpDir, 'android-build', 'app', 'src', 'main', 'res', 'raw', 'modula_logo.png')
    );
    const adaptiveXml = await fs.readFile(
      path.join(tmpDir, 'android-build', 'app', 'src', 'main', 'res', 'mipmap-anydpi-v26', 'ic_launcher.xml'),
      'utf8'
    );
    // Valid PNG magic header: 89 50 4E 47
    for (const png of [iconPng, rawLogoPng]) {
      assert.equal(png[0], 0x89);
      assert.equal(png[1], 0x50);
      assert.equal(png[2], 0x4e);
      assert.equal(png[3], 0x47);
    }
    assert.ok(adaptiveXml.includes('<adaptive-icon'));

    // Verify worker.js validates all 60 module IDs and serves online registry endpoints
    for (const mod of BROWSER_MODULES) {
      assert.ok(
        worker.content.includes(`"${mod.id}"`) || worker.content.includes(`'${mod.id}'`),
        `worker.js missing module ID ${mod.id}`
      );
    }
    assert.ok(worker.content.includes('/registry/manifest'), 'worker.js must serve /registry/manifest');
    assert.ok(worker.content.includes('/registry/browser-update'), 'worker.js must serve /registry/browser-update');
    assert.ok(worker.content.includes('/registry/site-config'), 'worker.js must serve /registry/site-config');
    assert.ok(worker.content.includes('\\/registry\\/modules\\/'), 'worker.js must serve /registry/modules/:id');
    assert.ok(worker.content.includes('\\/registry\\/extensions\\/'), 'worker.js must serve /registry/extensions/:id');
    assert.ok(worker.content.includes('\\/registry\\/chrome-ext\\/'), 'worker.js must serve /registry/chrome-ext/:id');
    assert.ok(worker.content.includes('/admin/login'), 'worker.js must serve /admin/login');
    assert.ok(worker.content.includes('/admin/release'), 'worker.js must serve /admin/release');
    assert.ok(worker.content.includes('/admin/site-config'), 'worker.js must serve /admin/site-config');
    assert.ok(worker.content.includes('/admin/deploy-site'), 'worker.js must serve /admin/deploy-site');
    assert.ok(worker.content.includes('registryBaseUrl: url.origin'), 'worker.js must inject registryBaseUrl');

    // Verify lean zero-bloat Android raw seeds: ONLY enabled modules bundled; 0 extensions bundled!
    const rawModulesJson = await fs.readFile(
      path.join(tmpDir, 'android-build', 'app', 'src', 'main', 'res', 'raw', 'modula_installed_modules.json'),
      'utf8'
    );
    const rawExtensionsJson = await fs.readFile(
      path.join(tmpDir, 'android-build', 'app', 'src', 'main', 'res', 'raw', 'modula_installed_extensions.json'),
      'utf8'
    );
    const parsedModules = JSON.parse(rawModulesJson);
    const parsedExtensions = JSON.parse(rawExtensionsJson);
    const expectedEnabledCount = Object.values(DEFAULT_BROWSER_CONFIG.enabledModules).filter(Boolean).length;
    assert.equal(
      parsedModules.length,
      expectedEnabledCount,
      `modula_installed_modules.json must ONLY bundle enabled modules (${expectedEnabledCount}), not all 60`
    );
    assert.ok(parsedModules.length < 60, 'Uninstalled modules must NOT be bundled into the APK');
    assert.deepEqual(parsedExtensions, [], 'modula_installed_extensions.json must start empty (0 extensions bundled)');

    // Verify .demo preview bookmarks from DEFAULT_BROWSER_CONFIG are stripped from the APK
    const shortcutsMatch = gradleKts.match(/buildConfigField\("String",\s*"SHORTCUTS_B64",\s*"\\"([^"]*)\\""\)/);
    assert.ok(shortcutsMatch, 'SHORTCUTS_B64 must be present in app/build.gradle.kts');
    const decodedDefaultShortcuts = JSON.parse(Buffer.from(shortcutsMatch[1], 'base64').toString('utf8'));
    assert.deepEqual(decodedDefaultShortcuts, [], 'Preview .demo shortcuts must be stripped from exported APKs');

    assert.ok(mainKt.includes('setAcceptThirdPartyCookies(webView, false)'));
    assert.ok(mainKt.includes('JSONObject.quote(customCssText)'));
    assert.ok(mainKt.includes('ViewCompat.setOnApplyWindowInsetsListener'));
    assert.ok(mainKt.includes('buildStartPageHtml()'));
    assert.ok(mainKt.includes('buildSettingsOverlay()'));
    assert.ok(mainKt.includes('renderModulesSettings('));
    assert.ok(mainKt.includes('runActiveModuleScripts(view)'));
    assert.ok(mainKt.includes('runActiveExtensions(view)'));
    assert.ok(mainKt.includes('fetchOnlineCatalog('));
    assert.ok(mainKt.includes('fetchAndInstallModule('));
    assert.ok(mainKt.includes('fetchAndInstallExtension('));
    assert.ok(mainKt.includes('fetchAndInstallChromeExtension('));
    assert.ok(mainKt.includes('fetchAndApplyBrowserUpdate()'));
    assert.ok(mainKt.includes('isAuroraUi'));
    assert.ok(mainKt.includes('BuildConfig.REGISTRY_BASE_URL'));
    assert.ok(mainKt.includes('printCurrentPage()'));
    assert.ok(mainKt.includes('override fun onKeyDown('));
    assert.ok(mainKt.includes('loadSavedBookmarks()'));
    assert.ok(!mainKt.includes('replace("\\"'));
    assert.equal(mainKt.includes('$'), false, 'MainActivity.kt must not contain raw $ template characters');

    // Every BuildConfig.<FIELD> referenced in MainActivity.kt must be declared in app/build.gradle.kts (or auto-generated by Gradle)
    const usedFields = new Set([...mainKt.matchAll(/BuildConfig\.([A-Z0-9_]+)/g)].map((m) => m[1]));
    const declaredFields = new Set([
      ...[...gradleKts.matchAll(/buildConfigField\([^,]+,\s*"([A-Z0-9_]+)"/g)].map((m) => m[1]),
      'VERSION_NAME',
      'VERSION_CODE',
      'APPLICATION_ID',
      'DEBUG',
      'BUILD_TYPE',
    ]);
    const missingFields = [...usedFields].filter((f) => !declaredFields.has(f));
    assert.deepEqual(missingFields, [], `Undeclared BuildConfig fields: ${missingFields.join(', ')}`);

    // Verify all preview-matched & new modules + online registry URL are wired
    for (const flag of [
      'MODULE_AD_SHIELD',
      'MODULE_HTTPS_UPGRADE',
      'MODULE_COOKIE_ZAP',
      'MODULE_SCRIPT_LITE',
      'MODULE_MULTI_TAB_STRIP',
      'MODULE_SPEED_DIAL',
      'MODULE_FLOATING_FAB',
      'MODULE_GESTURE_BAR',
      'MODULE_QUICK_SHARE',
      'MODULE_PRIVACY_VAULT',
      'MODULE_READER_MODE',
      'MODULE_QUICK_FIND',
      'MODULE_DESKTOP_UA',
      'MODULE_DOWNLOAD_SHELF',
      'MODULE_EXTENSIONS',
      'MODULE_TRANSLATOR',
      'REGISTRY_BASE_URL',
    ]) {
      assert.ok(usedFields.has(flag), `Expected MainActivity.kt to wire BuildConfig.${flag}`);
    }

    // Verify Kotlin braces/parens are balanced outside string literals
    let inStr = false;
    let esc = false;
    let braces = 0;
    let parens = 0;
    for (const ch of mainKt) {
      if (esc) {
        esc = false;
        continue;
      }
      if (ch === '\\' && inStr) {
        esc = true;
        continue;
      }
      if (ch === '"') {
        inStr = !inStr;
        continue;
      }
      if (inStr) continue;
      if (ch === '{') braces++;
      if (ch === '}') braces--;
      if (ch === '(') parens++;
      if (ch === ')') parens--;
    }
    assert.equal(inStr, false, 'Unterminated string literal in MainActivity.kt');
    assert.equal(braces, 0, `Unbalanced braces in MainActivity.kt: ${braces}`);
    assert.equal(parens, 0, `Unbalanced parens in MainActivity.kt: ${parens}`);

    // Verify genuine user bookmarks are preserved while .demo bookmarks are filtered out
    const mixedCfgB64 = Buffer.from(
      JSON.stringify({
        ...DEFAULT_BROWSER_CONFIG,
        shortcuts: [
          { id: 'd1', title: 'Demo Site', url: 'https://techpulse.demo/test', accent: '#000000', letter: 'D' },
          { id: 'r1', title: 'Wikipedia', url: 'https://wikipedia.org', accent: '#2563EB', letter: 'W' },
        ],
      }),
      'utf8'
    ).toString('base64');
    const resMixed = spawnSync(process.execPath, [scriptPath], {
      cwd: tmpDir,
      env: { ...process.env, CONFIG_B64: mixedCfgB64 },
      encoding: 'utf8',
    });
    assert.equal(resMixed.status, 0, `generate-project.mjs failed on mixed shortcuts: ${resMixed.stderr}`);
    const mixedGradle = await fs.readFile(path.join(tmpDir, 'android-build', 'app', 'build.gradle.kts'), 'utf8');
    const mixedMatch = mixedGradle.match(/buildConfigField\("String",\s*"SHORTCUTS_B64",\s*"\\"([^"]*)\\""\)/);
    assert.ok(mixedMatch);
    const decodedMixed = JSON.parse(Buffer.from(mixedMatch[1], 'base64').toString('utf8'));
    assert.equal(decodedMixed.length, 1);
    assert.equal(decodedMixed[0].title, 'Wikipedia');
    assert.equal(decodedMixed[0].url, 'https://wikipedia.org/');
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('onlineRegistry strips scripts from manifest, serves full packages + Chrome Web Store extensions, and computes storage savings', async () => {
  const {
    BROWSER_RELEASE_UPDATE,
    CHROME_WEB_STORE_EXTENSIONS,
    buildRegistryManifest,
    calculateStorageSummary,
    getRegistryExtensionPackage,
    getRegistryModulePackage,
    parseChromeStoreId,
    sanitizeSafeUrl,
  } = await import('./onlineRegistry.ts');

  assert.equal(BROWSER_RELEASE_UPDATE.baseVersion, '2.0.0');
  assert.equal(BROWSER_RELEASE_UPDATE.latestVersion, '2.2.0');
  assert.equal(BROWSER_RELEASE_UPDATE.releaseName, 'Islands & Desktop Edition');

  const manifest = buildRegistryManifest();
  assert.equal(manifest.modules.length, 60);
  assert.equal(manifest.extensions.length, BUILTIN_EXTENSIONS.length + CHROME_WEB_STORE_EXTENSIONS.length);
  for (const m of manifest.modules) {
    assert.equal('script' in m, false, `Manifest module ${m.id} must not inline script payload`);
    assert.ok(m.sizeKb > 0);
  }
  for (const e of manifest.extensions) {
    assert.equal('script' in e, false, `Manifest extension ${e.id} must not inline script payload`);
    assert.ok(e.sizeKb > 0);
  }

  assert.equal(
    parseChromeStoreId('https://chromewebstore.google.com/detail/ublock-origin/cjpalhdlnbpafiamejdnhcphjbkeiagm'),
    'cjpalhdlnbpafiamejdnhcphjbkeiagm'
  );
  assert.equal(parseChromeStoreId('eimadpbcbfnmbkopoojfekhnkhdbieeh'), 'eimadpbcbfnmbkopoojfekhnkhdbieeh');
  assert.equal(parseChromeStoreId('not-a-valid-id'), null);

  assert.equal(sanitizeSafeUrl('https://github.com/alphacode9834'), 'https://github.com/alphacode9834');
  assert.equal(sanitizeSafeUrl('javascript:alert(1)'), '');
  assert.equal(sanitizeSafeUrl('data:text/html,<h1>x</h1>'), '');

  const cwsPkg = getRegistryExtensionPackage('cjpalhdlnbpafiamejdnhcphjbkeiagm');
  assert.ok(cwsPkg && cwsPkg.source === 'chrome-web-store' && cwsPkg.name === 'uBlock Origin');

  const modPkg = getRegistryModulePackage('ad-tracker-shield');
  assert.ok(modPkg && typeof modPkg.script === 'string');
  assert.equal(getRegistryModulePackage('does-not-exist'), null);

  const firstExtId = BUILTIN_EXTENSIONS[0].id;
  const extPkg = getRegistryExtensionPackage(firstExtId);
  assert.ok(extPkg && extPkg.script.length > 10);
  assert.equal(getRegistryExtensionPackage('does-not-exist'), null);

  const leanSummary = calculateStorageSummary(DEFAULT_BROWSER_CONFIG.enabledModules, []);
  const withExtSummary = calculateStorageSummary(DEFAULT_BROWSER_CONFIG.enabledModules, [extPkg]);
  assert.equal(leanSummary.installedExtensionsKb, 0);
  assert.ok(leanSummary.savedKb > 50, 'Keeping uninstalled modules & store extensions online must save significant KB');
  assert.ok(withExtSummary.installedTotalKb > leanSummary.installedTotalKb);
  assert.ok(withExtSummary.savedKb < leanSummary.savedKb);
});

test('all 5 themes are accepted by sanitizeBuildConfig and generated MainActivity.kt enforces bug fixes with zero emojis', async () => {
  const { sanitizeBuildConfig } = await import('./apkBuilderServer.ts');
  const { generateCloudBuilderKitFiles } = await import('./cloudBuilderKit.ts');
  const fs = await import('node:fs/promises');
  const os = await import('node:os');
  const path = await import('node:path');
  const { spawnSync } = await import('node:child_process');

  for (const theme of ['light', 'sepia', 'graphite', 'midnight', 'amoled'] as const) {
    const res = sanitizeBuildConfig({ ...DEFAULT_BROWSER_CONFIG, themeMode: theme });
    assert.equal(res.ok, true, `Theme ${theme} must pass sanitizeBuildConfig`);
    if (res.ok) assert.equal(res.config.themeMode, theme);
  }

  const kitFiles = generateCloudBuilderKitFiles();
  const generator = kitFiles.find((f) => f.path === 'scripts/generate-project.mjs');
  const worker = kitFiles.find((f) => f.path === 'cloudflare-worker/worker.js');
  assert.ok(generator && worker);
  assert.ok(worker.content.includes("'sepia'") && worker.content.includes("'midnight'"));

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'modula-fixes-test-'));
  try {
    const scriptPath = path.join(tmpDir, 'generate-project.mjs');
    await fs.writeFile(scriptPath, generator.content, 'utf8');
    const cfgB64 = Buffer.from(
      JSON.stringify({ ...DEFAULT_BROWSER_CONFIG, themeMode: 'sepia' }),
      'utf8'
    ).toString('base64');
    const run = spawnSync(process.execPath, [scriptPath], {
      cwd: tmpDir,
      env: { ...process.env, CONFIG_B64: cfgB64 },
      encoding: 'utf8',
    });
    assert.equal(run.status, 0, `generate-project.mjs failed for sepia theme: ${run.stderr}`);

    const mainKt = await fs.readFile(
      path.join(tmpDir, 'android-build', 'app', 'src', 'main', 'java', 'com', 'modula', 'browser', 'MainActivity.kt'),
      'utf8'
    );

    // 1. Settings overlay closes when navigating to a domain/URL
    assert.ok(mainKt.includes('private fun closeAllOverlays()'), 'Must define closeAllOverlays()');
    assert.ok(mainKt.includes('closeAllOverlays()'), 'Navigation must invoke closeAllOverlays()');

    // 2. Bookmarks use dual file + synchronous SharedPreferences commit
    assert.ok(mainKt.includes('modula_bookmarks.json'), 'Must persist bookmarks to app filesDir JSON');
    assert.ok(mainKt.includes('.commit()'), 'Must synchronously commit bookmark prefs');

    // 3. CSP-safe direct script injection (NO new Function)
    assert.equal(mainKt.includes('new Function('), false, 'Must NEVER use CSP-blocked new Function()');
    assert.ok(mainKt.includes('evaluateUserScriptDirect('), 'Must use CSP-safe evaluateUserScriptDirect()');
    assert.ok(mainKt.includes('injectAllRuntimeHooks('), 'Must run injectAllRuntimeHooks() across load lifecycle');

    // 4. Real Ad Blocker & Cookie Banner Zapper network + cosmetic rules
    assert.ok(mainKt.includes('cmpBlockedHosts'), 'Must block major CMP scripts when Cookie Zapper is enabled');
    assert.ok(mainKt.includes('modula-ad-shield-core'), 'Must inject cosmetic ad shield CSS');
    assert.ok(mainKt.includes('modula-cookie-zap-core'), 'Must inject cosmetic cookie zapper CSS + reject clicker');

    // 5. All 5 themes supported in Android runtime
    assert.ok(mainKt.includes('"sepia"') && mainKt.includes('"midnight"'), 'MainActivity.kt must support sepia & midnight themes');

    // 6. Regex must NOT have corrupted backslash (\d -> d)
    assert.ok(mainKt.includes('/[0-9]+/g'), 'Luminance regex must use /[0-9]+/g without backslash collapse');

    // 7. Zero emojis in generated MainActivity.kt
    const emojiPattern = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
    assert.equal(emojiPattern.test(mainKt), false, 'MainActivity.kt must contain ZERO emojis');

    // 8. v2.2.0 features: Tab Islands, draggable/reorderable tabs, pin/reopen, history, and true in-place APK upgrades
    assert.ok(mainKt.includes('data class TabIsland('), 'MainActivity.kt must define TabIsland');
    assert.ok(mainKt.includes('data class ClosedTabRecord('), 'MainActivity.kt must define ClosedTabRecord');
    assert.ok(mainKt.includes('modula_history.json'), 'MainActivity.kt must persist browsing history');
    assert.ok(mainKt.includes('reopenLastClosedTab('), 'MainActivity.kt must support reopening closed tabs');
    assert.ok(mainKt.includes('moveTab('), 'MainActivity.kt must support tab reordering');
    assert.ok(mainKt.includes('togglePinTab('), 'MainActivity.kt must support pinning tabs');
    assert.ok(mainKt.includes('createIslandForTab('), 'MainActivity.kt must support Tab Islands');
    assert.ok(mainKt.includes('toggleIslandCollapse('), 'MainActivity.kt must support collapsing Tab Islands');
    assert.ok(
      mainKt.includes('downloadAndInstallNativeApkUpdate('),
      'MainActivity.kt must support direct in-place APK download and install'
    );
    assert.equal(
      mainKt.includes('installedModulesMap'),
      false,
      'Fixed bug: MainActivity.kt must not reference undefined installedModulesMap'
    );
    assert.equal(
      mainKt.includes('saveInstalledModules'),
      false,
      'Fixed bug: MainActivity.kt must not reference undefined saveInstalledModules'
    );

    const manifest = await fs.readFile(
      path.join(tmpDir, 'android-build', 'app', 'src', 'main', 'AndroidManifest.xml'),
      'utf8'
    );
    const filePathsXml = await fs.readFile(
      path.join(tmpDir, 'android-build', 'app', 'src', 'main', 'res', 'xml', 'file_paths.xml'),
      'utf8'
    );
    const gradleKts = await fs.readFile(
      path.join(tmpDir, 'android-build', 'app', 'build.gradle.kts'),
      'utf8'
    );
    assert.ok(manifest.includes('REQUEST_INSTALL_PACKAGES'), 'AndroidManifest must declare REQUEST_INSTALL_PACKAGES');
    assert.ok(manifest.includes('androidx.core.content.FileProvider'), 'AndroidManifest must declare FileProvider');
    assert.ok(filePathsXml.includes('<cache-path'), 'file_paths.xml must expose cache-path for APK upgrades');
    assert.ok(gradleKts.includes('MODULA_VERSION_CODE'), 'build.gradle.kts must support monotonic MODULA_VERSION_CODE');
    assert.ok(gradleKts.includes('versionName = "2.2.0"'), 'build.gradle.kts must set versionName 2.2.0');
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('Windows 7+ (64-bit only) & Linux Beta (amd64/arm64/x86 32-bit) matrix, desktop generator, and workflows enforce architecture rules', async () => {
  const { sanitizeBuildConfig } = await import('./apkBuilderServer.ts');
  const {
    generateDesktopProjectFiles,
    getExportArtifactFilename,
    isSupportedPlatformArch,
  } = await import('./desktopGenerator.ts');
  const { generateCloudBuilderKitFiles } = await import('./cloudBuilderKit.ts');
  const fs = await import('node:fs/promises');
  const os = await import('node:os');
  const path = await import('node:path');
  const { spawnSync } = await import('node:child_process');

  // Strict architecture matrix checks
  assert.equal(isSupportedPlatformArch('android', 'universal'), true);
  assert.equal(isSupportedPlatformArch('windows', 'amd64'), true);
  assert.equal(isSupportedPlatformArch('windows', 'arm64'), true);
  assert.equal(isSupportedPlatformArch('windows', 'x86'), false, '32-bit Windows MUST be rejected');
  assert.equal(isSupportedPlatformArch('linux', 'amd64'), true);
  assert.equal(isSupportedPlatformArch('linux', 'arm64'), true);
  assert.equal(isSupportedPlatformArch('linux', 'x86'), true, '32-bit Linux Beta MUST be allowed');

  // sanitizeBuildConfig enforces matrix
  const win32 = sanitizeBuildConfig({
    ...DEFAULT_BROWSER_CONFIG,
    targetPlatform: 'windows',
    targetArch: 'x86',
  });
  assert.equal(win32.ok, false, 'sanitizeBuildConfig must reject 32-bit Windows');

  for (const [platform, arch] of [
    ['android', 'universal'],
    ['windows', 'amd64'],
    ['windows', 'arm64'],
    ['linux', 'amd64'],
    ['linux', 'arm64'],
    ['linux', 'x86'],
  ] as const) {
    const res = sanitizeBuildConfig({
      ...DEFAULT_BROWSER_CONFIG,
      targetPlatform: platform,
      targetArch: arch,
    });
    assert.equal(res.ok, true, `${platform}/${arch} must pass sanitizeBuildConfig`);
    if (res.ok) {
      assert.equal(res.config.targetPlatform, platform);
      assert.equal(res.config.targetArch, arch);
    }
  }

  // Export filenames match platform/arch
  assert.equal(
    getExportArtifactFilename('Modula', 'windows', 'amd64'),
    'modula-win-amd64.exe'
  );
  assert.equal(
    getExportArtifactFilename('Modula', 'windows', 'arm64'),
    'modula-win-arm64.exe'
  );
  assert.equal(
    getExportArtifactFilename('Modula', 'linux', 'x86'),
    'modula-linux-x86-beta.tar.gz'
  );

  // Desktop Electron 22.3.27 generator check
  const winFiles = generateDesktopProjectFiles({
    ...DEFAULT_BROWSER_CONFIG,
    targetPlatform: 'windows',
    targetArch: 'amd64',
  });
  const pkgFile = winFiles.find((f) => f.path === 'package.json');
  const mainJs = winFiles.find((f) => f.path === 'main.js');
  const rendererHtml = winFiles.find((f) => f.path === 'renderer.html');
  const winBat = winFiles.find((f) => f.path === 'build-windows-exe.bat');
  assert.ok(pkgFile && mainJs && rendererHtml && winBat);

  const parsedPkg = JSON.parse(pkgFile.content);
  assert.equal(parsedPkg.devDependencies.electron, '22.3.27', 'Must pin Electron 22.3.27 for Windows 7+ LTS support');
  const winTarget = parsedPkg.build.win.target[0];
  assert.equal(winTarget.target, 'portable', 'Windows build must produce a single runnable portable .exe');
  assert.deepEqual(winTarget.arch, ['x64', 'arm64'], 'Windows build targets must be 64-bit only (no ia32)');
  const linuxTarget = parsedPkg.build.linux.target[0];
  assert.deepEqual(linuxTarget.arch, ['x64', 'arm64', 'ia32'], 'Linux Beta targets must include x64, arm64, and 32-bit ia32');

  assert.ok(mainJs.content.includes('modula:apply-update'), 'Desktop main.js must support in-place OTA updates');
  assert.ok(rendererHtml.content.includes('island-pill'), 'Desktop renderer must include Tab Islands');
  assert.ok(rendererHtml.content.includes('draggable'), 'Desktop renderer must support draggable tabs');
  const emojiPattern = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
  assert.equal(emojiPattern.test(rendererHtml.content), false, 'Desktop renderer must contain ZERO emojis');

  // Verify cloud kit workflows & worker
  const kitFiles = generateCloudBuilderKitFiles();
  const apkWf = kitFiles.find((f) => f.path === '.github/workflows/build-custom-apk.yml');
  const desktopWf = kitFiles.find((f) => f.path === '.github/workflows/build-desktop.yml');
  const desktopGen = kitFiles.find((f) => f.path === 'scripts/generate-desktop.mjs');
  const worker = kitFiles.find((f) => f.path === 'cloudflare-worker/worker.js');
  assert.ok(apkWf && desktopWf && desktopGen && worker);

  assert.ok(apkWf.content.includes('actions/cache@v4'), 'Android workflow must cache persistent signing keystore');
  assert.ok(apkWf.content.includes('MODULA_VERSION_CODE'), 'Android workflow must set monotonic versionCode');
  assert.ok(desktopWf.content.includes('windows-latest'), 'Desktop workflow must build Windows on windows-latest');
  assert.ok(desktopWf.content.includes('--win portable'), 'Desktop workflow must compile single-file Windows portable .exe');
  assert.ok(desktopWf.content.includes('ubuntu-latest'), 'Desktop workflow must build Linux Beta on ubuntu-latest');
  assert.ok(worker.content.includes('/latest-apk'), 'Worker must expose /latest-apk for in-place APK upgrades');
  assert.ok(worker.content.includes('/latest-exe'), 'Worker must expose /latest-exe for in-place Windows .exe upgrades');
  assert.ok(worker.content.includes('application/vnd.microsoft.portable-executable'), 'Worker must serve .exe with PE MIME type');
  assert.ok(worker.content.includes('build-desktop.yml'), 'Worker must dispatch build-desktop.yml for Windows/Linux');

  // Actually execute scripts/generate-desktop.mjs for Linux 32-bit Beta and verify rejection of Windows 32-bit
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'modula-desktop-test-'));
  try {
    const outDir = path.join(tmpDir, 'desktop-build');
    const tsxBin = path.resolve(process.cwd(), 'node_modules', '.bin', 'tsx');
    const scriptPath = path.resolve(process.cwd(), 'scripts', 'generate-desktop.mjs');

    const linux32Cfg = Buffer.from(
      JSON.stringify({ ...DEFAULT_BROWSER_CONFIG, targetPlatform: 'linux', targetArch: 'x86' }),
      'utf8'
    ).toString('base64');
    const okRun = spawnSync(tsxBin, [scriptPath], {
      cwd: process.cwd(),
      env: { ...process.env, CONFIG_B64: linux32Cfg, OUT_DIR: outDir },
      encoding: 'utf8',
    });
    assert.equal(okRun.status, 0, `generate-desktop.mjs failed for linux/x86: ${okRun.stderr}`);

    const genPkg = JSON.parse(await fs.readFile(path.join(outDir, 'package.json'), 'utf8'));
    assert.equal(genPkg.devDependencies.electron, '22.3.27');
    const genName = (await fs.readFile(path.join(outDir, '.desktop-filename'), 'utf8')).trim();
    assert.equal(genName, 'modula-linux-x86-beta.tar.gz');

    const win32Cfg = Buffer.from(
      JSON.stringify({ ...DEFAULT_BROWSER_CONFIG, targetPlatform: 'windows', targetArch: 'x86' }),
      'utf8'
    ).toString('base64');
    const badRun = spawnSync(tsxBin, [scriptPath], {
      cwd: process.cwd(),
      env: { ...process.env, CONFIG_B64: win32Cfg, OUT_DIR: outDir },
      encoding: 'utf8',
    });
    assert.notEqual(badRun.status, 0, 'generate-desktop.mjs must refuse 32-bit Windows builds');
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});






