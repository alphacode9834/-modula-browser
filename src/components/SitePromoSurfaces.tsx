import { useEffect, useState } from 'react';
import { ArrowUpRight, ExternalLink, X } from 'lucide-react';
import {
  sanitizeSafeUrl,
  type AdSpaceItem,
  type AnnouncementBarConfig,
  type SitePopupConfig,
} from '../utils/onlineRegistry';

const BAR_DISMISSED_KEY = 'modula_announcement_bar_dismissed_v1';
const POPUP_DISMISSED_KEY = 'modula_timed_popup_dismissed_v1';

export function AnnouncementBar({ bar }: { bar: AnnouncementBarConfig }) {
  const [dismissed, setDismissed] = useState<boolean>(() => {
    try {
      return window.sessionStorage.getItem(BAR_DISMISSED_KEY) === bar.message;
    } catch {
      return false;
    }
  });

  if (!bar.enabled || !bar.message.trim() || dismissed) return null;
  const safeHref = sanitizeSafeUrl(bar.ctaUrl);

  return (
    <div className="bg-[#0F172A] text-white border-b border-white/10">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 min-h-[36px] py-1.5 flex items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2.5 min-w-0">
          {bar.label && (
            <span className="font-mono font-semibold text-[#93C5FD] whitespace-nowrap shrink-0">
              {bar.label}
            </span>
          )}
          {bar.label && (
            <span aria-hidden="true" className="text-white/30">
              ·
            </span>
          )}
          <span className="text-white/90 truncate">{bar.message}</span>
          {safeHref && bar.ctaText && (
            <a
              href={safeHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-semibold text-[#93C5FD] hover:text-white underline underline-offset-2 whitespace-nowrap shrink-0"
            >
              <span>{bar.ctaText}</span>
              <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
            </a>
          )}
        </div>
        <button
          type="button"
          aria-label="Dismiss announcement"
          onClick={() => {
            setDismissed(true);
            try {
              window.sessionStorage.setItem(BAR_DISMISSED_KEY, bar.message);
            } catch {
              // Ignore sessionStorage errors
            }
          }}
          className="p-1 text-white/60 hover:text-white rounded cursor-pointer shrink-0"
        >
          <X className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

export function AdSpaceSlot({ space }: { space?: AdSpaceItem }) {
  if (!space || !space.enabled || !space.title.trim()) return null;
  const safeHref = sanitizeSafeUrl(space.ctaUrl);

  if (space.placement === 'sidebar-card') {
    return (
      <div className="mt-4 bg-white border border-[#E4E7EC] rounded-xl p-4 space-y-2">
        <div className="text-[11px] font-medium text-[#64748B]">
          {space.label || 'Sponsored'}
        </div>
        <div className="text-sm font-semibold text-[#0F172A] leading-snug">{space.title}</div>
        {space.description && (
          <p className="text-xs text-[#475569] leading-relaxed">{space.description}</p>
        )}
        {safeHref && space.ctaText && (
          <a
            href={safeHref}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs font-semibold text-[#2563EB] hover:text-[#1D4ED8] pt-1"
          >
            <span>{space.ctaText}</span>
            <ExternalLink className="w-3 h-3" aria-hidden="true" />
          </a>
        )}
      </div>
    );
  }

  return (
    <div className="bg-white border border-[#E4E7EC] rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div className="min-w-0 space-y-0.5">
        <div className="flex items-center gap-2 text-xs text-[#64748B]">
          <span className="font-medium">{space.label || 'Sponsored'}</span>
          <span aria-hidden="true">·</span>
          <span className="font-semibold text-[#0F172A] truncate">{space.title}</span>
        </div>
        {space.description && (
          <p className="text-xs text-[#475569] line-clamp-1">{space.description}</p>
        )}
      </div>
      {safeHref && space.ctaText && (
        <a
          href={safeHref}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[36px] rounded-lg border border-[#E4E7EC] bg-[#F8FAFC] hover:bg-[#F1F5F9] text-xs font-semibold text-[#0F172A] whitespace-nowrap shrink-0 transition-colors"
        >
          <span>{space.ctaText}</span>
          <ArrowUpRight className="w-3.5 h-3.5 text-[#2563EB]" aria-hidden="true" />
        </a>
      )}
    </div>
  );
}

export function TimedSitePopup({ popup }: { popup: SitePopupConfig }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!popup.enabled || !popup.title.trim()) return;
    try {
      if (window.sessionStorage.getItem(POPUP_DISMISSED_KEY) === popup.title) {
        return;
      }
    } catch {
      // Ignore storage errors
    }

    // Never fire on arrival; enforce >= 10 seconds dwell
    const delayMs = Math.max(10, popup.delaySeconds || 18) * 1000;
    const timer = window.setTimeout(() => {
      setOpen(true);
    }, delayMs);

    return () => window.clearTimeout(timer);
  }, [popup.enabled, popup.title, popup.delaySeconds]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        try {
          window.sessionStorage.setItem(POPUP_DISMISSED_KEY, popup.title);
        } catch {
          // Ignore
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, popup.title]);

  if (!open) return null;
  const safeHref = sanitizeSafeUrl(popup.ctaUrl);

  const dismiss = () => {
    setOpen(false);
    try {
      window.sessionStorage.setItem(POPUP_DISMISSED_KEY, popup.title);
    } catch {
      // Ignore
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="modula-site-popup-title"
      className="fixed inset-0 z-50 bg-[#0F172A]/45 backdrop-blur-xs flex items-end sm:items-center justify-center p-4"
    >
      <div className="w-full max-w-md bg-white border border-[#E4E7EC] rounded-xl p-6 shadow-xl space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            {popup.label && (
              <div className="text-xs font-medium text-[#2563EB]">{popup.label}</div>
            )}
            <h2
              id="modula-site-popup-title"
              className="font-display text-xl font-bold tracking-tight text-[#0F172A]"
            >
              {popup.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={dismiss}
            aria-label="Close popup"
            className="p-1.5 rounded-lg text-[#64748B] hover:text-[#0F172A] hover:bg-[#F1F5F9] cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <p className="text-sm text-[#475569] leading-relaxed">{popup.message}</p>

        <div className="flex items-center justify-end gap-2.5 pt-1">
          <button
            type="button"
            onClick={dismiss}
            className="px-4 py-2 min-h-[40px] rounded-lg border border-[#E4E7EC] text-xs font-semibold text-[#475569] hover:bg-[#F8FAFC] cursor-pointer"
          >
            {popup.dismissText || 'Close'}
          </button>
          {safeHref && popup.ctaText && (
            <a
              href={safeHref}
              target="_blank"
              rel="noopener noreferrer"
              onClick={dismiss}
              className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold transition-colors"
            >
              <span>{popup.ctaText}</span>
              <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
            </a>
          )}
        </div>
      </div>
    </div>
  );
}
