import { z } from 'zod/v4';
import { DomainError } from './common.mjs';

export const BP = 10_000n;
const decimal = /^\d{1,12}(?:\.\d{1,2})?$/;

// Read decimal digits directly. Never multiply a binary float by 100.
export function cents(value, field = 'amount') {
  if (!['number', 'string'].includes(typeof value) || !decimal.test(String(value))) {
    throw new DomainError(`${field} must be nonnegative with up to 12 whole and two fractional digits.`);
  }
  const [whole, fraction = ''] = String(value).split('.');
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
}

const numeric = z.union([z.number().nonnegative(), z.string().regex(decimal)]);
export const amount = numeric.transform(value => cents(value, 'Amount'));
export const price = amount.refine(n => n > 0n, 'Price must be positive.');
export const rate = numeric.transform(value => cents(value, 'Percentage'))
  .refine(n => n <= BP, 'Percentage must be between 0 and 100.');
export const volume = z.int().min(0).max(1_000_000_000);

export function round(n, d) {
  if (d <= 0n) throw new DomainError('Expected a positive denominator.');
  return n < 0n ? -round(-n, d) : (n + d / 2n) / d;
}

export function integer(n) {
  const value = Number(n);
  if (!Number.isSafeInteger(value)) {
    throw new DomainError('Result exceeds the safe JSON integer range.', 'OUT_OF_RANGE');
  }
  return value;
}

// Non-money ratios are displayed to two decimals, only after rounding.
export function ratio(n, d) {
  return d === 0n ? null : integer(round(n * 100n, d)) / 100;
}
