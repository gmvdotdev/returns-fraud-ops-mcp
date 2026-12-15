import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, MAX_CSV_BYTES } from '../src/lib/csv.mjs';
import { call, cases } from './helpers.mjs';

const noFees = { returnShippingFeesAmount: undefined, returnFees: undefined,
  restockingFeeAmount: undefined, currency: undefined };

test('script decodes to the exact supplied policy', () => {
  const { jsonLd, script } = call('mail');
  assert.deepEqual(JSON.parse(script.match(/^<script type="application\/ld\+json">(.+)<\/script>$/)[1]), jsonLd);
  assert.deepEqual(jsonLd.restockingFee, { '@type': 'MonetaryAmount', currency: 'USD', value: 2 });
  assert.equal(jsonLd.returnShippingFeesAmount.value, 5.95);
  assert.equal(jsonLd.merchantReturnDays, 30);
  assert.equal(jsonLd['@type'], 'MerchantReturnPolicy');
});
test('script terminators in a URL cannot break out of JSON-LD', () => {
  const policyUrl = 'https://shop.example/?x=</script><script>alert(1)</script>';
  const { script, jsonLd } = call('mail', { policyUrl });
  assert.equal(jsonLd.merchantReturnLink, policyUrl);
  assert.equal(script.split('</script>').length, 2);
  assert.equal(JSON.parse(script.slice(script.indexOf('>') + 1, -9)).merchantReturnLink, policyUrl);
});
test('no returns adds no implied days, fees or methods', () => {
  const { jsonLd } = call('mail', { ...noFees, returnMethod: undefined,
    returnPolicyCategory: 'MerchantReturnNotPermitted', returnWindowDays: undefined });
  assert.deepEqual(Object.keys(jsonLd).sort(), ['@context', '@type', 'applicableCountry', 'merchantReturnLink', 'returnPolicyCategory']);
});
test('unlimited return policy accepts explicit methods and no invented charge', () => {
  const { jsonLd } = call('mail', { ...noFees, returnPolicyCategory: 'MerchantReturnUnlimitedWindow',
    returnWindowDays: undefined, returnFees: 'FreeReturn', returnMethod: ['ReturnByMail', 'ReturnInStore'] });
  assert.equal(jsonLd.returnFees, 'https://schema.org/FreeReturn');
  assert.equal(jsonLd.returnMethod[1], 'https://schema.org/ReturnInStore');
  assert.ok(!('merchantReturnDays' in jsonLd || 'returnShippingFeesAmount' in jsonLd));
});
test('finite window requires a positive whole day count and other categories prohibit it', () => {
  for (const returnWindowDays of [undefined, 0, -1, 9.1]) call('mail', { returnWindowDays }, 'INVALID_INPUT');
  call('mail', { returnPolicyCategory: 'MerchantReturnUnlimitedWindow' }, 'INVALID_INPUT');
});
test('country and merchant currency codes are validated by membership', () => {
  for (const patch of [{ applicableCountries: [] }, { applicableCountries: ['US', 'ZZ'] },
    { applicableCountries: ['UK'] }, { currency: 'ZZZ' }, { currency: 'US' }, { currency: undefined }]) {
    call('mail', patch, 'INVALID_INPUT');
  }
  assert.equal(call('mail', { applicableCountries: ['GB'], currency: 'GBP' }).jsonLd.restockingFee.currency, 'GBP');
});
test('unsafe, relative, malformed and credential-bearing policy links fail', () => {
  for (const policyUrl of ['http://a.example', 'javascript:alert(1)', '/returns', 'https:///a', 'https://u:p@a', 'https://a b']) {
    call('mail', { policyUrl }, 'INVALID_INPUT');
  }
});
test('shipping fees and methods must match merchant terms', () => {
  for (const patch of [{ returnFees: 'FreeReturn' }, { returnShippingFeesAmount: undefined },
    { returnShippingFeesAmount: 0 }, { returnMethod: 'Courier' }, { returnFees: 'ReturnFeesCustomerResponsibility' },
    { returnPolicyCategory: 'MerchantReturnNotPermitted', returnWindowDays: undefined },
    { returnShippingFeesAmount: undefined, returnFees: 'FreeReturn' }]) {
    call('mail', patch, 'INVALID_INPUT');
  }
});

