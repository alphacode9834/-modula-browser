import fs from 'node:fs/promises';
import path from 'node:path';
import {
  generateDesktopProjectFiles,
  getExportArtifactFilename,
  isSupportedPlatformArch,
} from '../src/utils/desktopGenerator.ts';
import { DEFAULT_BROWSER_CONFIG } from '../src/data/modules.ts';

async function writeConfined(baseDir, relPath, content) {
  const resolvedBase = path.resolve(baseDir);
  const cleanRel = relPath.replace(/^\/+/, '');
  const target = path.resolve(resolvedBase, cleanRel);
  if (!target.startsWith(resolvedBase + path.sep)) {
    throw new Error(`Refusing to write outside build dir: ${relPath}`);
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
    throw new Error(`Unsupported desktop target: ${targetPlatform}/${targetArch}`);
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
  await writeConfined(outDir, '.desktop-filename', filename + '\n');
  console.log(`Generated Modula Desktop project (${targetPlatform}/${targetArch}) -> ${outDir} (${filename})`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
