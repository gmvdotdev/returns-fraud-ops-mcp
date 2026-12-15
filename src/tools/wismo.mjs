import { z } from 'zod/v4';
import { amount, rate, volume, BP, round, integer, ratio } from '../lib/money.mjs';

export default {
  name: 'estimate_wismo_deflection_roi',
  title: 'WISMO and returns portal ROI',
  description: 'Estimate labor savings, fee recovery time and hours reclaimed on Where Is My Order and return inquiries. Use major currency units and percentages from 0 to 100.',
  schema: z.strictObject({
    monthlyOrders: volume.describe('Gross monthly order count.'),
    wismoTicketRatePct: rate.describe('Tracking tickets per 100 orders.'),
    returnInquiryRatePct: rate.describe('Additional return tickets per 100 orders.'),
    agentCostPerTicket: amount.describe('Fully loaded labor cost per resolved ticket.'),
    deflectionRatePct: rate.describe('Percent of tickets handled entirely by self-service.'),
    monthlyPortalCost: amount.describe('Total monthly SaaS and SMS spend.'),
    minutesPerTicket: z.int().min(1).max(1440).default(6).describe('Agent handling minutes per ticket.'),
  }),
  run(a) {
    const tickets = BigInt(a.monthlyOrders) * (a.wismoTicketRatePct + a.returnInquiryRatePct) * a.deflectionRatePct;
    const scale = BP * BP;
    const savings = tickets * a.agentCostPerTicket;
    const cost = a.monthlyPortalCost * scale;
    return {
      deflectedTicketsPerMonth: ratio(tickets, scale),
      monthlyLaborSavingsCents: integer(round(savings, scale)),
      annualLaborSavingsCents: integer(round(savings * 12n, scale)),
      monthlyNetSavingsCents: integer(round(savings - cost, scale)),
      annualNetSavingsCents: integer(round((savings - cost) * 12n, scale)),
      netRoiPct: ratio((savings - cost) * 100n, cost),
      paybackDays: cost === 0n ? 0 : ratio(30n * cost, savings),
      hoursReclaimedPerMonth: ratio(tickets * BigInt(a.minutesPerTicket), scale * 60n),
    };
  },
};