test('CSV handles BOM, embedded CRLF, doubled quotes and terminal empty fields', () => {
  const [row] = parseCsv('\uFEFF"ID",Note,empty\r\n1,"a, ""b""\r\nc",\r\n');
  assert.equal(Object.getPrototypeOf(row), null);
  assert.deepEqual({ ...row }, { id: '1', note: 'a, "b"\r\nc', empty: '' });
});
test('forbidden, empty and duplicate headers fail on record 1 before malformed data', () => {
  for (const key of ['__proto__', ' Prototype ', 'CONSTRUCTOR', 'Id', '']) {
    assert.throws(() => parseCsv(`id,"${key}"\n"broken`), /record 1 /);
  }
  assert.equal({}.polluted, undefined);
});
test('column and quote errors use logical records after multiline data', () => {
  for (const row of ['1', '1,2,3', '1,"bad', '1,b"ad', '1,"x"z']) {
    assert.throws(() => parseCsv('id,note\n1,"a\nb"\n' + row), /record 3 /);
  }
});
test('header only, missing required fields and empty inputs fail', () => {
  assert.throws(() => parseCsv('id,a\n', ['b']), /record 1 /);
  assert.throws(() => parseCsv('id,a'), /record 2 /);
  assert.throws(() => parseCsv(''), /record 1 /);
});
test('UTF-8 byte cap accepts exactly 5 MiB and rejects one extra byte', () => {
  const data = 'a\n' + 'é'.repeat((MAX_CSV_BYTES - 2) / 2);
  assert.equal(parseCsv(data).length, 1);
  assert.throws(() => parseCsv(data + 'x'), /5 MiB/);
});
test('row cap excludes the header and a final record terminator', () => {
  const data = 'id\n' + '1\n'.repeat(10000);
  assert.equal(parseCsv(data).length, 10000);
  assert.throws(() => parseCsv(data + '2'), /record 10002 /);
});

const header = cases.find(c => c.id === 'review').arguments.csv.split('\r')[0];
const review = (rows, errorCode) => call('review', { csv: [header, ...rows].join('\n') }, errorCode);

test('repeated late condition and size signals aggregate without allegations', () => {
  const x = call('review');
  assert.equal(x.cohortExposureCents, 11000);
  assert.deepEqual(x.alerts.map(a => a.riskTier), ['high', 'low']);
  assert.equal(x.alerts[0].recommendedControls.length, 4);
  assert.deepEqual(x.alerts[0].signals, ['high_return_ratio', 'late_window', 'repeated_condition', 'possible_bracketing']);
});
test('customer aliases tolerate hostile IDs and suppress raw identifiers and free text', () => {
  const rows = ['__proto__', 'constructor', 'person@example.org'].map((id, i) =>
    `${id},private-${i},2024-02-29,2024-03-01,1,1,500,private-note,worn`);
  const x = review(rows);
  assert.equal(x.customerCount, 3);
  assert.deepEqual(x.alerts.map(a => a.customer_id), ['customer_1', 'customer_2', 'customer_3']);
  assert.doesNotMatch(JSON.stringify(x), /__proto__|constructor|person@|private/);
  assert.deepEqual(review(rows), x);
});
test('high single event uses pro-rated cents at the threshold', () => {
  const x = review(['c,o,2026-04-01,2026-04-02,2,1,999.99,fit,worn']);
  assert.equal(x.cohortExposureCents, 50000);
  assert.equal(x.alerts[0].riskTier, 'elevated');
  assert.deepEqual(x.alerts[0].signals, ['high_value_event']);
});
test('60 percent threshold includes three of five but excludes two of two', () => {
  const rows = Array.from({ length: 5 }, (_, i) => `c,${i},2026-01-01,` +
    (i < 3 ? '2026-01-03,1,1,1,other,new' : ',1,0,1,,'));
  assert.deepEqual(review(rows).alerts[0].signals, ['high_return_ratio']);
  assert.equal(review(rows.slice(0, 2)).alerts[0].riskTier, 'low');
});
test('dates outside the window do not trigger late-window flags', () => {
  const x = review(['a,x,2026-01-01,2026-02-01,1,1,10,,empty_box', 'a,y,2026-02-01,2026-02-02,1,1,10,,worn']);
  assert.deepEqual(x.alerts[0].signals, ['repeated_condition']);
});
test('bad dates, amounts and item counts fail without echoing identity', () => {
  for (const tail of ['2026-02-29,,1,0,1', '2026-04-01,2026-03-30,1,1,1', '2026-01-01,,1,1,1',
    '2026-01-01,2026-01-02,1,2,2', '2026-01-01,,0,0,10', '2026-01-01,,1,0,-1', '2026-01-01,,1,0,NaN']) {
    const { error } = review([`secret,id,${tail},,`], 'INVALID_INPUT');
    assert.match(error.message, /record 2 /);
    assert.doesNotMatch(error.message, /secret/);
  }
});
test('duplicate order IDs cannot inflate exposure', () => {
  const row = 'c,o,2026-01-01,,1,0,1,,';
  assert.match(review([row, row], 'INVALID_INPUT').error.message, /record 3 /);
});
