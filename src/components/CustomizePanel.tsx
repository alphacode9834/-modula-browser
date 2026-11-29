import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { ACCENT_SWATCHES, SEARCH_ENGINES } from '../data/modules';
import type {
  BrowserConfig,
  BrowserThemeMode,
  CornerRadiusPreset,
  DensityPreset,
  ModuleId,
  SearchEngineId,
} from '../types/browser';

interface CustomizePanelProps {
  config: BrowserConfig;
  validationErrors: Record<string, string>;
  onUpdateConfig: (patch: Partial<BrowserConfig>) => void;
  onEnableModule: (id: ModuleId) => void;
}

export function CustomizePanel({
  config,
  validationErrors,
  onUpdateConfig,
  onEnableModule,
}: CustomizePanelProps) {
  const [newShortcutTitle, setNewShortcutTitle] = useState('');
  const [newShortcutUrl, setNewShortcutUrl] = useState('');
  const [shortcutError, setShortcutError] = useState('');

  const themeModuleEnabled = config.enabledModules['theme-engine'];
  const speedDialEnabled = config.enabledModules['speed-dial'];
  const customCssEnabled = config.enabledModules['custom-css-injector'];

  const handleAddShortcut = (e: React.FormEvent) => {
    e.preventDefault();
    const title = newShortcutTitle.trim();
    const rawUrl = newShortcutUrl.trim();
    if (!title || !rawUrl) {
      setShortcutError('Enter both a shortcut label and a URL.');
      return;
    }
    const normalizedUrl = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
    const letter = title.charAt(0).toUpperCase();
    const swatch = ACCENT_SWATCHES[config.shortcuts.length % ACCENT_SWATCHES.length].value;

    onUpdateConfig({
      shortcuts: [
        ...config.shortcuts,
        {
          id: `sc-${Date.now()}`,
          title,
          url: normalizedUrl,
          accent: swatch,
          letter,
        },
      ],
    });
    setNewShortcutTitle('');
    setNewShortcutUrl('');
    setShortcutError('');
  };

  const handleRemoveShortcut = (id: string) => {
    onUpdateConfig({
      shortcuts: config.shortcuts.filter((s) => s.id !== id),
    });
  };

  return (
    <div className="space-y-6">
      {/* 1. Android APK Identity & Search Engine */}
      <section aria-labelledby="identity-heading" className="bg-white border border-[#E4E7EC] rounded-xl p-5 space-y-4">
        <div>
          <h2 id="identity-heading" className="text-base font-semibold text-[#0F172A]">
            APK Identity & Default Engine
          </h2>
          <p className="text-xs text-[#64748B] mt-0.5">
            Written directly into AndroidManifest.xml and Gradle applicationId.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="apk-app-name" className="block text-xs font-medium text-[#334155] mb-1.5">
              Browser App Name
            </label>
            <input
              id="apk-app-name"
              type="text"
              value={config.appName}
              onChange={(e) => onUpdateConfig({ appName: e.target.value })}
              className="w-full px-3 py-2 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A] focus:border-[#2563EB] focus:outline-none"
            />
            {validationErrors.appName && (
              <p className="mt-1 text-xs text-[#DC2626]">{validationErrors.appName}</p>
            )}
          </div>

          <div>
            <label htmlFor="apk-package-id" className="block text-xs font-medium text-[#334155] mb-1.5">
              Android Package ID
            </label>
            <input
              id="apk-package-id"
              type="text"
              value={config.packageId}
              onChange={(e) => onUpdateConfig({ packageId: e.target.value })}
              className="w-full px-3 py-2 text-sm font-mono bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A] focus:border-[#2563EB] focus:outline-none"
            />
            {validationErrors.packageId && (
              <p className="mt-1 text-xs text-[#DC2626]">{validationErrors.packageId}</p>
            )}
          </div>
        </div>

        <div>
          <label htmlFor="search-engine-select" className="block text-xs font-medium text-[#334155] mb-1.5">
            Default Omnibox Search Engine
          </label>
          <select
            id="search-engine-select"
            value={config.searchEngine}
            onChange={(e) =>
              onUpdateConfig({ searchEngine: e.target.value as SearchEngineId })
            }
            className="w-full sm:w-72 px-3 py-2 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A] focus:border-[#2563EB] focus:outline-none"
          >
            {Object.values(SEARCH_ENGINES).map((engine) => (
              <option key={engine.id} value={engine.id}>
                {engine.name} ({engine.domain})
              </option>
            ))}
          </select>
        </div>
      </section>

      {/* 2. Theme & Chrome Appearance */}
      <section aria-labelledby="appearance-heading" className="bg-white border border-[#E4E7EC] rounded-xl p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="appearance-heading" className="text-base font-semibold text-[#0F172A]">
              Chrome Theme & Geometry
            </h2>
            <p className="text-xs text-[#64748B] mt-0.5">
              Controls surface finish, OLED black mode, accent color, corner radius, and font zoom.
            </p>
          </div>
          {!themeModuleEnabled && (
            <button
              type="button"
              onClick={() => onEnableModule('theme-engine')}
              className="px-3 py-1.5 text-xs font-semibold text-[#2563EB] bg-[#EFF6FF] hover:bg-[#DBEAFE] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Enable Theme Module
            </button>
          )}
        </div>

        {!themeModuleEnabled && (
          <div className="p-3.5 rounded-lg bg-[#F8FAFC] border border-[#E4E7EC] text-xs text-[#475569]">
            Custom Theme & Accent Engine is currently stripped to save 32 ms cold start and 8.6 MB RAM. Enable the module to preview custom themes on the device.
          </div>
        )}

        <div className={!themeModuleEnabled ? 'opacity-50 pointer-events-none space-y-5' : 'space-y-5'}>
          {/* Theme Mode */}
          <div>
            <span className="block text-xs font-medium text-[#334155] mb-2">Surface Palette (5 Themes)</span>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {(
                [
                  { id: 'light', label: 'Studio Light', desc: '#FFFFFF', bg: '#FFFFFF', bar: '#F1F5F9', border: '#CBD5E1' },
                  { id: 'sepia', label: 'Warm Paper', desc: '#F7F1E3', bg: '#F7F1E3', bar: '#EDE3CE', border: '#D6C7A9' },
                  { id: 'graphite', label: 'Graphite Dark', desc: '#0F172A', bg: '#0F172A', bar: '#1E293B', border: '#334155' },
                  { id: 'midnight', label: 'Midnight Navy', desc: '#091124', bg: '#091124', bar: '#12203E', border: '#243B67' },
                  { id: 'amoled', label: 'AMOLED Black', desc: '#000000', bg: '#000000', bar: '#0D0D10', border: '#262626' },
                ] as Array<{ id: BrowserThemeMode; label: string; desc: string; bg: string; bar: string; border: string }>
              ).map((mode) => {
                const active = config.themeMode === mode.id;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => onUpdateConfig({ themeMode: mode.id })}
                    aria-pressed={active}
                    className={`p-2.5 rounded-lg border text-left transition-colors cursor-pointer ${
                      active
                        ? 'border-[#2563EB] bg-[#EFF6FF]/70 ring-1 ring-[#2563EB]/25'
                        : 'border-[#E4E7EC] hover:border-[#CBD5E1]'
                    }`}
                  >
                    <div
                      className="h-5 w-full rounded border mb-2 flex items-center px-1.5 gap-1"
                      style={{ backgroundColor: mode.bg, borderColor: mode.border }}
                      aria-hidden="true"
                    >
                      <span className="h-2 flex-1 rounded-xs" style={{ backgroundColor: mode.bar }} />
                      <span className="w-2 h-2 rounded-full" style={{ backgroundColor: config.accentColor }} />
                    </div>
                    <div className="text-xs font-semibold text-[#0F172A] truncate">{mode.label}</div>
                    <div className="text-[10px] font-mono text-[#64748B] mt-0.5">{mode.desc}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Accent Color */}
          <div>
            <span className="block text-xs font-medium text-[#334155] mb-2">Accent Color</span>
            <div className="flex flex-wrap items-center gap-2.5">
              {ACCENT_SWATCHES.map((swatch) => {
                const active = config.accentColor === swatch.value;
                return (
                  <button
                    key={swatch.value}
                    type="button"
                    onClick={() => onUpdateConfig({ accentColor: swatch.value })}
                    aria-label={`Select ${swatch.name} accent`}
                    aria-pressed={active}
                    className={`inline-flex items-center gap-2 px-3 py-2 min-h-[40px] rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                      active
                        ? 'border-[#0F172A] bg-[#F8FAFC] text-[#0F172A]'
                        : 'border-[#E4E7EC] text-[#475569] hover:border-[#CBD5E1]'
                    }`}
                  >
                    <span
                      className="w-3.5 h-3.5 rounded-full shrink-0"
                      style={{ backgroundColor: swatch.value }}
                      aria-hidden="true"
                    />
                    <span>{swatch.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Corner Radius & Density */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <span className="block text-xs font-medium text-[#334155] mb-2">Omnibox & Card Radius</span>
              <div className="flex items-center gap-1 p-1 bg-[#F1F5F9] rounded-lg">
                {(
                  [
                    { id: 'sharp', label: 'Sharp' },
                    { id: 'balanced', label: 'Balanced' },
                    { id: 'pill', label: 'Rounded' },
                  ] as Array<{ id: CornerRadiusPreset; label: string }>
                ).map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => onUpdateConfig({ cornerRadius: r.id })}
                    aria-pressed={config.cornerRadius === r.id}
                    className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                      config.cornerRadius === r.id
                        ? 'bg-white text-[#0F172A] shadow-xs'
                        : 'text-[#64748B] hover:text-[#0F172A]'
                    }`}
                  >
                    {r.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span className="block text-xs font-medium text-[#334155] mb-2">Toolbar Density</span>
              <div className="flex items-center gap-1 p-1 bg-[#F1F5F9] rounded-lg">
                {(
                  [
                    { id: 'compact', label: 'Compact' },
                    { id: 'standard', label: 'Standard' },
                    { id: 'comfortable', label: 'Roomy' },
                  ] as Array<{ id: DensityPreset; label: string }>
                ).map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => onUpdateConfig({ density: d.id })}
                    aria-pressed={config.density === d.id}
                    className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                      config.density === d.id
                        ? 'bg-white text-[#0F172A] shadow-xs'
                        : 'text-[#64748B] hover:text-[#0F172A]'
                    }`}
                  >
                    {d.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Font Scale Slider */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="font-scale-range" className="text-xs font-medium text-[#334155]">
                WebView Text Zoom
              </label>
              <span className="font-mono text-xs text-[#0F172A] tabular-nums">
                {config.fontScale}%
              </span>
            </div>
            <input
              id="font-scale-range"
              type="range"
              min={85}
              max={125}
              step={5}
              value={config.fontScale}
              onChange={(e) => onUpdateConfig({ fontScale: Number(e.target.value) })}
              className="w-full accent-[#2563EB] cursor-pointer"
            />
          </div>
        </div>
      </section>

      {/* 3. Speed Dial Shortcuts */}
      <section aria-labelledby="shortcuts-heading" className="bg-white border border-[#E4E7EC] rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="shortcuts-heading" className="text-base font-semibold text-[#0F172A]">
              Speed Dial Shortcuts
            </h2>
            <p className="text-xs text-[#64748B] mt-0.5">
              Pinned sites shown on the New Tab page when Speed Dial is enabled.
            </p>
          </div>
          {!speedDialEnabled && (
            <button
              type="button"
              onClick={() => onEnableModule('speed-dial')}
              className="px-3 py-1.5 text-xs font-semibold text-[#2563EB] bg-[#EFF6FF] hover:bg-[#DBEAFE] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Enable Speed Dial
            </button>
          )}
        </div>

        <ul className="divide-y divide-[#ECEFF3] border-t border-b border-[#ECEFF3]">
          {config.shortcuts.map((sc) => (
            <li key={sc.id} className="py-2.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <span
                  className="w-7 h-7 rounded-md text-white text-xs font-bold flex items-center justify-center shrink-0"
                  style={{ backgroundColor: sc.accent }}
                >
                  {sc.letter}
                </span>
                <div className="min-w-0">
                  <div className="text-sm font-medium text-[#0F172A] truncate">{sc.title}</div>
                  <div className="text-xs font-mono text-[#64748B] truncate">{sc.url}</div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleRemoveShortcut(sc.id)}
                aria-label={`Remove shortcut ${sc.title}`}
                className="min-w-[40px] min-h-[40px] flex items-center justify-center text-[#64748B] hover:text-[#DC2626] rounded-lg hover:bg-[#FEF2F2] transition-colors cursor-pointer"
              >
                <Trash2 className="w-4 h-4" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>

        <form onSubmit={handleAddShortcut} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
          <div className="sm:col-span-4">
            <label htmlFor="new-sc-title" className="sr-only">
              Shortcut label
            </label>
            <input
              id="new-sc-title"
              type="text"
              placeholder="Label (e.g. GitHub)"
              value={newShortcutTitle}
              onChange={(e) => setNewShortcutTitle(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A] focus:border-[#2563EB] focus:outline-none"
            />
          </div>
          <div className="sm:col-span-5">
            <label htmlFor="new-sc-url" className="sr-only">
              Shortcut URL
            </label>
            <input
              id="new-sc-url"
              type="text"
              placeholder="https://github.com"
              value={newShortcutUrl}
              onChange={(e) => setNewShortcutUrl(e.target.value)}
              className="w-full px-3 py-2 text-xs font-mono bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A] focus:border-[#2563EB] focus:outline-none"
            />
          </div>
          <div className="sm:col-span-3">
            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[38px] text-xs font-semibold text-white bg-[#0F172A] hover:bg-[#1E293B] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Add Shortcut</span>
            </button>
          </div>
        </form>
        {shortcutError && <p className="text-xs text-[#DC2626]">{shortcutError}</p>}
      </section>

      {/* 4. Custom CSS Injector */}
      <section aria-labelledby="css-heading" className="bg-white border border-[#E4E7EC] rounded-xl p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="css-heading" className="text-base font-semibold text-[#0F172A]">
              Global Custom CSS Injector
            </h2>
            <p className="text-xs text-[#64748B] mt-0.5">
              Injected into loaded pages when the Custom CSS Injector module is enabled.
            </p>
          </div>
          {!customCssEnabled && (
            <button
              type="button"
              onClick={() => onEnableModule('custom-css-injector')}
              className="px-3 py-1.5 text-xs font-semibold text-[#2563EB] bg-[#EFF6FF] hover:bg-[#DBEAFE] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Enable CSS Module
            </button>
          )}
        </div>

        <label htmlFor="custom-css-input" className="sr-only">
          Custom CSS rules
        </label>
        <textarea
          id="custom-css-input"
          rows={4}
          value={config.customCss}
          onChange={(e) => onUpdateConfig({ customCss: e.target.value })}
          disabled={!customCssEnabled}
          className="w-full p-3 text-xs font-mono bg-[#0F172A] text-[#E2E8F0] rounded-lg border border-[#1E293B] focus:border-[#2563EB] focus:outline-none disabled:opacity-50"
        />
      </section>
    </div>
  );
}
