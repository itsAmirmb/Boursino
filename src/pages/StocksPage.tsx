import { useEffect, useState } from 'react';
import { api, type RankingsPayload } from '../api/client.ts';
import {
  formatBillionToman,
  formatIntegerFa,
  formatPriceRial,
  formatScoreFa,
} from '../lib/format.ts';
import { ChangeDisplay, ConfidenceText, ErrorState, LoadingSkeleton, RiskText } from '../components/States.tsx';
import { Search, Scale, X } from 'lucide-react';

interface StocksPageProps {
  onNavigate: (path: string) => void;
  compareCodes: string[];
  onToggleCompare: (code: string) => void;
}

export function StocksPage({ onNavigate, compareCodes, onToggleCompare }: StocksPageProps) {
  const [params, setParams] = useState(() => new URLSearchParams(window.location.search));
  const [data, setData] = useState<RankingsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const search = params.get('search') || '';
  const industry = params.get('industry') || '';
  const risk = params.get('risk') || '';
  const minConf = params.get('min_confidence') || '0';
  const minVal = params.get('min_value') || '0';
  const sort = params.get('sort') || 'score_desc';
  const includeUnscored = params.get('include_unscored') !== 'false';

  const updateParam = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (!value || value === '0' || (key === 'sort' && value === 'score_desc') || (key === 'include_unscored' && value === 'true')) {
      next.delete(key);
    } else {
      next.set(key, value);
    }
    const qs = next.toString();
    window.history.replaceState({}, '', `/stocks${qs ? `?${qs}` : ''}`);
    setParams(next);
  };

  const resetFilters = () => {
    window.history.replaceState({}, '', '/stocks');
    setParams(new URLSearchParams());
  };

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getRankings(params);
      setData(res.data);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'خطا در دریافت جدول رتبه‌بندی');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [params]);

  const hasFilters = Boolean(search || industry || risk || minConf !== '0' || minVal !== '0' || !includeUnscored);

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-4 border-b border-[var(--border-hairline)] pb-5">
        <div>
          <h1 className="text-2xl font-bold text-[var(--text-primary)] tracking-tight">رتبه‌بندی و جستجوی سهم‌ها</h1>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            فیلترها در نشانی مرورگر ذخیره می‌شوند. جستجو از حروف فارسی و عربی (ي/ك) و ارقام فارسی/لاتین پشتیبانی می‌کند.
            صندوق‌های طلا از رتبه‌بندی سهام حذف شده‌اند.
          </p>
        </div>
        {compareCodes.length > 0 && (
          <button
            type="button"
            onClick={() => onNavigate(`/compare?symbols=${compareCodes.join(',')}`)}
            className="inline-flex items-center gap-2 rounded-md bg-[var(--accent)] px-4 py-2 text-xs font-medium text-white hover:opacity-95 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Scale className="h-3.5 w-3.5" aria-hidden="true" />
            مقایسه {formatIntegerFa(compareCodes.length)} نماد
          </button>
        )}
      </div>

      {/* Filters Toolbar */}
      <section className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <div className="lg:col-span-2 relative">
            <Search className="h-4 w-4 absolute start-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" aria-hidden="true" />
            <input
              type="search"
              value={search}
              onChange={(e) => updateParam('search', e.target.value)}
              placeholder="جستجو: فولاد، فملي، بانک..."
              className="w-full rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] ps-9 pe-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
            />
          </div>

          <select
            value={industry}
            onChange={(e) => updateParam('industry', e.target.value)}
            aria-label="فیلتر صنعت"
            className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
          >
            <option value="">همهٔ صنایع</option>
            {(data?.industries || []).map((ind) => (
              <option key={ind} value={ind}>
                {ind}
              </option>
            ))}
          </select>

          <select
            value={risk}
            onChange={(e) => updateParam('risk', e.target.value)}
            aria-label="فیلتر ریسک"
            className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
          >
            <option value="">همهٔ سطوح ریسک</option>
            <option value="low">ریسک کم</option>
            <option value="medium">ریسک متوسط</option>
            <option value="high">ریسک زیاد</option>
          </select>

          <select
            value={minConf}
            onChange={(e) => updateParam('min_confidence', e.target.value)}
            aria-label="حداقل اطمینان داده"
            className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
          >
            <option value="0">اطمینان: همه</option>
            <option value="60">حداقل ۶۰ (متوسط+)</option>
            <option value="80">حداقل ۸۰ (بالا)</option>
          </select>

          <select
            value={sort}
            onChange={(e) => updateParam('sort', e.target.value)}
            aria-label="مرتب‌سازی"
            className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
          >
            <option value="score_desc">مرتب‌سازی: بیشترین امتیاز</option>
            <option value="score_asc">کمترین امتیاز</option>
            <option value="change_desc">بیشترین رشد روزانه</option>
            <option value="value_desc">بیشترین ارزش معاملات</option>
            <option value="risk_asc">کمترین ریسک</option>
            <option value="confidence_desc">بیشترین اطمینان داده</option>
          </select>
        </div>

        <div className="mt-3 pt-3 border-t border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--text-secondary)]">
          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={includeUnscored}
                onChange={(e) => updateParam('include_unscored', e.target.checked ? 'true' : 'false')}
                className="accent-[var(--accent)]"
              />
              نمایش سهم‌های امتیازدهی‌نشده با دلیل
            </label>
            <label className="inline-flex items-center gap-2">
              <span>حداقل میانه ارزش ۲۰ روزه:</span>
              <select
                value={minVal}
                onChange={(e) => updateParam('min_value', e.target.value)}
                className="rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2 py-1 text-xs text-[var(--text-primary)]"
              >
                <option value="0">همه</option>
                <option value="1">۱ میلیارد تومان+</option>
                <option value="100">۱۰۰ میلیارد تومان+</option>
                <option value="200">۲۰۰ میلیارد تومان+</option>
              </select>
            </label>
          </div>
          <div className="flex items-center gap-3">
            {data && (
              <span className="num-fa">
                نمایش {formatIntegerFa(data.items.length)} از {formatIntegerFa(data.total)} نماد
              </span>
            )}
            {hasFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex items-center gap-1 text-[var(--accent)] hover:underline cursor-pointer"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
                پاک‌کردن فیلترها
              </button>
            )}
          </div>
        </div>
      </section>

      {loading ? (
        <LoadingSkeleton rows={8} />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : !data || data.items.length === 0 ? (
        <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-8 text-center text-sm text-[var(--text-secondary)]">
          نمادی با فیلترهای انتخاب‌شده پیدا نشد.
        </div>
      ) : (
        <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden">
          {/* Desktop Table */}
          <div className="hidden lg:block overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-xs text-[var(--text-secondary)]">
                  <th className="py-2.5 px-3 text-right font-medium">مقایسه</th>
                  <th className="py-2.5 px-3 text-right font-medium">رتبه</th>
                  <th className="py-2.5 px-3 text-right font-medium">نماد و صنعت</th>
                  <th className="py-2.5 px-3 text-left font-medium">پایانی (ریال)</th>
                  <th className="py-2.5 px-3 text-left font-medium">تغییر</th>
                  <th className="py-2.5 px-3 text-left font-medium">ارزش روز</th>
                  <th className="py-2.5 px-3 text-left font-medium">امتیاز</th>
                  <th className="py-2.5 px-3 text-right font-medium">ریسک</th>
                  <th className="py-2.5 px-3 text-right font-medium">اطمینان</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]">
                {data.items.map((row) => {
                  const selected = compareCodes.includes(row.ins_code);
                  return (
                    <tr
                      key={row.ins_code}
                      className="hover:bg-[var(--bg-subtle)] transition-colors"
                    >
                      <td className="py-3 px-3">
                        <input
                          type="checkbox"
                          checked={selected}
                          disabled={!selected && compareCodes.length >= 4}
                          onChange={() => onToggleCompare(row.ins_code)}
                          aria-label={`افزودن ${row.symbol} به مقایسه`}
                          className="accent-[var(--accent)] cursor-pointer disabled:opacity-40"
                        />
                      </td>
                      <td className="py-3 px-3 text-xs text-[var(--text-muted)] num-fa whitespace-nowrap">
                        {row.rank ? `${formatIntegerFa(row.rank)} / ${formatIntegerFa(row.total_scored)}` : '—'}
                      </td>
                      <td
                        className="py-3 px-3 cursor-pointer"
                        onClick={() => onNavigate(`/stocks/${row.ins_code}`)}
                      >
                        <div className="flex items-baseline gap-2">
                          <span className="font-bold text-[var(--text-primary)] hover:text-[var(--accent)]">
                            {row.symbol}
                          </span>
                          <span className="text-xs text-[var(--text-muted)] truncate max-w-[160px]">{row.name}</span>
                        </div>
                        <div className="text-xs text-[var(--text-secondary)]">
                          {row.industry}
                          {!row.eligible && row.not_scored_reason && (
                            <span className="ms-2 text-[#9a6700] dark:text-[#f3c864]">· {row.not_scored_reason}</span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-left num-cell whitespace-nowrap">{formatIntegerFa(row.close)}</td>
                      <td className="py-3 px-3 text-left whitespace-nowrap">
                        <ChangeDisplay value={row.change_pct} />
                      </td>
                      <td className="py-3 px-3 text-left text-xs text-[var(--text-secondary)] num-fa whitespace-nowrap">
                        {formatBillionToman(row.value, false)} م.ت
                      </td>
                      <td
                        className="py-3 px-3 text-left font-bold text-[var(--accent)] num-cell cursor-pointer whitespace-nowrap"
                        onClick={() => onNavigate(`/stocks/${row.ins_code}`)}
                      >
                        {row.score !== null ? formatScoreFa(row.score, 1) : 'امتیاز ندارد'}
                      </td>
                      <td className="py-3 px-3">
                        <RiskText level={row.risk_level} score={row.risk_score} />
                      </td>
                      <td className="py-3 px-3">
                        <ConfidenceText level={row.confidence_level} score={row.confidence_score} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile & Tablet Cards */}
          <div className="lg:hidden divide-y divide-[var(--border-hairline)]">
            {data.items.map((row) => (
              <div key={row.ins_code} className="p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onNavigate(`/stocks/${row.ins_code}`)}
                    className="text-right cursor-pointer"
                  >
                    <div className="font-bold text-[var(--text-primary)]">{row.symbol}</div>
                    <div className="text-xs text-[var(--text-muted)]">{row.industry}</div>
                  </button>
                  <div className="text-left">
                    <div className="font-bold text-[var(--accent)] num-fa">
                      {row.score !== null ? `امتیاز ${formatScoreFa(row.score, 1)}` : 'بدون امتیاز'}
                    </div>
                    <div className="text-xs text-[var(--text-muted)] num-fa">
                      {row.rank ? `رتبه ${formatIntegerFa(row.rank)} از ${formatIntegerFa(row.total_scored)}` : ''}
                    </div>
                  </div>
                </div>
                {!row.eligible && row.not_scored_reason && (
                  <p className="text-xs text-[#9a6700] dark:text-[#f3c864]">{row.not_scored_reason}</p>
                )}
                <div className="flex items-center justify-between text-xs">
                  <span className="num-fa text-[var(--text-secondary)]">{formatPriceRial(row.close)}</span>
                  <ChangeDisplay value={row.change_pct} />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-1 border-t border-[var(--border-hairline)]">
                  <div className="flex items-center gap-3">
                    <span>ریسک: <RiskText level={row.risk_level} /></span>
                    <span>اطمینان: <ConfidenceText level={row.confidence_level} /></span>
                  </div>
                  <label className="inline-flex items-center gap-1.5 text-[var(--text-muted)]">
                    <input
                      type="checkbox"
                      checked={compareCodes.includes(row.ins_code)}
                      disabled={!compareCodes.includes(row.ins_code) && compareCodes.length >= 4}
                      onChange={() => onToggleCompare(row.ins_code)}
                      className="accent-[var(--accent)]"
                    />
                    مقایسه
                  </label>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
