import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Cloud,
  ExternalLink,
  Globe,
  KeyRound,
  LayoutDashboard,
  Loader2,
  Lock,
  LogOut,
  Megaphone,
  Plus,
  Puzzle,
  RefreshCw,
  Rocket,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { ExtensionCategory } from '../types/browser';
import { MODULA_LAUNCHER_ICON_PNG_B64 } from '../utils/modulaIconData';
import {
  DEFAULT_REGISTRY_BASE_URL,
  DEFAULT_SITE_CONFIG,
  parseChromeStoreId,
  type AdSpaceItem,
  type BrowserReleaseUpdate,
  type RegistryExtensionPackage,
  type SiteConfig,
} from '../utils/onlineRegistry';

type AdminSection = 'overview' | 'updates' | 'extensions' | 'promos' | 'secrets';

interface WorkflowRunSummary {
  id: number;
  name: string;
  status: string;
  conclusion: string | null;
  createdAt: string;
  htmlUrl: string;
}

interface AdminDashboardData {
  mode: string;
  repo: string;
  release: BrowserReleaseUpdate;
  customExtensions: RegistryExtensionPackage[];
  siteConfig: SiteConfig;
  counts: {
    modules: number;
    extensions: number;
    customExtensions: number;
  };
  recentRuns: WorkflowRunSummary[];
}

interface AdminStatusResponse {
  configured: boolean;
  needsSetup: boolean;
  authenticated: boolean;
  mode: string;
}

function detectInitialApiBase(): { base: string; isRemoteWorker: boolean } {
  if (typeof window === 'undefined') {
    return { base: '/api', isRemoteWorker: false };
  }
  const metaUrl = document
    .querySelector('meta[name="modula-cloud-builder-url"]')
    ?.getAttribute('content')
    ?.trim()
    .replace(/\/+$/, '');
  const publicMeta =
    document
      .querySelector('meta[name="modula-public-mode"]')
      ?.getAttribute('content')
      ?.trim() === 'true';
  const host = window.location.hostname.toLowerCase();
  const isStaticHost =
    window.location.protocol === 'file:' ||
    publicMeta ||
    host.endsWith('.github.io') ||
    host.endsWith('.bonto.page') ||
    host.endsWith('.pages.dev');

  if (isStaticHost) {
    return {
      base: metaUrl || DEFAULT_REGISTRY_BASE_URL,
      isRemoteWorker: true,
    };
  }
  return { base: '/api', isRemoteWorker: false };
}

