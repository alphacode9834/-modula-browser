import { useEffect, useMemo, useState } from 'react';
import { Code2, Gauge, Layers, Monitor, Sliders, Smartphone, Terminal } from 'lucide-react';
import { ApkCodePanel, type HostBuilderStatus } from './components/ApkCodePanel';
import { BenchmarkPanel } from './components/BenchmarkPanel';
import { CustomizePanel } from './components/CustomizePanel';
import { ExportPhoneModal, type ExportModalPhase } from './components/ExportPhoneModal';
import { LiveBrowserPreview } from './components/LiveBrowserPreview';
import { ModulesPanel } from './components/ModulesPanel';
import { PerformanceStrip } from './components/PerformanceStrip';
import { TopBar } from './components/TopBar';
import {
  AdSpaceSlot,
  AnnouncementBar,
  TimedSitePopup,
} from './components/SitePromoSurfaces';
import { DEFAULT_BROWSER_CONFIG, createEnabledMap } from './data/modules';
import type {
  BrowserConfig,
  ModuleId,
  PresetId,
  StudioView,
  TargetArch,
  TargetPlatform,
} from './types/browser';
import { generateAndroidProjectFiles } from './utils/apkGenerator';
import {
  generateDesktopProjectFiles,
  getDefaultArchForPlatform,
  getExportArtifactFilename,
  PLATFORM_TARGETS,
  resolvePlatformTarget,
} from './utils/desktopGenerator';
import {
  applyPreset,
  calculateMetrics,
  detectActivePreset,
  validateConfig,
} from './utils/browserEngine';
import { createZipBlob } from './utils/zipBuilder';
import { isValidCloudBuilderUrl } from './utils/cloudBuilderKit';
import { DEFAULT_REGISTRY_BASE_URL, DEFAULT_SITE_CONFIG, type SiteConfig } from './utils/onlineRegistry';

const STORAGE_KEY = 'modula_browser_studio_config_v1';
const CLOUD_URL_STORAGE_KEY = 'modula_cloud_builder_url_v1';

function loadInitialCloudBuilderUrl(): string {
  try {
    const meta = document
      .querySelector('meta[name="modula-cloud-builder-url"]')
      ?.getAttribute('content')
      ?.trim();
    if (meta && isValidCloudBuilderUrl(meta)) {
      return meta.replace(/\/+$/, '');
    }
    const saved = window.localStorage.getItem(CLOUD_URL_STORAGE_KEY)?.trim();
    if (saved && isValidCloudBuilderUrl(saved)) {
      return saved.replace(/\/+$/, '');
    }
  } catch {
    // Ignore storage errors
  }
  return DEFAULT_REGISTRY_BASE_URL;
}

function loadIsPublicMode(): boolean {
  try {
    const meta = document
      .querySelector('meta[name="modula-public-mode"]')
      ?.getAttribute('content')
      ?.trim()
      .toLowerCase();
    return meta === 'true';
  } catch {
    return false;
  }
}

function loadSavedConfig(): BrowserConfig {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_BROWSER_CONFIG;
    const parsed = JSON.parse(raw) as Partial<BrowserConfig>;
    return {
      ...DEFAULT_BROWSER_CONFIG,
      ...parsed,
      enabledModules: {
        ...DEFAULT_BROWSER_CONFIG.enabledModules,
        ...(parsed.enabledModules ?? {}),
      },
      shortcuts:
        Array.isArray(parsed.shortcuts) && parsed.shortcuts.length > 0
          ? parsed.shortcuts
          : DEFAULT_BROWSER_CONFIG.shortcuts,
    };
  } catch {
    return DEFAULT_BROWSER_CONFIG;
  }
}

