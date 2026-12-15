import { z } from 'zod/v4';
import { DomainError } from '../lib/common.mjs';
import { amount, price, rate, BP, round, integer, ratio } from '../lib/money.mjs';

export default {
  name: 'model_restocking_fee_matrix',
  title: 'Return fee policy comparison',
  description: 'Rank four return policies by retained contribution from the traffic behind 1,000 baseline orders. Amounts use major currency units. All sensitivity assumptions are relative percentages.',
  schema: z.strictObject({
    orderValue: price.describe('Merchandise revenue per order.'),
    cogs: amount.describe('Recoverable item cost per order.'),
    outboundShipping: amount.describe('Outbound cost per order.'),
    returnRatePct: rate.describe('Baseline returns per 100 orders.'),
    returnLabelCost: amount.describe('Actual reverse label cost, also the label deduction.'),
    restockLabor: amount.describe('Inspection and labor per return.'),
    restockingFeePct: rate.describe('Fee percentage applied to returned value.'),
    conversionLossPct: rate.describe('Relative conversion decline with paid refunds.'),
    returnDeterrencePct: rate.describe('Relative return rate decline with paid refunds.'),
    exchangeAdoptionPct: rate.describe('Exchange share under the hybrid policy.'),
    exchangeShipping: amount.describe('Cost of sending the replacement.'),
  }),
  run(a) {
    if (a.returnLabelCost > a.orderValue) throw new DomainError('Label deduction exceeds order value.');
    const gross = a.orderValue - a.cogs;
    const margin = gross - a.outboundShipping;
    const reverse = a.returnLabelCost + a.restockLabor;

    function scenario(policy, fee, exchange = 0n) {
      const refunds = BP - exchange;
      const paid = fee > 0n ? refunds : 0n;
      // Sensitivities scale with the fraction subject to a fee.
      const scale = BP * BP;
      const orders = 1000n * (scale - a.conversionLossPct * paid);
      const returns = a.returnRatePct * (scale - a.returnDeterrencePct * paid);
      const loss = reverse * BP + (gross - fee) * refunds + a.exchangeShipping * exchange;
      const contribution = margin * scale * scale - returns * loss;
      return {
        policy,
        feePerRefundCents: integer(fee),
        expectedOrders: ratio(orders, scale),
        effectiveReturnRatePct: ratio(returns * 100n, scale * BP),
        netRetainedContributionCents: integer(round(orders * contribution, scale ** 3n)),
      };
    }
    const scenarios = [
      scenario('free_returns', 0n),
      scenario('label_fee_deduction', a.returnLabelCost),
      scenario('percentage_restocking_fee', round(a.orderValue * a.restockingFeePct, BP)),
      scenario('free_for_exchange_paid_for_refund', a.returnLabelCost, a.exchangeAdoptionPct),
    ];
    const best = scenarios.reduce((a, b) => b.netRetainedContributionCents > a.netRetainedContributionCents ? b : a);
    return {
      baselineOrders: 1000,
      scenarios,
      winner: best.policy,
      upliftVsFreeCents: integer(BigInt(best.netRetainedContributionCents) - BigInt(scenarios[0].netRetainedContributionCents)),
    };
  },
};
