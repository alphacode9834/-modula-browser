import fs from 'node:fs/promises';
import path from 'node:path';
import { generateCloudBuilderKitFiles } from '../src/utils/cloudBuilderKit.ts';

const SYNC_PATHS = new Set([
  '.github/workflows/build-custom-apk.yml',
  '.github/workflows/build-desktop.yml',
  'scripts/generate-project.mjs',
  'scripts/generate-desktop.mjs',
  'cloudflare-worker/worker.js',
  'wrangler.toml',
]);

async function main() {
  const root = path.resolve(process.cwd());
  const files = generateCloudBuilderKitFiles().filter((f) => SYNC_PATHS.has(f.path));

  for (const file of files) {
    const dest = path.resolve(root, file.path);
    if (!dest.startsWith(root + path.sep)) {
      throw new Error(`Refusing to write outside repo root: ${file.path}`);
    }
    await fs.mkdir(path.dirname(dest), { recursive: true });
    await fs.writeFile(dest, file.content, 'utf8');
    console.log(`Synced ${file.path} (${(Buffer.byteLength(file.content, 'utf8') / 1024).toFixed(1)} KB)`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
