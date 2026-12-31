import type {
  AlternativeAssetBenchmark,
  AlternativeAssetKey,
  AlternativeAssetPoint,
  DataMode,
  EconomicObservation,
  EconomicSeriesMeta,
} from '../shared/types.ts';
import { toPersianDigits } from '../shared/normalize.ts';
import { buildAsOfSeries } from './analytics.ts';

interface AssetSpec {
  key: AlternativeAssetKey;
  seriesId: string;
  titleFa: string;
  category: 'currency' | 'gold' | 'crypto';
  unitLabelFa: string;
  buyFeeRatePct: number;
  sellFeeRatePct: number;
  feeNoteFa: string;
  pricingRouteFa: string;
  isRial: boolean;
  needsUsdConversion?: boolean;
  unavailableHintFa: string;
}

export const ALTERNATIVE_ASSET_SPECS: AssetSpec[] = [
  {
    key: 'usd_open',
    seriesId: 'usd_open',
    titleFa: 'دلار آزاد آمریکا',
    category: 'currency',
    unitLabelFa: 'دلار',
    buyFeeRatePct: 0.5,
    sellFeeRatePct: 0.5,
    feeNoteFa: 'برآورد اسپرد صرافی آزاد (۰٫۵٪ خرید و ۰٫۵٪ فروش).',
    pricingRouteFa: 'نرخ دلار بازار آزاد ایران (تبدیل ریال به تومان ÷ ۱۰).',
    isRial: true,
    unavailableHintFa: 'سری تاریخی نرخ دلار آزاد در پایگاه داده موجود نیست. می‌توانید آن را در بخش اقتصاد (CSV) درون‌ریزی کنید.',
  },
  {
    key: 'gold_ayar',
    seriesId: 'gold_ayar',
    titleFa: 'طلا — صندوق عیار (بورس کالا)',
    category: 'gold',
    unitLabelFa: 'واحد صندوق',
    buyFeeRatePct: 0.116,
    sellFeeRatePct: 0.116,
    feeNoteFa: 'کارمزد استاندارد معاملات صندوق‌های کالایی طلا (۰٫۱۱۶٪ خرید و فروش).',
    pricingRouteFa: 'قیمت پایانی صندوق طلای عیار مفید در بورس کالا (ریال ÷ ۱۰ = تومان).',
    isRial: true,
    unavailableHintFa: 'داده تاریخی صندوق طلای عیار برای بازه انتخابی موجود نیست.',
  },
  {
    key: 'gold_18k_gram',
    seriesId: 'gold_18k_gram',
    titleFa: 'طلای ۱۸ عیار (هر گرم)',
    category: 'gold',
    unitLabelFa: 'گرم',
    buyFeeRatePct: 1.5,
    sellFeeRatePct: 1.0,
    feeNoteFa: 'برآورد اختلاف خرید/فروش و اجرت آب‌شده/۱۸ عیار (۱٫۵٪ خرید، ۱٪ فروش).',
    pricingRouteFa: 'قیمت هر گرم طلای ۱۸ عیار بازار ایران (ریال ÷ ۱۰ = تومان).',
    isRial: true,
    unavailableHintFa: 'داده تاریخی قیمت هر گرم طلای ۱۸ عیار در پایگاه داده متصل نیست و مقدار ساختگی جایگزین نشده است. برای فعال‌سازی، CSV واقعی را در صفحه «اقتصاد» درون‌ریزی کنید.',
  },
  {
    key: 'gold_coin_emami',
    seriesId: 'gold_coin_emami',
    titleFa: 'سکه امامی',
    category: 'gold',
    unitLabelFa: 'عدد سکه',
    buyFeeRatePct: 1.0,
    sellFeeRatePct: 1.0,
    feeNoteFa: 'برآورد اسپرد خرید/فروش سکه بانکی (۱٪ خرید و ۱٪ فروش).',
    pricingRouteFa: 'قیمت سکه امامی بازار ایران (ریال ÷ ۱۰ = تومان).',
    isRial: true,
    unavailableHintFa: 'داده تاریخی سکه امامی در پایگاه داده متصل نیست و مقدار ساختگی جایگزین نشده است. برای فعال‌سازی، CSV واقعی را در صفحه «اقتصاد» درون‌ریزی کنید.',
  },
  {
    key: 'btc_toman',
    seriesId: 'btc_usd',
    titleFa: 'بیت‌کوین (BTC)',
    category: 'crypto',
    unitLabelFa: 'BTC',
    buyFeeRatePct: 0.85,
    sellFeeRatePct: 0.85,
    feeNoteFa: 'برآورد هزینه تبدیل ریال/تتر و کارمزد صرافی رمزارز (۰٫۵٪ تبدیل ارز + ۰٫۳۵٪ معامله در هر طرف).',
    pricingRouteFa: 'BTC/USD × نرخ دلار بازار آزاد (usd_open) ÷ ۱۰ (تبدیل به تومان).',
    isRial: false,
    needsUsdConversion: true,
    unavailableHintFa: 'داده تاریخی BTC/USD در پایگاه داده متصل نیست و قیمت بین‌المللی بدون هم‌ترازی تاریخی جایگزین نشده است. برای فعال‌سازی، CSV واقعی BTC/USD را در صفحه «اقتصاد» درون‌ریزی کنید.',
  },
];

