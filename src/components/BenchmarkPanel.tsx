import { useState } from 'react';
import { Gauge, Play, ZapOff } from 'lucide-react';
import type { BenchmarkReport, BrowserMetrics, ModuleId } from '../types/browser';
import {
  STOCK_CHROME_APK_MB,
  STOCK_CHROME_RAM_MB,
  getHeaviestEnabledModules,
  runBenchmarkSimulation,
} from '../utils/browserEngine';

interface BenchmarkPanelProps {
  enabledModules: Record<ModuleId, boolean>;
  metrics: BrowserMetrics;
  onDisableModule: (id: ModuleId) => void;
}

export function BenchmarkPanel({
  enabledModules,
  metrics,
  onDisableModule,
}: BenchmarkPanelProps) {
  const [report, setReport] = useState<BenchmarkReport>(() =>
    runBenchmarkSimulation(enabledModules)
  );
  const [isRunning, setIsRunning] = useState(false);

  const heaviestModules = getHeaviestEnabledModules(enabledModules, 5);

  const handleRunBenchmark = () => {
    setIsRunning(true);
    window.setTimeout(() => {
      setReport(runBenchmarkSimulation(enabledModules));
      setIsRunning(false);
    }, 280);
  };

  return (
    <div className="space-y-6">
      {/* Runner Header + Summary */}
      <section aria-labelledby="bench-heading" className="bg-white border border-[#E4E7EC] rounded-xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-[#ECEFF3]">
          <div>
            <h2 id="bench-heading" className="text-base font-semibold text-[#0F172A]">
              Chromium Pipeline Speed Benchmark
            </h2>
            <p className="text-xs text-[#64748B] mt-0.5">
              Compares your active module selection against Bare-Metal Preset and Stock Chromium Mobile.
            </p>
          </div>
          <button
            type="button"
            onClick={handleRunBenchmark}
            disabled={isRunning}
            className="inline-flex items-center gap-2 px-4 py-2 min-h-[40px] text-xs font-semibold text-white bg-[#0F172A] hover:bg-[#1E293B] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{isRunning ? 'Running Benchmark...' : 'Run Speed Test'}</span>
          </button>
        </div>

        {/* Summary Comparison Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 py-5 border-b border-[#ECEFF3]">
          <div>
            <p className="text-xs text-[#64748B]">Your Custom Build</p>
            <p
              data-testid="bench-total-custom"
              className="mt-1 font-mono text-2xl font-semibold text-[#0F172A] tabular-nums"
            >
              {report.totalCustomMs} ms
            </p>
            <p className="mt-0.5 text-xs font-medium text-[#15803D] tabular-nums">
              {report.speedupVsStockPct >= 0
                ? `${report.speedupVsStockPct}% faster than stock`
                : `${Math.abs(report.speedupVsStockPct)}% slower than stock`}
            </p>
          </div>

          <div>
            <p className="text-xs text-[#64748B]">Bare-Metal Reference</p>
            <p className="mt-1 font-mono text-2xl font-semibold text-[#0F172A] tabular-nums">
              {report.totalBareMetalMs} ms
            </p>
            <p className="mt-0.5 text-xs text-[#64748B] tabular-nums">
              5 speed modules only
            </p>
          </div>

          <div>
            <p className="text-xs text-[#64748B]">Stock Chromium Mobile</p>
            <p className="mt-1 font-mono text-2xl font-semibold text-[#64748B] tabular-nums">
              {report.totalStockChromeMs} ms
            </p>
            <p className="mt-0.5 text-xs text-[#64748B] tabular-nums">
              {STOCK_CHROME_RAM_MB} MB RAM · {STOCK_CHROME_APK_MB} MB APK
            </p>
          </div>
        </div>

        {/* Pipeline Breakdown Bars */}
        <div className="pt-5 space-y-5">
          <div className="flex items-center justify-between text-xs text-[#64748B]">
            <span className="font-medium text-[#0F172A]">Stage Breakdown (lower is faster)</span>
            <span className="font-mono tabular-nums">Last run {report.timestamp}</span>
          </div>

          <div className="space-y-4">
            {report.stages.map((stage) => {
              const maxVal = Math.max(stage.stockChromeMs, stage.customMs, stage.bareMetalMs, 100);
              const customPct = Math.min(100, Math.round((stage.customMs / maxVal) * 100));
              const stockPct = Math.min(100, Math.round((stage.stockChromeMs / maxVal) * 100));

              return (
                <div key={stage.id} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-[#0F172A]">{stage.label}</span>
                    <span className="font-mono tabular-nums text-[#475569]">
                      <strong className="text-[#2563EB]">{stage.customMs} ms</strong>
                      <span className="text-[#94A3B8]"> / stock {stage.stockChromeMs} ms</span>
                    </span>
                  </div>
                  <div className="space-y-1">
                    <div className="h-2.5 w-full bg-[#F1F5F9] rounded-full overflow-hidden">
                      <div
                        className="h-full bg-[#2563EB] rounded-full transition-all duration-300"
                        style={{ width: `${customPct}%` }}
                      />
                    </div>
                    <div className="h-1.5 w-full bg-[#F8FAFC] rounded-full overflow-hidden">
                      <div
                        className="h-full bg-[#CBD5E1] rounded-full transition-all duration-300"
                        style={{ width: `${stockPct}%` }}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* One-Click Speed Optimizer: Disable Heaviest Optional Modules */}
      <section aria-labelledby="optimizer-heading" className="bg-white border border-[#E4E7EC] rounded-xl overflow-hidden">
        <div className="p-5 border-b border-[#ECEFF3]">
          <h2 id="optimizer-heading" className="text-base font-semibold text-[#0F172A]">
            Top Optional Modules Impacting Launch Speed
          </h2>
          <p className="text-xs text-[#64748B] mt-0.5">
            Disable any customization module below to reclaim RAM and shave cold-start latency immediately.
          </p>
        </div>

        {heaviestModules.length === 0 ? (
          <div className="p-8 text-center">
            <Gauge className="w-6 h-6 text-[#15803D] mx-auto mb-2" aria-hidden="true" />
            <p className="text-sm font-semibold text-[#0F172A]">
              Running at Bare-Metal Speed
            </p>
            <p className="text-xs text-[#64748B] mt-1">
              All heavy UI and customization modules are stripped. Cold start is {metrics.coldStartMs} ms.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-[#ECEFF3]">
            {heaviestModules.map((mod) => (
              <li
                key={mod.id}
                className="px-5 py-3.5 flex items-center justify-between gap-4"
              >
                <div className="min-w-0">
                  <div className="text-sm font-medium text-[#0F172A]">{mod.name}</div>
                  <div className="text-xs font-mono tabular-nums text-[#64748B] mt-0.5">
                    +{mod.startupMs} ms boot · +{mod.ramMb.toFixed(1)} MB RAM · +{mod.apkMb.toFixed(2)} MB APK
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onDisableModule(mod.id);
                    const nextModules = { ...enabledModules, [mod.id]: false };
                    setReport(runBenchmarkSimulation(nextModules));
                  }}
                  aria-label={`Disable ${mod.name} to speed up`}
                  className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-semibold text-[#B45309] bg-[#FFFBEB] hover:bg-[#FEF3C7] border border-[#FDE68A] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <ZapOff className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Disable</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
