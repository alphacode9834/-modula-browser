import { useMemo, useState } from 'react';
import { RotateCcw, Search, Zap } from 'lucide-react';
import {
  BROWSER_MODULES,
  MODULE_CATEGORIES,
  PRESET_DEFINITIONS,
} from '../data/modules';
import type { ModuleCategory, ModuleId, PresetId } from '../types/browser';

interface ModulesPanelProps {
  enabledModules: Record<ModuleId, boolean>;
  activePreset: PresetId | null;
  onToggleModule: (id: ModuleId) => void;
  onApplyPreset: (presetId: PresetId) => void;
  onDisableAllOptional: () => void;
}

const PRESET_LIST: PresetId[] = ['bare-metal', 'balanced', 'max-custom', 'minimal-focus'];

export function ModulesPanel({
  enabledModules,
  activePreset,
  onToggleModule,
  onApplyPreset,
  onDisableAllOptional,
}: ModulesPanelProps) {
  const [selectedCategory, setSelectedCategory] = useState<'all' | ModuleCategory>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const filteredModules = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return BROWSER_MODULES.filter((mod) => {
      if (selectedCategory !== 'all' && mod.category !== selectedCategory) {
        return false;
      }
      if (!q) return true;
      return (
        mod.name.toLowerCase().includes(q) ||
        mod.shortDesc.toLowerCase().includes(q) ||
        mod.chromiumLayer.toLowerCase().includes(q)
      );
    });
  }, [selectedCategory, searchQuery]);

  return (
    <div className="space-y-6">
      {/* Speed Presets */}
      <section aria-labelledby="presets-heading" className="bg-white border border-[#E4E7EC] rounded-xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h2 id="presets-heading" className="text-base font-semibold text-[#0F172A]">
              Speed & Module Profiles
            </h2>
            <p className="text-xs text-[#64748B] mt-0.5">
              Disable customization modules you do not need to strip them out of the Chromium APK at compile time.
            </p>
          </div>
          <button
            type="button"
            onClick={onDisableAllOptional}
            className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-medium text-[#475569] hover:text-[#0F172A] bg-[#F8FAFC] hover:bg-[#F1F5F9] border border-[#E4E7EC] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Strip All Modules</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {PRESET_LIST.map((presetId) => {
            const preset = PRESET_DEFINITIONS[presetId];
            const isSelected = activePreset === presetId;
            return (
              <button
                key={presetId}
                type="button"
                onClick={() => onApplyPreset(presetId)}
                aria-pressed={isSelected}
                className={`text-left p-3.5 rounded-lg border transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] ${
                  isSelected
                    ? 'border-[#2563EB] bg-[#EFF6FF]/60'
                    : 'border-[#E4E7EC] bg-white hover:border-[#CBD5E1] hover:bg-[#F8FAFC]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-[#0F172A]">
                    {preset.name}
                  </span>
                  <span className="font-mono text-xs text-[#64748B] tabular-nums whitespace-nowrap shrink-0">
                    {preset.enabledIds.length} modules
                  </span>
                </div>
                <p className="text-xs text-[#64748B] mt-1 leading-relaxed">
                  {preset.tagline}
                </p>
              </button>
            );
          })}
        </div>
      </section>

      {/* Module Registry List */}
      <section aria-labelledby="modules-list-heading" className="bg-white border border-[#E4E7EC] rounded-xl overflow-hidden">
        <div className="p-5 border-b border-[#ECEFF3] space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 id="modules-list-heading" className="text-base font-semibold text-[#0F172A]">
                Browser Modules
              </h2>
              <p className="text-xs text-[#64748B] mt-0.5">
                Every switch live-updates the Android browser preview and Gradle BuildConfig flags.
              </p>
            </div>

            <div className="relative w-full sm:w-60">
              <Search
                className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <label htmlFor="module-search" className="sr-only">
                Filter modules
              </label>
              <input
                id="module-search"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter modules..."
                className="w-full pl-9 pr-3 py-2 text-sm bg-[#F8FAFC] border border-[#E4E7EC] rounded-lg text-[#0F172A] placeholder:text-[#94A3B8] focus:bg-white focus:border-[#2563EB] focus:outline-none transition-colors"
              />
            </div>
          </div>

          {/* Category segmented filter bar */}
          <div
            role="tablist"
            aria-label="Filter modules by category"
            className="flex items-center gap-1 p-1 bg-[#F1F5F9] rounded-lg overflow-x-auto no-scrollbar"
          >
            {MODULE_CATEGORIES.map((cat) => {
              const active = selectedCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setSelectedCategory(cat.id)}
                  className={`px-3 py-1.5 min-h-[36px] text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-white text-[#0F172A] shadow-xs'
                      : 'text-[#64748B] hover:text-[#0F172A]'
                  }`}
                >
                  {cat.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Hairline-divided module rows */}
        {filteredModules.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-[#0F172A]">No modules match "{searchQuery}"</p>
            <p className="text-xs text-[#64748B] mt-1">
              Clear your search filter to see all {BROWSER_MODULES.length} modular Chromium subsystems.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setSelectedCategory('all');
              }}
              className="mt-4 px-4 py-2 text-xs font-semibold text-[#2563EB] hover:bg-[#EFF6FF] rounded-lg transition-colors cursor-pointer"
            >
              Reset Filter
            </button>
          </div>
        ) : (
          <ul className="divide-y divide-[#ECEFF3]">
            {filteredModules.map((mod) => {
              const enabled = Boolean(enabledModules[mod.id]);
              return (
                <li
                  key={mod.id}
                  className={`px-5 py-4 flex items-start justify-between gap-4 transition-colors ${
                    enabled ? 'bg-white' : 'bg-[#FAFBFC]'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                      <h3 className="text-sm font-semibold text-[#0F172A]">
                        {mod.name}
                      </h3>
                      <span className="text-xs text-[#64748B] font-mono">
                        {mod.chromiumLayer}
                      </span>
                    </div>

                    <p className="text-xs text-[#475569] mt-1 leading-relaxed max-w-2xl">
                      {mod.shortDesc}
                    </p>

                    {/* Clean unboxed metadata with typographic separators (Zero-Pill Rule) */}
                    <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-mono tabular-nums text-[#64748B]">
                      <span>+{mod.startupMs} ms boot</span>
                      <span aria-hidden="true">·</span>
                      <span className={mod.ramMb < 0 ? 'text-[#15803D] font-medium' : undefined}>
                        {mod.ramMb >= 0 ? `+${mod.ramMb.toFixed(1)}` : mod.ramMb.toFixed(1)} MB RAM
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>+{mod.apkMb.toFixed(2)} MB APK</span>
                      {mod.pageLoadDeltaMs < 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 text-[#15803D] font-medium">
                            <Zap className="w-3 h-3" aria-hidden="true" />
                            {Math.abs(mod.pageLoadDeltaMs)} ms faster load
                          </span>
                        </>
                      )}
                      {mod.pageLoadDeltaMs > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-[#B45309]">
                            +{mod.pageLoadDeltaMs} ms render cost
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Accessible switch button with >=44px touch target */}
                  <div className="pt-0.5 shrink-0 flex items-center gap-3">
                    <span
                      className={`hidden sm:inline text-xs font-medium tabular-nums ${
                        enabled ? 'text-[#0F172A]' : 'text-[#94A3B8]'
                      }`}
                    >
                      {enabled ? 'Enabled' : 'Stripped'}
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={enabled}
                      aria-label={`Toggle ${mod.name}`}
                      onClick={() => onToggleModule(mod.id)}
                      className="min-w-[44px] min-h-[44px] flex items-center justify-center cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] rounded-lg"
                    >
                      <span
                        className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                          enabled ? 'bg-[#2563EB]' : 'bg-[#CBD5E1]'
                        }`}
                      >
                        <span
                          className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                            enabled ? 'translate-x-6' : 'translate-x-1'
                          }`}
                        />
                      </span>
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