function findNearestOnOrBefore(
  series: { date: string; value: number }[],
  targetDate: string,
): { date: string; value: number } | null {
  let found: { date: string; value: number } | null = null;
  for (const pt of series) {
    if (pt.date <= targetDate) found = pt;
    else break;
  }
  return found;
}

function buildTomanSeries(
  spec: AssetSpec,
  observations: EconomicObservation[],
  asOfDate: string,
): { date: string; valueToman: number }[] {
  const rawSeries = buildAsOfSeries(observations, spec.seriesId, asOfDate)
    .filter((p) => Number.isFinite(p.value) && p.value > 0);

  if (rawSeries.length === 0) return [];

  if (!spec.needsUsdConversion) {
    return rawSeries.map((p) => ({
      date: p.date,
      valueToman: spec.isRial ? p.value / 10 : p.value,
    }));
  }

  // Convert USD-denominated series (e.g., BTC/USD) to Iranian Toman using point-in-time usd_open
  const usdSeries = buildAsOfSeries(observations, 'usd_open', asOfDate)
    .filter((p) => Number.isFinite(p.value) && p.value > 0);
  if (usdSeries.length === 0) return [];

  const converted: { date: string; valueToman: number }[] = [];
  for (const pt of rawSeries) {
    const fx = findNearestOnOrBefore(usdSeries, pt.date);
    if (!fx) continue;
    converted.push({
      date: pt.date,
      valueToman: (pt.value * fx.value) / 10,
    });
  }
  return converted;
}

function makeUnavailable(
  spec: AssetSpec,
  initialCapitalToman: number,
  dataMode: DataMode,
  source: string | null,
  reasonFa: string,
): AlternativeAssetBenchmark {
  return {
    key: spec.key,
    series_id: spec.seriesId,
    title_fa: spec.titleFa,
    category: spec.category,
    status: 'unavailable',
    unavailable_reason_fa: reasonFa,
    source,
    data_mode: dataMode,
    pricing_route_fa: spec.pricingRouteFa,
    unit_label_fa: spec.unitLabelFa,
    latest_available_date: null,
    buy_fee_rate_pct: spec.buyFeeRatePct,
    sell_fee_rate_pct: spec.sellFeeRatePct,
    fee_note_fa: spec.feeNoteFa,
    initial_capital_toman: initialCapitalToman,
    entry_date: null,
    exit_date: null,
    entry_price_toman: null,
    exit_price_toman: null,
    initial_quantity: null,
    final_quantity: null,
    buy_fee_toman: null,
    estimated_sell_fee_toman: null,
    final_value_toman: null,
    final_net_value_toman: null,
    pnl_toman: null,
    return_pct: null,
    max_drawdown_pct: null,
    curve: [],
  };
}

/**
 * Modular Alternative Asset Valuation Engine.
 * Strictly point-in-time: only uses observations with published_at <= evaluationDate
 * and entry price on or before constructionDate (nearest valid executable price policy).
 */
