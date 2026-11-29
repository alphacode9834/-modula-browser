import { useMemo, useState } from 'react';
import {
  Check,
  Cloud,
  Copy,
  Cpu,
  Download,
  FileArchive,
  FileCode2,
  Loader2,
  Monitor,
  Server,
  Smartphone,
  Terminal,
} from 'lucide-react';
import type { BrowserConfig, BrowserMetrics, TargetArch, TargetPlatform } from '../types/browser';
import { generateAndroidProjectFiles } from '../utils/apkGenerator';
import {
  generateDesktopProjectFiles,
  getDefaultArchForPlatform,
  PLATFORM_TARGETS,
  resolvePlatformTarget,
} from '../utils/desktopGenerator';
import {
  CLOUDFLARE_WORKER_SOURCE,
  generateCloudBuilderKitFiles,
  isValidCloudBuilderUrl,
} from '../utils/cloudBuilderKit';
import { createZipBlob } from '../utils/zipBuilder';

export interface HostBuilderStatus {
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
  busy?: boolean;
}

interface ApkCodePanelProps {
  config: BrowserConfig;
  metrics: BrowserMetrics;
  builderStatus: HostBuilderStatus | null;
  isBuildingApk: boolean;
  apkFilename: string;
  buildError: string | null;
  cloudBuilderUrl: string;
  isPublicMode?: boolean;
  onUpdateCloudBuilderUrl: (url: string) => void;
  onSelectTargetPlatform: (platform: TargetPlatform, arch: TargetArch) => void;
  onBuildApkOnServer: () => void;
  onExportZipFallback: () => void;
  onOpenPhoneGuide: () => void;
}

const UBUNTU_COMMANDS = `chmod +x setup-ubuntu-builder.sh
./setup-ubuntu-builder.sh
npm run start`;

