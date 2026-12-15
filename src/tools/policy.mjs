import { z } from 'zod/v4';
import { DomainError, pkg } from '../lib/common.mjs';
import { amount, integer } from '../lib/money.mjs';

// Fixed lists keep validation independent of the host's ICU version.
const countries = new Set(`AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ
BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ
CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ
EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY
HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ
LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ
NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW
SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ
TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW`.split(/\s+/));

const currencies = new Set(`AED AFN ALL AMD AOA ARS AUD AWG AZN BAM BBD BDT BHD BIF BMD BND BOB BRL BSD BTN BWP BYN BZD
CAD CDF CHF CLP CNY COP CRC CUP CVE CZK DJF DKK DOP DZD EGP ERN ETB EUR FJD FKP GBP GEL GHS GIP GMD GNF GTQ GYD
HKD HNL HTG HUF IDR ILS INR IQD IRR ISK JMD JOD JPY KES KGS KHR KMF KPW KRW KWD KYD KZT
LAK LBP LKR LRD LSL LYD MAD MDL MGA MKD MMK MNT MOP MRU MUR MVR MWK MXN MYR MZN NAD NGN NIO NOK NPR NZD
OMR PAB PEN PGK PHP PKR PLN PYG QAR RON RSD RUB RWF SAR SBD SCR SDG SEK SGD SHP SLE SOS SRD SSP STN SVC SYP SZL
THB TJS TMT TND TOP TRY TTD TWD TZS UAH UGX USD UYU UZS VED VES VND VUV WST XAF XCD XCG XOF XPF YER ZAR ZMW ZWG`.split(/\s+/));

const method = z.enum(['ReturnByMail', 'ReturnInStore', 'ReturnAtKiosk']);
const term = name => `${pkg.links.schema}/${name}`;

function secureUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === new URL(pkg.links.schema).protocol
      && /^[a-z]+:\/\/[^/]/i.test(value)
      && !/[\u0000-\u0020\s\\]/.test(value) && !url.username && !url.password && Boolean(url.hostname);
  } catch {
    return false;
  }
}

export default {
  name: 'generate_merchant_return_policy_jsonld',
  title: 'MerchantReturnPolicy JSON-LD',
  description: 'Build a Schema.org return policy and script from confirmed merchant terms only. Use bare enumeration names and supply currency for monetary fees.',
  schema: z.strictObject({
    applicableCountries: z.array(z.string().refine(s => countries.has(s), 'Invalid ISO 3166-1 alpha-2 country.'))
      .min(1).max(249).describe('Uppercase country codes, e.g. US and CA.'),
    returnWindowDays: z.int().min(1).max(3650).optional().describe('Required only for a finite window.'),
    returnPolicyCategory: z.enum(['MerchantReturnFiniteReturnWindow', 'MerchantReturnUnlimitedWindow', 'MerchantReturnNotPermitted']),
    returnMethod: z.union([method, z.array(method).min(1).max(3)]).optional(),
    returnFees: z.enum(['FreeReturn', 'ReturnFeesCustomerResponsibility', 'ReturnShippingFees']).optional(),
    returnShippingFeesAmount: amount.optional().describe('Fixed return shipping charge in major currency units.'),
    currency: z.string().refine(s => currencies.has(s), 'Invalid ISO 4217 merchant currency.').optional(),
    restockingFeeAmount: amount.optional().describe('Fixed restocking charge in major currency units.'),
    policyUrl: z.string().max(2048).refine(secureUrl, 'Expected an absolute secure policy URL without credentials.'),
  }),
  run(a) {
    const finite = a.returnPolicyCategory === 'MerchantReturnFiniteReturnWindow';
    const prohibited = a.returnPolicyCategory === 'MerchantReturnNotPermitted';
    const shipping = a.returnShippingFeesAmount;
    const restocking = a.restockingFeeAmount;
    if (finite !== (a.returnWindowDays !== undefined)) {
      throw new DomainError('Supply returnWindowDays exactly for a finite window.');
    }
    if (prohibited && (a.returnMethod || a.returnFees || shipping !== undefined || restocking !== undefined)) {
      throw new DomainError('Return methods and fees conflict with a no-returns policy.');
    }
    if ((a.returnFees === 'ReturnShippingFees') !== (shipping !== undefined) || shipping === 0n) {
      throw new DomainError('Supply a positive shipping charge exactly for ReturnShippingFees.');
    }
    if ((shipping !== undefined || restocking !== undefined) && !a.currency) {
      throw new DomainError('Monetary fees require currency.');
    }
    if (a.returnFees === 'FreeReturn' && restocking > 0n) {
      throw new DomainError('A positive restocking fee conflicts with free returns.');
    }

    const monetary = value => ({ '@type': 'MonetaryAmount', value: integer(value) / 100, currency: a.currency });
    const jsonLd = {
      '@context': pkg.links.schema,
      '@type': 'MerchantReturnPolicy',
      applicableCountry: [...new Set(a.applicableCountries)],
      returnPolicyCategory: term(a.returnPolicyCategory),
      merchantReturnLink: a.policyUrl,
    };
    if (finite) jsonLd.merchantReturnDays = a.returnWindowDays;
    if (a.returnMethod) jsonLd.returnMethod = Array.isArray(a.returnMethod)
      ? [...new Set(a.returnMethod)].map(term) : term(a.returnMethod);
    if (a.returnFees) jsonLd.returnFees = term(a.returnFees);
    if (shipping !== undefined) jsonLd.returnShippingFeesAmount = monetary(shipping);
    if (restocking !== undefined) jsonLd.restockingFee = monetary(restocking);

    const json = JSON.stringify(jsonLd).replaceAll('<', '\\u003c');
    return { jsonLd, script: `<script type="application/ld+json">${json}</script>` };
  },
};
