import crypto from 'node:crypto';
import type { ScoringConfig } from '../shared/types.ts';

export const SCORING_CONFIG: ScoringConfig = {
  version: 'mvp-1.0.0',
  weights: {
    trend: 25,
    momentum: 30,
    industry: 10,
    money: 15,
    valuation: 20,
  },
  min_available_weight: 70,
  min_traded_sessions: 120,
  recent_trade_lookback: 5,
  min_median_value_20: 10_000_000_000, // 10 billion rial (1 billion toman)
  min_industry_peers: 5,
  adjustment_gap_threshold: 0.001, // 0.1%
  closure_gap_calendar_days: 10, // ECO-FR-06
  rsi_overbought: 75,
  rsi_oversold: 25,
  thin_value_threshold: 30_000_000_000, // 30 billion rial (3 billion toman)
  session_hours: {
    start: '09:00',
    end: '12:30',
    days_fa: 'شنبه تا چهارشنبه',
    verified: false,
    verification_note_fa:
      'ساعت معاملات ۰۹:۰۰ تا ۱۲:۳۰ بر اساس پیش‌فرض مشخصات ثبت شده است. گزارش‌های ۲۹ دسامبر ۲۰۲۶ احتمال تغییر ساعت را مطرح کرده‌اند و نیازمند راستی‌آزمایی با اطلاعیه رسمی بورس پیش از انتشار نهایی است (ECO-NF-01).',
  },
  closures: [
    {
      id: 'closure-2026-spring',
      start: '2026-02-28',
      end: '2026-05-19',
      label_fa: 'تعطیلی ۸۰ روزه بازار (بازگشایی ۱۹ مه ۲۰۲۶ / ۲۹ اردیبهشت ۱۴۰۵)',
    },
  ],
  correlation: {
    rolling_window: 60,
    min_paired_sessions: 40,
  },
};

export function getConfigHash(config: ScoringConfig = SCORING_CONFIG): string {
  const canonical = JSON.stringify({
    version: config.version,
    weights: config.weights,
    min_available_weight: config.min_available_weight,
    min_traded_sessions: config.min_traded_sessions,
    recent_trade_lookback: config.recent_trade_lookback,
    min_median_value_20: config.min_median_value_20,
    min_industry_peers: config.min_industry_peers,
    adjustment_gap_threshold: config.adjustment_gap_threshold,
    closure_gap_calendar_days: config.closure_gap_calendar_days,
  });
  return crypto.createHash('sha256').update(canonical).digest('hex').slice(0, 12);
}

export const APP_CONFIG = {
  dataMode: (process.env.BOURSINO_DATA_MODE === 'real' ? 'real' : 'test') as 'real' | 'test',
  dbPath: process.env.BOURSINO_DB_PATH || 'data/boursino_store.json',
  iranBourseProxyConfigured: Boolean(process.env.IRAN_BOURSE_PROXY),
  fxApiConfigured: Boolean(process.env.FX_API_URL),
  logLevel: process.env.LOG_LEVEL || 'info',
  port: Number(process.env.PORT || 3000),
};
