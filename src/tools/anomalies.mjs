import { z } from 'zod/v4';
import { DomainError } from '../lib/common.mjs';
import { parseCsv } from '../lib/csv.mjs';
import { price, cents, integer, round, ratio } from '../lib/money.mjs';

const columns = [
  'customer_id', 'order_id', 'order_date', 'return_date', 'items_ordered',
  'items_returned', 'order_amount', 'return_reason', 'condition',
];
const conditionFlags = new Set(['worn', 'damaged', 'empty_box']);
const controls = {
  high_return_ratio: 'Review order history and fit guidance with an agent.',
  late_window: 'Check delivery dates and transit delays before applying a deadline.',
  repeated_condition: 'Request a second inspection and document package condition.',
  possible_bracketing: 'Offer sizing help and a guided exchange.',
  high_value_event: 'Verify receipt and reconcile the returned items manually.',
};

function day(value, record) {
  const date = new Date(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(date.valueOf())
      || date.toISOString().slice(0, 10) !== value) {
    throw new DomainError(`CSV record ${record} — expected a valid YYYY-MM-DD date.`);
  }
  return date.valueOf() / 86_400_000;
}

function count(value, record) {
  if (!/^\d{1,9}$/.test(value)) throw new DomainError(`CSV record ${record} — invalid item count.`);
  return Number(value);
}

export default {
  name: 'score_serial_returner_anomalies',
  title: 'Anonymized return review queue',
  description: 'Screen CSV for repeated returns, possible bracketing, condition flags and large exposures. IDs are local aliases. Prioritize manual review only.',
  schema: z.strictObject({
    csv: z.string().describe(`Up to 5 MiB and 10,000 orders. Columns: ${columns.join(', ')}.`),
    returnWindowDays: z.int().min(1).max(3650).describe('Deadline measured from order date for screening.'),
    highValueThreshold: price.describe('Single return review threshold in major currency units.'),
  }),
  run({ csv, returnWindowDays, highValueThreshold }) {
    const customers = new Map();
    const seen = new Set();
    let total = 0n;
    const rows = parseCsv(csv, columns);
    for (const [index, row] of rows.entries()) {
      const record = index + 2;
      const customer = row.customer_id.trim();
      const order = row.order_id.trim();
      if (!customer || !order || seen.has(order)) {
        throw new DomainError(`CSV record ${record} — missing ID or duplicate order.`);
      }
      seen.add(order);
      const ordered = count(row.items_ordered, record);
      const returned = count(row.items_returned, record);
      const value = cents(row.order_amount, `CSV record ${record} order_amount`);
      const placed = day(row.order_date, record);
      if (!ordered || returned > ordered || Boolean(returned) !== Boolean(row.return_date)) {
        throw new DomainError(`CSV record ${record} — inconsistent counts or return date.`);
      }
      if (!customers.has(customer)) customers.set(customer, {
        customer_id: `customer_${customers.size + 1}`, orders: 0, returns: 0,
        late: 0, flagged: 0, partial: 0, large: 0, exposure: 0n,
      });
      const c = customers.get(customer);
      c.orders++;
      if (!returned) continue;
      const elapsed = day(row.return_date, record) - placed;
      if (elapsed < 0) throw new DomainError(`CSV record ${record} — return predates order.`);
      const exposure = round(value * BigInt(returned), BigInt(ordered));
      c.returns++;
      c.exposure += exposure;
      total += exposure;
      if (elapsed >= returnWindowDays - 2 && elapsed <= returnWindowDays) c.late++;
      if (conditionFlags.has(row.condition.trim().toLowerCase())) c.flagged++;
      if (returned < ordered && /\b(size|sizes|fit|bracketing)\b/i.test(row.return_reason)) c.partial++;
      if (exposure >= highValueThreshold) c.large++;
    }

    const alerts = Array.from(customers.values(), c => {
      const signals = [];
      if (c.orders >= 3 && c.returns * 5 >= c.orders * 3) signals.push('high_return_ratio');
      if (c.late >= 2) signals.push('late_window');
      if (c.flagged >= 2) signals.push('repeated_condition');
      if (c.partial >= 2) signals.push('possible_bracketing');
      if (c.large) signals.push('high_value_event');
      return {
        customer_id: c.customer_id,
        riskTier: signals.length >= 2 ? 'high' : signals.length ? 'elevated' : 'low',
        orderCount: c.orders,
        returnedOrders: c.returns,
        returnRatePct: ratio(BigInt(c.returns) * 100n, BigInt(c.orders)),
        exposureCents: integer(c.exposure),
        signals,
        recommendedControls: signals.map(key => controls[key]),
      };
    });
    return {
      orderCount: rows.length, customerCount: customers.size,
      cohortExposureCents: integer(total), alerts,
      guidance: 'Screening signals only. Verify context manually before any policy decision.',
    };
  },
};
