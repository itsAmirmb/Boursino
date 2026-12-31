import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../api/client.ts';
import type { EconomicObservation, EconomicSeriesMeta, MarketContextPayload, MarketEvent } from '../../shared/types.ts';
import {
  eventTypeLabelFa,
  formatBillionToman,
  formatIntegerFa,
  formatJalaliDate,
  formatPctFa,
  formatPriceRial,
  toPersianDigits,
} from '../lib/format.ts';
import { ChangeDisplay, ErrorState, LoadingSkeleton } from '../components/States.tsx';
import { AssetPriceChartsSection } from '../components/AssetPriceChartsSection.tsx';
import { ExternalLink, Upload, Plus } from 'lucide-react';

const SAMPLE_CPI_CSV = `observed_date,published_at,value,source,revision_note
2026-10-22,2026-12-28,346.9,SCI-Import,بازنگری آزمایشی جدید (نسخه قبلی حفظ می‌شود)
2026-12-21,2027-01-19,375.4,SCI-Import,داده جدید ماهانه`;

interface EconomyPageProps {
  isDark?: boolean;
}

export function EconomyPage({ isDark = false }: EconomyPageProps) {
  const [context, setContext] = useState<MarketContextPayload | null>(null);
  const [seriesList, setSeriesList] = useState<EconomicSeriesMeta[]>([]);
  const [selectedSeriesId, setSelectedSeriesId] = useState('cpi_index');
  const [seriesObs, setSeriesObs] = useState<EconomicObservation[]>([]);
  const [events, setEvents] = useState<MarketEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // CSV Import state
  const [csvText, setCsvText] = useState(SAMPLE_CPI_CSV);
  const [importMsg, setImportMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [importing, setImporting] = useState(false);

  // Event form state
  const [evtDate, setEvtDate] = useState('2026-12-30');
  const [evtType, setEvtType] = useState<MarketEvent['type']>('policy');
  const [evtIndustry, setEvtIndustry] = useState('');
  const [evtSummary, setEvtSummary] = useState('');
  const [evtSource, setEvtSource] = useState('');
  const [evtMsg, setEvtMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [savingEvt, setSavingEvt] = useState(false);

  const loadAll = async () => {
    setLoading(true);
    setError(null);
    try {
      const [ctxRes, serRes, evtRes] = await Promise.all([
        api.getContext(),
        api.getEconomySeries(),
        api.getEvents(),
      ]);
      setContext(ctxRes.data);
      setSeriesList(serRes.data);
      setEvents(evtRes.data);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'خطا در دریافت داده‌های اقتصادی');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  useEffect(() => {
    api
      .getEconomySeriesDetail(selectedSeriesId)
      .then((res) => setSeriesObs(res.data.observations))
      .catch(() => setSeriesObs([]));
  }, [selectedSeriesId]);

  const handleImport = async (e: FormEvent) => {
    e.preventDefault();
    setImporting(true);
    setImportMsg(null);
    try {
      const res = await api.importEconomyCsv(selectedSeriesId, csvText);
      setImportMsg({ ok: true, text: res.data.message_fa });
      await loadAll();
      const det = await api.getEconomySeriesDetail(selectedSeriesId);
      setSeriesObs(det.data.observations);
    } catch (err) {
      setImportMsg({ ok: false, text: err instanceof Error ? err.message : 'خطا در اعتبارسنجی فایل CSV' });
    } finally {
      setImporting(false);
    }
  };

  const handleAddEvent = async (e: FormEvent) => {
    e.preventDefault();
    setSavingEvt(true);
    setEvtMsg(null);
    try {
      await api.createEvent({
        date: evtDate,
        type: evtType,
        affected_industries: evtIndustry ? [evtIndustry] : [],
        summary_fa: evtSummary,
        source_url: evtSource,
        entered_by: 'کاربر محلی',
      });
      setEvtMsg({ ok: true, text: 'رویداد با لینک منبع معتبر ثبت شد.' });
      setEvtSummary('');
      setEvtSource('');
      const evtRes = await api.getEvents();
      setEvents(evtRes.data);
    } catch (err) {
      setEvtMsg({ ok: false, text: err instanceof Error ? err.message : 'خطا در ثبت رویداد' });
    } finally {
      setSavingEvt(false);
    }
  };

  if (loading) return <LoadingSkeleton rows={6} />;
  if (error || !context) return <ErrorState message={error || 'داده اقتصادی در دسترس نیست.'} onRetry={loadAll} />;

  return (
    <div className="space-y-8">
      <section className="border-b border-[var(--border-hairline)] pb-5">
        <h1 className="text-2xl font-bold text-[var(--text-primary)] tracking-tight">زمینهٔ اقتصاد کلان</h1>
        <p className="mt-1 text-xs text-[var(--text-muted)]">
          عوامل اقتصادی شرایط و ریسک بازار را توضیح می‌دهند و هیچ‌کدام امتیاز سهام را تغییر نمی‌دهند.
          تمام سری‌ها با تاریخ مشاهده و تاریخ انتشار هم‌تراز می‌شوند (ECO-NF-02).
        </p>
      </section>

      {/* Active Disruptions & Hours Notice */}
      <section className="rounded-lg border border-[var(--warn-border)] bg-[var(--warn-bg)] p-4 text-sm text-[var(--warn-text)] space-y-1.5">
        <div className="font-semibold">{context.active_disruptions.closure_label_fa}</div>
        <p className="text-xs leading-relaxed">
          بازده‌هایی که فاصلهٔ تقویمی بیش از ۱۰ روز دارند از محاسبه نوسان و همبستگی حذف شده‌اند (ECO-FR-06).{' '}
          {context.active_disruptions.hours_note_fa}
        </p>
      </section>

      {/* FX Two-Rate Economy (ECO-FR-02) */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4 items-stretch">
        <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
          <div className="text-xs text-[var(--text-muted)]">دلار بازار آزاد</div>
          <div className="mt-1.5 text-2xl font-bold text-[var(--text-primary)] num-fa">
            {context.usd_open ? `${formatIntegerFa(Math.round(context.usd_open.value / 10))} تومان` : 'ناموجود'}
          </div>
          {context.usd_open && (
            <div className="text-[11px] text-[var(--text-muted)] num-fa mt-0.5">
              معادل ریالی: {formatPriceRial(context.usd_open.value)}
            </div>
          )}
          {context.usd_open && (
            <div className="mt-2 space-y-1 text-xs text-[var(--text-secondary)]">
              <div className="flex justify-between">
                <span>تغییر ۲۰ / ۶۰ نشست</span>
                <span className="num-fa">
                  {formatPctFa(context.usd_open.change_20_pct, 1)} / {formatPctFa(context.usd_open.change_60_pct, 1)}
                </span>
              </div>
              <div className="flex justify-between">
                <span>نوسان ۲۰ / ۶۰ نشست</span>
                <span className="num-fa">
                  {formatPctFa(context.usd_open.volatility_20_pct, 2, false)} / {formatPctFa(context.usd_open.volatility_60_pct, 2, false)}
                </span>
              </div>
              <div className="text-[var(--text-muted)] pt-1">
                {formatJalaliDate(context.usd_open.observed_date)} · {context.usd_open.source}
              </div>
            </div>
          )}
        </div>

        <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
          <div className="text-xs text-[var(--text-muted)]">دلار رسمی (بانک مرکزی)</div>
          <div className="mt-1.5 text-2xl font-bold text-[var(--text-primary)] num-fa">
            {context.usd_official ? formatPriceRial(context.usd_official.value) : 'ناموجود'}
          </div>
          {context.usd_official && (
            <div className="mt-2 space-y-1 text-xs text-[var(--text-secondary)]">
              <div className="flex justify-between">
                <span>تغییر ۲۰ / ۶۰ نشست</span>
                <span className="num-fa">
                  {formatPctFa(context.usd_official.change_20_pct, 1)} / {formatPctFa(context.usd_official.change_60_pct, 1)}
                </span>
              </div>
              <div className="text-[var(--text-muted)] pt-1">
                {formatJalaliDate(context.usd_official.observed_date)} · {context.usd_official.source}
              </div>
            </div>
          )}
        </div>

        <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
          <div className="text-xs text-[var(--text-muted)]">شکاف دو‌نرخی (آزاد / رسمی − ۱)</div>
          <div className="mt-1.5 text-2xl font-bold text-[var(--accent)] num-fa">
            {context.fx_gap_pct !== null ? formatPctFa(context.fx_gap_pct, 2, false) : '—'}
          </div>
          <div className="mt-2 text-xs text-[var(--text-secondary)] leading-relaxed">
            فاصلهٔ گسترده نرخ آزاد و رسمی بر حاشیه سود صادرکنندگان و واردکنندگان اثر متفاوت دارد.
            {context.cpi_yoy_pct && (
              <div className="mt-1.5 text-[var(--text-muted)] num-fa">
                تورم نقطه‌به‌نقطه CPI: {formatPctFa(context.cpi_yoy_pct.value, 1, false)} (تا{' '}
                {formatJalaliDate(context.cpi_yoy_pct.observed_date)})
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Live Charts: USD, 18K Gold, Emami Coin, Ayar Gold ETF & Bitcoin */}
      <AssetPriceChartsSection isDark={isDark} onSynced={() => void loadAll()} />

      {/* Cross-market Comparison: Equities vs Gold vs USD (ECO-FR-03, 04, 07) */}
      <section className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--border-hairline)]">
          <h2 className="text-base font-bold text-[var(--text-primary)]">مقایسه بازده بین‌بازاری: سهام، طلا و دلار</h2>
          <p className="mt-0.5 text-xs text-[var(--text-muted)]">
            بازده واقعی با فرمول (1+r)/(1+π)−1 تا آخرین ماه منتشرشده CPI محاسبه می‌شود و برون‌یابی نمی‌گردد.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-xs text-[var(--text-secondary)]">
                <th className="py-2.5 px-4 text-right font-medium">بازه</th>
                <th className="py-2.5 px-4 text-left font-medium">سهام (اسمی)</th>
                <th className="py-2.5 px-4 text-left font-medium">سهام (واقعی / CPI)</th>
                <th className="py-2.5 px-4 text-left font-medium">سهام (دلاری)</th>
                <th className="py-2.5 px-4 text-left font-medium">مرجع طلا (عیار)</th>
                <th className="py-2.5 px-4 text-left font-medium">دلار آزاد</th>
                <th className="py-2.5 px-4 text-right font-medium">یادداشت</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)]">
              {context.cross_market.map((row) => (
                <tr key={row.window}>
                  <td className="py-3 px-4 font-semibold text-[var(--text-primary)] whitespace-nowrap num-fa">
                    {toPersianDigits(row.window)} نشست
                  </td>
                  <td className="py-3 px-4 text-left"><ChangeDisplay value={row.equities_nominal_pct} decimals={1} /></td>
                  <td className="py-3 px-4 text-left">
                    {row.equities_real_pct !== null ? (
                      <ChangeDisplay value={row.equities_real_pct} decimals={1} />
                    ) : (
                      <span className="text-xs text-[var(--text-muted)]">منتشر نشده</span>
                    )}
                  </td>
                  <td className="py-3 px-4 text-left"><ChangeDisplay value={row.equities_usd_pct} decimals={1} /></td>
                  <td className="py-3 px-4 text-left"><ChangeDisplay value={row.gold_nominal_pct} decimals={1} /></td>
                  <td className="py-3 px-4 text-left"><ChangeDisplay value={row.usd_open_pct} decimals={1} /></td>
                  <td className="py-3 px-4 text-xs text-[var(--text-muted)]">{row.note_fa}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Industry Relative Strength & Rolling Spearman Correlation (ECO-FR-08) */}
      <section className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--border-hairline)]">
          <h2 className="text-base font-bold text-[var(--text-primary)]">قدرت نسبی صنایع و همبستگی اسپیرمن ۶۰ روزه</h2>
          <p className="mt-0.5 text-xs text-[var(--text-muted)]">
            همبستگی روی تغییرات روزانه (نه سطوح قیمتی) محاسبه شده و حداقل ۴۰ نشست جفت‌شده لازم دارد. همبستگی به‌معنای علیت نیست.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-xs text-[var(--text-secondary)]">
                <th className="py-2.5 px-4 text-right font-medium">صنعت</th>
                <th className="py-2.5 px-4 text-left font-medium">نماد (واجد شرایط)</th>
                <th className="py-2.5 px-4 text-left font-medium">میانه بازده ۶۰ روزه</th>
                <th className="py-2.5 px-4 text-left font-medium">میانه P/E</th>
                <th className="py-2.5 px-4 text-left font-medium">ارزش روز</th>
                <th className="py-2.5 px-4 text-left font-medium">همبستگی با دلار</th>
                <th className="py-2.5 px-4 text-left font-medium">همبستگی با طلا</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)]">
              {context.industry_strength.map((ind) => (
                <tr key={ind.industry}>
                  <td className="py-3 px-4 font-semibold text-[var(--text-primary)] whitespace-nowrap">
                    {ind.industry}
                  </td>
                  <td className="py-3 px-4 text-left text-xs num-fa text-[var(--text-secondary)]">
                    {formatIntegerFa(ind.stock_count)} ({formatIntegerFa(ind.eligible_count)})
                  </td>
                  <td className="py-3 px-4 text-left">
                    <ChangeDisplay value={ind.median_return_60_pct} decimals={1} />
                  </td>
                  <td className="py-3 px-4 text-left num-cell text-[var(--text-secondary)]">
                    {ind.median_pe !== null ? toPersianDigits(ind.median_pe.toFixed(1)) : '—'}
                  </td>
                  <td className="py-3 px-4 text-left text-xs num-fa text-[var(--text-secondary)] whitespace-nowrap">
                    {formatBillionToman(ind.total_value, false)} م.ت
                  </td>
                  <td className="py-3 px-4 text-left text-xs num-fa whitespace-nowrap">
                    {ind.corr_usd_60.value !== null ? (
                      <span>
                        {toPersianDigits(ind.corr_usd_60.value.toFixed(2))}{' '}
                        <span className="text-[var(--text-muted)]">(n={toPersianDigits(ind.corr_usd_60.n)} · علیتی نیست)</span>
                      </span>
                    ) : (
                      <span className="text-[var(--text-muted)]">داده کافی نیست</span>
                    )}
                  </td>
                  <td className="py-3 px-4 text-left text-xs num-fa whitespace-nowrap">
                    {ind.corr_gold_60.value !== null ? (
                      <span>
                        {toPersianDigits(ind.corr_gold_60.value.toFixed(2))}{' '}
                        <span className="text-[var(--text-muted)]">(n={toPersianDigits(ind.corr_gold_60.n)} · علیتی نیست)</span>
                      </span>
                    ) : (
                      <span className="text-[var(--text-muted)]">داده کافی نیست</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* CSV Import with Revision History (ECO-FR-01, ECO-FR-11) & Event Register (ECO-FR-09) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        <section className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-[var(--text-primary)]">درون‌ریزی CSV و نگهداری بازنگری‌ها</h2>
              <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                سطر نامعتبر کل فایل را با شماره خط رد می‌کند؛ تکرار داده رکورد جدید نمی‌سازد.
              </p>
            </div>
            <select
              value={selectedSeriesId}
              onChange={(e) => setSelectedSeriesId(e.target.value)}
              className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
            >
              {seriesList.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title_fa}
                </option>
              ))}
            </select>
          </div>

          <form onSubmit={handleImport} className="space-y-3">
            <textarea
              dir="ltr"
              rows={5}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              className="w-full rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3 text-xs font-mono text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
            />
            <button
              type="submit"
              disabled={importing}
              className="inline-flex items-center gap-2 rounded-md bg-[var(--accent)] px-4 py-2 text-xs font-medium text-white hover:opacity-95 disabled:opacity-60 cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              اعتبارسنجی و ذخیره CSV
            </button>
            {importMsg && (
              <p
                className={`text-xs rounded-md px-3 py-2 border ${
                  importMsg.ok
                    ? 'border-[var(--gain)]/30 bg-[var(--gain)]/10 text-[var(--gain)]'
                    : 'border-[var(--loss)]/30 bg-[var(--loss)]/10 text-[var(--loss)]'
                }`}
              >
                {importMsg.text}
              </p>
            )}
          </form>

          <div className="pt-3 border-t border-[var(--border-hairline)]">
            <div className="text-xs font-semibold text-[var(--text-secondary)] mb-2">
              آخرین مشاهدات و بازنگری‌های ذخیره‌شده ({toPersianDigits(seriesObs.length)} رکورد)
            </div>
            <div className="max-h-56 overflow-y-auto divide-y divide-[var(--border-hairline)] text-xs">
              {[...seriesObs].slice(-8).reverse().map((o, idx) => (
                <div key={`${o.observed_date}-${o.published_at}-${idx}`} className="py-2 flex items-center justify-between gap-2">
                  <div>
                    <div className="num-fa text-[var(--text-primary)] font-medium">
                      مشاهده: {o.observed_date} · انتشار: {o.published_at}
                    </div>
                    <div className="text-[var(--text-muted)]">
                      {o.source} {o.revision_note ? `· ${o.revision_note}` : ''}
                    </div>
                  </div>
                  <div className="num-cell font-semibold text-[var(--text-primary)]">
                    {toPersianDigits(o.value.toLocaleString('en-US'))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Event Register (ECO-FR-09) */}
        <section className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 space-y-4">
          <div>
            <h2 className="text-base font-bold text-[var(--text-primary)]">ثبت رویدادهای مؤثر بر بازار</h2>
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">
              ثبت رویداد بدون لینک منبع معتبر (http/https) مجاز نیست.
            </p>
          </div>

          <form onSubmit={handleAddEvent} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="date"
                value={evtDate}
                onChange={(e) => setEvtDate(e.target.value)}
                required
                className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--text-primary)]"
              />
              <select
                value={evtType}
                onChange={(e) => setEvtType(e.target.value as MarketEvent['type'])}
                className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--text-primary)]"
              >
                <option value="policy">سیاست‌گذاری و مقررات</option>
                <option value="closure">تعطیلی و بازگشایی</option>
                <option value="geopolitics">ژئوپلیتیک و تحریم</option>
                <option value="energy">انرژی و گاز</option>
                <option value="hours">ساعت معاملات</option>
                <option value="limits">دامنه نوسان</option>
              </select>
            </div>
            <select
              value={evtIndustry}
              onChange={(e) => setEvtIndustry(e.target.value)}
              className="w-full rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--text-primary)]"
            >
              <option value="">سراسری (کل بازار)</option>
              {context.industry_strength.map((i) => (
                <option key={i.industry} value={i.industry}>
                  {i.industry}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={evtSummary}
              onChange={(e) => setEvtSummary(e.target.value)}
              required
              placeholder="خلاصه یک‌خطی فارسی رویداد..."
              className="w-full rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--text-primary)]"
            />
            <input
              type="url"
              dir="ltr"
              value={evtSource}
              onChange={(e) => setEvtSource(e.target.value)}
              required
              placeholder="https://example.com/source-notice"
              className="w-full rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--text-primary)]"
            />
            <button
              type="submit"
              disabled={savingEvt}
              className="inline-flex items-center gap-2 rounded-md bg-[var(--accent)] px-4 py-2 text-xs font-medium text-white hover:opacity-95 disabled:opacity-60 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              ثبت رویداد با منبع
            </button>
            {evtMsg && (
              <p
                className={`text-xs rounded-md px-3 py-2 border ${
                  evtMsg.ok
                    ? 'border-[var(--gain)]/30 bg-[var(--gain)]/10 text-[var(--gain)]'
                    : 'border-[var(--loss)]/30 bg-[var(--loss)]/10 text-[var(--loss)]'
                }`}
              >
                {evtMsg.text}
              </p>
            )}
          </form>

          <div className="pt-3 border-t border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)]">
            {events.map((ev) => (
              <div key={ev.id} className="py-2.5 flex items-start justify-between gap-3 text-xs">
                <div>
                  <div className="text-[var(--text-muted)]">
                    {formatJalaliDate(ev.date)} · {eventTypeLabelFa(ev.type)}
                    {ev.affected_industries.length > 0 ? ` · ${ev.affected_industries.join('، ')}` : ' · کل بازار'}
                  </div>
                  <p className="mt-0.5 text-[var(--text-primary)] leading-relaxed">{ev.summary_fa}</p>
                </div>
                <a
                  href={ev.source_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[var(--accent)] hover:underline shrink-0"
                >
                  منبع
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
