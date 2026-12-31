const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';

/**
 * Normalizes Persian/Arabic text for search:
 * - Converts Arabic Kaf (ك) -> Persian Kaf (ک)
 * - Converts Arabic Yeh (ي, ى) -> Persian Yeh (ی)
 * - Converts Persian & Arabic digits -> Latin digits
 * - Removes zero-width non-joiner (ZWNJ) & collapses spaces
 * - Strips Arabic diacritics
 */
export function normalizePersianText(input: string): string {
  if (!input) return '';
  let out = input
    .replace(/\u0643/g, '\u06A9') // ك -> ک
    .replace(/\u064A/g, '\u06CC') // ي -> ی
    .replace(/\u0649/g, '\u06CC') // ى -> ی
    .replace(/\u0629/g, '\u0647') // ة -> ه
    .replace(/[\u064B-\u065F\u0670]/g, '') // diacritics
    .replace(/\u200C/g, ' ') // ZWNJ -> space
    .replace(/\u0640/g, ''); // tatweel

  for (let i = 0; i < 10; i++) {
    out = out.replaceAll(PERSIAN_DIGITS[i], String(i)).replaceAll(ARABIC_DIGITS[i], String(i));
  }

  return out.replace(/\s+/g, ' ').trim().toLowerCase();
}

export function normalizeDigitsToLatin(input: string): string {
  let out = input;
  for (let i = 0; i < 10; i++) {
    out = out.replaceAll(PERSIAN_DIGITS[i], String(i)).replaceAll(ARABIC_DIGITS[i], String(i));
  }
  return out;
}

export function toPersianDigits(input: string | number): string {
  const s = String(input);
  let out = '';
  for (const ch of s) {
    const code = ch.charCodeAt(0);
    if (code >= 48 && code <= 57) {
      out += PERSIAN_DIGITS[code - 48];
    } else if (ch === '.') {
      out += '٫';
    } else if (ch === '-') {
      out += '−';
    } else {
      out += ch;
    }
  }
  return out;
}
