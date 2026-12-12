import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export const CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD', 'AUD', 'CAD', 'JPY'];

export const INDIAN_STATES: Record<string, string> = {
  '01': 'Jammu & Kashmir',
  '02': 'Himachal Pradesh',
  '03': 'Punjab',
  '04': 'Chandigarh',
  '05': 'Uttarakhand',
  '06': 'Haryana',
  '07': 'Delhi',
  '08': 'Rajasthan',
  '09': 'Uttar Pradesh',
  '10': 'Bihar',
  '11': 'Sikkim',
  '12': 'Arunachal Pradesh',
  '13': 'Nagaland',
  '14': 'Manipur',
  '15': 'Mizoram',
  '16': 'Tripura',
  '17': 'Meghalaya',
  '18': 'Assam',
  '19': 'West Bengal',
  '20': 'Jharkhand',
  '21': 'Odisha',
  '22': 'Chhattisgarh',
  '23': 'Madhya Pradesh',
  '24': 'Gujarat',
  '27': 'Maharashtra',
  '29': 'Karnataka',
  '30': 'Goa',
  '31': 'Lakshadweep',
  '32': 'Kerala',
  '33': 'Tamil Nadu',
  '34': 'Puducherry',
  '36': 'Telangana',
  '37': 'Andhra Pradesh',
  '38': 'Ladakh',
  '97': 'Other Territory',
};

/** State code encoded in the first two digits of a GSTIN. */
export function gstinStateCode(gstin?: string | null): string | null {
  if (!gstin) return null;
  const cleaned = gstin.replace(/^GSTIN[-\s]*/i, '').trim();
  const match = cleaned.match(/^(\d{2})/);
  return match ? match[1] : null;
}

/** Place of supply for a GSTIN, e.g. "Karnataka (29)". */
export function placeOfSupply(gstin?: string | null): { code: string; name: string } | null {
  const code = gstinStateCode(gstin);
  if (!code || !INDIAN_STATES[code]) return null;
  return { code, name: INDIAN_STATES[code] };
}

/** Indian fiscal year (April – March) label, e.g. "FY 2026-27". */
export function fiscalYearLabel(start: string | null | undefined, today = new Date()): string {
  const [monthPart] = (start || '04-01').split('-');
  const startMonth = Number(monthPart) || 4;
  const month = today.getMonth() + 1;
  const year = month >= startMonth ? today.getFullYear() : today.getFullYear() - 1;
  return `FY ${year}-${String((year + 1) % 100).padStart(2, '0')}`;
}

export type GstBreakdown = {
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
  intraState: boolean;
  state: string | null;
};

/** Split GST into CGST/SGST for intra-state supply or IGST for inter-state supply. */
export function computeGst(
  items: { qty?: number; rate?: number; tax_rate?: number; amount?: number }[],
  customerGstin?: string | null,
  companyState = '36',
): GstBreakdown {
  const customerState = gstinStateCode(customerGstin);
  const intraState = !customerState || customerState === companyState;
  let taxable = 0;
  let cgst = 0;
  let sgst = 0;
  let igst = 0;
  items.forEach((item) => {
    const amount = Number(item.amount ?? (Number(item.qty ?? 0) * Number(item.rate ?? 0)));
    const tax = (amount * Number(item.tax_rate ?? 0)) / 100;
    taxable += amount;
    if (intraState) {
      cgst += tax / 2;
      sgst += tax / 2;
    } else {
      igst += tax;
    }
  });
  return {
    taxable: round2(taxable),
    cgst: round2(cgst),
    sgst: round2(sgst),
    igst: round2(igst),
    intraState,
    state: customerState ? INDIAN_STATES[customerState] ?? null : null,
  };
}

const ONES = [
  '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve',
  'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen',
];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function twoDigits(value: number): string {
  if (value < 20) return ONES[value];
  const tens = Math.floor(value / 10);
  const ones = value % 10;
  return `${TENS[tens]}${ones ? ` ${ONES[ones]}` : ''}`;
}

