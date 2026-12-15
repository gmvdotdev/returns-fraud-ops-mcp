import { z } from 'zod/v4';
import { amount, price, rate, volume, BP, round, integer, ratio } from '../lib/money.mjs';

export default {
  name: 'calculate_bracketing_return_margin',
  title: 'Bracketing and true return margin',
  description: 'Estimate profit per gross order and recoverable EBITDA for a relative 20% decline in returns. Use major currency units and percentages from 0 to 100.',
  schema: z.strictObject({
    orderValue: price.describe('Gross merchandise value per order.'),
    cogs: amount.describe('Total cost of goods for the order.'),
    outboundShipping: amount.describe('Sunk outbound shipping per order.'),
    processingFeePct: rate.describe('Non-refundable payment fee as a percentage of gross value.'),
    returnRatePct: rate.describe('Share of gross orders returned.'),
    bracketingSharePct: rate.describe('Share of returns with two sizes to inspect instead of one.'),
    returnLabelCost: amount.describe('One reverse label per return shipment.'),
    restockLabor: amount.describe('Inspection and restock labor per returned size.'),
    writeOffPct: rate.describe('Share of returned COGS unsellable.'),
    monthlyOrders: volume.describe('Gross orders in a month.'),
  }),
  run(a) {
    const fee = round(a.orderValue * a.processingFeePct, BP);
    const margin = a.orderValue - a.cogs - a.outboundShipping - fee;
    // Keep fractional expected loss until each final reporting boundary.
    const lossScaled = (a.orderValue - a.cogs + a.returnLabelCost) * BP
      + a.restockLabor * (BP + a.bracketingSharePct) + a.cogs * a.writeOffPct;
    const drag = lossScaled * a.returnRatePct;
    const scale = BP * BP;
    const recovery = drag * BigInt(a.monthlyOrders);
    const attainable = margin >= 0n && lossScaled > 0n && margin * BP <= lossScaled;
    return {
      processingFeeCents: integer(fee),
      marginBeforeReturnsCents: integer(margin),
      hiddenReturnDragCents: integer(round(drag, scale)),
      trueNetProfitPerOrderCents: integer(round(margin * scale - drag, scale)),
      breakevenReturnRatePct: attainable ? ratio(margin * BP * 100n, lossScaled) : null,
      recoverableEbitda: {
        relativeReturnReductionPct: 20,
        monthlyCents: integer(round(recovery, scale * 5n)),
        annualCents: integer(round(recovery * 12n, scale * 5n)),
      },
    };
  },
};
