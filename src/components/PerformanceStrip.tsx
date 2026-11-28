import type { BrowserMetrics } from '../types/browser';

interface PerformanceStripProps {
  metrics: BrowserMetrics;
}

export function PerformanceStrip({ metrics }: PerformanceStripProps) {
  const ratingColor =
    metrics.speedRating === 'Ultra-Fast'
      ? 'text-[#15803D]'
      : metrics.speedRating === 'Fast'
        ? 'text-[#2563EB]'
        : metrics.speedRating === 'Balanced'
          ? 'text-[#0F172A]'
          : 'text-[#B45309]';

  return (
    <section
      aria-label="Live Chromium build footprint"
      data-testid="performance-strip"
      className="bg-[#ECEFF3] border border-[#E4E7EC] rounded-xl overflow-hidden"
    >
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-px">
        <div className="bg-white p-3.5 sm:p-4">
          <p className="text-xs font-medium text-[#64748B]">Estimated Cold Start</p>
          <div className="mt-1 flex items-baseline gap-2">
            <span
              data-testid="metric-cold-start"
              className="font-mono text-2xl font-semibold text-[#0F172A] tabular-nums"
            >
              {metrics.coldStartMs} ms
            </span>
          </div>
          <p className="mt-1 text-xs text-[#64748B] tabular-nums">
            {metrics.startupSavedMs > 0
              ? `Saved ${metrics.startupSavedMs} ms vs full build`
              : 'All modules loaded at launch'}
          </p>
        </div>

        <div className="bg-white p-3.5 sm:p-4">
          <p className="text-xs font-medium text-[#64748B]">Base Memory Footprint</p>
          <div className="mt-1 flex items-baseline gap-2">
            <span
              data-testid="metric-ram"
              className="font-mono text-2xl font-semibold text-[#0F172A] tabular-nums"
            >
              {metrics.baseRamMb.toFixed(1)} MB
            </span>
          </div>
          <p className="mt-1 text-xs text-[#64748B] tabular-nums">
            {metrics.ramSavedMb > 0
              ? `Reclaimed ${metrics.ramSavedMb.toFixed(1)} MB RAM`
              : 'Maximum heap allocation'}
          </p>
        </div>

        <div className="bg-white p-3.5 sm:p-4">
          <p className="text-xs font-medium text-[#64748B]">Compiled APK Size</p>
          <div className="mt-1 flex items-baseline gap-2">
            <span
              data-testid="metric-apk-size"
              className="font-mono text-2xl font-semibold text-[#0F172A] tabular-nums"
            >
              {metrics.apkSizeMb.toFixed(2)} MB
            </span>
          </div>
          <p className="mt-1 text-xs text-[#64748B] tabular-nums">
            Uses Android System WebView
          </p>
        </div>

        <div className="bg-white p-3.5 sm:p-4">
          <p className="text-xs font-medium text-[#64748B]">Active Modules</p>
          <div className="mt-1 flex items-baseline gap-2">
            <span
              data-testid="metric-active-modules"
              className="font-mono text-2xl font-semibold text-[#0F172A] tabular-nums"
            >
              {metrics.enabledCount}/{metrics.totalCount}
            </span>
            <span className={`text-xs font-semibold ${ratingColor}`}>
              {metrics.speedRating}
            </span>
          </div>
          <p className="mt-1 text-xs text-[#64748B] tabular-nums">
            Avg page load {metrics.avgPageLoadMs} ms
          </p>
        </div>
      </div>
    </section>
  );
}