/** Indian system amount in words: "Rupees One Lakh Twenty Three Thousand Four Hundred Only". */
export function amountInWords(value: number): string {
  const amount = Math.abs(Number(value) || 0);
  const rounded = Math.floor(amount);
  const paise = Math.round((amount - rounded) * 100);
  if (rounded === 0 && paise === 0) return 'Rupees Zero Only';

  const parts: string[] = [];
  const crore = Math.floor(rounded / 10000000);
  const lakh = Math.floor((rounded % 10000000) / 100000);
  const thousand = Math.floor((rounded % 100000) / 1000);
  const hundred = Math.floor((rounded % 1000) / 100);
  const rest = rounded % 100;

  if (crore) parts.push(`${twoDigits(crore)} Crore`);
  if (lakh) parts.push(`${twoDigits(lakh)} Lakh`);
  if (thousand) parts.push(`${twoDigits(thousand)} Thousand`);
  if (hundred) parts.push(`${ONES[hundred]} Hundred`);
  if (rest) parts.push(twoDigits(rest));

  let words = `Rupees ${parts.join(' ')}`;
  if (paise) words += ` and ${twoDigits(paise)} Paise`;
  return `${words} Only`;
}

function round2(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/** HSN / SAC codes by product category — used on GST invoices and tax reports. */
export const HSN_BY_CATEGORY: Record<string, string> = {
  Electronics: '8517',
  Components: '8483',
  Safety: '3926',
  Packaging: '4823',
  Consumables: '3403',
  Machinery: '8479',
  Tools: '8205',
  Chemicals: '3407',
  Logistics: '8428',
  Electrical: '8536',
};

export function hsnFor(category?: string | null): string {
  if (!category) return '—';
  return HSN_BY_CATEGORY[category] ?? '9965';
}

/* Intl formatter construction is ~2 orders of magnitude slower than
 * formatting — these helpers run per-cell/per-tick, so cache by options key. */
const formatterCache = new Map<string, Intl.NumberFormat>();
function numberFormatter(key: string, make: () => Intl.NumberFormat) {
  let f = formatterCache.get(key);
  if (!f) {
    f = make();
    if (formatterCache.size > 64) formatterCache.clear();
    formatterCache.set(key, f);
  }
  return f;
}
const dateFormatterCache = new Map<string, Intl.DateTimeFormat>();
function dateFormatter(key: string, make: () => Intl.DateTimeFormat) {
  let f = dateFormatterCache.get(key);
  if (!f) {
    f = make();
    dateFormatterCache.set(key, f);
  }
  return f;
}

/** Compact rupee notation for chart axes — ₹1.2Cr, ₹45.6L, ₹12.3K. */
export function formatCompactCurrency(value: number | string | null | undefined, currency = 'INR'): string {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n)) return '—';
  try {
    return numberFormatter(`c:${currency}`, () =>
      new Intl.NumberFormat('en-IN', { style: 'currency', currency, notation: 'compact', maximumFractionDigits: 2 }),
    ).format(n);
  } catch {
    return `${currency} ${n.toFixed(0)}`;
  }
}

export function formatCurrency(value: number | string | null | undefined, currency = 'INR') {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n)) return '—';
  try {
    return numberFormatter(`cur:${currency}`, () =>
      new Intl.NumberFormat('en-IN', { style: 'currency', currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }),
    ).format(n);
  } catch {
    return `${currency} ${n.toFixed(2)}`;
  }
}

/** Indian grouping without a currency symbol — 1,23,456.78 */
export function formatIndianNumber(value: number | string | null | undefined, digits = 2) {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n)) return '—';
  return numberFormatter(`in:${digits}`, () =>
    new Intl.NumberFormat('en-IN', { minimumFractionDigits: digits, maximumFractionDigits: digits }),
  ).format(n);
}

export function formatNumber(value: number | string | null | undefined, digits = 0) {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n)) return '—';
  return numberFormatter(`n:${digits}`, () =>
    new Intl.NumberFormat('en-IN', { minimumFractionDigits: digits, maximumFractionDigits: digits }),
  ).format(n);
}

