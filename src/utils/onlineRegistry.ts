import { BROWSER_MODULES, BUILTIN_EXTENSIONS } from '../data/modules.ts';
import type { ExtensionCategory, ModuleCategory, ModuleId } from '../types/browser.ts';

export interface BrowserReleaseUpdate {
  baseVersion: string;
  latestVersion: string;
  releaseName: string;
  sizeKb: number;
  publishedAt: string;
  highlights: string[];
}

export interface RegistryModuleSummary {
  id: ModuleId;
  name: string;
  category: ModuleCategory;
  desc: string;
  version: string;
  latestVersion: string;
  sizeKb: number;
}

export interface RegistryModulePackage extends RegistryModuleSummary {
  script: string;
}

export interface RegistryExtensionSummary {
  id: string;
  name: string;
  category: ExtensionCategory;
  author: string;
  rating: string;
  description: string;
  version: string;
  latestVersion: string;
  sizeKb: number;
}

export interface RegistryExtensionPackage extends RegistryExtensionSummary {
  builtIn: boolean;
  script: string;
}

export interface RegistryManifest {
  release: BrowserReleaseUpdate;
  modules: RegistryModuleSummary[];
  extensions: RegistryExtensionSummary[];
}

export interface StorageSummary {
  installedModulesKb: number;
  installedExtensionsKb: number;
  installedTotalKb: number;
  catalogTotalKb: number;
  savedKb: number;
}

export const DEFAULT_REGISTRY_BASE_URL =
  'https://young-paper-e233modula-apk-builder.wrigglesworthcallum.workers.dev';

export const BROWSER_RELEASE_UPDATE: BrowserReleaseUpdate = {
  baseVersion: '2.0.0',
  latestVersion: '2.1.0',
  releaseName: 'Aurora UI Overhaul',
  sizeKb: 18.4,
  publishedAt: '2026-11-28',
  highlights: [
    'Floating frosted-glass omnibox bar with crisp elevation & thumb-friendly dock',
    'Redesigned Start Page with ambient accent glow, glass search bar & tactile cards',
    'Refined pill tab strip, softer card surfaces & clearer typographic hierarchy',
    'On-demand online module & extension fetching that keeps device storage lean',
  ],
};

function utf8ByteLength(str: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str).length;
  }
  return str.length;
}

export function calculateModuleSizeKb(id: ModuleId): number {
  const mod = BROWSER_MODULES.find((m) => m.id === id);
  if (!mod) return 1.0;
  const payloadBytes = utf8ByteLength(
    JSON.stringify({
      id: mod.id,
      name: mod.name,
      desc: mod.shortDesc,
      script: mod.runtimeScript ?? '',
    })
  );
  // Represent realistic compiled bytecode + runtime script footprint in KB
  const scriptKb = payloadBytes / 1024;
  const baseHookKb = Math.max(1.2, Number((mod.apkMb * 22).toFixed(1)));
  return Number((baseHookKb + scriptKb).toFixed(1));
}

export function calculateExtensionSizeKb(ext: {
  name: string;
  description: string;
  script: string;
}): number {
  const payloadBytes = utf8ByteLength(
    JSON.stringify({
      name: ext.name,
      description: ext.description,
      script: ext.script,
    })
  );
  return Number(Math.max(0.8, payloadBytes / 1024 + 1.4).toFixed(1));
}

export function buildRegistryManifest(): RegistryManifest {
  return {
    release: BROWSER_RELEASE_UPDATE,
    modules: BROWSER_MODULES.map((m) => ({
      id: m.id,
      name: m.name,
      category: m.category,
      desc: m.shortDesc,
      version: m.version,
      latestVersion: m.latestVersion,
      sizeKb: calculateModuleSizeKb(m.id),
    })),
    extensions: BUILTIN_EXTENSIONS.map((ext) => ({
      id: ext.id,
      name: ext.name,
      category: ext.category,
      author: ext.author,
      rating: ext.rating,
      description: ext.description,
      version: ext.version,
      latestVersion: ext.latestVersion,
      sizeKb: calculateExtensionSizeKb(ext),
    })),
  };
}

export function getRegistryModulePackage(id: string): RegistryModulePackage | null {
  const mod = BROWSER_MODULES.find((m) => m.id === id);
  if (!mod) return null;
  return {
    id: mod.id,
    name: mod.name,
    category: mod.category,
    desc: mod.shortDesc,
    version: mod.latestVersion,
    latestVersion: mod.latestVersion,
    sizeKb: calculateModuleSizeKb(mod.id),
    script: mod.runtimeScript ?? '',
  };
}

export function getRegistryExtensionPackage(id: string): RegistryExtensionPackage | null {
  const ext = BUILTIN_EXTENSIONS.find((e) => e.id === id);
  if (!ext) return null;
  return {
    id: ext.id,
    name: ext.name,
    category: ext.category,
    author: ext.author,
    rating: ext.rating,
    description: ext.description,
    version: ext.latestVersion,
    latestVersion: ext.latestVersion,
    builtIn: true,
    sizeKb: calculateExtensionSizeKb(ext),
    script: ext.script,
  };
}

export function calculateStorageSummary(
  enabledModules: Record<ModuleId, boolean>,
  installedExtensions: Array<{ name: string; description: string; script: string }>
): StorageSummary {
  let installedModulesKb = 0;
  let allModulesKb = 0;
  for (const mod of BROWSER_MODULES) {
    const kb = calculateModuleSizeKb(mod.id);
    allModulesKb += kb;
    if (enabledModules[mod.id]) {
      installedModulesKb += kb;
    }
  }

  let allBuiltinExtKb = 0;
  for (const ext of BUILTIN_EXTENSIONS) {
    allBuiltinExtKb += calculateExtensionSizeKb(ext);
  }

  let installedExtensionsKb = 0;
  for (const ext of installedExtensions) {
    installedExtensionsKb += calculateExtensionSizeKb(ext);
  }

  const installedTotalKb = Number((installedModulesKb + installedExtensionsKb).toFixed(1));
  const catalogTotalKb = Number((allModulesKb + allBuiltinExtKb).toFixed(1));
  const savedKb = Number(Math.max(0, catalogTotalKb - installedTotalKb).toFixed(1));

  return {
    installedModulesKb: Number(installedModulesKb.toFixed(1)),
    installedExtensionsKb: Number(installedExtensionsKb.toFixed(1)),
    installedTotalKb,
    catalogTotalKb,
    savedKb,
  };
}
