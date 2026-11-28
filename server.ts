import 'dotenv/config';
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
  buildRegistryManifest,
  getRegistryExtensionPackage,
  getRegistryModulePackage,
} from './src/utils/onlineRegistry.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));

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

  // Online Registry endpoints for on-demand module & extension fetching + browser release updates
  app.get('/api/registry/manifest', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(buildRegistryManifest());
  });

  app.get('/api/registry/browser-update', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(BROWSER_RELEASE_UPDATE);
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

  app.get('/api/registry/extensions/:id', (req, res) => {
    const pkg = getRegistryExtensionPackage(req.params.id);
    if (!pkg) {
      res.status(404).json({ error: 'Extension not found in online registry.' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json(pkg);
  });

  app.post('/api/build-apk', async (req, res) => {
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

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    const status = detectUbuntuToolchain();
    console.log(
      `[Modula] Server running on http://0.0.0.0:${PORT} | Ubuntu APK Compiler: ${
        status.canBuildApk ? 'READY' : 'Standby (missing: ' + status.missing.join(', ') + ')'
      }`
    );
  });
}

startServer().catch((err) => {
  console.error('[Modula] Failed to start server:', err);
  process.exit(1);
});
