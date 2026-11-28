import esbuild from 'esbuild';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

async function buildStandaloneHtml() {
  const distAssetsDir = path.join(ROOT, 'dist', 'assets');
  const assetFiles = await fs.readdir(distAssetsDir);
  const cssFile = assetFiles.find((f) => f.endsWith('.css'));
  if (!cssFile) {
    throw new Error('No compiled CSS found in dist/assets. Run "npm run build" first.');
  }

  const cssContent = await fs.readFile(path.join(distAssetsDir, cssFile), 'utf8');

  // Bundle the exact React app into a single browser-ready IIFE so double-clicking on Windows 11 (file://) works with zero CORS issues
  const jsResult = await esbuild.build({
    entryPoints: [path.join(ROOT, 'src', 'main.tsx')],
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

  const jsCode = jsResult.outputFiles[0].text.replace(/<\/script>/gi, '<\\/script>');
  const safeCss = cssContent.replace(/<\/style>/gi, '<\\/style>');
  const rawBuilderUrl = (process.env.MODULA_CLOUD_BUILDER_URL || '').trim();
  const safeBuilderUrl = /^https:\/\/[^\s"'<>]+$/.test(rawBuilderUrl) ? rawBuilderUrl : '';
  const publicMode = process.env.MODULA_PUBLIC_MODE === 'true' ? 'true' : 'false';

  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="modula-cloud-builder-url" content="${safeBuilderUrl}" />
    <meta name="modula-public-mode" content="${publicMode}" />
    <title>Modula Browser Studio — Build Your Modular Chromium Browser</title>
    <meta name="description" content="Standalone Modula Browser Studio. Customize your modular Chromium browser and export a ready-to-build Android APK project directly from your browser." />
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

  await fs.mkdir(path.join(ROOT, 'public'), { recursive: true });
  const outPublic = path.join(ROOT, 'public', 'modula-studio.html');
  const outDist = path.join(ROOT, 'dist', 'modula-studio.html');
  await fs.writeFile(outPublic, html, 'utf8');
  await fs.writeFile(outDist, html, 'utf8');

  const sizeKb = (Buffer.byteLength(html, 'utf8') / 1024).toFixed(1);
  console.log(`Built standalone single-file HTML: public/modula-studio.html (${sizeKb} KB)`);
}

buildStandaloneHtml().catch((err) => {
  console.error(err);
  process.exit(1);
});
