import { useEffect, useState } from 'react';
import { api } from '../api/client.ts';
import type { MethodPayload, QuarantineRecord } from '../../shared/types.ts';
import { formatIntegerFa, formatJalaliDate, toPersianDigits } from '../lib/format.ts';
import { ErrorState, LoadingSkeleton } from '../components/States.tsx';
import { CheckCircle2, XCircle } from 'lucide-react';

export function MethodPage() {
  const [method, setMethod] = useState<MethodPayload | null>(null);
  const [quarantine, setQuarantine] = useState<QuarantineRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([api.getMethod(), api.getQuarantine()])
      .then(([mRes, qRes]) => {
        setMethod(mRes.data);
        setQuarantine(qRes.data);
      })
      .catch((e) => setError(e instanceof Error ? e.message : 'خطا در دریافت اطلاعات روش محاسبه'))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <LoadingSkeleton rows={6} />;
  if (error || !method) return <ErrorState message={error || 'اطلاعات در دسترس نیست.'} />;

  const { config } = method;

  return (
    <div className="space-y-8">
      <section className="border-b border-[var(--border-hairline)] pb-5">
        <h1 className="text-2xl font-bold text-[var(--text-primary)] tracking-tight">روش محاسبه، محدودیت‌ها و اعتبارسنجی</h1>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--text-muted)]">
          <span>نسخه پیکربندی: {config.version}</span>
          <span aria-hidden="true">·</span>
          <span className="num-cell">Hash: {method.config_hash}</span>
          {method.latest_run && (
            <>
              <span aria-hidden="true">·</span>
              <span>آخرین اجرا: {formatJalaliDate(method.latest_run.session_date)}</span>
            </>
          )}
        </div>
      </section>

      {/* Formula & Weights */}
      <section className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 space-y-4">
        <h2 className="text-base font-bold text-[var(--text-primary)]">فرمول امتیازدهی قاعده‌محور</h2>
        <div
          dir="ltr"
          className="rounded-md bg-[var(--bg-subtle)] border border-[var(--border-hairline)] p-4 text-center font-mono text-sm text-[var(--text-primary)]"
        >
          S = 50 + Σ [ wᵢ × (pᵢ − 50) ] / Σ wᵢ
        </div>
        <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
          این امتیاز تنها رتبهٔ نسبی سهم را نسبت به سایر سهم‌های واجد شرایط در همان تاریخ نشان می‌دهد و
          <strong> پیش‌بینی قیمت یا توصیه خرید و فروش نیست</strong>. اگر مجموع وزن فاکتورهای موجود کمتر از{' '}
          {toPersianDigits(config.min_available_weight)} باشد، سهم امتیازدهی نمی‌شود.
        </p>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-xs text-[var(--text-secondary)]">
                <th className="py-2 px-4 text-right font-medium">فاکتور</th>
                <th className="py-2 px-4 text-left font-medium">وزن</th>
                <th className="py-2 px-4 text-right font-medium">تعریف خام</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)] text-xs">
              <tr>
                <td className="py-2.5 px-4 font-semibold">روند</td>
                <td className="py-2.5 px-4 text-left num-cell">{formatIntegerFa(config.weights.trend)}٪</td>
                <td className="py-2.5 px-4 text-[var(--text-secondary)]">میانگین نسبت قیمت به SMA50 و SMA20 به SMA50 (بالاتر بهتر)</td>
              </tr>
              <tr>
                <td className="py-2.5 px-4 font-semibold">مومنتوم</td>
                <td className="py-2.5 px-4 text-left num-cell">{formatIntegerFa(config.weights.momentum)}٪</td>
                <td className="py-2.5 px-4 text-[var(--text-secondary)]">میانگین صدک بازده ۶۰ روزه با ۵ روز وقفه و بازده ۲۰ روزه</td>
              </tr>
              <tr>
                <td className="py-2.5 px-4 font-semibold">قدرت صنعت</td>
                <td className="py-2.5 px-4 text-left num-cell">{formatIntegerFa(config.weights.industry)}٪</td>
                <td className="py-2.5 px-4 text-[var(--text-secondary)]">بازده ۶۰ روزه منهای میانه صنعت (حداقل {toPersianDigits(config.min_industry_peers)} هم‌گروه واجد شرایط)</td>
              </tr>
              <tr>
                <td className="py-2.5 px-4 font-semibold">جهت جریان پول</td>
                <td className="py-2.5 px-4 text-left num-cell">{formatIntegerFa(config.weights.money)}٪</td>
                <td className="py-2.5 px-4 text-[var(--text-secondary)]">جمع (علامت بازده روزانه × ارزش) تقسیم بر کل ارزش ۲۰ نشست</td>
              </tr>
              <tr>
                <td className="py-2.5 px-4 font-semibold">ارزش‌گذاری (P/E)</td>
                <td className="py-2.5 px-4 text-left num-cell">{formatIntegerFa(config.weights.valuation)}٪</td>
                <td className="py-2.5 px-4 text-[var(--text-secondary)]">نسبت P/E به میانه صنعت (پایین‌تر بهتر)؛ EPS منفی = صدک صفر؛ EPS ناموجود = حذف از مخرج</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* Self-Test Verification Vectors */}
      <section className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--border-hairline)]">
          <h2 className="text-base font-bold text-[var(--text-primary)]">راستی‌آزمایی زنده بردارهای آزمون مشخصات</h2>
          <p className="mt-0.5 text-xs text-[var(--text-muted)]">
            این محاسبات مستقیماً توسط موتور سرور اجرا شده‌اند.
          </p>
        </div>
        <div className="divide-y divide-[var(--border-hairline)]">
          {method.self_tests.map((t) => (
            <div key={t.name} className="px-5 py-3 flex flex-wrap items-center justify-between gap-3 text-sm">
              <div className="flex items-center gap-2">
                {t.passed ? (
                  <CheckCircle2 className="h-4 w-4 text-[var(--gain)] shrink-0" aria-hidden="true" />
                ) : (
                  <XCircle className="h-4 w-4 text-[var(--loss)] shrink-0" aria-hidden="true" />
                )}
                <span className="text-[var(--text-primary)]">{t.name}</span>
              </div>
              <div className="text-xs num-cell text-[var(--text-secondary)]">
                expected: {t.expected} · actual: <strong className="text-[var(--text-primary)]">{t.actual}</strong>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Eligibility & Limits */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-4 items-stretch">
        <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 space-y-2 text-xs text-[var(--text-secondary)] leading-relaxed">
          <h2 className="text-sm font-bold text-[var(--text-primary)] mb-2">شرایط واجد شرایط بودن</h2>
          <p>• حداقل {toPersianDigits(config.min_traded_sessions)} نشست دارای معامله در تاریخچه.</p>
          <p>• معامله در حداقل یکی از {toPersianDigits(config.recent_trade_lookback)} نشست اخیر بازار.</p>
          <p>• میانه ارزش معاملات ۲۰ روزه حداقل {toPersianDigits(config.min_median_value_20 / 10_000_000_000)} میلیارد تومان.</p>
          <p>• صندوق‌های طلا، اوراق، حق تقدم و بازار پایه از رتبه‌بندی سهام حذف می‌شوند.</p>
        </div>

        <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 space-y-2 text-xs text-[var(--text-secondary)] leading-relaxed">
          <h2 className="text-sm font-bold text-[var(--text-primary)] mb-2">محدودیت‌های داده و معماری</h2>
          <p>• داده‌های زنده TSETMC نیازمند مسیر شبکه داخلی ایران (`IRAN_BOURSE_PROXY`) و سرور `iran-bourse-mcp` هستند.</p>
          <p>• در محیط اجرای فعلی، دادهٔ آزمایشی با برچسب دائمی «داده آزمایشی» نمایش داده می‌شود تا هرگز با داده زنده اشتباه نشود.</p>
          <p>• قیمت‌های تعدیل‌شده به‌صورت معکوس از شکاف قیمت مرجع استنتاج می‌شوند و رسمی نیستند.</p>
          <p>• وزن‌ها نقطه شروع آزمایش‌نشده هستند و پیش از بک‌تست خارج از نمونه (P1) نباید مبنای تصمیم قطعی باشند.</p>
        </div>
      </section>

      {/* Quarantine Log */}
      <section className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--border-hairline)]">
          <h2 className="text-base font-bold text-[var(--text-primary)]">
            ردیف‌های قرنطینه‌شده ({formatIntegerFa(quarantine.length)})
          </h2>
          <p className="mt-0.5 text-xs text-[var(--text-muted)]">
            داده‌هایی که قواعد OHLC، غیرمنفی بودن یا یکتایی تاریخ را نقض کرده‌اند پیش از ذخیره جدا می‌شوند.
          </p>
        </div>
        {quarantine.length === 0 ? (
          <p className="p-5 text-xs text-[var(--text-muted)]">ردیف قرنطینه‌شده‌ای وجود ندارد.</p>
        ) : (
          <div className="divide-y divide-[var(--border-hairline)] text-xs">
            {quarantine.map((q) => (
              <div key={q.id} className="px-5 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div>
                  <div className="font-semibold text-[var(--text-primary)]">{q.reason}</div>
                  <div className="text-[var(--text-muted)] num-cell mt-0.5">
                    ins_code: {q.ins_code} · date: {q.date}
                  </div>
                </div>
                <code dir="ltr" className="text-[11px] bg-[var(--bg-subtle)] px-2 py-1 rounded text-[var(--text-secondary)]">
                  {q.raw_json}
                </code>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
