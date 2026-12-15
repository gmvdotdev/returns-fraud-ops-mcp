import test from 'node:test';
import assert from 'node:assert/strict';
import { cents, integer, round } from '../src/lib/money.mjs';
import { call } from './helpers.mjs';

test('cent conversion uses decimal digits including trailing zeros', () => {
  assert.equal(cents(0.29), 29n);
  assert.equal(cents('1.1'), 110n);
  assert.equal(cents('999999999999.99'), 99999999999999n);
});
test('reject invalid decimals and unsafe JSON integers', () => {
  for (const value of [-1, NaN, Infinity, -Infinity, 'NaN', '1e9', '0.005', '', null, true, [], '9'.repeat(13)]) {
    assert.throws(() => cents(value), /nonnegative/);
  }
  assert.throws(() => integer(2n ** 53n), /safe JSON/);
});
test('half cents round symmetrically and division by zero fails', () => {
  assert.equal(round(5n, 2n), 3n);
  assert.equal(round(-5n, 2n), -3n);
  assert.equal(round(-1n, 3n), 0n);
  assert.throws(() => round(5n, 0n), /denominator/);
});
test('gross margin absorbs the fee even when the full order returns', () => {
  const x = call('sizing', { returnRatePct: 100 });
  assert.equal(x.processingFeeCents, 300);
  assert.equal(x.trueNetProfitPerOrderCents, -2100);
  assert.equal(x.breakevenReturnRatePct, 71.23);
});
test('bracketing adds a second inspection with one label', () => {
  const one = call('sizing', { bracketingSharePct: 0 });
  const two = call('sizing', { bracketingSharePct: 100 });
  assert.equal(one.hiddenReturnDragCents, 1800);
  assert.equal(two.hiddenReturnDragCents, 1850);
});
test('no returns leave margin intact', () => {
  const x = call('sizing', { returnRatePct: 0 });
  assert.equal(x.trueNetProfitPerOrderCents, 5200);
  assert.equal(x.recoverableEbitda.annualCents, 0);
});
test('monthly recovery retains fractional cents per gross order', () => {
  const x = call('sizing', { returnRatePct: '0.01', monthlyOrders: 5000 });
  assert.equal(x.hiddenReturnDragCents, 1);
  assert.equal(x.recoverableEbitda.monthlyCents, 730);
  assert.equal(x.recoverableEbitda.annualCents, 8760);
});
test('unprofitable baseline has no attainable breakeven', () => {
  assert.equal(call('sizing', { outboundShipping: 70 }).breakevenReturnRatePct, null);
});
test('non-refundable half-cent fee is rounded at transaction time', () => {
  assert.equal(call('sizing', { orderValue: 10.5, processingFeePct: 1 }).processingFeeCents, 11);
});
test('invalid rates, fractional volumes and negative costs return structured errors', () => {
  for (const patch of [{ processingFeePct: 100.01 }, { writeOffPct: -1 }, { bracketingSharePct: '101' },
    { monthlyOrders: 1.1 }, { cogs: -1 }, { orderValue: 0 }, { restockLabor: 'Infinity' }]) {
    call('sizing', patch, 'INVALID_INPUT');
  }
});
test('fixed and percentage bonuses agree', () => {
  const x = call('credit', { bonusPct: undefined, bonusCredit: 10 });
  assert.deepEqual(x, call('credit'));
  assert.equal(x.netEvAdvantagePerExchangeCents, 6000);
  assert.equal(x.expectedAdvantagePerReturnCents, 2400);
});
test('bonus cap is the last profitable cent', () => {
  const x = call('credit', { bonusPct: 70 });
  assert.equal(x.maxBonusCreditCents, 6999);
  assert.equal(x.netEvAdvantagePerExchangeCents, 0);
  assert.deepEqual(x.recommendation, { action: 'reduce_bonus', bonusCreditCents: 6999 });
  assert.equal(call('credit', { bonusPct: 69.99 }).netEvAdvantagePerExchangeCents, 1);
});
test('unprofitable exchanges never recommend a positive bonus', () => {
  const x = call('credit', { cogs: 125 });
  assert.equal(x.maxBonusCreditCents, 0);
  assert.equal(x.breakevenBonusCreditCents, null);
  assert.equal(x.recommendation.action, 'prefer_refund');
});
test('zero adoption does not change per-conversion value', () => {
  const x = call('credit', { exchangeAdoptionPct: 0 });
  assert.equal(x.netEvAdvantagePerExchangeCents, 6000);
  assert.equal(x.expectedAdvantagePerReturnCents, 0);
});
test('ambiguous or missing bonus fails', () => {
  call('credit', { bonusCredit: 0 }, 'INVALID_INPUT');
  call('credit', { bonusPct: undefined }, 'INVALID_INPUT');
});
test('hybrid policy wins with partially mitigated conversion loss', () => {
  const x = call('hybrid');
  assert.deepEqual(x.scenarios.map(s => s.netRetainedContributionCents), [4140000, 4296320, 4366880, 4739625]);
  assert.equal(x.winner, 'free_for_exchange_paid_for_refund');
  assert.equal(x.upliftVsFreeCents, 599625);
});
test('conversion collapse favors free returns', () => {
  const x = call('hybrid', { conversionLossPct: 100, exchangeAdoptionPct: 0 });
  assert.equal(x.winner, 'free_returns');
  assert.equal(x.scenarios[1].expectedOrders, 0);
});
test('full deterrence and no exchange yield identical paid outcomes and a stable tie', () => {
  const x = call('hybrid', { returnDeterrencePct: 100, exchangeAdoptionPct: 0 });
  assert.equal(x.winner, 'label_fee_deduction');
  assert.equal(x.scenarios[2].effectiveReturnRatePct, 0);
  assert.equal(x.scenarios[1].netRetainedContributionCents, 5390000);
});
test('percentage policy can win without exchange adoption', () => {
  assert.equal(call('hybrid', { exchangeAdoptionPct: 0 }).winner, 'percentage_restocking_fee');
});
test('no fees means no modeled conversion penalty', () => {
  const x = call('hybrid', { restockingFeePct: 0, returnLabelCost: 0, exchangeAdoptionPct: 0 });
  assert.equal(x.winner, 'free_returns');
  assert.ok(x.scenarios.every(s => s.expectedOrders === 1000));
});
test('fee cannot exceed item price', () => {
  call('hybrid', { returnLabelCost: 100.01 }, 'INVALID_INPUT');
});
test('WISMO ROI nets out recurring cost and includes returned inquiries', () => {
  const x = call('portal');
  assert.equal(x.netRoiPct, 500);
  assert.equal(x.paybackDays, 5);
  assert.equal(x.hoursReclaimedPerMonth, 90);
  assert.equal(x.annualNetSavingsCents, 3600000);
});
test('fractional ticket counts survive annualization', () => {
  const x = call('portal', { monthlyOrders: 1, wismoTicketRatePct: 10, returnInquiryRatePct: 0,
    deflectionRatePct: 100, agentCostPerTicket: 0.04, minutesPerTicket: undefined });
  assert.equal(x.monthlyLaborSavingsCents, 0);
  assert.equal(x.annualLaborSavingsCents, 5);
  assert.equal(x.hoursReclaimedPerMonth, 0.01);
});
test('no tickets means no fee recovery', () => {
  const x = call('portal', { monthlyOrders: 0 });
  assert.equal(x.netRoiPct, -100);
  assert.equal(x.paybackDays, null);
});
test('no spend has undefined ROI and immediate fee payback', () => {
  const x = call('portal', { monthlyPortalCost: 0 });
  assert.equal(x.netRoiPct, null);
  assert.equal(x.paybackDays, 0);
});
test('unsafe aggregations fail without truncation', () => {
  call('portal', { agentCostPerTicket: '999999999999.99', monthlyOrders: 1000000000 }, 'OUT_OF_RANGE');
});
