import { ArrowDown, ArrowUp, Minus, AlertTriangle, RefreshCw } from 'lucide-react';
import { formatPctFa, confidenceLabelFa, riskLabelFa } from '../lib/format.ts';
import type { ConfidenceLevel, RiskLevel } from '../../shared/types.ts';

export function ChangeDisplay({ value, decimals = 2 }: { value: number | null | undefined; decimals?: number }) {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return <span className="text-[var(--text-muted)]">—</span>;
  }
  const isPos = value > 0.005;
  const isNeg = value < -0.005;
  const colorClass = isPos
    ? 'text-[var(--gain)]'
    : isNeg
      ? 'text-[var(--loss)]'
      : 'text-[var(--text-muted)]';

  return (
    <span className={`inline-flex items-center gap-1 font-medium num-fa ${colorClass}`}>
      {isPos ? <ArrowUp className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> : isNeg ? <ArrowDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> : <Minus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
      <span dir="ltr" className="num-cell">{formatPctFa(value, decimals)}</span>
    </span>
  );
}

/**
 * Unboxed semantic text labels (zero-pill discipline; never color alone).
 */
export function RiskText({ level, score }: { level: RiskLevel | null; score?: number | null }) {
  if (!level) return <span className="text-[var(--text-muted)]">—</span>;
  const colorClass =
    level === 'low'
      ? 'text-[var(--gain)]'
      : level === 'high'
        ? 'text-[var(--loss)]'
        : 'text-[#9a6700] dark:text-[#f3c864]';
  return (
    <span className={`inline-flex items-center gap-1 text-sm font-medium whitespace-nowrap ${colorClass}`}>
      <span>{riskLabelFa(level)}</span>
      {score !== null && score !== undefined && (
        <span className="text-xs opacity-80 num-fa">({score})</span>
      )}
    </span>
  );
}

export function ConfidenceText({ level, score }: { level: ConfidenceLevel | null; score?: number | null }) {
  if (!level) return <span className="text-[var(--text-muted)]">—</span>;
  const colorClass =
    level === 'high'
      ? 'text-[var(--gain)]'
      : level === 'low'
        ? 'text-[var(--loss)]'
        : 'text-[var(--text-secondary)]';
  return (
    <span className={`inline-flex items-center gap-1 text-sm font-medium whitespace-nowrap ${colorClass}`}>
      <span>{confidenceLabelFa(level)}</span>
      {score !== null && score !== undefined && (
        <span className="text-xs opacity-80 num-fa">({score})</span>
      )}
    </span>
  );
}

export function LoadingSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="space-y-4 animate-pulse" aria-label="در حال بارگذاری">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="h-24 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-hairline)]" />
        ))}
      </div>
      <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 space-y-3">
        {Array.from({ length: rows }).map((_, idx) => (
          <div key={idx} className="h-8 rounded bg-[var(--bg-subtle)]" />
        ))}
      </div>
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 text-center">
      <AlertTriangle className="h-6 w-6 mx-auto mb-2 text-[var(--loss)]" aria-hidden="true" />
      <p className="text-sm font-medium text-[var(--text-primary)]">{message}</p>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="mt-4 inline-flex items-center gap-2 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-4 py-2 text-sm font-medium text-[var(--text-primary)] hover:opacity-90 transition-opacity cursor-pointer"
        >
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          تلاش مجدد
        </button>
      )}
    </div>
  );
}

export function EmptyDataState({ onSync }: { onSync?: () => void }) {
  return (
    <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-8 text-center">
      <p className="text-base font-semibold text-[var(--text-primary)]">هنوز داده‌ای دریافت نشده</p>
      <p className="mt-1 text-sm text-[var(--text-secondary)]">
        برای نمایش اطلاعات بازار، ابتدا همگام‌سازی داده را اجرا کنید.
      </p>
      {onSync && (
        <button
          type="button"
          onClick={onSync}
          className="mt-4 inline-flex items-center gap-2 rounded-md bg-[var(--accent)] px-4 py-2 text-sm font-medium text-white hover:opacity-95 transition-opacity cursor-pointer"
        >
          به‌روزرسانی داده‌ها
        </button>
      )}
    </div>
  );
}