export function evaluateAlternativeBenchmarks(params: {
  observations: EconomicObservation[];
  seriesMeta: EconomicSeriesMeta[];
  simDates: string[];
  initialCapitalToman: number;
  constructionDate: string;
  evaluationDate: string;
  dataMode: DataMode;
}): AlternativeAssetBenchmark[] {
  const {
    observations,
    seriesMeta,
    simDates,
    initialCapitalToman,
    constructionDate,
    evaluationDate,
    dataMode,
  } = params;

  const metaById = new Map(seriesMeta.map((m) => [m.id, m]));
  const results: AlternativeAssetBenchmark[] = [];

  for (const spec of ALTERNATIVE_ASSET_SPECS) {
    const meta = metaById.get(spec.seriesId);
    const usdMeta = metaById.get('usd_open');
    const sourceLabel = spec.needsUsdConversion && meta?.source
      ? `${meta.source} × ${usdMeta?.source || 'usd_open'}`
      : (meta?.source ?? null);
    const isLive = Boolean(meta?.source?.includes('(live)'));
    const assetDataMode: DataMode = isLive ? 'real' : dataMode;

    // Strictly build point-in-time series capped at evaluationDate (no future leakage!)
    const tomanSeries = buildTomanSeries(spec, observations, evaluationDate);

    if (tomanSeries.length === 0) {
      results.push(
        makeUnavailable(spec, initialCapitalToman, assetDataMode, sourceLabel, spec.unavailableHintFa),
      );
      continue;
    }

    const mapped = tomanSeries.map((p) => ({ date: p.date, value: p.valueToman }));
    const entryPt = findNearestOnOrBefore(mapped, constructionDate);
    const exitPt = findNearestOnOrBefore(mapped, evaluationDate);

    if (!entryPt) {
      results.push(
        makeUnavailable(
          spec,
          initialCapitalToman,
          dataMode,
          sourceLabel,
          `داده تاریخی «${spec.titleFa}» برای تاریخ شروع (${constructionDate}) یا پیش از آن در دسترس نیست (قدیمی‌ترین رکورد: ${tomanSeries[0].date}).`,
        ),
      );
      continue;
    }

    if (!exitPt || exitPt.value <= 0 || entryPt.value <= 0) {
      results.push(
        makeUnavailable(
          spec,
          initialCapitalToman,
          dataMode,
          sourceLabel,
          `داده تاریخی معتبر «${spec.titleFa}» در تاریخ ارزیابی (${evaluationDate}) در دسترس نیست.`,
        ),
      );
      continue;
    }

    const buyFeeRate = spec.buyFeeRatePct / 100;
    const sellFeeRate = spec.sellFeeRatePct / 100;

    // Exact fee-aware execution: capital = principal + principal * buyFeeRate
    const principalToman = initialCapitalToman / (1 + buyFeeRate);
    const buyFeeToman = Math.round(initialCapitalToman - principalToman);
    const quantity = principalToman / entryPt.value;

    let peakVal = initialCapitalToman;
    let maxDrawdownPct = 0;
    const curve: AlternativeAssetPoint[] = [];

    for (const date of simDates) {
      const pt = findNearestOnOrBefore(mapped, date) ?? entryPt;
      const valToman = quantity * pt.value;
      if (valToman > peakVal) peakVal = valToman;
      const ddPct = peakVal > 0 ? ((valToman - peakVal) / peakVal) * 100 : 0;
      if (ddPct < maxDrawdownPct) maxDrawdownPct = ddPct;
      const retPct = ((valToman - initialCapitalToman) / initialCapitalToman) * 100;

      curve.push({
        date,
        value_toman: Math.round(valToman),
        return_pct: Number(retPct.toFixed(2)),
        drawdown_pct: Number(ddPct.toFixed(2)),
      });
    }

    const finalValueToman = Math.round(quantity * exitPt.value);
    const estSellFeeToman = Math.round(finalValueToman * sellFeeRate);
    const finalNetValueToman = finalValueToman - estSellFeeToman;
    const pnlToman = finalValueToman - initialCapitalToman;
    const returnPct = ((finalValueToman - initialCapitalToman) / initialCapitalToman) * 100;

    results.push({
      key: spec.key,
      series_id: spec.seriesId,
      title_fa: spec.titleFa,
      category: spec.category,
      status: 'available',
      unavailable_reason_fa: null,
      source: sourceLabel,
      data_mode: assetDataMode,
      pricing_route_fa: spec.pricingRouteFa,
      unit_label_fa: spec.unitLabelFa,
      latest_available_date: exitPt.date,
      buy_fee_rate_pct: spec.buyFeeRatePct,
      sell_fee_rate_pct: spec.sellFeeRatePct,
      fee_note_fa: spec.feeNoteFa,
      initial_capital_toman: initialCapitalToman,
      entry_date: entryPt.date,
      exit_date: exitPt.date,
      entry_price_toman: Number(entryPt.value.toFixed(spec.category === 'crypto' ? 0 : 1)),
      exit_price_toman: Number(exitPt.value.toFixed(spec.category === 'crypto' ? 0 : 1)),
      initial_quantity: Number(quantity.toFixed(spec.category === 'crypto' ? 6 : 4)),
      final_quantity: Number(quantity.toFixed(spec.category === 'crypto' ? 6 : 4)),
      buy_fee_toman: buyFeeToman,
      estimated_sell_fee_toman: estSellFeeToman,
      final_value_toman: finalValueToman,
      final_net_value_toman: finalNetValueToman,
      pnl_toman: pnlToman,
      return_pct: Number(returnPct.toFixed(2)),
      max_drawdown_pct: Number(maxDrawdownPct.toFixed(2)),
      curve,
    });
  }

  return results;
}

