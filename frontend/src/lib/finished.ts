/**
 * Money and dates for finished projects (Sprint 5 feature 2). The API keeps the sale
 * price in whole cents, so no rounding error can creep in, and the completion date as
 * a plain calendar day ("2026-12-05") with no time zone.
 */

/** The most a sale price can be, as the API allows: $1,000,000.00. */
export const MAX_SALE_PRICE_CENTS = 100_000_000;

const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

/** 8500 → "$85.00". */
export function formatPrice(cents: number): string {
  return dollars.format(cents / 100);
}

/** What she typed in a price box, in cents, or the message to show under it. Blank is null. */
export function parsePrice(text: string): { cents: number | null } | { error: string } {
  const cleaned = text.trim().replace(/^\$/, "").replaceAll(",", "").trim();
  if (!cleaned) return { cents: null };
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned) && !/^\.\d{1,2}$/.test(cleaned))
    return { error: "Enter a price like 85 or 85.50." };
  const [whole = "0", part = ""] = cleaned.split(".");
  const cents = Number(whole || "0") * 100 + Number(part.padEnd(2, "0"));
  if (cents > MAX_SALE_PRICE_CENTS) return { error: "Enter a price of $1,000,000 or less." };
  return { cents };
}

/** 8500 → "85.00", for a price box. */
export function priceInput(cents: number | null): string {
  return cents === null ? "" : (cents / 100).toFixed(2);
}

// Associated Press month style, which Jacob asked for ("Dec. 5, 2026"): short months
// are spelled out, the rest are abbreviated with a period.
const MONTHS = [
  "Jan.",
  "Feb.",
  "March",
  "April",
  "May",
  "June",
  "July",
  "Aug.",
  "Sept.",
  "Oct.",
  "Nov.",
  "Dec.",
];

/** "2026-12-05" → "Dec. 5, 2026". Read as a calendar day, so no time zone can shift it. */
export function formatDay(day: string): string {
  const [year, month, date] = day.split("-").map(Number);
  return `${MONTHS[(month ?? 1) - 1] ?? ""} ${String(date)}, ${String(year)}`;
}

/** Today on her device, as "2026-12-07": the day a Mark complete defaults to. */
export function today(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${String(now.getFullYear())}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
