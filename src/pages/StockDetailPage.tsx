import { useEffect, useState } from 'react';
import { api, type HistoryPayload } from '../api/client.ts';
import type {
  Instrument,
  MarketEvent,
  ResponseMeta,
  ReturnBasis,
  ScoreResult,
  Snapshot,
  StockScoreHistoryPoint,
} from '../../shared/types.ts';
import {
  eventTypeLabelFa,
  formatBillionToman,
  formatIntegerFa,
  formatJalaliDate,
  formatPriceRial,
  formatScoreFa,
  formatSignedBillionToman,
  freshnessLabelFa,
  marketLabelFa,
  toPersianDigits,
} from '../lib/format.ts';
import { PriceChart } from '../components/PriceChart.tsx';
import { ScoreHistoryChart } from '../components/ScoreHistoryChart.tsx';
import { ChangeDisplay, ConfidenceText, ErrorState, LoadingSkeleton, RiskText } from '../components/States.tsx';
import { AlertTriangle, ArrowRight, ExternalLink, History, RefreshCw, Scale } from 'lucide-react';

interface StockDetailPageProps {
  insCode: string;
  isDark: boolean;
  onNavigate: (path: string) => void;
  compareCodes: string[];
  onToggleCompare: (code: string) => void;
}

export function StockDetailPage({
  insCode,
  isDark,
  onNavigate,
  compareCodes,
  onToggleCompare,
}: StockDetailPageProps) {
  const [instrument, setInstrument] = useState<Instrument | null>(null);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [events, setEvents] = useState<MarketEvent[]>([]);
  const [analysis, setAnalysis] = useState<ScoreResult | null>(null);
  const [isReference, setIsReference] = useState(false);
  const [refMessage, setRefMessage] = useState<string | null>(null);
  const [scoreHistory, setScoreHistory] = useState<StockScoreHistoryPoint[]>([]);
  const [history, setHistory] = useState<HistoryPayload | null>(null);
  const [meta, setMeta] = useState<ResponseMeta | null>(null);

  const [range, setRange] = useState<'3m' | '6m' | '1y'>('6m');
  const [adjusted, setAdjusted] = useState(true);
  const [basis, setBasis] = useState<ReturnBasis>('nominal');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshMsg, setRefreshMsg] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const loadBase = async () => {
    setLoading(true);
    setError(null);
    try {
      const [detRes, anaRes, histRes] = await Promise.all([
        api.getInstrument(insCode),
        api.getAnalysis(insCode),
        api.getHistory(insCode, range, adjusted, basis),
      ]);
      setInstrument(detRes.data.instrument);
      setSnapshot(detRes.data.snapshot);
      setEvents(detRes.data.events);
      setIsReference(anaRes.data.is_reference);
      setRefMessage(anaRes.data.message_fa ?? null);
      setAnalysis(anaRes.data.analysis);
      setScoreHistory(anaRes.data.score_history);
      setHistory(histRes.data);
      setMeta(detRes.meta);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'خطا در دریافت جزئیات نماد');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadBase();
  }, [insCode]);

  useEffect(() => {
    if (!instrument) return;
    api
      .getHistory(insCode, range, adjusted, basis)
      .then((res) => setHistory(res.data))
      .catch(() => {});
  }, [range, adjusted, basis]);

  const handleRefresh = async () => {
    setRefreshing(true);
    setRefreshMsg(null);
    try {
      const res = await api.refreshInstrument(insCode);
      setRefreshMsg(res.data.warning_fa || 'اطلاعات نماد به‌روزرسانی شد.');
      setMeta(res.meta);
    } catch (e) {
      setRefreshMsg(e instanceof Error ? e.message : 'خطا در به‌روزرسانی نماد');
    } finally {
      setRefreshing(false);
    }
  };

  if (loading) return <LoadingSkeleton rows={6} />;
  if (error || !instrument) return <ErrorState message={error || 'نماد یافت نشد.'} onRetry={loadBase} />;

  const chgPct =
    snapshot && snapshot.yesterday > 0
      ? ((snapshot.close - snapshot.yesterday) / snapshot.yesterday) * 100
      : 0;

  const contribSum =
    analysis?.factors.reduce((acc, f) => acc + (f.contribution ?? 0), 0) ?? 0;

  const retailNetFlow =
    snapshot && snapshot.real_buy_value !== undefined && snapshot.real_sell_value !== undefined
      ? snapshot.real_buy_value - snapshot.real_sell_value
      : null;

  const totalFlow =
    snapshot && snapshot.real_buy_value !== undefined && snapshot.legal_buy_value !== undefined
      ? snapshot.real_buy_value + snapshot.legal_buy_value
      : 0;

  const isSelectedForCompare = compareCodes.includes(instrument.ins_code);

  return (
    <div className="space-y-6">
      {/* Breadcrumb / Back */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => onNavigate('/stocks')}
          className="inline-flex items-center gap-1.5 text-sm text-[var(--text-secondary)] hover:text-[var(--accent)] cursor-pointer"
        >
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
          بازگشت به رتبه‌بندی
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate(`/stocks/${encodeURIComponent(instrument.ins_code)}/history`)}
            className="inline-flex items-center gap-1.5 rounded-md border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-3 py-1.5 text-xs font-semibold text-[var(--accent)] hover:bg-[var(--accent)]/20 cursor-pointer"
          >
            <History className="h-3.5 w-3.5" aria-hidden="true" />
            عملکرد تاریخی
          </button>
          {!isReference && (
            <button
              type="button"
              onClick={() => onToggleCompare(instrument.ins_code)}
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
            >
              <Scale className="h-3.5 w-3.5" aria-hidden="true" />
              {isSelectedForCompare ? 'حذف از مقایسه' : 'افزودن به مقایسه'}
            </button>
          )}
          <button
            type="button"
            disabled={refreshing}
            onClick={handleRefresh}
            className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-60 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
            به‌روزرسانی نماد
          </button>
        </div>
      </div>

      {refreshMsg && (
        <div className="rounded-lg border border-[var(--warn-border)] bg-[var(--warn-bg)] px-4 py-2.5 text-xs text-[var(--warn-text)]">
          {refreshMsg}
        </div>
      )}

      {/* Header Quote */}
      <section className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-baseline gap-2.5">
              <h1 className="text-2xl font-bold text-[var(--text-primary)]">{instrument.symbol}</h1>
              <span className="text-sm text-[var(--text-secondary)]">{instrument.name}</span>
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--text-muted)]">
              <span>{instrument.industry}</span>
              <span aria-hidden="true">·</span>
              <span>{marketLabelFa(instrument.market)}</span>
              <span aria-hidden="true">·</span>
              <span>تاریخ نشست: {formatJalaliDate(snapshot?.session_date)}</span>
              <span aria-hidden="true">·</span>
              <span>{meta ? freshnessLabelFa(meta.freshness) : '—'}</span>
            </div>
          </div>

          {snapshot && (
            <div className="flex flex-wrap items-baseline gap-6">
              <div>
                <div className="text-xs text-[var(--text-muted)]">قیمت پایانی</div>
                <div className="text-2xl font-bold text-[var(--text-primary)] num-fa">
                  {formatPriceRial(snapshot.close)}
                </div>
              </div>
              <div>
                <div className="text-xs text-[var(--text-muted)]">تغییر روزانه</div>
                <div className="text-lg mt-0.5">
                  <ChangeDisplay value={chgPct} />
                </div>
              </div>
              <div>
                <div className="text-xs text-[var(--text-muted)]">ارزش معاملات</div>
                <div className="text-sm font-semibold text-[var(--text-primary)] num-fa mt-1">
                  {formatBillionToman(snapshot.value)}
                </div>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Price History Chart */}
      <section className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex flex-wrap items-center gap-2">
            {/* Range segmented control */}
            <div className="inline-flex rounded-md bg-[var(--bg-subtle)] p-0.5">
              {([
                ['3m', '۳ ماه'],
                ['6m', '۶ ماه'],
                ['1y', '۱ سال'],
              ] as const).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setRange(val)}
                  className={`px-3 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                    range === val
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* Adjusted vs raw */}
            <div className="inline-flex rounded-md bg-[var(--bg-subtle)] p-0.5">
              <button
                type="button"
                onClick={() => setAdjusted(true)}
                className={`px-3 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  adjusted
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                تعدیل‌شده
              </button>
              <button
                type="button"
                onClick={() => setAdjusted(false)}
                className={`px-3 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  !adjusted
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                خام
              </button>
            </div>
          </div>

          {/* Return basis switch (ECO-FR-03, ECO-FR-04) */}
          <div className="inline-flex rounded-md bg-[var(--bg-subtle)] p-0.5">
            {([
              ['nominal', 'اسمی (ریال)'],
              ['real', 'واقعی (CPI)'],
              ['usd', 'دلاری (آزاد)'],
            ] as const).map(([b, label]) => (
              <button
                key={b}
                type="button"
                onClick={() => setBasis(b)}
                className={`px-3 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  basis === b
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {history?.basis_note_fa && (
          <p className="mb-3 text-xs text-[var(--warn-text)] bg-[var(--warn-bg)] border border-[var(--warn-border)] rounded-md px-3 py-2">
            {history.basis_note_fa}
          </p>
        )}

        {history && history.bars.length > 0 ? (
          <PriceChart bars={history.bars} adjusted={adjusted} basis={basis} isDark={isDark} />
        ) : (
          <p className="text-sm text-[var(--text-muted)] py-12 text-center">سابقه قیمتی موجود نیست.</p>
        )}

        {history?.has_adjustment_event && (
          <p className="mt-2 text-xs text-[var(--text-muted)]">
            یادداشت: این نماد در بازه ذخیره‌شده دارای شکاف قیمتی (احتمال افزایش سرمایه یا تقسیم سود) بوده است. قیمت‌های پیشین به صورت معکوس تعدیل شده‌اند و حجم خام باقی مانده است.
          </p>
        )}
      </section>

      {/* Reference instrument notice */}
      {isReference && (
        <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 text-sm text-[var(--text-secondary)]">
          {refMessage}
        </div>
      )}

      {/* Three Separate Core Metrics: Score, Risk, Confidence */}
      {!isReference && analysis && (
        <>
          <section className="grid grid-cols-1 md:grid-cols-3 gap-4 items-stretch">
            <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
              <div className="text-xs text-[var(--text-muted)]">امتیاز قاعده‌محور (۰ تا ۱۰۰)</div>
              {analysis.score !== null ? (
                <>
                  <div className="mt-2 text-3xl font-bold text-[var(--accent)] num-fa">
                    {formatScoreFa(analysis.score, 2)}
                  </div>
                  <div className="mt-1.5 text-xs text-[var(--text-secondary)] num-fa">
                    رتبه {formatIntegerFa(analysis.rank)} از {formatIntegerFa(analysis.total_scored)} سهم · نسخه {analysis.method_version}
                  </div>
                </>
              ) : (
                <>
                  <div className="mt-2 text-lg font-bold text-[#9a6700] dark:text-[#f3c864]">امتیازدهی نشده</div>
                  <p className="mt-1.5 text-xs text-[var(--text-secondary)]">{analysis.not_scored_reason}</p>
                </>
              )}
            </div>

            <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
              <div className="text-xs text-[var(--text-muted)]">ریسک (مجزا از امتیاز؛ عدد بالاتر = پرریسک‌تر)</div>
              <div className="mt-2 flex items-baseline gap-2">
                <RiskText level={analysis.risk_level} score={analysis.risk_score} />
              </div>
              <div className="mt-2 text-xs text-[var(--text-secondary)] space-y-0.5 num-fa">
                <div>صدک نوسان ۶۰ روزه: {analysis.risk_components.volatility_60_pct ?? '—'}</div>
                <div>صدک بیشینه افت ۱۲۰ روزه: {analysis.risk_components.max_drawdown_120_pct ?? '—'}</div>
                <div>صدک کم‌نقدشوندگی: {analysis.risk_components.illiquidity_pct ?? '—'}</div>
              </div>
            </div>

            <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
              <div className="text-xs text-[var(--text-muted)]">اطمینان داده (مجزا از امتیاز)</div>
              <div className="mt-2 flex items-baseline gap-2">
                <ConfidenceText level={analysis.confidence_level} score={analysis.confidence_score} />
              </div>
              <div className="mt-2 text-xs text-[var(--text-secondary)] space-y-0.5 num-fa">
                <div>سابقه معاملاتی: {formatIntegerFa(analysis.traded_sessions)} نشست</div>
                <div>معامله در ۶۰ نشست اخیر: {formatIntegerFa(analysis.traded_last_60)} از ۶۰</div>
                <div>وزن فاکتورهای موجود: {formatIntegerFa(analysis.available_weight)} از ۱۰۰</div>
              </div>
            </div>
          </section>

          {/* Flags */}
          {analysis.flags.length > 0 && (
            <section className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 space-y-2.5">
              <h2 className="text-sm font-bold text-[var(--text-primary)]">هشدارها و برچسب‌های وضعیت</h2>
              <div className="divide-y divide-[var(--border-hairline)]">
                {analysis.flags.map((flag) => (
                  <div key={flag.code} className="py-2.5 first:pt-0 last:pb-0 flex items-start gap-2.5">
                    <AlertTriangle
                      className={`h-4 w-4 shrink-0 mt-0.5 ${
                        flag.severity === 'danger'
                          ? 'text-[var(--loss)]'
                          : 'text-[#b45309] dark:text-[#f3c864]'
                      }`}
                      aria-hidden="true"
                    />
                    <div className="text-sm">
                      <span className="font-semibold text-[var(--text-primary)]">{flag.label_fa}: </span>
                      <span className="text-[var(--text-secondary)]">{flag.detail_fa}</span>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Explainable Factor Table & Pros/Cons Reconciliation */}
          {analysis.factors.length > 0 && (
            <section className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden">
              <div className="px-5 py-4 border-b border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold text-[var(--text-primary)]">دلایل و سهم هر فاکتور در امتیاز</h2>
                <span className="text-xs text-[var(--text-muted)] num-fa">
                  تطبیق: ۵۰ + ({contribSum >= 0 ? '+' : ''}{toPersianDigits(contribSum.toFixed(2))}) ={' '}
                  {analysis.score !== null ? toPersianDigits(analysis.score.toFixed(2)) : '—'}
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-xs text-[var(--text-secondary)]">
                      <th className="py-2.5 px-4 text-right font-medium">فاکتور</th>
                      <th className="py-2.5 px-4 text-left font-medium">وزن</th>
                      <th className="py-2.5 px-4 text-left font-medium">مقدار خام</th>
                      <th className="py-2.5 px-4 text-left font-medium">صدک</th>
                      <th className="py-2.5 px-4 text-left font-medium">اثر بر امتیاز</th>
                      <th className="py-2.5 px-4 text-right font-medium">توضیح</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-hairline)]">
                    {analysis.factors.map((f) => (
                      <tr key={f.key}>
                        <td className="py-3 px-4 font-semibold text-[var(--text-primary)] whitespace-nowrap">
                          {f.label_fa}
                        </td>
                        <td className="py-3 px-4 text-left num-cell text-[var(--text-secondary)]">
                          {formatIntegerFa(f.weight)}٪
                        </td>
                        <td className="py-3 px-4 text-left num-fa whitespace-nowrap text-[var(--text-secondary)]">
                          {f.raw_display_fa}
                        </td>
                        <td className="py-3 px-4 text-left num-cell">
                          {f.percentile !== null ? toPersianDigits(f.percentile.toFixed(0)) : '—'}
                        </td>
                        <td
                          className={`py-3 px-4 text-left font-semibold num-cell whitespace-nowrap ${
                            (f.contribution ?? 0) > 0
                              ? 'text-[var(--gain)]'
                              : (f.contribution ?? 0) < 0
                                ? 'text-[var(--loss)]'
                                : 'text-[var(--text-muted)]'
                          }`}
                        >
                          {f.contribution !== null
                            ? `${f.contribution > 0 ? '+' : ''}${f.contribution.toFixed(2)}`
                            : '—'}
                        </td>
                        <td className="py-3 px-4 text-xs text-[var(--text-secondary)]">{f.explanation_fa}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* P1: Score History + Real/Legal Flow */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
            <section className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
              <h2 className="text-sm font-bold text-[var(--text-primary)]">تاریخچه امتیاز (از اجراهای ذخیره‌شده)</h2>
              <p className="mt-0.5 text-xs text-[var(--text-muted)] mb-3">
                خط‌چین خاکستری نمایانگر امتیاز میانه (۵۰) است.
              </p>
              {scoreHistory.length >= 2 ? (
                <ScoreHistoryChart points={scoreHistory} isDark={isDark} />
              ) : (
                <p className="text-xs text-[var(--text-muted)] py-10 text-center">
                  برای رسم روند امتیاز، حداقل دو اجرای ذخیره‌شده لازم است.
                </p>
              )}
            </section>

            <section className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 flex flex-col justify-between">
              <div>
                <h2 className="text-sm font-bold text-[var(--text-primary)]">جریان پول حقیقی و حقوقی (برآوردی)</h2>
                <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                  تاریخ: {formatJalaliDate(snapshot?.session_date)} · بر اساس آخرین داده ذخیره‌شده
                </p>

                {snapshot && totalFlow > 0 && (
                  <div className="mt-5 space-y-4">
                    <div>
                      <div className="flex justify-between text-xs mb-1">
                        <span className="text-[var(--text-secondary)]">خرید حقیقی / حقوقی</span>
                        <span className="num-fa text-[var(--text-primary)]">
                          {formatBillionToman(snapshot.real_buy_value)} / {formatBillionToman(snapshot.legal_buy_value)}
                        </span>
                      </div>
                      <div className="h-2 w-full rounded bg-[var(--bg-subtle)] overflow-hidden flex">
                        <div
                          className="h-full bg-[var(--accent)]"
                          style={{ width: `${Math.round(((snapshot.real_buy_value ?? 0) / totalFlow) * 100)}%` }}
                        />
                      </div>
                    </div>

                    <div>
                      <div className="flex justify-between text-xs mb-1">
                        <span className="text-[var(--text-secondary)]">فروش حقیقی / حقوقی</span>
                        <span className="num-fa text-[var(--text-primary)]">
                          {formatBillionToman(snapshot.real_sell_value)} / {formatBillionToman(snapshot.legal_sell_value)}
                        </span>
                      </div>
                      <div className="h-2 w-full rounded bg-[var(--bg-subtle)] overflow-hidden flex">
                        <div
                          className="h-full bg-[var(--loss)] opacity-80"
                          style={{
                            width: `${Math.round(
                              ((snapshot.real_sell_value ?? 0) /
                                Math.max(1, (snapshot.real_sell_value ?? 0) + (snapshot.legal_sell_value ?? 0))) *
                                100,
                            )}%`,
                          }}
                        />
                      </div>
                    </div>

                    <div className="pt-3 border-t border-[var(--border-hairline)] flex items-center justify-between text-sm">
                      <span className="text-[var(--text-secondary)]">خالص ورود / خروج حقیقی</span>
                      <span
                        className={`font-bold num-fa ${
                          (retailNetFlow ?? 0) >= 0 ? 'text-[var(--gain)]' : 'text-[var(--loss)]'
                        }`}
                      >
                        {formatSignedBillionToman(retailNetFlow)}
                      </span>
                    </div>
                  </div>
                )}
              </div>

              <div className="mt-4 pt-3 border-t border-[var(--border-hairline)] grid grid-cols-2 gap-3 text-xs">
                <div>
                  <span className="text-[var(--text-muted)]">P/E فعلی: </span>
                  <span className="font-semibold num-fa text-[var(--text-primary)]">
                    {snapshot?.pe !== null && snapshot?.pe !== undefined ? toPersianDigits(snapshot.pe.toFixed(1)) : 'ناموجود'}
                  </span>
                </div>
                <div>
                  <span className="text-[var(--text-muted)]">EPS: </span>
                  <span className="font-semibold num-fa text-[var(--text-primary)]">
                    {snapshot?.eps !== null && snapshot?.eps !== undefined ? `${formatIntegerFa(snapshot.eps)} ریال` : 'ناموجود'}
                  </span>
                </div>
              </div>
            </section>
          </div>
        </>
      )}

      {/* Related Market Events (ECO-FR-09) */}
      {events.length > 0 && (
        <section className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
          <h2 className="text-sm font-bold text-[var(--text-primary)] mb-3">رویدادهای ثبت‌شده مرتبط با این صنعت</h2>
          <div className="divide-y divide-[var(--border-hairline)]">
            {events.map((evt) => (
              <div key={evt.id} className="py-2.5 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-sm">
                <div>
                  <span className="text-xs text-[var(--text-muted)]">
                    {formatJalaliDate(evt.date)} · {eventTypeLabelFa(evt.type)}
                  </span>
                  <p className="text-[var(--text-primary)] mt-0.5">{evt.summary_fa}</p>
                </div>
                <a
                  href={evt.source_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs text-[var(--accent)] hover:underline shrink-0"
                >
                  منبع
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