/**
 * Generates strictly data-driven Persian observations comparing the Boursino portfolio
 * against available alternative assets. Never predicts future returns.
 */
export function generateComparisonInsightsFa(params: {
  portfolioReturnPct: number;
  portfolioMaxDdPct: number;
  alternatives: AlternativeAssetBenchmark[];
}): string[] {
  const { portfolioReturnPct, portfolioMaxDdPct, alternatives } = params;
  const available = alternatives.filter(
    (a) => a.status === 'available' && a.return_pct !== null && a.max_drawdown_pct !== null,
  );
  if (available.length === 0) {
    return ['هیچ سری تاریخی جایگزینی برای مقایسه در این بازه در دسترس نبود.'];
  }

  const insights: string[] = [];

  // Best performing scenario overall (including Boursino portfolio)
  const scenarios = [
    { label: 'سبد پیشنهادی بورسینو', ret: portfolioReturnPct, dd: portfolioMaxDdPct },
    ...available.map((a) => ({ label: a.title_fa, ret: a.return_pct!, dd: a.max_drawdown_pct! })),
  ];
  const top = [...scenarios].sort((a, b) => b.ret - a.ret)[0];
  insights.push(
    `در این بازه، «${top.label}» با بازده ${top.ret > 0 ? '+' : ''}${toPersianDigits(top.ret.toFixed(2))}٪ بالاترین بازده را ثبت کرد.`,
  );

  // Pairwise return comparison vs each available alternative
  for (const alt of available) {
    const diff = portfolioReturnPct - alt.return_pct!;
    if (Math.abs(diff) < 0.05) {
      insights.push(`بازده سبد بورسینو تقریباً هم‌سطح «${alt.title_fa}» بوده است.`);
    } else if (diff > 0) {
      insights.push(
        `سبد بورسینو ${toPersianDigits(diff.toFixed(2))} واحد درصد بهتر از «${alt.title_fa}» عمل کرد.`,
      );
    } else {
      insights.push(
        `«${alt.title_fa}» ${toPersianDigits(Math.abs(diff).toFixed(2))} واحد درصد بازده بیشتری نسبت به سبد بورسینو داشت.`,
      );
    }
  }

  // Drawdown comparison against most volatile alternative
  const worstDdAlt = [...available].sort((a, b) => a.max_drawdown_pct! - b.max_drawdown_pct!)[0];
  if (worstDdAlt && portfolioMaxDdPct > worstDdAlt.max_drawdown_pct! + 0.5) {
    insights.push(
      `حداکثر افت از قله سبد بورسینو (${toPersianDigits(Math.abs(portfolioMaxDdPct).toFixed(2))}٪) کمتر از «${worstDdAlt.title_fa}» (${toPersianDigits(Math.abs(worstDdAlt.max_drawdown_pct!).toFixed(2))}٪) بود.`,
    );
  } else if (worstDdAlt && worstDdAlt.max_drawdown_pct! > portfolioMaxDdPct + 0.5) {
    insights.push(
      `«${worstDdAlt.title_fa}» افت از قله کمتری (${toPersianDigits(Math.abs(worstDdAlt.max_drawdown_pct!).toFixed(2))}٪) نسبت به سبد بورسینو (${toPersianDigits(Math.abs(portfolioMaxDdPct).toFixed(2))}٪) تجربه کرد.`,
    );
  }

  // Unavailable transparency notice
  const unavailableCount = alternatives.filter((a) => a.status === 'unavailable').length;
  if (unavailableCount > 0) {
    insights.push(
      `${toPersianDigits(unavailableCount)} دارایی جایگزین به دلیل نبود سری تاریخی در پایگاه داده محاسبه نشدند؛ هیچ داده ساختگی جایگزین نشده است.`,
    );
  }

  return insights;
}