export default function App() {
  const [config, setConfig] = useState<BrowserConfig>(loadSavedConfig);
  const [activeView, setActiveView] = useState<StudioView>('modules');
  const [mobilePane, setMobilePane] = useState<'studio' | 'preview'>('studio');
  const [isFullscreenPreview, setIsFullscreenPreview] = useState(false);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [builderStatus, setBuilderStatus] = useState<HostBuilderStatus | null>(null);
  const [isBuildingApk, setIsBuildingApk] = useState(false);
  const [buildError, setBuildError] = useState<string | null>(null);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exportModalPhase, setExportModalPhase] = useState<ExportModalPhase>('guide');
  const [lastBuildMs, setLastBuildMs] = useState<number | null>(null);
  const [buildStatusText, setBuildStatusText] = useState<string | null>(null);
  const [cloudBuilderUrl, setCloudBuilderUrl] = useState<string>(loadInitialCloudBuilderUrl);
  const isPublicMode = useMemo(() => loadIsPublicMode(), []);
  const [siteConfig, setSiteConfig] = useState<SiteConfig>(DEFAULT_SITE_CONFIG);

  const handleUpdateCloudBuilderUrl = (nextUrl: string) => {
    const cleaned = nextUrl.trim().replace(/\/+$/, '');
    setCloudBuilderUrl(cleaned);
    try {
      if (cleaned) {
        window.localStorage.setItem(CLOUD_URL_STORAGE_KEY, cleaned);
      } else {
        window.localStorage.removeItem(CLOUD_URL_STORAGE_KEY);
      }
    } catch {
      // Storage unavailable
    }
  };

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
    } catch {
      // Storage quota or private mode
    }
  }, [config]);

  const isStandaloneHtml =
    typeof window !== 'undefined' && window.location.protocol === 'file:';

  useEffect(() => {
    if (isStandaloneHtml) return;
    let active = true;
    fetch('/api/builder-status')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: HostBuilderStatus | null) => {
        if (active && data) {
          setBuilderStatus(data);
        }
      })
      .catch(() => {
        // Running as standalone HTML or static preview
      });
    return () => {
      active = false;
    };
  }, [isStandaloneHtml]);

  useEffect(() => {
    let active = true;
    const host = typeof window !== 'undefined' ? window.location.hostname.toLowerCase() : '';
    const isStaticHost =
      isStandaloneHtml ||
      isPublicMode ||
      host.endsWith('.github.io') ||
      host.endsWith('.bonto.page') ||
      host.endsWith('.pages.dev');
    const endpoint = isStaticHost
      ? cloudBuilderUrl
        ? `${cloudBuilderUrl}/registry/site-config`
        : ''
      : '/api/registry/site-config';
    if (!endpoint) return;
    fetch(endpoint, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: SiteConfig | null) => {
        if (active && data && data.announcementBar) {
          setSiteConfig(data);
        }
      })
      .catch(() => {
        // Keep default site promo configuration
      });
    return () => {
      active = false;
    };
  }, [cloudBuilderUrl, isPublicMode, isStandaloneHtml]);

  const metrics = useMemo(
    () => calculateMetrics(config.enabledModules),
    [config.enabledModules]
  );

  const activePreset = useMemo(
    () => detectActivePreset(config.enabledModules),
    [config.enabledModules]
  );

  const validation = useMemo(() => validateConfig(config), [config]);

  const currentTarget = useMemo(() => resolvePlatformTarget(config), [config]);
  const isDesktopTarget = config.targetPlatform === 'windows' || config.targetPlatform === 'linux';

  const apkFilename = useMemo(() => getExportArtifactFilename(config), [config]);

  const zipFilename = useMemo(() => {
    const slug = (config.appName.trim() || 'modula')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'modula';
    if (config.targetPlatform === 'windows') {
      return `${slug}-win-${currentTarget.arch}-desktop-project.zip`;
    }
    if (config.targetPlatform === 'linux') {
      return `${slug}-linux-${currentTarget.arch}-beta-project.zip`;
    }
    return `${slug}-android-apk-project.zip`;
  }, [config.appName, config.targetPlatform, currentTarget.arch]);

  const handleToggleModule = (id: ModuleId) => {
    setConfig((prev) => ({
      ...prev,
      enabledModules: {
        ...prev.enabledModules,
        [id]: !prev.enabledModules[id],
      },
    }));
  };

  const handleEnableModule = (id: ModuleId) => {
    setConfig((prev) => ({
      ...prev,
      enabledModules: {
        ...prev.enabledModules,
        [id]: true,
      },
    }));
  };

  const handleDisableModule = (id: ModuleId) => {
    setConfig((prev) => ({
      ...prev,
      enabledModules: {
        ...prev.enabledModules,
        [id]: false,
      },
    }));
  };

  const handleApplyPreset = (presetId: PresetId) => {
    setConfig((prev) => applyPreset(prev, presetId));
  };

  const handleDisableAllOptional = () => {
    setConfig((prev) => ({
      ...prev,
      enabledModules: createEnabledMap([]),
    }));
  };

  const handleUpdateConfig = (patch: Partial<BrowserConfig>) => {
    setConfig((prev) => ({ ...prev, ...patch }));
  };

  const handleSelectTargetPlatform = (platform: TargetPlatform, arch: TargetArch) => {
    setConfig((prev) => ({
      ...prev,
      targetPlatform: platform,
      targetArch: arch,
    }));
  };

  const handleExportZipFallback = () => {
    if (!validation.valid) {
      setActiveView('customize');
      setMobilePane('studio');
      setExportNotice('Fix the app name or package ID before exporting.');
      window.setTimeout(() => setExportNotice(null), 3500);
      return;
    }

    const files = isDesktopTarget
      ? generateDesktopProjectFiles(config)
      : generateAndroidProjectFiles(config);
    const blob = createZipBlob(files);

    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = zipFilename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);

    setExportModalPhase('zip-ready');
    setExportModalOpen(true);
    setExportNotice(`Downloaded ${zipFilename} (${currentTarget.shortLabel} · ${metrics.enabledCount} active modules).`);
    window.setTimeout(() => setExportNotice(null), 4500);
  };

  const handleBuildApkViaCloud = async (workerBaseUrl: string) => {
    const startedAt = Date.now();
    const isWin = config.targetPlatform === 'windows';
    const isLin = config.targetPlatform === 'linux';
    const buildLabel = isWin
      ? `Windows 7+ portable .exe (${currentTarget.arch.toUpperCase()})`
      : isLin
        ? `Linux Beta (${currentTarget.arch})`
        : 'Android APK';

    setBuildError(null);
    setLastBuildMs(null);
    setIsBuildingApk(true);
    setBuildStatusText(`Starting free cloud ${buildLabel} build on GitHub Actions...`);
    setExportModalPhase('compiling');
    setExportModalOpen(true);

    try {
      const startRes = await fetch(`${workerBaseUrl}/build`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(config),
      });

      const startData = (await startRes.json().catch(() => ({}))) as {
        buildId?: string;
        error?: string;
      };
      if (!startRes.ok || !startData.buildId) {
        throw new Error(startData.error || `Cloud builder returned HTTP ${startRes.status}`);
      }

      const buildId = startData.buildId;
      const deadline = Date.now() + 10 * 60 * 1000;

      while (Date.now() < deadline) {
        const elapsedSec = Math.round((Date.now() - startedAt) / 1000);
        const statusRes = await fetch(`${workerBaseUrl}/status/${buildId}`);
        const statusData = (await statusRes.json().catch(() => ({}))) as {
          status?: string;
          downloadReady?: boolean;
          apkName?: string;
          assetName?: string;
          error?: string;
        };

        if (statusData.status === 'failed') {
          throw new Error(statusData.error || `Cloud ${buildLabel} build failed on GitHub Actions.`);
        }

        if (statusData.downloadReady) {
          setBuildStatusText(`Downloading compiled ${apkFilename}...`);
          const dlRes = await fetch(`${workerBaseUrl}/download/${buildId}`);
          if (!dlRes.ok) {
            throw new Error(`Failed to download compiled ${apkFilename} from cloud builder.`);
          }
          const blob = await dlRes.blob();
          const url = URL.createObjectURL(blob);
          const link = document.createElement('a');
          link.href = url;
          link.download = statusData.assetName || apkFilename;
          document.body.appendChild(link);
          link.click();
          link.remove();
          window.setTimeout(() => URL.revokeObjectURL(url), 1000);

          setLastBuildMs(Date.now() - startedAt);
          setBuildStatusText(null);
          setExportModalPhase('apk-ready');
          setExportModalOpen(true);
          return;
        }

        if (statusData.status === 'in_progress') {
          setBuildStatusText(
            isWin
              ? `Compiling portable ${apkFilename} on Windows runner (${elapsedSec}s)...`
              : isLin
                ? `Packaging Linux Beta ${apkFilename} (${elapsedSec}s)...`
                : `Compiling & signing ${apkFilename} with Gradle + R8 (${elapsedSec}s)...`
          );
        } else if (statusData.status === 'finalizing') {
          setBuildStatusText(`Publishing ${apkFilename} to release (${elapsedSec}s)...`);
        } else {
          setBuildStatusText(`Queued ${buildLabel} on GitHub Actions (${elapsedSec}s)...`);
        }

        await new Promise((r) => window.setTimeout(r, 4000));
      }

      throw new Error(`Cloud ${buildLabel} build timed out after 10 minutes. Check your GitHub Actions tab.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : `Cloud ${buildLabel} build failed.`;
      setBuildError(msg);
      setBuildStatusText(null);
      setExportModalPhase('error');
      setExportModalOpen(true);
    } finally {
      setIsBuildingApk(false);
    }
  };

  const handleBuildApkOnServer = async () => {
    if (!validation.valid) {
      setActiveView('customize');
      setMobilePane('studio');
      setExportNotice('Fix the app name or Android package ID before exporting.');
      window.setTimeout(() => setExportNotice(null), 3500);
      return;
    }

    // 1. If Android target and local Ubuntu server has Android SDK ready, compile directly on host
    if (!isDesktopTarget && !isStandaloneHtml && builderStatus?.canBuildApk) {
      setBuildError(null);
      setLastBuildMs(null);
      setIsBuildingApk(true);
      setBuildStatusText(`Compiling ${apkFilename} on Ubuntu server...`);
      setExportModalPhase('compiling');
      setExportModalOpen(true);

      try {
        const response = await fetch('/api/build-apk', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(config),
        });

        if (!response.ok) {
          const errPayload = (await response.json().catch(() => ({}))) as {
            error?: string;
          };
          const msg = errPayload.error || 'APK compilation failed on the build server.';
          setBuildError(msg);
          setBuildStatusText(null);
          setExportModalPhase('error');
          setExportModalOpen(true);
          return;
        }

        const blob = await response.blob();
        const buildMsHeader = response.headers.get('X-Modula-Build-Ms');
        const parsedMs = buildMsHeader ? Number(buildMsHeader) : null;
        setLastBuildMs(parsedMs && Number.isFinite(parsedMs) ? parsedMs : null);

        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = apkFilename;
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);

        setBuildStatusText(null);
        setExportModalPhase('apk-ready');
        setExportModalOpen(true);
      } catch {
        handleExportZipFallback();
      } finally {
        setIsBuildingApk(false);
      }
      return;
    }

    // 2. If user connected a free Cloudflare + GitHub Actions Cloud Builder, build real signed .apk automatically!
    if (isValidCloudBuilderUrl(cloudBuilderUrl)) {
      await handleBuildApkViaCloud(cloudBuilderUrl);
      return;
    }

    // 3. Otherwise export the complete APK project ZIP and open the phone instructions popup
    handleExportZipFallback();
  };

  const headerAdSpace = siteConfig.adSpaces.find((s) => s.placement === 'header-strip');
  const sidebarAdSpace = siteConfig.adSpaces.find((s) => s.placement === 'sidebar-card');
  const footerAdSpace = siteConfig.adSpaces.find((s) => s.placement === 'footer-banner');

  return (
    <div id="top" className="min-h-screen bg-[#F7F8FA] text-[#0F172A] flex flex-col">
      <AnnouncementBar bar={siteConfig.announcementBar} />

      <TopBar
        activeView={activeView}
        onSelectView={(view) => {
          setActiveView(view);
          setMobilePane('studio');
        }}
        onExportApk={handleBuildApkOnServer}
        isBuildingApk={isBuildingApk}
        apkFilename={apkFilename}
      />

      {siteConfig.maintenanceMode && (
        <div
          role="status"
          className="bg-[#FFFBEB] border-b border-[#FDE68A] text-[#92400E] text-xs font-medium py-2 px-4 text-center"
        >
          Scheduled maintenance in progress — live preview stays available while cloud builds update.
        </div>
      )}

      {/* Export Status Notification */}
      {exportNotice && (
        <div
          role="status"
          className="bg-[#0F172A] text-white text-xs py-2.5 px-4 text-center"
        >
          {exportNotice}
        </div>
      )}

      {/* Main Desktop 2-Column Workbench */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 pt-5 pb-24 lg:pb-12">
        {/* Studio Page Heading & Multi-Platform Target Strip */}
        <div className="mb-4 flex flex-col xl:flex-row xl:items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl sm:text-[28px] font-bold tracking-tight text-[#0F172A] [text-wrap:balance]">
              Build your modular Chromium browser
            </h1>
            <p className="text-sm text-[#475569] mt-1 max-w-2xl">
              Toggle modules, group tabs into Tab Islands, drag to reorder, and build{' '}
              <code className="font-mono text-[#0F172A]">{apkFilename}</code> for Android, Windows 7+ (64-bit), or Linux (Beta) with in-place updates.
            </p>
          </div>

          {/* Crisp Target OS + Arch Quick Switcher */}
          <div className="flex flex-wrap items-center gap-2 bg-white border border-[#E4E7EC] rounded-xl p-1.5 shadow-xs self-start xl:self-auto">
            {(
              [
                { id: 'android' as TargetPlatform, label: 'Android', icon: Smartphone, beta: false },
                { id: 'windows' as TargetPlatform, label: 'Windows 7+', icon: Monitor, beta: false },
                { id: 'linux' as TargetPlatform, label: 'Linux', icon: Terminal, beta: true },
              ]
            ).map((os) => {
              const Icon = os.icon;
              const active = config.targetPlatform === os.id;
              return (
                <button
                  key={os.id}
                  type="button"
                  data-testid={`studio-os-${os.id}`}
                  onClick={() => handleSelectTargetPlatform(os.id, getDefaultArchForPlatform(os.id))}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    active
                      ? 'bg-[#0F172A] text-white shadow-xs'
                      : 'text-[#475569] hover:text-[#0F172A] hover:bg-[#F8FAFC]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{os.label}</span>
                  {os.beta && (
                    <span
                      className={`text-[9px] font-bold uppercase px-1 py-0.25 rounded ${
                        active ? 'bg-[#F59E0B] text-[#0F172A]' : 'bg-[#FEF3C7] text-[#92400E]'
                      }`}
                    >
                      Beta
                    </span>
                  )}
                </button>
              );
            })}

            {config.targetPlatform !== 'android' && (
              <div className="flex items-center gap-1 pl-1.5 ml-0.5 border-l border-[#E4E7EC]">
                {PLATFORM_TARGETS.filter((t) => t.platform === config.targetPlatform).map((t) => {
                  const active = currentTarget.arch === t.arch;
                  return (
                    <button
                      key={t.arch}
                      type="button"
                      data-testid={`studio-arch-${t.platform}-${t.arch}`}
                      onClick={() => handleSelectTargetPlatform(t.platform, t.arch)}
                      className={`px-2 py-1 rounded-md text-[11px] font-mono transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#2563EB] text-white font-semibold'
                          : 'text-[#475569] hover:bg-[#F1F5F9]'
                      }`}
                    >
                      {t.arch === 'x86' ? 'x86 (32-bit)' : t.arch.toUpperCase()}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Full-Width Live Performance Metrics Strip */}
        <div className="mb-5">
          <PerformanceStrip metrics={metrics} />
        </div>

        {headerAdSpace && headerAdSpace.enabled && (
          <div className="mb-5">
            <AdSpaceSlot space={headerAdSpace} />
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Workspace Column */}
          <div
            className={`lg:col-span-7 xl:col-span-8 ${
              mobilePane === 'preview' ? 'hidden lg:block' : 'block'
            }`}
          >
            {activeView === 'modules' && (
              <ModulesPanel
                enabledModules={config.enabledModules}
                activePreset={activePreset}
                onToggleModule={handleToggleModule}
                onApplyPreset={handleApplyPreset}
                onDisableAllOptional={handleDisableAllOptional}
              />
            )}

            {activeView === 'customize' && (
              <CustomizePanel
                config={config}
                validationErrors={validation.errors}
                onUpdateConfig={handleUpdateConfig}
                onEnableModule={handleEnableModule}
              />
            )}

            {activeView === 'benchmark' && (
              <BenchmarkPanel
                enabledModules={config.enabledModules}
                metrics={metrics}
                onDisableModule={handleDisableModule}
              />
            )}

            {activeView === 'apk-code' && (
              <ApkCodePanel
                config={config}
                metrics={metrics}
                builderStatus={builderStatus}
                isBuildingApk={isBuildingApk}
                apkFilename={apkFilename}
                buildError={buildError}
                cloudBuilderUrl={cloudBuilderUrl}
                isPublicMode={isPublicMode}
                onUpdateCloudBuilderUrl={handleUpdateCloudBuilderUrl}
                onSelectTargetPlatform={handleSelectTargetPlatform}
                onBuildApkOnServer={handleBuildApkOnServer}
                onExportZipFallback={handleExportZipFallback}
                onOpenPhoneGuide={() => {
                  setExportModalPhase('guide');
                  setExportModalOpen(true);
                }}
              />
            )}
          </div>

          {/* Right Sticky Live Browser Device Preview */}
          <aside
            aria-label="Live Android browser device preview"
            className={`lg:col-span-5 xl:col-span-4 lg:sticky lg:top-20 ${
              mobilePane === 'studio' ? 'hidden lg:block' : 'block'
            }`}
          >
            <LiveBrowserPreview
              config={config}
              metrics={metrics}
              isFullscreen={isFullscreenPreview}
              cloudBuilderUrl={cloudBuilderUrl}
              onToggleFullscreen={() => setIsFullscreenPreview((v) => !v)}
              onToggleModule={handleToggleModule}
            />
            {sidebarAdSpace && sidebarAdSpace.enabled && (
              <AdSpaceSlot space={sidebarAdSpace} />
            )}
          </aside>
        </div>

        {footerAdSpace && footerAdSpace.enabled && (
          <div className="mt-8">
            <AdSpaceSlot space={footerAdSpace} />
          </div>
        )}

        <footer className="mt-10 pt-5 border-t border-[#E4E7EC] flex flex-wrap items-center justify-between gap-3 text-xs text-[#64748B]">
          <span>Modula Browser Studio · Modular Chromium Builder</span>
          <div className="flex items-center gap-4">
            <a
              href="https://github.com/alphacode9834"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-[#0F172A] transition-colors"
            >
              GitHub
            </a>
            <a href="./admin.html" className="hover:text-[#0F172A] transition-colors">
              Admin
            </a>
          </div>
        </footer>
      </main>

      {/* Mobile Bottom Navigation Bar (<= 15% viewport height, >= 44px touch hitboxes) */}
      <nav
        aria-label="Mobile workspace navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-white/95 backdrop-blur-md border-t border-[#E4E7EC]"
      >
        <div className="grid grid-cols-5 h-15">
          {(
            [
              { id: 'modules', label: 'Modules', icon: Layers },
              { id: 'customize', label: 'Style', icon: Sliders },
              { id: 'benchmark', label: 'Speed', icon: Gauge },
              { id: 'apk-code', label: 'Builds', icon: Code2 },
            ] as Array<{ id: StudioView; label: string; icon: typeof Layers }>
          ).map((item) => {
            const Icon = item.icon;
            const active = mobilePane === 'studio' && activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveView(item.id);
                  setMobilePane('studio');
                }}
                className={`flex flex-col items-center justify-center min-h-[44px] text-[11px] font-medium cursor-pointer ${
                  active ? 'text-[#2563EB]' : 'text-[#64748B]'
                }`}
              >
                <Icon className="w-5 h-5" aria-hidden="true" />
                <span className="mt-0.5">{item.label}</span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setMobilePane('preview')}
            className={`flex flex-col items-center justify-center min-h-[44px] text-[11px] font-medium cursor-pointer ${
              mobilePane === 'preview' ? 'text-[#2563EB]' : 'text-[#64748B]'
            }`}
          >
            <Smartphone className="w-5 h-5" aria-hidden="true" />
            <span className="mt-0.5">Preview</span>
          </button>
        </div>
      </nav>
      <ExportPhoneModal
        isOpen={exportModalOpen}
        phase={exportModalPhase}
        config={config}
        metrics={metrics}
        apkFilename={apkFilename}
        zipFilename={zipFilename}
        buildMs={lastBuildMs}
        buildStatusText={buildStatusText}
        errorMessage={buildError}
        canBuildApkOnHost={Boolean(builderStatus?.canBuildApk) || isValidCloudBuilderUrl(cloudBuilderUrl)}
        isStandaloneHtml={isStandaloneHtml}
        onClose={() => setExportModalOpen(false)}
        onRetryBuildApk={handleBuildApkOnServer}
        onDownloadZip={handleExportZipFallback}
      />
      <TimedSitePopup popup={siteConfig.popup} />
    </div>
  );
}
