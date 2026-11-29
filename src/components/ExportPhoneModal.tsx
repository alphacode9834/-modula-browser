import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileArchive,
  Loader2,
  Monitor,
  Smartphone,
  Terminal,
  X,
} from 'lucide-react';
import type { BrowserConfig, BrowserMetrics } from '../types/browser';
import { resolvePlatformTarget } from '../utils/desktopGenerator';

export type ExportModalPhase = 'guide' | 'compiling' | 'apk-ready' | 'zip-ready' | 'error';

type BuildMethodTab = 'cloud' | 'windows' | 'ubuntu';

interface ExportPhoneModalProps {
  isOpen: boolean;
  phase: ExportModalPhase;
  config: BrowserConfig;
  metrics: BrowserMetrics;
  apkFilename: string;
  zipFilename: string;
  buildMs: number | null;
  buildStatusText?: string | null;
  errorMessage: string | null;
  canBuildApkOnHost: boolean;
  isStandaloneHtml: boolean;
  onClose: () => void;
  onRetryBuildApk: () => void;
  onDownloadZip: () => void;
}

const UBUNTU_QUICK_CMDS = `chmod +x setup-ubuntu-builder.sh
./setup-ubuntu-builder.sh
npm run start`;

export function ExportPhoneModal({
  isOpen,
  phase,
  config,
  metrics,
  apkFilename,
  zipFilename,
  buildMs,
  buildStatusText,
  errorMessage,
  canBuildApkOnHost,
  isStandaloneHtml,
  onClose,
  onRetryBuildApk,
  onDownloadZip,
}: ExportPhoneModalProps) {
  const [buildTab, setBuildTab] = useState<BuildMethodTab>('cloud');
  const [copiedUbuntu, setCopiedUbuntu] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleCopyUbuntu = async () => {
    try {
      await navigator.clipboard.writeText(UBUNTU_QUICK_CMDS);
      setCopiedUbuntu(true);
      window.setTimeout(() => setCopiedUbuntu(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleDownloadUbuntuScript = async () => {
    try {
      const res = await fetch('/api/ubuntu-setup-script', { credentials: 'same-origin' });
      if (!res.ok) return;
      const script = await res.text();
      const blob = new Blob([script], { type: 'text/x-shellscript;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'setup-ubuntu-builder.sh';
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      // Ignore if offline
    }
  };

  const targetInfo = resolvePlatformTarget(config);
  const isWindows = config.targetPlatform === 'windows';
  const isLinux = config.targetPlatform === 'linux';
  const isDesktop = isWindows || isLinux;

  const installSteps = isWindows
    ? [
        {
          num: '01',
          title: `Double-click ${apkFilename}`,
          detail: `Your Windows build downloads as a single, ready-to-run .exe for Windows 7 SP1, 8.1, 10, and 11 (64-bit ${targetInfo.arch.toUpperCase()}). No ZIP extraction, scripts, or installer wizard needed.`,
        },
        {
          num: '02',
          title: 'Approve Windows SmartScreen (if prompted)',
          detail:
            'Because custom builds are self-compiled on GitHub Actions without a paid EV certificate, click "More info" → "Run anyway" on the first launch.',
        },
        {
          num: '03',
          title: 'Use Tab Islands & Draggable Tabs',
          detail:
            'Drag tabs to reorder them, click + Island to group tabs into color-coded collapsible islands, and press Ctrl+Shift+T to reopen closed tabs.',
        },
        {
          num: '04',
          title: 'In-Place Updates (No Reinstall)',
          detail:
            'Your profile is stored in %APPDATA%, and Settings → Updates syncs new modules or replaces your build in place while keeping bookmarks, history, and Tab Islands.',
        },
      ]
    : isLinux
      ? [
          {
            num: '01',
            title: `Extract ${apkFilename} (Linux Beta · ${targetInfo.arch})`,
            detail: `Run tar -xzf ${apkFilename} on any ${targetInfo.arch === 'x86' ? '32-bit x86 (i386/ia32)' : targetInfo.arch === 'arm64' ? '64-bit ARM64 (aarch64)' : '64-bit AMD64 (x86_64)'} Linux distribution.`,
          },
          {
            num: '02',
            title: 'Launch Modula Browser',
            detail:
              'Enter the extracted directory and run ./modula-browser (add --no-sandbox only if your kernel restricts unprivileged user namespaces).',
          },
          {
            num: '03',
            title: 'Use Tab Islands & Shields',
            detail:
              'Built on Electron 22 Chromium LTS with draggable tabs, Tab Islands, Ad/Tracker Shield, Cookie Zapper, and 5 color palettes.',
          },
          {
            num: '04',
            title: 'In-Place Beta Updates',
            detail:
              'Settings → Updates pulls new module scripts and hot-updates your Beta build without wiping your Linux profile.',
          },
        ]
      : [
          {
            num: '01',
            title: `Move ${apkFilename} onto your Android phone`,
            detail:
              'Connect your phone to your PC with a USB cable, send the file via Quick Share or Google Drive, or download it straight in your phone browser.',
          },
          {
            num: '02',
            title: `Open your Files app and tap ${apkFilename}`,
            detail:
              'Open the Downloads folder on your Android phone and tap the APK file to start Android’s installer.',
          },
          {
            num: '03',
            title: 'Allow "Install unknown apps" once',
            detail:
              'When Android asks for permission, tap Settings, turn ON "Allow from this source", then tap Back.',
          },
          {
            num: '04',
            title: `Install & update in-place forever`,
            detail: `${config.appName} (${config.packageId}) uses a persistent signing key and FileProvider updater, so future updates upgrade directly over the app without uninstalling.`,
          },
        ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0F172A]/55 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="export-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[90vh] bg-white border border-[#E4E7EC] rounded-xl shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Modal Header */}
        <div className="px-5 py-4 border-b border-[#ECEFF3] flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2
                id="export-modal-title"
                className="font-display text-lg font-bold tracking-tight text-[#0F172A]"
              >
                {phase === 'compiling'
                  ? `Building ${apkFilename}...`
                  : phase === 'apk-ready'
                    ? `${apkFilename} is ready`
                    : phase === 'zip-ready'
                      ? `Exported project for ${targetInfo.shortLabel}`
                      : phase === 'error'
                        ? `Could not compile ${apkFilename}`
                        : `How to install ${apkFilename} (${targetInfo.shortLabel})`}
              </h2>
              {targetInfo.isBeta && (
                <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-[#FEF3C7] text-[#92400E] border border-[#FDE68A]">
                  Beta
                </span>
              )}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#64748B]">
              <span className="font-mono text-[#0F172A]">{targetInfo.label}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {metrics.enabledCount}/{metrics.totalCount} modules
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {isDesktop ? targetInfo.minOsNote : `~${metrics.apkSizeMb.toFixed(2)} MB APK`}
              </span>
              {buildMs !== null && phase === 'apk-ready' && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    built in {(buildMs / 1000).toFixed(1)}s
                  </span>
                </>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close export instructions"
            className="w-9 h-9 inline-flex items-center justify-center rounded-lg text-[#64748B] hover:text-[#0F172A] hover:bg-[#F1F5F9] transition-colors shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-5 space-y-5 overflow-y-auto">
          {/* Status Banner inside Modal */}
          {phase === 'compiling' && (
            <div className="p-4 rounded-lg bg-[#EFF6FF] border border-[#BFDBFE] flex items-start gap-3">
              <Loader2 className="w-5 h-5 text-[#2563EB] animate-spin shrink-0 mt-0.5" aria-hidden="true" />
              <div className="text-xs text-[#1E3A8A] leading-relaxed">
                <div className="font-semibold text-sm text-[#1E3A8A]">
                  {buildStatusText ||
                    (isWindows
                      ? `Compiling portable Windows .exe (${targetInfo.arch.toUpperCase()})`
                      : isLinux
                        ? `Packaging Linux Beta (${targetInfo.arch})`
                        : 'Compiling signed Android APK with Gradle + R8')}
                </div>
                <p className="mt-0.5">
                  {isWindows ? (
                    <>
                      Packaging your custom modules into a single runnable <code className="font-mono">{apkFilename}</code> on GitHub Actions (usually 2–4 minutes). Your <code className="font-mono">.exe</code> download will start automatically as soon as it finishes.
                    </>
                  ) : isLinux ? (
                    <>
                      Packaging your custom modules into <code className="font-mono">{apkFilename}</code> on GitHub Actions (usually 2–4 minutes). Your download will start automatically once ready.
                    </>
                  ) : (
                    <>
                      Stripping disabled modules and signing <code className="font-mono">{apkFilename}</code>. Your download will start automatically as soon as the build finishes (usually 60–120 seconds on GitHub Actions).
                    </>
                  )}
                </p>
              </div>
            </div>
          )}

          {phase === 'apk-ready' && (
            <div className="p-4 rounded-lg bg-[#F0FDF4] border border-[#BBF7D0] flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-[#15803D] shrink-0 mt-0.5" aria-hidden="true" />
              <div className="text-xs text-[#166534] leading-relaxed">
                <div className="font-semibold text-sm text-[#14532D]">
                  {isWindows
                    ? `Portable ${apkFilename} downloaded`
                    : isLinux
                      ? `Linux Beta ${apkFilename} downloaded`
                      : `Signed ${apkFilename} downloaded`}
                </div>
                <p className="mt-0.5">
                  {isWindows ? (
                    <>
                      Check your Downloads folder for <code className="font-mono font-semibold">{apkFilename}</code> and double-click it to launch {config.appName} directly on Windows 7+ (64-bit).
                    </>
                  ) : isLinux ? (
                    <>
                      Check your Downloads folder for <code className="font-mono font-semibold">{apkFilename}</code>, then follow the Linux Beta steps below to launch {config.appName}.
                    </>
                  ) : (
                    <>
                      Check your browser Downloads folder for <code className="font-mono font-semibold">{apkFilename}</code>, then follow the 4 phone steps below to install it on Android.
                    </>
                  )}
                </p>
              </div>
            </div>
          )}

          {phase === 'error' && (
            <div role="alert" className="p-4 rounded-lg bg-[#FEF2F2] border border-[#FECACA] flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-[#DC2626] shrink-0 mt-0.5" aria-hidden="true" />
              <div className="text-xs text-[#991B1B] leading-relaxed">
                <div className="font-semibold text-sm text-[#7F1D1D]">
                  {isWindows
                    ? 'Windows .exe cloud build stopped'
                    : isLinux
                      ? 'Linux Beta cloud build stopped'
                      : 'Direct APK compilation stopped'}
                </div>
                <p className="mt-0.5 whitespace-pre-wrap break-words">
                  {errorMessage || `The build server could not finish compiling ${apkFilename}.`}
                </p>
              </div>
            </div>
          )}

          {(!canBuildApkOnHost && phase !== 'compiling' && phase !== 'apk-ready') && (
            <div className="p-4 rounded-lg bg-[#F8FAFC] border border-[#E4E7EC] space-y-3">
              <div className="text-xs text-[#334155] leading-relaxed">
                <div className="font-semibold text-sm text-[#0F172A]">
                  {phase === 'zip-ready'
                    ? `Downloaded ${zipFilename} — next, compile it into ${apkFilename}`
                    : `Why this browser preview exports ${zipFilename} first`}
                </div>
                <p className="mt-1">
                  Android requires every real <code className="font-mono text-[#0F172A]">.apk</code> to be compiled into binary Dalvik bytecode and signed with the Android SDK (a renamed ZIP will be rejected by Android as a corrupted package). Pick the fastest way below to produce your real signed <code className="font-mono text-[#0F172A]">{apkFilename}</code>:
                </p>
              </div>

              {/* Segmented Build Method Selector */}
              <div
                role="tablist"
                aria-label="Choose how to compile modula.apk"
                className="flex flex-wrap items-center gap-1 p-1 bg-[#EEF2F6] rounded-lg"
              >
                {(
                  [
                    { id: 'cloud', label: 'Free Cloud APK (No Install)' },
                    { id: 'windows', label: 'Windows 11 PC' },
                    { id: 'ubuntu', label: 'Ubuntu Direct .apk' },
                  ] as Array<{ id: BuildMethodTab; label: string }>
                ).map((tab) => {
                  const active = buildTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setBuildTab(tab.id)}
                      className={`px-3 py-1.5 min-h-[34px] text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        active
                          ? 'bg-white text-[#0F172A] shadow-xs font-semibold'
                          : 'text-[#475569] hover:text-[#0F172A]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              {buildTab === 'cloud' && (
                <ol className="space-y-2 text-xs text-[#334155] leading-relaxed pt-1">
                  <li className="flex gap-2.5">
                    <span className="font-mono tabular-nums font-semibold text-[#2563EB] shrink-0">1.</span>
                    <span>
                      Unzip <code className="font-mono text-[#0F172A]">{zipFilename}</code> on your computer or phone.
                    </span>
                  </li>
                  <li className="flex gap-2.5">
                    <span className="font-mono tabular-nums font-semibold text-[#2563EB] shrink-0">2.</span>
                    <span>
                      Create a free repository on <strong>GitHub</strong> and upload the unzipped files (including the <code className="font-mono text-[#0F172A]">.github/workflows/build-apk.yml</code> file).
                    </span>
                  </li>
                  <li className="flex gap-2.5">
                    <span className="font-mono tabular-nums font-semibold text-[#2563EB] shrink-0">3.</span>
                    <span>
                      Open the repository&apos;s <strong>Actions</strong> tab, click <strong>Build Signed Modula APK</strong>, and click <strong>Run workflow</strong>.
                    </span>
                  </li>
                  <li className="flex gap-2.5">
                    <span className="font-mono tabular-nums font-semibold text-[#2563EB] shrink-0">4.</span>
                    <span>
                      Wait ~2 minutes and download your signed <code className="font-mono text-[#0F172A]">{apkFilename}</code> under <strong>Artifacts</strong>.
                    </span>
                  </li>
                </ol>
              )}

              {buildTab === 'windows' && (
                <ol className="space-y-2 text-xs text-[#334155] leading-relaxed pt-1">
                  <li className="flex gap-2.5">
                    <span className="font-mono tabular-nums font-semibold text-[#2563EB] shrink-0">1.</span>
                    <span>
                      Install <strong>Android Studio</strong> on Windows 11 (includes OpenJDK 17 and Android SDK 35 automatically).
                    </span>
                  </li>
                  <li className="flex gap-2.5">
                    <span className="font-mono tabular-nums font-semibold text-[#2563EB] shrink-0">2.</span>
                    <span>
                      Unzip <code className="font-mono text-[#0F172A]">{zipFilename}</code> and double-click{' '}
                      <code className="font-mono text-[#0F172A]">build-apk-windows.bat</code> (or open the folder in Android Studio and click <strong>Build → Build APK(s)</strong>).
                    </span>
                  </li>
                  <li className="flex gap-2.5">
                    <span className="font-mono tabular-nums font-semibold text-[#2563EB] shrink-0">3.</span>
                    <span>
                      Your compiled <code className="font-mono text-[#0F172A]">{apkFilename}</code> is saved in{' '}
                      <code className="font-mono text-[#0F172A]">app/build/outputs/apk/</code>.
                    </span>
                  </li>
                </ol>
              )}

              {buildTab === 'ubuntu' && (
                <div className="space-y-2.5 pt-1">
                  <p className="text-xs text-[#334155] leading-relaxed">
                    When you host this website on Ubuntu with the Android SDK installed, clicking <strong>Export {apkFilename}</strong> compiles and downloads the signed <code className="font-mono text-[#0F172A]">{apkFilename}</code> in one click—no ZIP step required.
                  </p>
                  <div className="rounded-lg bg-[#0B1120] border border-[#1E293B] overflow-hidden">
                    <div className="px-3 py-1.5 bg-[#0F172A] border-b border-[#1E293B] flex items-center justify-between text-[11px]">
                      <span className="font-mono text-[#94A3B8]">Ubuntu Server Terminal</span>
                      <button
                        type="button"
                        onClick={handleCopyUbuntu}
                        className="inline-flex items-center gap-1 text-[#CBD5E1] hover:text-white cursor-pointer"
                      >
                        {copiedUbuntu ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-[#4ADE80]" aria-hidden="true" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>
                    </div>
                    <pre className="p-3 font-mono text-xs text-[#E2E8F0] leading-relaxed overflow-x-auto">
                      <code>{UBUNTU_QUICK_CMDS}</code>
                    </pre>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Always-visible Platform Installation Guide */}
          <section aria-labelledby="phone-install-steps-heading" className="space-y-3">
            <div className="flex items-center gap-2">
              {isWindows ? (
                <Monitor className="w-4 h-4 text-[#2563EB] shrink-0" aria-hidden="true" />
              ) : isLinux ? (
                <Terminal className="w-4 h-4 text-[#D97706] shrink-0" aria-hidden="true" />
              ) : (
                <Smartphone className="w-4 h-4 text-[#2563EB] shrink-0" aria-hidden="true" />
              )}
              <h3 id="phone-install-steps-heading" className="text-sm font-semibold text-[#0F172A]">
                {isWindows
                  ? `How to run ${apkFilename} on Windows 7+ (64-bit)`
                  : isLinux
                    ? `How to run ${apkFilename} on Linux (Beta · ${targetInfo.arch})`
                    : `How to install & run ${apkFilename} on your Android phone`}
              </h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {installSteps.map((step) => (
                <div
                  key={step.num}
                  className="p-3.5 rounded-lg border border-[#E4E7EC] bg-white space-y-1"
                >
                  <div className="flex items-baseline gap-2">
                    <span className="font-mono tabular-nums text-xs font-semibold text-[#2563EB]">
                      {step.num}.
                    </span>
                    <span className="text-xs font-semibold text-[#0F172A]">{step.title}</span>
                  </div>
                  <p className="text-xs text-[#475569] leading-relaxed pl-6">{step.detail}</p>
                </div>
              ))}
            </div>

            <p className="text-[11px] text-[#64748B] leading-relaxed">
              {isWindows
                ? 'Requires 64-bit Windows 7 SP1, Windows 8.1, Windows 10, or Windows 11 (AMD64 or ARM64). 32-bit Windows is not supported; use Linux (Beta) x86 for 32-bit hardware.'
                : isLinux
                  ? 'Linux support is currently in Beta and supports 64-bit AMD64, 64-bit ARM64, and 32-bit x86 (i386/ia32) via Electron 22 Chromium LTS.'
                  : 'Note: Android 8.0 or newer is required. Persistent release signing allows future Modula builds to update in-place without uninstalling or losing bookmarks.'}
            </p>
          </section>
        </div>

        {/* Modal Footer */}
        <div className="px-5 py-3.5 bg-[#F8FAFC] border-t border-[#ECEFF3] flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {canBuildApkOnHost ? (
              <button
                type="button"
                onClick={onRetryBuildApk}
                disabled={phase === 'compiling'}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] text-xs font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Download {apkFilename} Again</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onDownloadZip}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] text-xs font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <FileArchive className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Download {zipFilename}</span>
              </button>
            )}

            {!isStandaloneHtml && !canBuildApkOnHost && (
              <button
                type="button"
                onClick={handleDownloadUbuntuScript}
                className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] text-xs font-medium text-[#334155] hover:text-[#0F172A] bg-white hover:bg-[#F1F5F9] border border-[#E4E7EC] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>setup-ubuntu-builder.sh</span>
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 min-h-[38px] text-xs font-semibold text-[#0F172A] bg-white hover:bg-[#F1F5F9] border border-[#E4E7EC] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
