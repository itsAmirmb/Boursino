import { toPersianDigits } from '../../shared/normalize.ts';
import type { ConfidenceLevel, Freshness, RiskLevel } from '../../shared/types.ts';

export { toPersianDigits };

export function formatIntegerFa(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const rounded = Math.round(value);
  const formatted = Math.abs(rounded).toLocaleString('en-US');
  const signed = rounded < 0 ? `−${formatted}` : formatted;
  return toPersianDigits(signed);
}

export function formatPriceRial(value: number | null | undefined, withUnit = true): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return withUnit ? `${formatIntegerFa(value)} ریال` : formatIntegerFa(value);
}

/**
 * Converts rial value to billion toman (1 toman = 10 rial => divide by 10,000,000,000).
 */
export function formatBillionToman(valueRial: number | null | undefined, withUnit = true): string {
  if (valueRial === null || valueRial === undefined || !Number.isFinite(valueRial)) return '—';
  const bt = valueRial / 10_000_000_000;
  const abs = Math.abs(bt);
  const decimals = abs >= 100 ? 0 : abs >= 10 ? 1 : 2;
  const numStr = abs.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  const signed = bt < 0 ? `−${numStr}` : bt > 0 ? `${numStr}` : numStr;
  const fa = toPersianDigits(signed);
  return withUnit ? `${fa} میلیارد تومان` : fa;
}

export function formatSignedBillionToman(valueRial: number | null | undefined): string {
  if (valueRial === null || valueRial === undefined || !Number.isFinite(valueRial)) return '—';
  const bt = valueRial / 10_000_000_000;
  const abs = Math.abs(bt);
  const decimals = abs >= 100 ? 0 : 1;
  const numStr = abs.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  const prefix = bt > 0 ? '+' : bt < 0 ? '−' : '';
  return `${prefix}${toPersianDigits(numStr)} میلیارد تومان`;
}

export function formatPctFa(value: number | null | undefined, decimals = 2, signed = true): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const absStr = Math.abs(value).toFixed(decimals);
  const sign = signed ? (value > 0 ? '+' : value < 0 ? '−' : '') : value < 0 ? '−' : '';
  return `${sign}${toPersianDigits(absStr)}٪`;
}

export function formatScoreFa(value: number | null | undefined, decimals = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return toPersianDigits(value.toFixed(decimals));
}

export function formatJalaliDate(isoDate: string | null | undefined): string {
  if (!isoDate) return '—';
  try {
    const dt = new Date(isoDate.length === 10 ? `${isoDate}T12:00:00Z` : isoDate);
    if (Number.isNaN(dt.getTime())) return toPersianDigits(isoDate);
    return new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    }).format(dt);
  } catch {
    return toPersianDigits(isoDate);
  }
}

export function formatJalaliShort(isoDate: string | null | undefined): string {
  if (!isoDate) return '—';
  try {
    const dt = new Date(isoDate.length === 10 ? `${isoDate}T12:00:00Z` : isoDate);
    if (Number.isNaN(dt.getTime())) return toPersianDigits(isoDate);
    return new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(dt);
  } catch {
    return toPersianDigits(isoDate);
  }
}

export function riskLabelFa(level: RiskLevel | null | undefined): string {
  if (level === 'low') return 'کم';
  if (level === 'medium') return 'متوسط';
  if (level === 'high') return 'زیاد';
  return '—';
}

export function confidenceLabelFa(level: ConfidenceLevel | null | undefined): string {
  if (level === 'high') return 'بالا';
  if (level === 'medium') return 'متوسط';
  if (level === 'low') return 'پایین';
  return '—';
}

export function freshnessLabelFa(freshness: Freshness): string {
  switch (freshness) {
    case 'intraday':
      return 'درون‌روزی';
    case 'end_of_day':
      return 'پایان روز';
    case 'stale':
      return 'قدیمی (به‌روز نیست)';
    case 'unavailable':
      return 'در دسترس نیست';
  }
}

export function marketLabelFa(market: 'bourse' | 'fara'): string {
  return market === 'bourse' ? 'بورس تهران' : 'فرابورس ایران';
}

export function eventTypeLabelFa(type: string): string {
  switch (type) {
    case 'closure':
      return 'تعطیلی و بازگشایی';
    case 'policy':
      return 'سیاست‌گذاری و مقررات';
    case 'geopolitics':
      return 'ژئوپلیتیک و تحریم';
    case 'energy':
      return 'انرژی و گاز';
    case 'hours':
      return 'ساعت معاملات';
    case 'limits':
      return 'دامنه نوسان';
    default:
      return type;
  }
}
