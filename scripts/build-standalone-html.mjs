import esbuild from 'esbuild';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

async function bundleEntry(entryFile) {
  const jsResult = await esbuild.build({
    entryPoints: [entryFile],
    bundle: true,
    minify: true,
    format: 'iife',
    platform: 'browser',
    target: ['chrome110', 'edge110', 'safari16', 'firefox110'],
    jsx: 'automatic',
    write: false,
    define: {
      'process.env.NODE_ENV': '"production"',
    },
    loader: {
      '.css': 'empty',
    },
  });
  return jsResult.outputFiles[0].text.replace(/<\/script>/gi, '<\\/script>');
}

function wrapHtml({ title, description, safeCss, jsCode, safeBuilderUrl, publicMode }) {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="modula-cloud-builder-url" content="${safeBuilderUrl}" />
    <meta name="modula-public-mode" content="${publicMode}" />
    <title>${title}</title>
    <meta name="description" content="${description}" />
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:wght@500;600;700&family=JetBrains+Mono:wght@400;500;600&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap" rel="stylesheet" />
    <style>${safeCss}</style>
  </head>
  <body class="bg-[#F7F8FA] text-[#0F172A] antialiased selection:bg-[#2563EB]/15 selection:text-[#1D4ED8]">
    <div id="root"></div>
    <script>${jsCode}</script>
  </body>
</html>
`;
}

async function buildStandaloneHtml() {
  const distAssetsDir = path.join(ROOT, 'dist', 'assets');
  const assetFiles = await fs.readdir(distAssetsDir);
  const cssFiles = assetFiles.filter((f) => f.endsWith('.css'));
  if (cssFiles.length === 0) {
    throw new Error('No compiled CSS found in dist/assets. Run "npm run build" first.');
  }

  const cssParts = await Promise.all(
    cssFiles.map((f) => fs.readFile(path.join(distAssetsDir, f), 'utf8'))
  );
  const safeCss = cssParts.join('\n').replace(/<\/style>/gi, '<\\/style>');

  const rawBuilderUrl = (process.env.MODULA_CLOUD_BUILDER_URL || '').trim();
  const safeBuilderUrl = /^https:\/\/[^\s"'<>]+$/.test(rawBuilderUrl) ? rawBuilderUrl : '';
  const publicMode = process.env.MODULA_PUBLIC_MODE === 'true' ? 'true' : 'false';

  const [mainJs, adminJs] = await Promise.all([
    bundleEntry(path.join(ROOT, 'src', 'main.tsx')),
    bundleEntry(path.join(ROOT, 'src', 'admin', 'adminMain.tsx')),
  ]);

  const studioHtml = wrapHtml({
    title: 'Modula Browser Studio — Build Your Modular Chromium Browser',
    description:
      'Standalone Modula Browser Studio. Customize your modular Chromium browser, browse Chrome Web Store extensions, and export a signed Android APK directly from your browser.',
    safeCss,
    jsCode: mainJs,
    safeBuilderUrl,
    publicMode,
  });

  const adminHtml = wrapHtml({
    title: 'Modula Admin Control Center',
    description:
      'PIN-protected Admin Control Center for Modula Browser Studio Cloudflare Worker, GitHub Pages site, OTA updates, Chrome Web Store extensions, and site promo spaces.',
    safeCss,
    jsCode: adminJs,
    safeBuilderUrl,
    publicMode,
  });

  await fs.mkdir(path.join(ROOT, 'public'), { recursive: true });
  await fs.writeFile(path.join(ROOT, 'public', 'modula-studio.html'), studioHtml, 'utf8');
  await fs.writeFile(path.join(ROOT, 'dist', 'modula-studio.html'), studioHtml, 'utf8');
  await fs.writeFile(path.join(ROOT, 'public', 'admin.html'), adminHtml, 'utf8');
  await fs.writeFile(path.join(ROOT, 'dist', 'admin.html'), adminHtml, 'utf8');

  const studioKb = (Buffer.byteLength(studioHtml, 'utf8') / 1024).toFixed(1);
  const adminKb = (Buffer.byteLength(adminHtml, 'utf8') / 1024).toFixed(1);
  console.log(
    `Built standalone HTML files: public/modula-studio.html (${studioKb} KB), public/admin.html (${adminKb} KB)`
  );
}

buildStandaloneHtml().catch((err) => {
  console.error(err);
  process.exit(1);
});