export function AdminApp() {
  const initialTarget = useMemo(() => detectInitialApiBase(), []);
  const [apiBase, setApiBase] = useState<string>(initialTarget.base);
  const [customWorkerInput, setCustomWorkerInput] = useState<string>(
    initialTarget.isRemoteWorker ? initialTarget.base : DEFAULT_REGISTRY_BASE_URL
  );
  const [showTargetSwitch, setShowTargetSwitch] = useState(false);

  // Bearer token kept strictly in JS memory (never localStorage or sessionStorage)
  const [token, setToken] = useState<string | null>(null);
  const [status, setStatus] = useState<AdminStatusResponse | null>(null);
  const [statusLoading, setStatusLoading] = useState(true);
  const [statusError, setStatusError] = useState<string | null>(null);

  const [pinInput, setPinInput] = useState('');
  const [confirmPinInput, setConfirmPinInput] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [section, setSection] = useState<AdminSection>('overview');
  const [dashboard, setDashboard] = useState<AdminDashboardData | null>(null);
  const [dashLoading, setDashLoading] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  // Release editor state
  const [relVersion, setRelVersion] = useState('');
  const [relName, setRelName] = useState('');
  const [relSizeKb, setRelSizeKb] = useState('18.4');
  const [relApkUrl, setRelApkUrl] = useState('https://alphacode9834.github.io/-modula-browser/');
  const [relHighlights, setRelHighlights] = useState('');

  // Extension publisher state
  const [extMode, setExtMode] = useState<'chrome' | 'custom'>('chrome');
  const [chromeInput, setChromeInput] = useState('');
  const [extName, setExtName] = useState('');
  const [extCategory, setExtCategory] = useState<ExtensionCategory>('utility');
  const [extAuthor, setExtAuthor] = useState('');
  const [extVersion, setExtVersion] = useState('1.0.0');
  const [extDesc, setExtDesc] = useState('');
  const [extScript, setExtScript] = useState('');

  // Site promo / bar / ads / popup state
  const [siteDraft, setSiteDraft] = useState<SiteConfig>(DEFAULT_SITE_CONFIG);

  const showNotice = useCallback((kind: 'success' | 'error', text: string) => {
    setNotice({ kind, text });
    window.setTimeout(() => {
      setNotice((prev) => (prev?.text === text ? null : prev));
    }, 5000);
  }, []);

  const checkStatus = useCallback(async () => {
    setStatusLoading(true);
    setStatusError(null);
    try {
      const res = await fetch(`${apiBase}/admin/status`, { cache: 'no-store' });
      if (!res.ok) {
        throw new Error(`Admin endpoint returned HTTP ${res.status}`);
      }
      const data = (await res.json()) as AdminStatusResponse;
      setStatus(data);
    } catch (err) {
      setStatus(null);
      setStatusError(
        err instanceof Error
          ? err.message
          : 'Could not reach the Modula Admin server. Check your Cloudflare Worker URL.'
      );
    } finally {
      setStatusLoading(false);
    }
  }, [apiBase]);

  useEffect(() => {
    void checkStatus();
  }, [checkStatus]);

  const loadDashboard = useCallback(
    async (authToken: string) => {
      setDashLoading(true);
      try {
        const res = await fetch(`${apiBase}/admin/dashboard`, {
          headers: { Authorization: `Bearer ${authToken}` },
          cache: 'no-store',
        });
        if (res.status === 401) {
          setToken(null);
          setAuthError('Session expired. Enter your admin PIN again.');
          return;
        }
        if (!res.ok) {
          const errData = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(errData.error || `HTTP ${res.status}`);
        }
        const data = (await res.json()) as AdminDashboardData;
        setDashboard(data);
        setRelVersion(data.release.latestVersion);
        setRelName(data.release.releaseName);
        setRelSizeKb(String(data.release.sizeKb));
        setRelApkUrl(data.release.apkUrl || 'https://alphacode9834.github.io/-modula-browser/');
        setRelHighlights(data.release.highlights.join('\n'));
        setSiteDraft(data.siteConfig);
      } catch (err) {
        showNotice('error', err instanceof Error ? err.message : 'Failed to load admin data.');
      } finally {
        setDashLoading(false);
      }
    },
    [apiBase, showNotice]
  );

  useEffect(() => {
    if (token) {
      void loadDashboard(token);
    }
  }, [token, loadDashboard]);

  const handleLoginOrSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    const cleanPin = pinInput.trim();
    if (!cleanPin) {
      setAuthError('Enter your admin PIN.');
      return;
    }

    const isSetup = Boolean(status?.needsSetup);
    if (isSetup && cleanPin !== confirmPinInput.trim()) {
      setAuthError('PIN entries do not match.');
      return;
    }

    setAuthLoading(true);
    try {
      const endpoint = isSetup ? `${apiBase}/admin/setup` : `${apiBase}/admin/login`;
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: cleanPin }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        token?: string;
        error?: string;
      };
      if (!res.ok || !data.token) {
        setAuthError(data.error || 'Authentication failed.');
        return;
      }
      setPinInput('');
      setConfirmPinInput('');
      setToken(data.token);
      setStatus((prev) => (prev ? { ...prev, configured: true, needsSetup: false, authenticated: true } : prev));
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Network error reaching admin server.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handlePublishRelease = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setBusyAction('release');
    try {
      const highlights = relHighlights
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean);
      const res = await fetch(`${apiBase}/admin/release`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          baseVersion: dashboard?.release.baseVersion || '2.0.0',
          latestVersion: relVersion.trim(),
          releaseName: relName.trim(),
          sizeKb: Number(relSizeKb) || 18.4,
          publishedAt: new Date().toISOString().slice(0, 10),
          apkUrl: relApkUrl.trim(),
          highlights,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; release?: BrowserReleaseUpdate };
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      showNotice('success', `Published Modula v${data.release?.latestVersion} live to GitHub & Cloudflare.`);
      await loadDashboard(token);
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Failed to publish release.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleLookupChromeExt = async () => {
    const parsedId = parseChromeStoreId(chromeInput);
    if (!parsedId) {
      showNotice('error', 'Paste a valid Chrome Web Store URL or 32-character extension ID.');
      return;
    }
    setBusyAction('chrome-lookup');
    try {
      const res = await fetch(`${apiBase}/registry/chrome-ext/${parsedId}`, { cache: 'no-store' });
      const data = (await res.json().catch(() => ({}))) as Partial<RegistryExtensionPackage> & {
        error?: string;
      };
      if (!res.ok || !data.name) {
        throw new Error(data.error || 'Could not resolve Chrome Web Store extension.');
      }
      setExtName(data.name);
      setExtAuthor(data.author || 'Chrome Web Store');
      setExtVersion(data.version || '1.0.0');
      setExtDesc(data.description || '');
      setExtCategory((data.category as ExtensionCategory) || 'utility');
      setExtScript(data.script || '');
      showNotice('success', `Loaded metadata for ${data.name} (${parsedId}). Review and publish below.`);
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Lookup failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handlePublishExtension = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setBusyAction('extension');
    try {
      const payload = {
        name: extName.trim(),
        category: extCategory,
        author: extAuthor.trim() || (extMode === 'chrome' ? 'Chrome Web Store' : 'Modula Admin'),
        version: extVersion.trim() || '1.0.0',
        description: extDesc.trim(),
        script: extScript.trim(),
        chromeStoreInput: extMode === 'chrome' ? chromeInput.trim() : undefined,
      };
      const res = await fetch(`${apiBase}/admin/extensions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        extension?: RegistryExtensionPackage;
      };
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      showNotice('success', `Published "${data.extension?.name}" to the live online Extension Store.`);
      setChromeInput('');
      setExtName('');
      setExtAuthor('');
      setExtVersion('1.0.0');
      setExtDesc('');
      setExtScript('');
      await loadDashboard(token);
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Failed to publish extension.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteExtension = async (id: string, name: string) => {
    if (!token) return;
    setBusyAction(`del:${id}`);
    try {
      const res = await fetch(`${apiBase}/admin/extensions/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      showNotice('success', `Removed "${name}" from published extensions.`);
      await loadDashboard(token);
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Failed to remove extension.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveSiteConfig = async (nextConfig: SiteConfig = siteDraft) => {
    if (!token) return;
    setBusyAction('site-config');
    try {
      const res = await fetch(`${apiBase}/admin/site-config`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(nextConfig),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; siteConfig?: SiteConfig };
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      if (data.siteConfig) setSiteDraft(data.siteConfig);
      showNotice('success', 'Saved GitHub Bar, ad spaces, popup, and worker flags live.');
      await loadDashboard(token);
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Failed to update site config.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeploySite = async () => {
    if (!token) return;
    setBusyAction('deploy');
    try {
      const res = await fetch(`${apiBase}/admin/deploy-site`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      showNotice('success', data.message || 'Triggered GitHub Pages rebuild workflow.');
      await loadDashboard(token);
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Failed to trigger site deploy.');
    } finally {
      setBusyAction(null);
    }
  };

  const updateAdSpace = (id: string, patch: Partial<AdSpaceItem>) => {
    setSiteDraft((prev) => ({
      ...prev,
      adSpaces: prev.adSpaces.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    }));
  };

  // Locked PIN Gate View
  if (!token) {
    return (
      <div className="min-h-screen bg-[#F7F8FA] text-[#0F172A] flex flex-col">
        <header className="h-14 bg-white border-b border-[#E4E7EC] px-6 flex items-center justify-between">
          <a
            href="./"
            className="inline-flex items-center gap-2.5 font-display text-base font-bold tracking-tight text-[#0F172A]"
          >
            <img
              src={`data:image/png;base64,${MODULA_LAUNCHER_ICON_PNG_B64}`}
              alt="Modula logo"
              className="w-7 h-7 rounded-md object-cover"
            />
            <span>Modula Admin</span>
          </a>
          <a
            href="./"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[#475569] hover:text-[#0F172A] transition-colors"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>Back to Studio</span>
          </a>
        </header>

        <main className="flex-1 flex items-center justify-center p-6">
          <div className="w-full max-w-md bg-white border border-[#E4E7EC] rounded-xl p-6 sm:p-8 space-y-6">
            <div className="space-y-1.5">
              <div className="w-10 h-10 rounded-lg bg-[#EFF6FF] text-[#2563EB] flex items-center justify-center mb-3">
                <Lock className="w-5 h-5" aria-hidden="true" />
              </div>
              <h1 className="font-display text-2xl font-bold tracking-tight text-[#0F172A]">
                {status?.needsSetup ? 'Set Local Admin PIN' : 'Admin Control Center'}
              </h1>
              <p className="text-sm text-[#475569]">
                {status?.needsSetup
                  ? 'First-run preview setup: choose your local admin PIN. In production on Cloudflare, set ADMIN_PIN as an encrypted Worker secret (or MODULA_ADMIN_PIN in GitHub Secrets).'
                  : 'Enter your server-verified admin PIN to manage your Cloudflare Worker, GitHub Pages site, OTA updates, and Extension Store.'}
              </p>
            </div>

            {statusLoading ? (
              <div className="py-8 flex items-center justify-center gap-2 text-sm text-[#475569]">
                <Loader2 className="w-4 h-4 animate-spin text-[#2563EB]" aria-hidden="true" />
                <span>Connecting to admin backend...</span>
              </div>
            ) : statusError ? (
              <div className="p-4 rounded-lg border border-[#FECACA] bg-[#FEF2F2] text-sm text-[#991B1B] space-y-2">
                <p className="font-medium">Admin backend unreachable</p>
                <p className="text-xs">{statusError}</p>
                <button
                  type="button"
                  onClick={() => void checkStatus()}
                  className="px-3 py-1.5 rounded-md bg-white border border-[#FCA5A5] text-xs font-semibold text-[#991B1B] cursor-pointer"
                >
                  Retry Connection
                </button>
              </div>
            ) : !status?.configured && !status?.needsSetup ? (
              <div className="p-4 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] text-sm text-[#92400E] space-y-2">
                <p className="font-semibold">Encrypted PIN Secret Required</p>
                <p className="text-xs leading-relaxed">
                  Your Cloudflare Worker does not have <code className="font-mono">ADMIN_PIN</code> set yet. Add <code className="font-mono">ADMIN_PIN</code> in Cloudflare Worker Settings → Variables and Secrets (or add <code className="font-mono">MODULA_ADMIN_PIN</code> + <code className="font-mono">CLOUDFLARE_API_TOKEN</code> in GitHub Secrets and re-run Deploy).
                </p>
              </div>
            ) : (
              <form onSubmit={handleLoginOrSetup} className="space-y-4">
                <div className="space-y-1.5">
                  <label htmlFor="admin-pin-input" className="block text-xs font-semibold text-[#334155]">
                    {status?.needsSetup ? 'Choose Admin PIN' : 'Admin PIN'}
                  </label>
                  <input
                    id="admin-pin-input"
                    type="password"
                    inputMode="numeric"
                    autoComplete="current-password"
                    value={pinInput}
                    onChange={(e) => setPinInput(e.target.value)}
                    placeholder="Enter PIN..."
                    className="w-full px-3.5 py-2.5 rounded-lg border border-[#CBD5E1] bg-white font-mono text-base tracking-[0.2em] text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/25 focus:border-[#2563EB]"
                  />
                </div>

                {status?.needsSetup && (
                  <div className="space-y-1.5">
                    <label htmlFor="admin-pin-confirm" className="block text-xs font-semibold text-[#334155]">
                      Confirm Admin PIN
                    </label>
                    <input
                      id="admin-pin-confirm"
                      type="password"
                      inputMode="numeric"
                      value={confirmPinInput}
                      onChange={(e) => setConfirmPinInput(e.target.value)}
                      placeholder="Re-enter PIN..."
                      className="w-full px-3.5 py-2.5 rounded-lg border border-[#CBD5E1] bg-white font-mono text-base tracking-[0.2em] text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/25 focus:border-[#2563EB]"
                    />
                  </div>
                )}

                {authError && (
                  <div role="alert" className="text-xs font-medium text-[#DC2626] bg-[#FEF2F2] border border-[#FECACA] rounded-lg px-3 py-2">
                    {authError}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={authLoading}
                  className="w-full min-h-[42px] px-4 py-2.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  {authLoading ? (
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <KeyRound className="w-4 h-4" aria-hidden="true" />
                  )}
                  <span>{status?.needsSetup ? 'Save Local PIN & Open Console' : 'Unlock Admin Console'}</span>
                </button>
              </form>
            )}

            <div className="pt-4 border-t border-[#E4E7EC] space-y-2">
              <div className="flex items-center justify-between text-xs text-[#64748B]">
                <span>Target backend</span>
                <button
                  type="button"
                  onClick={() => setShowTargetSwitch((v) => !v)}
                  className="font-medium text-[#2563EB] hover:underline cursor-pointer"
                >
                  {showTargetSwitch ? 'Hide' : 'Switch Worker URL'}
                </button>
              </div>
              <div className="font-mono text-[11px] text-[#475569] truncate">
                {apiBase === '/api' ? 'Local Workspace Server (/api)' : apiBase}
              </div>

              {showTargetSwitch && (
                <div className="pt-2 space-y-2">
                  <input
                    type="url"
                    value={customWorkerInput}
                    onChange={(e) => setCustomWorkerInput(e.target.value)}
                    placeholder="https://your-worker.workers.dev"
                    className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1] font-mono text-xs"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const cleaned = customWorkerInput.trim().replace(/\/+$/, '');
                        if (/^https:\/\/[^\s]+$/.test(cleaned)) {
                          setApiBase(cleaned);
                          setShowTargetSwitch(false);
                        }
                      }}
                      className="flex-1 py-1.5 rounded-lg bg-[#0F172A] text-white text-xs font-semibold cursor-pointer"
                    >
                      Use Cloudflare Worker
                    </button>
                    {!initialTarget.isRemoteWorker && (
                      <button
                        type="button"
                        onClick={() => {
                          setApiBase('/api');
                          setShowTargetSwitch(false);
                        }}
                        className="px-3 py-1.5 rounded-lg border border-[#CBD5E1] text-xs font-semibold text-[#334155] cursor-pointer"
                      >
                        Local
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </main>
      </div>
    );
  }

  const navItems: Array<{ id: AdminSection; label: string; icon: typeof LayoutDashboard }> = [
    { id: 'overview', label: 'Overview & Deploy', icon: LayoutDashboard },
    { id: 'updates', label: 'Browser Updates', icon: Sparkles },
    { id: 'extensions', label: 'Extensions & Chrome', icon: Puzzle },
    { id: 'promos', label: 'GitHub Bar, Ads & Popups', icon: Megaphone },
    { id: 'secrets', label: 'GitHub & Worker Secrets', icon: ShieldCheck },
  ];

  return (
    <div className="min-h-screen bg-[#F7F8FA] text-[#0F172A] flex">
      {/* Left 240px SaaS Sidebar */}
      <aside className="hidden md:flex w-60 shrink-0 bg-white border-r border-[#E4E7EC] flex-col">
        <div className="h-14 px-5 border-b border-[#E4E7EC] flex items-center gap-2.5">
          <img
            src={`data:image/png;base64,${MODULA_LAUNCHER_ICON_PNG_B64}`}
            alt="Modula logo"
            className="w-7 h-7 rounded-md object-cover"
          />
          <span className="font-display text-base font-bold tracking-tight">Modula Admin</span>
        </div>

        <nav aria-label="Admin sections" className="flex-1 p-3 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#EFF6FF] text-[#1D4ED8]'
                    : 'text-[#475569] hover:bg-[#F1F5F9] hover:text-[#0F172A]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-[#E4E7EC] space-y-1.5">
          <a
            href="./"
            className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-[#475569] hover:bg-[#F1F5F9] hover:text-[#0F172A]"
          >
            <Globe className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Open Public Site</span>
          </a>
          <button
            type="button"
            onClick={() => {
              setToken(null);
              setDashboard(null);
            }}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-[#DC2626] hover:bg-[#FEF2F2] cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Lock Console</span>
          </button>
        </div>
      </aside>

      {/* Main Content Workspace */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-20 h-14 bg-white border-b border-[#E4E7EC] px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-sm min-w-0">
            <span className="text-[#64748B] hidden sm:inline">Modula</span>
            <span className="text-[#CBD5E1] hidden sm:inline">/</span>
            <span className="font-semibold text-[#0F172A] truncate">
              {navItems.find((n) => n.id === section)?.label}
            </span>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => void loadDashboard(token)}
              disabled={dashLoading}
              className="px-3 py-2 min-h-[38px] rounded-lg border border-[#E4E7EC] bg-white hover:bg-[#F8FAFC] text-xs font-semibold text-[#334155] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${dashLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={() => void handleDeploySite()}
              disabled={busyAction === 'deploy'}
              className="px-4 py-2 min-h-[38px] rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              {busyAction === 'deploy' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Rocket className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>Republish GitHub Site</span>
            </button>
          </div>
        </header>

        {/* Mobile Section Switcher */}
        <div className="md:hidden bg-white border-b border-[#E4E7EC] px-4 py-2 flex items-center gap-1.5 overflow-x-auto">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setSection(item.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer ${
                section === item.id
                  ? 'bg-[#2563EB] text-white'
                  : 'bg-[#F1F5F9] text-[#475569]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <main className="flex-1 max-w-5xl w-full mx-auto p-4 sm:p-6 space-y-6">
          {notice && (
            <div
              role="status"
              className={`px-4 py-3 rounded-lg border text-sm font-medium flex items-center justify-between gap-3 ${
                notice.kind === 'success'
                  ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#166534]'
                  : 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
              }`}
            >
              <span className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{notice.text}</span>
              </span>
              <button
                type="button"
                onClick={() => setNotice(null)}
                className="text-xs underline cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* SECTION 1: OVERVIEW & WORKER CONTROL */}
          {section === 'overview' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white border border-[#E4E7EC] rounded-xl p-4 space-y-1">
                  <div className="text-xs font-medium text-[#64748B]">Live Browser Release</div>
                  <div className="font-mono tabular-nums text-2xl font-bold text-[#0F172A]">
                    v{dashboard?.release.latestVersion ?? '2.1.0'}
                  </div>
                  <div className="text-xs text-[#475569] truncate">
                    {dashboard?.release.releaseName ?? 'Aurora UI Overhaul'}
                  </div>
                </div>
                <div className="bg-white border border-[#E4E7EC] rounded-xl p-4 space-y-1">
                  <div className="text-xs font-medium text-[#64748B]">Online Catalog</div>
                  <div className="font-mono tabular-nums text-2xl font-bold text-[#0F172A]">
                    {dashboard?.counts.modules ?? 60} / {dashboard?.counts.extensions ?? 24}
                  </div>
                  <div className="text-xs text-[#475569]">Modules · Extensions (incl. Chrome)</div>
                </div>
                <div className="bg-white border border-[#E4E7EC] rounded-xl p-4 space-y-1">
                  <div className="text-xs font-medium text-[#64748B]">Published Custom Add-ons</div>
                  <div className="font-mono tabular-nums text-2xl font-bold text-[#0F172A]">
                    {dashboard?.counts.customExtensions ?? 0}
                  </div>
                  <div className="text-xs text-[#475569]">Stored in data/live-registry.json</div>
                </div>
                <div className="bg-white border border-[#E4E7EC] rounded-xl p-4 space-y-1">
                  <div className="text-xs font-medium text-[#64748B]">Cloudflare Worker</div>
                  <div className="text-lg font-bold text-[#16A34A]">
                    {siteDraft.builderPaused ? 'Paused' : 'Active'}
                  </div>
                  <div className="text-xs font-mono text-[#475569] truncate">
                    {dashboard?.repo || apiBase}
                  </div>
                </div>
              </div>

              {/* Worker & Site Controls */}
              <div className="bg-white border border-[#E4E7EC] rounded-xl p-5 space-y-4">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <h2 className="font-display text-lg font-bold text-[#0F172A]">
                      Cloudflare Worker &amp; Site Switches
                    </h2>
                    <p className="text-xs text-[#64748B]">
                      Instantly control APK compilation and public site status without redeploying code.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleSaveSiteConfig(siteDraft)}
                    disabled={busyAction === 'site-config'}
                    className="px-4 py-2 rounded-lg bg-[#0F172A] hover:bg-[#1E293B] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                  >
                    {busyAction === 'site-config' ? 'Saving...' : 'Save Switches'}
                  </button>
                </div>

                <div className="divide-y divide-[#E4E7EC]">
                  <div className="py-3.5 flex items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-semibold text-[#0F172A]">Pause Cloud APK Builder</div>
                      <div className="text-xs text-[#64748B]">
                        Temporarily rejects new /build requests on Cloudflare Worker while you ship an update.
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setSiteDraft((prev) => ({ ...prev, builderPaused: !prev.builderPaused }))
                      }
                      className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                        siteDraft.builderPaused
                          ? 'bg-[#FEF2F2] border-[#FCA5A5] text-[#DC2626]'
                          : 'bg-[#F0FDF4] border-[#BBF7D0] text-[#166534]'
                      }`}
                    >
                      {siteDraft.builderPaused ? 'Paused' : 'Running'}
                    </button>
                  </div>

                  <div className="py-3.5 flex items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-semibold text-[#0F172A]">Site Maintenance Notice</div>
                      <div className="text-xs text-[#64748B]">
                        Displays a clean maintenance notice across your public GitHub Pages studio.
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setSiteDraft((prev) => ({
                          ...prev,
                          maintenanceMode: !prev.maintenanceMode,
                        }))
                      }
                      className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                        siteDraft.maintenanceMode
                          ? 'bg-[#FFFBEB] border-[#FDE68A] text-[#B45309]'
                          : 'bg-[#F8FAFC] border-[#E4E7EC] text-[#475569]'
                      }`}
                    >
                      {siteDraft.maintenanceMode ? 'Maintenance ON' : 'Normal Mode'}
                    </button>
                  </div>
                </div>
              </div>

              {/* Recent GitHub Actions Runs */}
              <div className="bg-white border border-[#E4E7EC] rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-[#E4E7EC] flex items-center justify-between">
                  <div>
                    <h2 className="font-display text-base font-bold text-[#0F172A]">
                      Recent GitHub Actions Runs
                    </h2>
                    <p className="text-xs text-[#64748B]">
                      Live APK compilations and GitHub Pages deployments triggered by your Cloudflare Worker.
                    </p>
                  </div>
                  <Cloud className="w-4 h-4 text-[#64748B]" aria-hidden="true" />
                </div>

                {!dashboard?.recentRuns || dashboard.recentRuns.length === 0 ? (
                  <div className="p-6 text-center text-sm text-[#64748B]">
                    {apiBase === '/api'
                      ? 'GitHub Actions run history appears automatically when managing via your live Cloudflare Worker.'
                      : 'No workflow runs recorded yet. Click "Republish GitHub Site" to start your first deployment.'}
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#F8FAFC] text-[#64748B] border-b border-[#E4E7EC]">
                        <tr>
                          <th className="py-2.5 px-4 font-semibold">Workflow</th>
                          <th className="py-2.5 px-4 font-semibold">Status</th>
                          <th className="py-2.5 px-4 font-semibold">Started</th>
                          <th className="py-2.5 px-4 font-semibold text-right">Link</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E4E7EC]">
                        {dashboard.recentRuns.map((run) => (
                          <tr key={run.id} className="hover:bg-[#F8FAFC]">
                            <td className="py-2.5 px-4 font-medium text-[#0F172A]">{run.name}</td>
                            <td className="py-2.5 px-4 font-mono">
                              <span
                                className={
                                  run.conclusion === 'success'
                                    ? 'text-[#16A34A]'
                                    : run.conclusion === 'failure'
                                    ? 'text-[#DC2626]'
                                    : 'text-[#D97706]'
                                }
                              >
                                {run.conclusion || run.status}
                              </span>
                            </td>
                            <td className="py-2.5 px-4 font-mono tabular-nums text-[#64748B]">
                              {run.createdAt.slice(0, 16).replace('T', ' ')}
                            </td>
                            <td className="py-2.5 px-4 text-right">
                              <a
                                href={run.htmlUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[#2563EB] hover:underline font-medium"
                              >
                                <span>Logs</span>
                                <ExternalLink className="w-3 h-3" aria-hidden="true" />
                              </a>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* SECTION 2: PUBLISH BROWSER UPDATES */}
          {section === 'updates' && (
            <form
              onSubmit={handlePublishRelease}
              className="bg-white border border-[#E4E7EC] rounded-xl p-5 sm:p-6 space-y-5"
            >
              <div>
                <h2 className="font-display text-lg font-bold text-[#0F172A]">
                  Publish Live Browser Update (OTA)
                </h2>
                <p className="text-xs text-[#64748B] mt-1">
                  Updates <code className="font-mono">data/live-registry.json</code> so every Modula Browser checks and offers this update inside <strong>Settings → Updates</strong>.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[#334155]">
                    Latest Version (Semver)
                  </label>
                  <input
                    type="text"
                    required
                    value={relVersion}
                    onChange={(e) => setRelVersion(e.target.value)}
                    placeholder="2.2.0"
                    className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1] font-mono text-sm"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[#334155]">Release Name</label>
                  <input
                    type="text"
                    required
                    value={relName}
                    onChange={(e) => setRelName(e.target.value)}
                    placeholder="Aurora UI Overhaul"
                    className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1] text-sm"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[#334155]">
                    Patch Size (KB)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="1"
                    value={relSizeKb}
                    onChange={(e) => setRelSizeKb(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1] font-mono text-sm tabular-nums"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#334155]">
                  APK Download / Studio URL (for native Android updates)
                </label>
                <input
                  type="url"
                  value={relApkUrl}
                  onChange={(e) => setRelApkUrl(e.target.value)}
                  placeholder="https://alphacode9834.github.io/-modula-browser/"
                  className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1] font-mono text-xs"
                />
                <p className="text-[11px] text-[#64748B]">
                  In-app OTA updates refresh all installed module &amp; extension scripts automatically. For native Android changes (new themes, bookmark storage, engine fixes), users tap <strong>Download Latest APK</strong> to install the new APK.
                </p>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#334155]">
                  What&apos;s New Highlights (one line per bullet)
                </label>
                <textarea
                  rows={5}
                  required
                  value={relHighlights}
                  onChange={(e) => setRelHighlights(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-lg border border-[#CBD5E1] text-sm leading-relaxed"
                />
              </div>

              <div className="flex items-center justify-end">
                <button
                  type="submit"
                  disabled={busyAction === 'release'}
                  className="px-5 py-2.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
                >
                  {busyAction === 'release' ? (
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Sparkles className="w-4 h-4" aria-hidden="true" />
                  )}
                  <span>Publish Browser Update</span>
                </button>
              </div>
            </form>
          )}

          {/* SECTION 3: EXTENSIONS & CHROME WEB STORE */}
          {section === 'extensions' && (
            <div className="space-y-6">
              <form
                onSubmit={handlePublishExtension}
                className="bg-white border border-[#E4E7EC] rounded-xl p-5 sm:p-6 space-y-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-lg font-bold text-[#0F172A]">
                      Publish Browser Extension
                    </h2>
                    <p className="text-xs text-[#64748B]">
                      Add a Chrome Web Store extension or a custom JavaScript add-on to your live Extension Store.
                    </p>
                  </div>

                  <div className="flex items-center gap-1 p-1 bg-[#F1F5F9] rounded-lg">
                    <button
                      type="button"
                      onClick={() => setExtMode('chrome')}
                      className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                        extMode === 'chrome'
                          ? 'bg-white text-[#0F172A] shadow-xs'
                          : 'text-[#64748B]'
                      }`}
                    >
                      Chrome Web Store
                    </button>
                    <button
                      type="button"
                      onClick={() => setExtMode('custom')}
                      className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                        extMode === 'custom'
                          ? 'bg-white text-[#0F172A] shadow-xs'
                          : 'text-[#64748B]'
                      }`}
                    >
                      Custom JS Extension
                    </button>
                  </div>
                </div>

                {extMode === 'chrome' && (
                  <div className="p-4 rounded-lg bg-[#F8FAFC] border border-[#E4E7EC] space-y-2">
                    <label className="block text-xs font-semibold text-[#334155]">
                      Chrome Web Store URL or 32-Character Extension ID
                    </label>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={chromeInput}
                        onChange={(e) => setChromeInput(e.target.value)}
                        placeholder="https://chromewebstore.google.com/detail/.../cjpalhdlnbpafiamejdnhcphjbkeiagm"
                        className="flex-1 px-3 py-2 rounded-lg border border-[#CBD5E1] bg-white font-mono text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => void handleLookupChromeExt()}
                        disabled={busyAction === 'chrome-lookup'}
                        className="px-4 py-2 rounded-lg bg-[#0F172A] hover:bg-[#1E293B] text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                      >
                        {busyAction === 'chrome-lookup' ? 'Fetching...' : 'Fetch Chrome Metadata'}
                      </button>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="space-y-1 sm:col-span-2">
                    <label className="block text-xs font-semibold text-[#334155]">Name</label>
                    <input
                      type="text"
                      required
                      value={extName}
                      onChange={(e) => setExtName(e.target.value)}
                      placeholder="e.g. SponsorBlock or Night Reader"
                      className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1] text-sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-xs font-semibold text-[#334155]">Category</label>
                    <select
                      value={extCategory}
                      onChange={(e) => setExtCategory(e.target.value as ExtensionCategory)}
                      className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1] bg-white text-sm"
                    >
                      <option value="privacy">Privacy</option>
                      <option value="reading">Reading</option>
                      <option value="media">Media</option>
                      <option value="utility">Utility</option>
                      <option value="developer">Developer</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="block text-xs font-semibold text-[#334155]">Version</label>
                    <input
                      type="text"
                      required
                      value={extVersion}
                      onChange={(e) => setExtVersion(e.target.value)}
                      placeholder="1.0.0"
                      className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1] font-mono text-sm"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="space-y-1">
                    <label className="block text-xs font-semibold text-[#334155]">Author</label>
                    <input
                      type="text"
                      value={extAuthor}
                      onChange={(e) => setExtAuthor(e.target.value)}
                      placeholder="Modula Labs"
                      className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1] text-sm"
                    />
                  </div>
                  <div className="space-y-1 sm:col-span-2">
                    <label className="block text-xs font-semibold text-[#334155]">Description</label>
                    <input
                      type="text"
                      required
                      value={extDesc}
                      onChange={(e) => setExtDesc(e.target.value)}
                      placeholder="Short summary shown in the online Extension Store..."
                      className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1] text-sm"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-[#334155]">
                    Runtime Script (JavaScript executed on webpages)
                  </label>
                  <textarea
                    rows={4}
                    required
                    value={extScript}
                    onChange={(e) => setExtScript(e.target.value)}
                    placeholder="document.querySelectorAll('...').forEach(...);"
                    className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1] font-mono text-xs"
                  />
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={busyAction === 'extension'}
                    className="px-5 py-2.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" aria-hidden="true" />
                    <span>{busyAction === 'extension' ? 'Publishing...' : 'Publish to Extension Store'}</span>
                  </button>
                </div>
              </form>

              {/* Published Custom Extensions Table */}
              <div className="bg-white border border-[#E4E7EC] rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-[#E4E7EC]">
                  <h3 className="font-display text-base font-bold text-[#0F172A]">
                    Admin-Published Extensions ({dashboard?.customExtensions.length ?? 0})
                  </h3>
                  <p className="text-xs text-[#64748B]">
                    Served alongside Modula&apos;s built-in store and 12 pre-integrated Chrome Web Store extensions.
                  </p>
                </div>
                {!dashboard?.customExtensions || dashboard.customExtensions.length === 0 ? (
                  <div className="p-6 text-center text-sm text-[#64748B]">
                    No custom admin extensions published yet. Use the form above to add one live.
                  </div>
                ) : (
                  <div className="divide-y divide-[#E4E7EC]">
                    {dashboard.customExtensions.map((ext) => (
                      <div
                        key={ext.id}
                        className="px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-[#F8FAFC]"
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-[#0F172A] truncate">
                            {ext.name}
                          </div>
                          <div className="text-xs text-[#64748B] font-mono">
                            v{ext.version} · {ext.category} · {ext.source === 'chrome-web-store' ? 'Chrome Web Store' : ext.author} · {ext.sizeKb.toFixed(1)} KB
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleDeleteExtension(ext.id, ext.name)}
                          disabled={busyAction === `del:${ext.id}`}
                          className="p-2 rounded-lg text-[#DC2626] hover:bg-[#FEF2F2] cursor-pointer"
                          aria-label={`Delete ${ext.name}`}
                        >
                          <Trash2 className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* SECTION 4: GITHUB BAR, AD SPACES & TIMED POPUPS */}
          {section === 'promos' && (
            <div className="space-y-6">
              {/* Top GitHub / Announcement Bar */}
              <div className="bg-white border border-[#E4E7EC] rounded-xl p-5 space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-base font-bold text-[#0F172A]">
                      Top GitHub &amp; Release Announcement Bar
                    </h2>
                    <p className="text-xs text-[#64748B]">
                      Clean, dismissible bar shown at the top of your public GitHub Pages site.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setSiteDraft((prev) => ({
                        ...prev,
                        announcementBar: {
                          ...prev.announcementBar,
                          enabled: !prev.announcementBar.enabled,
                        },
                      }))
                    }
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                      siteDraft.announcementBar.enabled
                        ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#166534]'
                        : 'bg-[#F8FAFC] border-[#E4E7EC] text-[#64748B]'
                    }`}
                  >
                    {siteDraft.announcementBar.enabled ? 'Enabled' : 'Hidden'}
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <input
                    type="text"
                    value={siteDraft.announcementBar.label}
                    onChange={(e) =>
                      setSiteDraft((prev) => ({
                        ...prev,
                        announcementBar: { ...prev.announcementBar, label: e.target.value },
                      }))
                    }
                    placeholder="Label (e.g. Release v2.1.0)"
                    className="px-3 py-2 rounded-lg border border-[#CBD5E1] text-sm"
                  />
                  <input
                    type="text"
                    value={siteDraft.announcementBar.ctaText}
                    onChange={(e) =>
                      setSiteDraft((prev) => ({
                        ...prev,
                        announcementBar: { ...prev.announcementBar, ctaText: e.target.value },
                      }))
                    }
                    placeholder="Button text (e.g. Open GitHub)"
                    className="px-3 py-2 rounded-lg border border-[#CBD5E1] text-sm"
                  />
                  <input
                    type="url"
                    value={siteDraft.announcementBar.ctaUrl}
                    onChange={(e) =>
                      setSiteDraft((prev) => ({
                        ...prev,
                        announcementBar: { ...prev.announcementBar, ctaUrl: e.target.value },
                      }))
                    }
                    placeholder="https://github.com/alphacode9834"
                    className="px-3 py-2 rounded-lg border border-[#CBD5E1] font-mono text-xs"
                  />
                </div>
                <input
                  type="text"
                  value={siteDraft.announcementBar.message}
                  onChange={(e) =>
                    setSiteDraft((prev) => ({
                      ...prev,
                      announcementBar: { ...prev.announcementBar, message: e.target.value },
                    }))
                  }
                  placeholder="Announcement bar message..."
                  className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1] text-sm"
                />
              </div>

              {/* Ad & Sponsor Spaces */}
              <div className="bg-white border border-[#E4E7EC] rounded-xl p-5 space-y-4">
                <div>
                  <h2 className="font-display text-base font-bold text-[#0F172A]">
                    Appropriate Ad &amp; Sponsor Spaces
                  </h2>
                  <p className="text-xs text-[#64748B]">
                    Clean, clearly labeled sponsor slots placed tastefully around the workspace (safe HTTPS links only).
                  </p>
                </div>

                <div className="divide-y divide-[#E4E7EC]">
                  {siteDraft.adSpaces.map((space) => (
                    <div key={space.id} className="py-4 first:pt-1 last:pb-1 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <div className="text-sm font-semibold text-[#0F172A]">
                          Slot: <span className="font-mono text-xs text-[#2563EB]">{space.placement}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => updateAdSpace(space.id, { enabled: !space.enabled })}
                          className={`px-3 py-1 rounded-lg text-xs font-semibold border cursor-pointer ${
                            space.enabled
                              ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#166534]'
                              : 'bg-[#F8FAFC] border-[#E4E7EC] text-[#64748B]'
                          }`}
                        >
                          {space.enabled ? 'Visible' : 'Off'}
                        </button>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <input
                          type="text"
                          value={space.label}
                          onChange={(e) => updateAdSpace(space.id, { label: e.target.value })}
                          placeholder="Badge (e.g. Sponsored)"
                          className="px-3 py-1.5 rounded-lg border border-[#CBD5E1] text-xs"
                        />
                        <input
                          type="text"
                          value={space.title}
                          onChange={(e) => updateAdSpace(space.id, { title: e.target.value })}
                          placeholder="Sponsor headline"
                          className="px-3 py-1.5 rounded-lg border border-[#CBD5E1] text-xs sm:col-span-2"
                        />
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <input
                          type="text"
                          value={space.description}
                          onChange={(e) => updateAdSpace(space.id, { description: e.target.value })}
                          placeholder="Short description"
                          className="px-3 py-1.5 rounded-lg border border-[#CBD5E1] text-xs sm:col-span-2"
                        />
                        <input
                          type="text"
                          value={space.ctaText}
                          onChange={(e) => updateAdSpace(space.id, { ctaText: e.target.value })}
                          placeholder="CTA button label"
                          className="px-3 py-1.5 rounded-lg border border-[#CBD5E1] text-xs"
                        />
                      </div>
                      <input
                        type="url"
                        value={space.ctaUrl}
                        onChange={(e) => updateAdSpace(space.id, { ctaUrl: e.target.value })}
                        placeholder="https://example.com"
                        className="w-full px-3 py-1.5 rounded-lg border border-[#CBD5E1] font-mono text-xs"
                      />
                    </div>
                  ))}
                </div>
              </div>

              {/* Timed Promotional Popup */}
              <div className="bg-white border border-[#E4E7EC] rounded-xl p-5 space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-base font-bold text-[#0F172A]">
                      Timed Site Popup Modal
                    </h2>
                    <p className="text-xs text-[#64748B]">
                      Appears only after at least 10 seconds of browsing (never blocks arrival) and remembers dismissal per session.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setSiteDraft((prev) => ({
                        ...prev,
                        popup: { ...prev.popup, enabled: !prev.popup.enabled },
                      }))
                    }
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                      siteDraft.popup.enabled
                        ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#166534]'
                        : 'bg-[#F8FAFC] border-[#E4E7EC] text-[#64748B]'
                    }`}
                  >
                    {siteDraft.popup.enabled ? 'Enabled' : 'Disabled'}
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <input
                    type="text"
                    value={siteDraft.popup.label}
                    onChange={(e) =>
                      setSiteDraft((prev) => ({
                        ...prev,
                        popup: { ...prev.popup, label: e.target.value },
                      }))
                    }
                    placeholder="Kicker label"
                    className="px-3 py-2 rounded-lg border border-[#CBD5E1] text-sm"
                  />
                  <input
                    type="text"
                    value={siteDraft.popup.title}
                    onChange={(e) =>
                      setSiteDraft((prev) => ({
                        ...prev,
                        popup: { ...prev.popup, title: e.target.value },
                      }))
                    }
                    placeholder="Popup title"
                    className="px-3 py-2 rounded-lg border border-[#CBD5E1] text-sm"
                  />
                  <div className="flex items-center gap-2">
                    <label className="text-xs font-semibold text-[#334155] whitespace-nowrap">
                      Delay (sec)
                    </label>
                    <input
                      type="number"
                      min={10}
                      max={300}
                      value={siteDraft.popup.delaySeconds}
                      onChange={(e) =>
                        setSiteDraft((prev) => ({
                          ...prev,
                          popup: {
                            ...prev.popup,
                            delaySeconds: Math.max(10, Number(e.target.value) || 10),
                          },
                        }))
                      }
                      className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1] font-mono text-sm tabular-nums"
                    />
                  </div>
                </div>

                <textarea
                  rows={2}
                  value={siteDraft.popup.message}
                  onChange={(e) =>
                    setSiteDraft((prev) => ({
                      ...prev,
                      popup: { ...prev.popup, message: e.target.value },
                    }))
                  }
                  placeholder="Popup body text..."
                  className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1] text-sm"
                />

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <input
                    type="text"
                    value={siteDraft.popup.ctaText}
                    onChange={(e) =>
                      setSiteDraft((prev) => ({
                        ...prev,
                        popup: { ...prev.popup, ctaText: e.target.value },
                      }))
                    }
                    placeholder="Primary button label"
                    className="px-3 py-2 rounded-lg border border-[#CBD5E1] text-sm"
                  />
                  <input
                    type="url"
                    value={siteDraft.popup.ctaUrl}
                    onChange={(e) =>
                      setSiteDraft((prev) => ({
                        ...prev,
                        popup: { ...prev.popup, ctaUrl: e.target.value },
                      }))
                    }
                    placeholder="https://github.com/alphacode9834"
                    className="px-3 py-2 rounded-lg border border-[#CBD5E1] font-mono text-xs"
                  />
                  <input
                    type="text"
                    value={siteDraft.popup.dismissText}
                    onChange={(e) =>
                      setSiteDraft((prev) => ({
                        ...prev,
                        popup: { ...prev.popup, dismissText: e.target.value },
                      }))
                    }
                    placeholder="Dismiss label"
                    className="px-3 py-2 rounded-lg border border-[#CBD5E1] text-sm"
                  />
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => void handleSaveSiteConfig(siteDraft)}
                  disabled={busyAction === 'site-config'}
                  className="px-5 py-2.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold cursor-pointer"
                >
                  {busyAction === 'site-config' ? 'Publishing...' : 'Publish Bar, Ads & Popup Live'}
                </button>
              </div>
            </div>
          )}

          {/* SECTION 5: SECRETS & GITHUB SETUP */}
          {section === 'secrets' && (
            <div className="bg-white border border-[#E4E7EC] rounded-xl p-5 sm:p-6 space-y-5">
              <div>
                <h2 className="font-display text-lg font-bold text-[#0F172A]">
                  Encrypted PIN &amp; Secrets Configuration
                </h2>
                <p className="text-xs text-[#64748B] mt-1">
                  Your admin PIN is never embedded in HTML or JavaScript. All PIN checks run strictly server-side with constant-time comparison and rate limiting.
                </p>
              </div>

              <div className="space-y-4 text-sm text-[#334155]">
                <div className="p-4 rounded-lg bg-[#F8FAFC] border border-[#E4E7EC] space-y-1.5">
                  <div className="font-semibold text-[#0F172A]">1. GitHub Repository Secrets</div>
                  <p className="text-xs text-[#475569]">
                    Open your GitHub repo → <strong>Settings → Secrets and variables → Actions → New repository secret</strong>:
                  </p>
                  <ul className="text-xs font-mono space-y-1 pt-1 text-[#0F172A]">
                    <li>MODULA_ADMIN_PIN — your chosen encrypted admin PIN</li>
                    <li>CLOUDFLARE_API_TOKEN — (optional) auto-syncs MODULA_ADMIN_PIN to your Worker on deploy</li>
                    <li>CLOUDFLARE_ACCOUNT_ID — (optional) paired with CLOUDFLARE_API_TOKEN</li>
                  </ul>
                </div>

                <div className="p-4 rounded-lg bg-[#F8FAFC] border border-[#E4E7EC] space-y-1.5">
                  <div className="font-semibold text-[#0F172A]">2. Cloudflare Worker Secrets</div>
                  <p className="text-xs text-[#475569]">
                    In Cloudflare Dashboard → <code className="font-mono">young-paper-e233modula-apk-builder</code> → <strong>Settings → Variables and Secrets</strong>:
                  </p>
                  <ul className="text-xs font-mono space-y-1 pt-1 text-[#0F172A]">
                    <li>ADMIN_PIN (Secret) — same PIN as MODULA_ADMIN_PIN</li>
                    <li>GITHUB_TOKEN (Secret) — fine-grained token with Actions + Contents (Read &amp; write)</li>
                    <li>GITHUB_REPO (Variable) — alphacode9834/&lt;your-repo-name&gt;</li>
                    <li>ALLOWED_ORIGIN (Variable) — https://alphacode9834.github.io</li>
                  </ul>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
