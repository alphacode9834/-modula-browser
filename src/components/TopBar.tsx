import { Download, Loader2 } from 'lucide-react';
import type { StudioView } from '../types/browser';
import { MODULA_LAUNCHER_ICON_PNG_B64 } from '../utils/modulaIconData';

interface TopBarProps {
  activeView: StudioView;
  onSelectView: (view: StudioView) => void;
  onExportApk: () => void;
  isBuildingApk?: boolean;
  apkFilename?: string;
}

const NAV_ITEMS: Array<{ id: StudioView; label: string }> = [
  { id: 'modules', label: 'Modules' },
  { id: 'customize', label: 'Customize' },
  { id: 'benchmark', label: 'Benchmark' },
  { id: 'apk-code', label: 'Builds' },
];

export function TopBar({
  activeView,
  onSelectView,
  onExportApk,
  isBuildingApk = false,
  apkFilename = 'modula.apk',
}: TopBarProps) {
  return (
    <header className="sticky top-0 z-30 h-14 bg-white/95 backdrop-blur-sm border-b border-[#E4E7EC]">
      <div className="max-w-[1440px] mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-4 sm:gap-8">
        {/* Zone 1: Brand Logo & Wordmark */}
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            onSelectView('modules');
          }}
          className="inline-flex items-center gap-2.5 font-display text-lg font-bold tracking-tight text-[#0F172A] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] rounded"
        >
          <img
            src={`data:image/png;base64,${MODULA_LAUNCHER_ICON_PNG_B64}`}
            alt="Modula logo"
            className="w-7 h-7 rounded-md object-cover shrink-0"
          />
          <span>Modula</span>
        </a>

        {/* Zone 2: 4 single-line text navigation links */}
        <nav
          aria-label="Studio workspace views"
          className="hidden md:flex items-center gap-7 text-sm font-medium"
        >
          {NAV_ITEMS.map((item) => {
            const isActive = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectView(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`relative py-4 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] ${
                  isActive
                    ? 'text-[#0F172A]'
                    : 'text-[#64748B] hover:text-[#0F172A]'
                }`}
              >
                {item.label}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute bottom-0 left-0 right-0 h-0.5 bg-[#2563EB]"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single Primary Action */}
        <div className="flex items-center min-w-0 shrink">
          <button
            type="button"
            onClick={onExportApk}
            disabled={isBuildingApk}
            title={isBuildingApk ? `Building ${apkFilename}...` : `Export ${apkFilename}`}
            className="inline-flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 min-h-[40px] max-w-[210px] sm:max-w-none text-xs sm:text-sm font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] active:scale-[0.99] disabled:opacity-70 disabled:cursor-wait rounded-lg transition-all whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB]"
          >
            {isBuildingApk ? (
              <Loader2 className="w-4 h-4 shrink-0 animate-spin" aria-hidden="true" />
            ) : (
              <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
            )}
            <span className="truncate">
              {isBuildingApk ? `Building ${apkFilename}...` : `Export ${apkFilename}`}
            </span>
          </button>
        </div>
      </div>
    </header>
  );
}