export function ApkCodePanel({
  config,
  metrics,
  builderStatus,
  isBuildingApk,
  apkFilename,
  buildError,
  cloudBuilderUrl,
  isPublicMode = false,
  onUpdateCloudBuilderUrl,
  onSelectTargetPlatform,
  onBuildApkOnServer,
  onExportZipFallback,
  onOpenPhoneGuide,
}: ApkCodePanelProps) {
  const isDesktopTarget = config.targetPlatform === 'windows' || config.targetPlatform === 'linux';
  const currentTarget = useMemo(() => resolvePlatformTarget(config), [config]);
  const files = useMemo(
    () => (isDesktopTarget ? generateDesktopProjectFiles(config) : generateAndroidProjectFiles(config)),
    [config, isDesktopTarget]
  );
  const [selectedPath, setSelectedPath] = useState<string>(files[1]?.path ?? files[0].path);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [copiedWorker, setCopiedWorker] = useState(false);
  const [downloadingHtml, setDownloadingHtml] = useState(false);
  const [downloadingScript, setDownloadingScript] = useState(false);
  const [workerDraft, setWorkerDraft] = useState(cloudBuilderUrl);
  const [workerTestState, setWorkerTestState] = useState<{
    status: 'idle' | 'testing' | 'ok' | 'error';
    message: string;
  }>({ status: 'idle', message: '' });

  const activeFile = files.find((f) => f.path === selectedPath) ?? files[0];
  const isStandaloneFile =
    typeof window !== 'undefined' && window.location.protocol === 'file:';
  const readyOnHost = Boolean(builderStatus?.canBuildApk);
  const cloudConnected = isValidCloudBuilderUrl(cloudBuilderUrl);

  const triggerBlobDownload = (content: string | Blob, filename: string, mimeType?: string) => {
    const blob = content instanceof Blob ? content : new Blob([content], { type: mimeType || 'text/plain' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleDownloadCloudKit = () => {
    const kitFiles = generateCloudBuilderKitFiles();
    const zipBlob = createZipBlob(kitFiles);
    triggerBlobDownload(zipBlob, 'modula-cloud-builder-kit.zip');
  };

  const handleCopyWorkerCode = async () => {
    try {
      await navigator.clipboard.writeText(CLOUDFLARE_WORKER_SOURCE);
      setCopiedWorker(true);
      window.setTimeout(() => setCopiedWorker(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleSaveAndTestWorker = async () => {
    const cleaned = workerDraft.trim().replace(/\/+$/, '');
    if (!cleaned) {
      onUpdateCloudBuilderUrl('');
      setWorkerTestState({ status: 'idle', message: 'Cloud builder disconnected.' });
      return;
    }
    if (!isValidCloudBuilderUrl(cleaned)) {
      setWorkerTestState({
        status: 'error',
        message: 'Enter a valid https:// Cloudflare Worker URL (e.g. https://modula-apk.yourname.workers.dev).',
      });
      return;
    }

    setWorkerTestState({ status: 'testing', message: 'Checking Worker connection...' });
    try {
      const res = await fetch(`${cleaned}/health`);
      if (!res.ok) {
        throw new Error(`Worker returned HTTP ${res.status}`);
      }
      const data = (await res.json()) as { ok?: boolean; configured?: boolean };
      if (!data.ok) {
        throw new Error('Unexpected response from Worker URL.');
      }
      onUpdateCloudBuilderUrl(cleaned);
      if (data.configured) {
        setWorkerTestState({
          status: 'ok',
          message: 'Connected! Clicking Export will now automatically compile and download signed modula.apk files.',
        });
      } else {
        setWorkerTestState({
          status: 'error',
          message: 'Worker is reachable, but GITHUB_TOKEN or GITHUB_REPO is not set yet in Cloudflare Worker Settings.',
        });
      }
    } catch (err) {
      onUpdateCloudBuilderUrl(cleaned);
      setWorkerTestState({
        status: 'error',
        message: `Saved URL, but test ping failed (${err instanceof Error ? err.message : 'network error'}). Double-check the Worker is deployed.`,
      });
    }
  };

  const handleDownloadStandaloneHtml = async () => {
    if (downloadingHtml) return;
    setDownloadingHtml(true);
    try {
      const res = await fetch('/api/standalone-html', { credentials: 'same-origin' });
      if (!res.ok) throw new Error('Failed to fetch standalone HTML');
      let html = await res.text();
      if (!html.includes('Modula Browser Studio') || !html.includes('<div id="root"></div>')) {
        throw new Error('Unexpected response received');
      }
      // Bake the user's configured Cloudflare Worker URL and clean public visitor mode into the BONTO HTML
      const safeUrl = isValidCloudBuilderUrl(cloudBuilderUrl)
        ? cloudBuilderUrl.trim().replace(/\/+$/, '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
        : '';
      if (safeUrl) {
        html = html.replace(
          /<meta name="modula-cloud-builder-url" content="[^"]*"\s*\/?>/,
          `<meta name="modula-cloud-builder-url" content="${safeUrl}" />`
        );
      }
      html = html.replace(
        /<meta name="modula-public-mode" content="[^"]*"\s*\/?>/,
        `<meta name="modula-public-mode" content="true" />`
      );
      triggerBlobDownload(html, 'modula-studio.html', 'text/html;charset=utf-8');
    } catch {
      // Ignore if offline
    } finally {
      setDownloadingHtml(false);
    }
  };

  const handleDownloadUbuntuScript = async () => {
    if (downloadingScript) return;
    setDownloadingScript(true);
    try {
      const res = await fetch('/api/ubuntu-setup-script', { credentials: 'same-origin' });
      if (!res.ok) throw new Error('Failed to fetch setup script');
      const script = await res.text();
      triggerBlobDownload(script, 'setup-ubuntu-builder.sh', 'text/x-shellscript;charset=utf-8');
    } catch {
      // Ignore if offline
    } finally {
      setDownloadingScript(false);
    }
  };

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(activeFile.content);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleCopyUbuntuCmd = async () => {
    try {
      await navigator.clipboard.writeText(UBUNTU_COMMANDS);
      setCopiedCmd(true);
      window.setTimeout(() => setCopiedCmd(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const archTargetsForPlatform = PLATFORM_TARGETS.filter(
    (t) => t.platform === config.targetPlatform
  );

  return (
    <div className="space-y-6">
      {/* Multi-Platform Target & Architecture Selector */}
      <section
        aria-labelledby="target-platform-heading"
        className="bg-white border border-[#E4E7EC] rounded-xl p-5 space-y-4"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="target-platform-heading" className="text-base font-semibold text-[#0F172A]">
              Target OS &amp; CPU Architecture
            </h2>
            <p className="text-xs text-[#475569] mt-0.5">
              Build for Android, Windows 7+ (64-bit AMD64 &amp; ARM64), or Linux Beta (64-bit AMD64, ARM64 &amp; 32-bit x86). All targets include Tab Islands, draggable tabs, and in-place updates.
            </p>
          </div>
          <span className="font-mono text-xs px-2.5 py-1 rounded-md bg-[#F8FAFC] border border-[#E4E7EC] text-[#0F172A] shrink-0">
            {apkFilename}
          </span>
        </div>

        {/* OS Tabs */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {(
            [
              {
                id: 'android' as TargetPlatform,
                title: 'Android',
                subtitle: 'Android 8.0+ · Signed APK',
                badge: 'Stable',
                icon: Smartphone,
              },
              {
                id: 'windows' as TargetPlatform,
                title: 'Windows (Win 7+)',
                subtitle: '64-bit Portable .exe (No 32-bit)',
                badge: 'Stable',
                icon: Monitor,
              },
              {
                id: 'linux' as TargetPlatform,
                title: 'Linux',
                subtitle: '64-bit & 32-bit x86',
                badge: 'Beta',
                icon: Terminal,
              },
            ]
          ).map((os) => {
            const Icon = os.icon;
            const selected = config.targetPlatform === os.id;
            return (
              <button
                key={os.id}
                type="button"
                data-testid={`select-platform-${os.id}`}
                onClick={() => onSelectTargetPlatform(os.id, getDefaultArchForPlatform(os.id))}
                className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                  selected
                    ? 'border-[#2563EB] bg-[#EFF6FF]/60 ring-1 ring-[#2563EB]/25'
                    : 'border-[#E4E7EC] bg-white hover:border-[#CBD5E1]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Icon
                      className={`w-4 h-4 ${selected ? 'text-[#2563EB]' : 'text-[#64748B]'}`}
                      aria-hidden="true"
                    />
                    <span className="text-sm font-semibold text-[#0F172A]">{os.title}</span>
                  </div>
                  <span
                    className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded ${
                      os.badge === 'Beta'
                        ? 'bg-[#FEF3C7] text-[#92400E] border border-[#FDE68A]'
                        : 'bg-[#F0FDF4] text-[#15803D] border border-[#BBF7D0]'
                    }`}
                  >
                    {os.badge}
                  </span>
                </div>
                <div className="text-[11px] text-[#64748B] mt-1">{os.subtitle}</div>
              </button>
            );
          })}
        </div>

        {/* CPU Architecture Selector */}
        <div className="p-3.5 rounded-lg bg-[#F8FAFC] border border-[#E4E7EC] space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#0F172A] flex items-center gap-1.5">
              <Cpu className="w-3.5 h-3.5 text-[#2563EB]" aria-hidden="true" />
              <span>CPU Architecture ({currentTarget.shortLabel})</span>
            </span>
            <span className="text-[11px] text-[#64748B]">{currentTarget.minOsNote}</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {archTargetsForPlatform.map((target) => {
              const active = currentTarget.arch === target.arch;
              return (
                <button
                  key={`${target.platform}-${target.arch}`}
                  type="button"
                  data-testid={`select-arch-${target.platform}-${target.arch}`}
                  onClick={() => onSelectTargetPlatform(target.platform, target.arch)}
                  className={`px-3 py-1.5 min-h-[36px] rounded-lg border text-xs font-mono transition-all cursor-pointer ${
                    active
                      ? 'bg-[#0F172A] text-white border-[#0F172A] font-semibold'
                      : 'bg-white text-[#334155] border-[#D0D5DD] hover:border-[#94A3B8]'
                  }`}
                >
                  {target.arch === 'universal'
                    ? 'Universal APK (ARM64 + ARMv7 + x86_64)'
                    : target.arch === 'amd64'
                      ? 'AMD64 (64-bit x86_64)'
                      : target.arch === 'arm64'
                        ? 'ARM64 (64-bit)'
                        : 'x86 (32-bit Linux / i386)'}
                </button>
              );
            })}
          </div>
          {config.targetPlatform === 'windows' && (
            <p className="text-[11px] text-[#475569]">
              Windows builds support <strong>Windows 7 SP1 through Windows 11</strong> in <strong>64-bit AMD64 &amp; ARM64</strong> only. 32-bit Windows is intentionally excluded; switch to <strong>Linux (Beta)</strong> for 32-bit x86 builds.
            </p>
          )}
        </div>
      </section>

      {isPublicMode ? (
        /* Clean Public Visitor APK Export Card (no server/setup guides) */
        <section
          aria-labelledby="public-apk-heading"
          className="bg-white border border-[#E4E7EC] rounded-xl p-5 space-y-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="max-w-xl">
              <h2 id="public-apk-heading" className="text-base font-semibold text-[#0F172A]">
                Build Your Custom {apkFilename}
              </h2>
              <p className="text-xs text-[#475569] mt-1 leading-relaxed">
                Compiles your{' '}
                <span className="font-mono tabular-nums font-medium text-[#0F172A]">
                  {metrics.enabledCount}/{metrics.totalCount}
                </span>{' '}
                selected Chromium modules with R8 dead-code stripping into a signed, privacy-hardened{' '}
                <code className="font-mono text-[#0F172A]">{apkFilename}</code> ({currentTarget.minOsNote}) with true in-place updates.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onOpenPhoneGuide}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-medium text-[#0F172A] bg-[#F8FAFC] hover:bg-[#F1F5F9] border border-[#E4E7EC] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Smartphone className="w-4 h-4 text-[#475569]" aria-hidden="true" />
                <span>Install Guide</span>
              </button>
              <button
                type="button"
                onClick={onBuildApkOnServer}
                disabled={isBuildingApk}
                className="inline-flex items-center gap-2 px-4 py-2 min-h-[40px] text-xs font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-70 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isBuildingApk ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Download className="w-4 h-4" aria-hidden="true" />
                )}
                <span>
                  {isBuildingApk ? `Compiling ${apkFilename}...` : `Build & Download ${apkFilename}`}
                </span>
              </button>
            </div>
          </div>

          {buildError && (
            <div
              role="alert"
              className="p-3 rounded-md bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#991B1B] leading-relaxed"
            >
              {buildError}
            </div>
          )}

          <div className="pt-3 border-t border-[#ECEFF3] flex flex-wrap items-center justify-between gap-3 text-xs text-[#64748B]">
            <span>
              Package ID: <code className="font-mono text-[#0F172A]">{config.packageId}</code>
              {' · '}
              {currentTarget.minOsNote}
            </span>
            <button
              type="button"
              onClick={onExportZipFallback}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] text-xs font-medium text-[#334155] hover:text-[#0F172A] bg-[#F8FAFC] hover:bg-[#F1F5F9] border border-[#E4E7EC] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <FileArchive className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Download Source .zip</span>
            </button>
          </div>
        </section>
      ) : (
        <>
          {/* Free Automatic Cloud Builder (GitHub Actions + Cloudflare Workers) */}
          <section
            aria-labelledby="cloud-apk-builder-heading"
            className="bg-white border border-[#E4E7EC] rounded-xl p-5 space-y-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="max-w-xl">
                <div className="flex items-center gap-2">
                  <Cloud className="w-4 h-4 text-[#2563EB] shrink-0" aria-hidden="true" />
                  <h2 id="cloud-apk-builder-heading" className="text-base font-semibold text-[#0F172A]">
                    Free Automatic Cloud Builder (Android, Windows 7+ &amp; Linux Beta)
                  </h2>
                </div>
                <p className="text-xs text-[#475569] mt-1 leading-relaxed">
                  Connect a free <strong>GitHub Actions</strong> repo + <strong>Cloudflare Worker</strong> so anyone can click <strong>Export {apkFilename}</strong> and download a compiled Android <code className="font-mono text-[#0F172A]">.apk</code>, Windows 7+ (64-bit) portable <code className="font-mono text-[#0F172A]">.exe</code>, or Linux Beta package with true in-place updates.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleDownloadCloudKit}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] text-xs font-semibold text-white bg-[#0F172A] hover:bg-[#1E293B] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  <FileArchive className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Download Cloud Builder Kit (.zip)</span>
                </button>
                <button
                  type="button"
                  onClick={handleCopyWorkerCode}
                  className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] text-xs font-medium text-[#0F172A] bg-[#F8FAFC] hover:bg-[#F1F5F9] border border-[#E4E7EC] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  {copiedWorker ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-[#15803D]" aria-hidden="true" />
                      <span>Worker Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Copy Worker Code</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Worker URL input */}
            <div className="p-4 rounded-lg bg-[#F8FAFC] border border-[#E4E7EC] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <label htmlFor="cloud-worker-url" className="font-semibold text-[#0F172A]">
                  Your Cloudflare Worker URL
                </label>
                <span className={`font-medium ${cloudConnected ? 'text-[#15803D]' : 'text-[#64748B]'}`}>
                  {cloudConnected ? 'Auto-APK Cloud Connected' : 'Not connected yet'}
                </span>
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  id="cloud-worker-url"
                  type="url"
                  value={workerDraft}
                  onChange={(e) => setWorkerDraft(e.target.value)}
                  placeholder="https://modula-apk-builder.yourname.workers.dev"
                  className="flex-1 min-h-[40px] px-3 py-2 text-xs font-mono text-[#0F172A] bg-white border border-[#D0D5DD] rounded-lg focus:outline-none focus:border-[#2563EB]"
                />
                <button
                  type="button"
                  onClick={handleSaveAndTestWorker}
                  disabled={workerTestState.status === 'testing'}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 min-h-[40px] text-xs font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {workerTestState.status === 'testing' && (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  )}
                  <span>Save &amp; Test</span>
                </button>
              </div>

              {workerTestState.message && (
                <p
                  className={`text-xs leading-relaxed ${
                    workerTestState.status === 'ok'
                      ? 'text-[#15803D]'
                      : workerTestState.status === 'error'
                        ? 'text-[#B91C1C]'
                        : 'text-[#475569]'
                  }`}
                >
                  {workerTestState.message}
                </p>
              )}

              <ol className="pt-2 border-t border-[#E4E7EC] grid grid-cols-1 md:grid-cols-3 gap-3 text-xs text-[#475569] leading-relaxed">
                <li>
                  <span className="font-mono font-semibold text-[#2563EB]">01.</span> Download the kit above &amp; upload <code className="font-mono text-[#0F172A]">.github/</code> + <code className="font-mono text-[#0F172A]">scripts/</code> to a free GitHub repo.
                </li>
                <li>
                  <span className="font-mono font-semibold text-[#2563EB]">02.</span> Paste the Worker code into a free Cloudflare Worker &amp; add <code className="font-mono text-[#0F172A]">GITHUB_TOKEN</code> + <code className="font-mono text-[#0F172A]">GITHUB_REPO</code> secrets.
                </li>
                <li>
                  <span className="font-mono font-semibold text-[#2563EB]">03.</span> Paste your Worker URL above, click <strong>Save &amp; Test</strong>, then click <strong>Download Public BONTO HTML</strong> below (hides setup guides automatically).
                </li>
              </ol>
            </div>
          </section>

          {/* Ubuntu Direct APK Compiler Section */}
          <section aria-labelledby="ubuntu-apk-heading" className="bg-white border border-[#E4E7EC] rounded-xl p-5 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="max-w-xl">
                <h2 id="ubuntu-apk-heading" className="text-base font-semibold text-[#0F172A]">
                  Ubuntu Direct APK Builder &amp; BONTO Export
                </h2>
                <p className="text-xs text-[#475569] mt-1 leading-relaxed">
                  Download a clean, visitor-ready <code className="font-mono text-[#0F172A]">modula-studio.html</code> for BONTO (with setup guides hidden and your Cloud Builder connected), or host on Ubuntu to compile <code className="font-mono text-[#0F172A]">{apkFilename}</code> locally.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={onOpenPhoneGuide}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-medium text-[#0F172A] bg-[#F8FAFC] hover:bg-[#F1F5F9] border border-[#E4E7EC] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Smartphone className="w-4 h-4 text-[#475569]" aria-hidden="true" />
                  <span>How to Run on Phone</span>
                </button>
                <button
                  type="button"
                  onClick={onBuildApkOnServer}
                  disabled={isBuildingApk}
                  className="inline-flex items-center gap-2 px-4 py-2 min-h-[40px] text-xs font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-70 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {isBuildingApk ? (
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Download className="w-4 h-4" aria-hidden="true" />
                  )}
                  <span>
                    {isBuildingApk ? `Compiling ${apkFilename}...` : `Build & Download ${apkFilename}`}
                  </span>
                </button>
              </div>
            </div>

            {/* Real Host Toolchain Status */}
            <div
              data-testid="ubuntu-toolchain-status"
              className="p-4 rounded-lg bg-[#F8FAFC] border border-[#E4E7EC] space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#0F172A]">
                  <Server className="w-4 h-4 text-[#475569] shrink-0" aria-hidden="true" />
                  <span>
                    Server APK Compiler:{' '}
                    <span className={readyOnHost || cloudConnected ? 'text-[#15803D]' : isStandaloneFile ? 'text-[#2563EB]' : 'text-[#B45309]'}>
                      {cloudConnected
                        ? 'Cloud Auto-APK Ready (GitHub Actions + Cloudflare)'
                        : isStandaloneFile
                          ? 'Standalone HTML Mode (Exports ready-to-build APK project .zip)'
                          : builderStatus === null
                            ? 'Checking server...'
                            : readyOnHost
                              ? 'Ready on this Ubuntu host'
                              : 'Ubuntu Android SDK required on host (or connect Free Cloud Builder above)'}
                    </span>
                  </span>
                </div>
                {builderStatus && (
                  <span className="text-[11px] font-mono text-[#64748B]">
                    {builderStatus.platform}
                  </span>
                )}
              </div>

              {builderStatus && !cloudConnected && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono">
                  <div className="p-2 bg-white border border-[#E4E7EC] rounded-md">
                    <div className="text-[10px] text-[#64748B]">OpenJDK 17</div>
                    <div className={builderStatus.javaAvailable ? 'text-[#15803D] font-medium' : 'text-[#DC2626] font-medium'}>
                      {builderStatus.javaAvailable ? builderStatus.javaVersion || 'Installed' : 'Missing'}
                    </div>
                  </div>
                  <div className="p-2 bg-white border border-[#E4E7EC] rounded-md">
                    <div className="text-[10px] text-[#64748B]">Gradle</div>
                    <div className={builderStatus.gradleAvailable ? 'text-[#15803D] font-medium' : 'text-[#DC2626] font-medium'}>
                      {builderStatus.gradleAvailable ? builderStatus.gradleVersion || 'Installed' : 'Missing'}
                    </div>
                  </div>
                  <div className="p-2 bg-white border border-[#E4E7EC] rounded-md">
                    <div className="text-[10px] text-[#64748B]">Android SDK 35</div>
                    <div className={builderStatus.androidPlatform35Ready ? 'text-[#15803D] font-medium' : 'text-[#DC2626] font-medium'}>
                      {builderStatus.androidPlatform35Ready ? 'Ready' : 'Missing'}
                    </div>
                  </div>
                  <div className="p-2 bg-white border border-[#E4E7EC] rounded-md">
                    <div className="text-[10px] text-[#64748B]">APK Signing</div>
                    <div className={builderStatus.keytoolAvailable ? 'text-[#15803D] font-medium' : 'text-[#DC2626] font-medium'}>
                      {builderStatus.keytoolAvailable ? 'Auto Keystore' : 'Missing'}
                    </div>
                  </div>
                </div>
              )}

              {buildError && (
                <div
                  role="alert"
                  className="p-3 rounded-md bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#991B1B] leading-relaxed"
                >
                  {buildError}
                </div>
              )}
            </div>

            {/* Standalone Public BONTO HTML Download + Ubuntu Setup */}
            <div className="pt-4 border-t border-[#ECEFF3] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-[#0F172A]">
                    Publish Clean Public Page to BONTO
                  </h3>
                  <p className="text-xs text-[#64748B] mt-0.5">
                    Downloads a clean visitor-ready <code className="font-mono text-[#0F172A]">modula-studio.html</code> with all server &amp; Cloud Builder setup guides hidden and your Worker URL baked in.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {!isStandaloneFile && (
                    <button
                      type="button"
                      onClick={handleDownloadStandaloneHtml}
                      disabled={downloadingHtml}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] text-xs font-semibold text-white bg-[#0F172A] hover:bg-[#1E293B] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >
                      {downloadingHtml ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Download className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      <span>{downloadingHtml ? 'Preparing HTML...' : 'Download Public BONTO HTML'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onExportZipFallback}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] text-xs font-medium text-[#0F172A] bg-[#F8FAFC] hover:bg-[#F1F5F9] border border-[#E4E7EC] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <FileArchive className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Download APK Project .zip</span>
                  </button>
                  {!isStandaloneFile && (
                    <button
                      type="button"
                      onClick={handleDownloadUbuntuScript}
                      disabled={downloadingScript}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] text-xs font-medium text-[#475569] hover:text-[#0F172A] bg-white hover:bg-[#F8FAFC] border border-[#E4E7EC] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>setup-ubuntu-builder.sh</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="relative rounded-lg bg-[#0B1120] border border-[#1E293B] overflow-hidden">
                <div className="px-3.5 py-2 bg-[#0F172A] border-b border-[#1E293B] flex items-center justify-between text-[11px]">
                  <span className="font-mono text-[#94A3B8]">Ubuntu 22.04 / 24.04 Terminal</span>
                  <button
                    type="button"
                    onClick={handleCopyUbuntuCmd}
                    className="inline-flex items-center gap-1 text-[#CBD5E1] hover:text-white cursor-pointer"
                  >
                    {copiedCmd ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[#4ADE80]" aria-hidden="true" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Copy Commands</span>
                      </>
                    )}
                  </button>
                </div>
                <pre className="p-3.5 font-mono text-xs text-[#E2E8F0] leading-relaxed overflow-x-auto">
                  <code>{UBUNTU_COMMANDS}</code>
                </pre>
              </div>
            </div>
          </section>
        </>
      )}

      {/* Live Source Code Inspector */}
      <section aria-labelledby="source-inspector-heading" className="bg-white border border-[#E4E7EC] rounded-xl overflow-hidden">
        <div className="p-4 border-b border-[#ECEFF3] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <FileCode2 className="w-4 h-4 text-[#2563EB] shrink-0" aria-hidden="true" />
            <h3 id="source-inspector-heading" className="text-sm font-semibold text-[#0F172A] truncate">
              {isDesktopTarget
                ? `Generated ${currentTarget.shortLabel} Desktop Source Inspector`
                : 'Generated Android Source Inspector'}
            </h3>
          </div>
          <button
            type="button"
            onClick={handleCopyCode}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] text-xs font-medium text-[#334155] hover:text-[#0F172A] bg-[#F8FAFC] hover:bg-[#F1F5F9] border border-[#E4E7EC] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {copiedCode ? (
              <>
                <Check className="w-3.5 h-3.5 text-[#15803D]" aria-hidden="true" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Copy File</span>
              </>
            )}
          </button>
        </div>

        {/* File selector tabs */}
        <div
          role="tablist"
          aria-label="Generated project files"
          className="flex items-center gap-1 px-3 py-2 bg-[#F8FAFC] border-b border-[#ECEFF3] overflow-x-auto no-scrollbar"
        >
          {files.slice(0, 7).map((file) => {
            const fileName = file.path.split('/').pop() || file.path;
            const active = file.path === activeFile.path;
            return (
              <button
                key={file.path}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSelectedPath(file.path)}
                className={`px-3 py-1.5 min-h-[34px] text-xs font-mono rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-white text-[#0F172A] font-semibold border border-[#E4E7EC]'
                    : 'text-[#64748B] hover:text-[#0F172A]'
                }`}
              >
                {fileName}
              </button>
            );
          })}
        </div>

        {/* File path + summary */}
        <div className="px-4 py-2.5 bg-[#0F172A] border-b border-[#1E293B] flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-mono text-[#94A3B8] truncate">{activeFile.path}</span>
          <span className="text-[#CBD5E1]">{activeFile.summary}</span>
        </div>

        {/* Code view */}
        <pre className="p-4 bg-[#0B1120] text-[#E2E8F0] font-mono text-xs leading-relaxed overflow-x-auto max-h-[420px]">
          <code>{activeFile.content}</code>
        </pre>

        <div className="px-4 py-2.5 bg-[#F8FAFC] border-t border-[#ECEFF3] flex items-center gap-2 text-xs text-[#64748B]">
          <Terminal className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>
            {isDesktopTarget
              ? `Electron 22 Chromium LTS packages ${files.length} generated desktop files into ${apkFilename} (${currentTarget.minOsNote}) with in-place OTA updates.`
              : `Gradle compiles ${files.length} generated Android files into a signed ${apkFilename} (~${metrics.apkSizeMb.toFixed(2)} MB) with persistent in-place update signing.`}
          </span>
        </div>
      </section>
    </div>
  );
}