function toDate(value: string | Date | null | undefined): Date | null {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function formatDate(value: string | Date | null | undefined) {
  const d = toDate(value);
  if (!d) return '—';
  return dateFormatter('d', () => new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric' })).format(d);
}

/** 08 Dec 2026 — long form for statements. */
export function formatDateLong(value: string | Date | null | undefined) {
  const d = toDate(value);
  if (!d) return '—';
  return dateFormatter('dl', () => new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })).format(d);
}

export function formatDateTime(value: string | Date | null | undefined) {
  const d = toDate(value);
  if (!d) return '—';
  return dateFormatter(
    'dt',
    () =>
      new Intl.DateTimeFormat('en-IN', {
        day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
      }),
  ).format(d);
}

export function titleCase(value: string | null | undefined) {
  if (!value) return '';
  return value
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function initials(name: string | null | undefined) {
  if (!name) return '—';
  return name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('');
}

export function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

export function relativeTime(value: string | Date | null | undefined) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  const diff = Date.now() - d.getTime();
  const mins = Math.round(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days}d ago`;
  return formatDate(d);
}

/* ---------- colour helpers used by the white-label accent engine ---------- */

export function hexToHsl(hex: string) {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const r = parseInt(full.slice(0, 2), 16) / 255;
  const g = parseInt(full.slice(2, 4), 16) / 255;
  const b = parseInt(full.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  const l = (max + min) / 2;
  const d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  if (d !== 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s: s * 100, l: l * 100 };
}

export function hslToHex(h: number, s: number, l: number) {
  const sn = s / 100;
  const ln = l / 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = sn * Math.min(ln, 1 - ln);
  const f = (n: number) => {
    const kk = k(n);
    const colour = ln - a * Math.max(-1, Math.min(kk - 3, 9 - kk, 1));
    return Math.round(255 * colour);
  };
  const to = (v: number) => clamp(v, 0, 255).toString(16).padStart(2, '0');
  return `#${to(f(0))}${to(f(8))}${to(f(4))}`;
}

function clamp(n: number, min: number, max: number) {
  return Math.min(max, Math.max(min, n));
}

/** Shift a hex colour for light/dark surfaces. */
export function shiftColor(hex: string, dl: number, ds = 0) {
  const { h, s, l } = hexToHsl(hex);
  return hslToHex(h, clamp(s + ds, 0, 100), clamp(l + dl, 0, 100));
}

export function readableForeground(hex: string) {
  const { l } = hexToHsl(hex);
  return l > 58 ? '#0f172a' : '#ffffff';
}

/* ---------- exports ---------- */

function escapeCsv(value: unknown) {
  const s = value === null || value === undefined ? '' : String(value);
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function downloadCSV(filename: string, rows: Record<string, unknown>[], headers?: string[]) {
  if (!rows.length) return;
  const cols = headers ?? Object.keys(rows[0]);
  const body = [cols.join(','), ...rows.map((r) => cols.map((c) => escapeCsv(r[c])).join(','))].join('\n');
  const blob = new Blob([`\uFEFF${body}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/** Spreadsheet-compatible export (opens natively in Excel / LibreOffice). */
export function downloadSpreadsheet(filename: string, rows: Record<string, unknown>[], title = 'Report') {
  if (!rows.length) return;
  const cols = Object.keys(rows[0]);
  const head = `<tr>${cols.map((c) => `<th style="background:#1e293b;color:#fff;font-weight:600;padding:6px;border:1px solid #cbd5e1">${escapeCsv(c)}</th>`).join('')}</tr>`;
  const body = rows
    .map(
      (r) =>
        `<tr>${cols
          .map((c) => `<td style="padding:5px;border:1px solid #e2e8f0">${escapeCsv(r[c])}</td>`)
          .join('')}</tr>`,
    )
    .join('');
  const html = `<html xmlns:x="urn:schemas-microsoft-com:office:excel"><head><meta charset="utf-8"><title>${title}</title></head><body><table style="border-collapse:collapse;font-family:Arial"><thead>${head}</thead><tbody>${body}</tbody></table></body></html>`;
  const blob = new Blob([html], { type: 'application/vnd.ms-excel' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.xls') ? filename : `${filename}.xls`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
