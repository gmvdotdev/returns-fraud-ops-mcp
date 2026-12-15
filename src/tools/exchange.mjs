import { z } from 'zod/v4';
import { DomainError } from '../lib/common.mjs';
import { amount, price, rate, BP, round, integer } from '../lib/money.mjs';

export default {
  name: 'calculate_exchange_vs_refund_ltv',
  title: 'Exchange versus cash refund',
  description: 'Compare exchange and cash refund contribution over 12 months. Use major currency units and supply exactly one fixed or percentage bonus.',
  schema: z.strictObject({
    itemPrice: price.describe('Refundable item price.'),
    cogs: amount.describe('Replacement item cost.'),
    bonusCredit: amount.optional().describe('Fixed bonus in major currency units, e.g. 10.'),
    bonusPct: rate.optional().describe('Alternative bonus as a percentage of item price.'),
    exchangeShipping: amount.describe('Additional outbound shipping cost.'),
    retainedRepeatLtv: amount.describe('12-month repeat contribution after exchange.'),
    refundedRepeatLtv: amount.describe('12-month repeat contribution after refund.'),
    exchangeAdoptionPct: rate.describe('Percent of eligible customers opting for exchange.'),
  }),
  run(a) {
    if ((a.bonusCredit == null) === (a.bonusPct == null)) {
      throw new DomainError('Supply exactly one of bonusCredit or bonusPct.');
    }
    const bonus = a.bonusCredit ?? round(a.itemPrice * a.bonusPct, BP);
    const headroom = a.itemPrice - a.cogs - a.exchangeShipping + a.retainedRepeatLtv - a.refundedRepeatLtv;
    const advantage = headroom - bonus;
    const cap = headroom > 0n ? headroom - 1n : 0n;
    return {
      bonusCreditCents: integer(bonus),
      netEvAdvantagePerExchangeCents: integer(advantage),
      expectedAdvantagePerReturnCents: integer(round(advantage * a.exchangeAdoptionPct, BP)),
      breakevenBonusCreditCents: headroom < 0n ? null : integer(headroom),
      maxBonusCreditCents: integer(cap),
      recommendation: {
        action: headroom <= 0n ? 'prefer_refund' : bonus > cap ? 'reduce_bonus' : 'offer_exchange',
        bonusCreditCents: integer(bonus > cap ? cap : bonus),
      },
    };
  },
};
