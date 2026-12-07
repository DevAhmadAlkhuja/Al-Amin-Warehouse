const arabicDigits = '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹';

export function normalizeArabic(value: string): string {
  return value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\p{M}\p{Cf}ـ]/gu, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/[ىیئ]/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ة/g, 'ه')
    .replace(/ک/g, 'ك')
    .replace(/[٠-٩۰-۹]/g, (digit) => String(arabicDigits.indexOf(digit) % 10))
    .replace(/\s+/gu, ' ')
    .trim();
}

export function searchTerms(value: string): string[] {
  return [...new Set(normalizeArabic(value).match(/[\p{L}\p{N}]+/gu) ?? [])];
}

export function toFtsQuery(value: string): string | null {
  const tokens = searchTerms(value);
  return tokens.length ? tokens.map((token) => `"${token}"*`).join(' AND ') : null;
}
