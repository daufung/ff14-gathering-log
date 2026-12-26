import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Info, X } from 'lucide-react';

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastState {
  id: number;
  message: string;
  kind: 'success' | 'info';
  action?: ToastAction;
  durationMs?: number;
}

interface ToastProps {
  toast: ToastState | null;
  onDismiss: () => void;
}

type DocumentWithAriaNotify = Document & {
  ariaNotify?: (message: string, options?: { priority?: 'normal' | 'high' }) => void;
};

export function Toast({ toast, onDismiss }: ToastProps) {
  const popoverRef = useRef<HTMLDivElement>(null);
  const priorFocusRef = useRef<HTMLElement | null>(null);
  const [renderedToast, setRenderedToast] = useState<ToastState | null>(toast);
  const [paused, setPaused] = useState(false);
  const [liveAnnouncement, setLiveAnnouncement] = useState('');

  if (toast && toast !== renderedToast) {
    setRenderedToast(toast);
  }

  // Sync native popover="manual" top-layer visibility (with graceful CSS fallback)
  useEffect(() => {
    const el = popoverRef.current;
    if (!el || typeof el.showPopover !== 'function') return;

    if (toast) {
      if (!el.matches(':popover-open')) {
        try {
          el.showPopover();
        } catch {
          // Ignore if already transitioning or detached
        }
      }
    } else if (el.matches(':popover-open')) {
      try {
        el.hidePopover();
      } catch {
        // Ignore if already hidden
      }
    }
  }, [toast]);

  // Announce toast via ariaNotify() with polite live-region fallback
  useEffect(() => {
    if (!toast) return;
    const announcement = toast.action ? `${toast.message}，可使用操作按鈕` : toast.message;
    const doc = document as DocumentWithAriaNotify;
    if (typeof doc.ariaNotify === 'function') {
      doc.ariaNotify(announcement, { priority: 'normal' });
      return;
    }
    setLiveAnnouncement('');
    const rafId = window.requestAnimationFrame(() => {
      setLiveAnnouncement(announcement);
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [toast]);

  // Auto-dismiss timer paused while hovered or focused inside toast
  useEffect(() => {
    if (!toast || paused) return;
    const ms = toast.durationMs ?? (toast.action ? 6000 : 3000);
    const timer = window.setTimeout(() => {
      onDismiss();
    }, ms);
    return () => window.clearTimeout(timer);
  }, [toast, paused, onDismiss]);

  const restoreFocusIfInsideToast = () => {
    const el = popoverRef.current;
    const active = document.activeElement;
    if (el && active && el.contains(active)) {
      const prior = priorFocusRef.current;
      if (prior && prior.isConnected) {
        prior.focus();
      }
    }
    priorFocusRef.current = null;
  };

  const handleManualDismiss = () => {
    restoreFocusIfInsideToast();
    setPaused(false);
    onDismiss();
  };

  const handleActionClick = () => {
    if (!toast?.action) return;
    restoreFocusIfInsideToast();
    setPaused(false);
    toast.action.onClick();
  };

  const display = toast ?? renderedToast;
  const isOpen = toast !== null;

  return (
    <div role="region" aria-label="通知">
      <p className="visually-hidden">通知訊息</p>
      <div role="status" aria-live="polite" aria-atomic="true" className="visually-hidden">
        {liveAnnouncement}
      </div>

      <div
        ref={popoverRef}
        {...({ popover: 'manual' } as Record<string, string>)}
        data-open={isOpen ? 'true' : 'false'}
        aria-hidden={!isOpen}
        inert={!isOpen}
        className="ff-toast text-sm font-medium"
        style={{
          borderColor:
            display?.kind === 'success' ? 'rgba(52, 211, 153, 0.45)' : 'var(--border-strong)',
        }}
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => {
          const el = popoverRef.current;
          if (!el || !el.contains(document.activeElement)) {
            setPaused(false);
          }
        }}
        onFocusCapture={(e) => {
          const el = popoverRef.current;
          if (el && e.relatedTarget instanceof HTMLElement && !el.contains(e.relatedTarget)) {
            priorFocusRef.current = e.relatedTarget;
          }
          setPaused(true);
        }}
        onBlurCapture={(e) => {
          const el = popoverRef.current;
          if (!el || !el.contains(e.relatedTarget as Node | null)) {
            setPaused(false);
          }
        }}
      >
        {display && (
          <>
            {display.kind === 'success' ? (
              <CheckCircle2
                className="h-4 w-4 shrink-0"
                style={{ color: 'var(--accent-emerald)' }}
                aria-hidden="true"
              />
            ) : (
              <Info
                className="h-4 w-4 shrink-0"
                style={{ color: 'var(--accent-gold)' }}
                aria-hidden="true"
              />
            )}
            <span className="min-w-0 flex-1 break-words">{display.message}</span>
            {display.action && (
              <button
                type="button"
                tabIndex={isOpen ? 0 : -1}
                onClick={handleActionClick}
                className="btn-surface btn-gold shrink-0 px-2.5 py-1 text-xs font-semibold"
                style={{ minBlockSize: '28px' }}
              >
                {display.action.label}
              </button>
            )}
            <button
              type="button"
              tabIndex={isOpen ? 0 : -1}
              onClick={handleManualDismiss}
              aria-label="關閉通知"
              className="inline-flex shrink-0 cursor-pointer items-center justify-center rounded p-1 transition-colors hover:bg-[var(--bg-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-gold)]"
              style={{ color: 'var(--text-muted)', minBlockSize: '28px', minInlineSize: '28px' }}
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </>
        )}
      </div>
    </div>
  );
}
