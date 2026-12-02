'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  round2,
  calculateOrderEconomics,
  recommendedSalePriceForMargin,
  parseCsv,
  autoDetectCsvMapping,
  auditOrdersCsv
} = require('./ecom-core.js');

function assertApprox(actual, expected, tolerance, label) {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${label || 'Value mismatch'}: expected ~${expected}, got ${actual}`
  );
}

test('Etsy standard $40.00 order computes exact fees, direct costs, net profit, and margin', () => {
  const res = calculateOrderEconomics({
    preset: 'etsy_standard',
    salePrice: 40.0,
    shippingCharged: 0,
    cogs: 12.0,
    packaging: 1.5,
    shippingPaid: 5.0
  });

  assert.equal(res.grossCollected, 40.0);
  assert.equal(res.feeBreakdown.listingFee, 0.2);
  assert.equal(res.feeBreakdown.transactionFee, 2.6);
  assert.equal(res.feeBreakdown.paymentFee, 1.45);
  assert.equal(res.feeBreakdown.offsiteAdsFee, 0);
  assert.equal(res.feeBreakdown.otherFee, 0);
  assert.equal(res.totalFees, 4.25);
  assert.equal(res.effectiveFeePct, 10.63);
  assert.equal(res.totalDirectCost, 18.5);
  assert.equal(res.netProfit, 17.25);
  assert.equal(res.netMarginPct, 43.13);
  assert.equal(res.isUnprofitable, false);
  assert.equal(res.isLowMargin, false);
});

test('Etsy transaction & payment fees apply to salePrice + shippingCharged and optional regulatory fee', () => {
  const res = calculateOrderEconomics({
    preset: 'etsy_standard',
    salePrice: 34.0,
    shippingCharged: 6.0,
    cogs: 12.0,
    packaging: 1.5,
    shippingPaid: 5.5,
    regulatoryFeePct: 0.4
  });

  // grossCollected = 40.00; fees = 0.20 + 2.60 + 1.45 + 0.16 = 4.41
  assert.equal(res.grossCollected, 40.0);
  assert.equal(res.feeBreakdown.otherFee, 0.16);
  assert.equal(res.totalFees, 4.41);
  assert.equal(res.totalDirectCost, 19.0);
  assert.equal(res.netProfit, 16.59);
  assert.equal(res.netMarginPct, 41.48);
});

test('Etsy 15% Offsite Ads margin cliff turns thin orders negative and cuts $40 order profit by $6.00', () => {
  const base40 = calculateOrderEconomics({
    preset: 'etsy_standard',
    salePrice: 40.0,
    cogs: 12.0,
    packaging: 1.5,
    shippingPaid: 5.0,
    offsiteAdsPct: 0
  });
  const ads40 = calculateOrderEconomics({
    preset: 'etsy_standard',
    salePrice: 40.0,
    cogs: 12.0,
    packaging: 1.5,
    shippingPaid: 5.0,
    offsiteAdsPct: 15
  });

  assert.equal(ads40.feeBreakdown.offsiteAdsFee, 6.0);
  assert.equal(ads40.totalFees, 10.25);
  assert.equal(ads40.effectiveFeePct, 25.63);
  assert.equal(round2(base40.netProfit - ads40.netProfit), 6.0);
  assert.equal(ads40.netProfit, 11.25);
  assert.equal(ads40.netMarginPct, 28.13);

  // Margin cliff example: $25.00 sale, $19.50 total direct cost
  const withoutAds = calculateOrderEconomics({
    preset: 'etsy_standard',
    salePrice: 25.0,
    cogs: 13.0,
    packaging: 1.5,
    shippingPaid: 5.0,
    offsiteAdsPct: 0
  });
  const withAds15 = calculateOrderEconomics({
    preset: 'etsy_standard',
    salePrice: 25.0,
    cogs: 13.0,
    packaging: 1.5,
    shippingPaid: 5.0,
    offsiteAdsPct: 15
  });
  const withAds12 = calculateOrderEconomics({
    preset: 'etsy_standard',
    salePrice: 25.0,
    cogs: 13.0,
    packaging: 1.5,
    shippingPaid: 5.0,
    offsiteAdsPct: 12
  });

  assert.ok(withoutAds.netProfit > 0);
  assert.equal(withoutAds.isUnprofitable, false);
  assert.ok(withAds15.netProfit < 0);
  assert.equal(withAds15.isUnprofitable, true);
  assert.equal(withAds15.isLowMargin, true);
  assert.equal(withAds12.feeBreakdown.offsiteAdsFee, 3.0);
});

test('Break-even and target-margin solver round-trips accurately back into calculateOrderEconomics', () => {
  const input = {
    preset: 'etsy_standard',
    salePrice: 30.0,
    shippingCharged: 0,
    cogs: 12.0,
    packaging: 1.5,
    shippingPaid: 5.0,
    offsiteAdsPct: 15
  };

  const sim = calculateOrderEconomics(input);
  // (0.45 + 18.50) / (1 - 0.245) = 18.95 / 0.755 = 25.0993 -> 25.10
  assert.equal(sim.breakevenSalePrice, 25.1);

  const breakevenCheck = calculateOrderEconomics({
    ...input,
    salePrice: sim.breakevenSalePrice
  });
  assertApprox(breakevenCheck.netProfit, 0, 0.02, 'Break-even profit ~ $0.00');

  const targetPrice25 = sim.recommendedSalePriceForMargin(25);
  // (18.95) / (1 - 0.245 - 0.25) = 18.95 / 0.505 = 37.5247 -> 37.52
  assert.equal(targetPrice25, 37.52);

  const verify25 = calculateOrderEconomics({
    ...input,
    salePrice: targetPrice25
  });
  assertApprox(verify25.netMarginPct, 25.0, 0.05, 'Solved 25% net margin verification');

  // Verify standalone solver with shippingCharged > 0 and custom fees
  const customParams = {
    preset: 'custom',
    listingFeeFixed: 0.3,
    transactionFeePct: 8.0,
    paymentFeePct: 2.9,
    paymentFeeFixed: 0.3,
    offsiteAdsPct: 0,
    otherFeePct: 1.1,
    shippingCharged: 5.0,
    cogs: 15.0,
    packaging: 2.0,
    shippingPaid: 6.0
  };
  const solved30 = recommendedSalePriceForMargin(customParams, 30);
  const verify30 = calculateOrderEconomics({
    ...customParams,
    salePrice: solved30
  });
  assertApprox(verify30.netMarginPct, 30.0, 0.05, 'Custom preset 30% net margin verification');
});

test('RFC-4180 parseCsv handles BOM, CRLF, quoted commas, multiline fields, and escaped quotes', () => {
  const csv =
    '\uFEFF"Order ID","Item Name","Item Total","Shipping Charged","COGS","Packaging","Shipping Paid","Offsite Ads"\r\n' +
    '1001,"Ceramic Mug, 12oz (""Ocean"")","$40.00","$0.00","$12.00","$1.50","$5.00","No"\r\n' +
    '1002,"Cedar Sign,\nCustom 12""x6""",26.00,0,14.00,1.50,5.00,Yes\r\n\r\n';

  const parsed = parseCsv(csv);
  assert.deepEqual(parsed.headers, [
    'Order ID',
    'Item Name',
    'Item Total',
    'Shipping Charged',
    'COGS',
    'Packaging',
    'Shipping Paid',
    'Offsite Ads'
  ]);
  assert.equal(parsed.rows.length, 2);
  assert.equal(parsed.rows[0]['Item Name'], 'Ceramic Mug, 12oz ("Ocean")');
  assert.equal(parsed.rows[0]['Item Total'], '$40.00');
  assert.equal(parsed.rows[1]['Item Name'], 'Cedar Sign,\nCustom 12"x6"');

  const detected = autoDetectCsvMapping(parsed.headers);
  assert.equal(detected.orderId, 'Order ID');
  assert.equal(detected.salePrice, 'Item Total');
  assert.equal(detected.offsiteAds, 'Offsite Ads');
});

test('auditOrdersCsv flags unprofitable and low-margin orders and sums batch totals accurately', () => {
  const csv = [
    'Order ID,Item Name,Item Total,Shipping Charged,COGS,Packaging,Shipping Paid,Offsite Ads',
    'ORD-101,"Handmade Mug, Blue",40.00,0,12.00,1.50,5.00,No',
    'ORD-102,"Sticker Pack, Matte",10.00,0,4.50,0.80,3.50,No',
    'ORD-103,"Custom Board, Walnut",25.00,0,13.00,1.50,5.00,Yes',
    'ORD-104,"Candle Tin, Cedar",22.00,4.00,6.00,1.00,4.50,12%'
  ].join('\n');

  const parsed = parseCsv(csv);
  const audit = auditOrdersCsv(
    parsed.rows,
    autoDetectCsvMapping(parsed.headers),
    { preset: 'etsy_standard', offsiteAdsPct: 15 }
  );

  assert.equal(audit.orderCount, 4);
  assert.equal(audit.totalRevenue, 101.0); // 40 + 10 + 25 + 26

  // ORD-101: fees 4.25, direct 18.50 -> profit +17.25 (43.13%)
  // ORD-102: fees 0.20 + 0.65 + 0.55 = 1.40, direct 8.80 -> profit -0.20 (-2.00%) -> unprofitable & low margin
  // ORD-103: fees 0.20 + 1.63 + 1.00 + 3.75 = 6.58, direct 19.50 -> profit -1.08 (-4.32%) -> unprofitable & low margin
  // ORD-104: gross 26, fees 0.20 + 1.69 + 1.03 + 3.12 = 6.04, direct 11.50 -> profit +8.46 (32.54%)
  assert.equal(audit.orders[0].isUnprofitable, false);
  assert.equal(audit.orders[1].isUnprofitable, true);
  assert.equal(audit.orders[1].netProfit, -0.2);
  assert.equal(audit.orders[2].isUnprofitable, true);
  assert.equal(audit.orders[2].netProfit, -1.08);
  assert.equal(audit.orders[3].offsiteAdsPct, 12);
  assert.equal(audit.orders[3].netProfit, 8.46);

  assert.equal(audit.unprofitableCount, 2);
  assert.equal(audit.lowMarginCount, 2);
  assert.equal(audit.totalFees, 18.27);
  assert.equal(audit.totalDirectCost, 58.3);
  assert.equal(audit.totalCogsAndShipping, 58.3);
  assert.equal(audit.totalNetProfit, 24.43);
});

test('auditOrdersCsv handles zero-margin thin (<15%) orders separately from unprofitable orders', () => {
  const audit = auditOrdersCsv(
    [
      { id: 'A', price: '30.00', cogs: '19.50', ship: '3.00' }, // ~11.7% margin (positive, < 15%)
      { id: 'B', price: '15.00', cogs: '10.00', ship: '4.50' }  // negative profit
    ],
    { orderId: 'id', salePrice: 'price', cogs: 'cogs', shippingPaid: 'ship' },
    { preset: 'etsy_standard', offsiteAdsPct: 0 }
  );

  assert.equal(audit.unprofitableCount, 1);
  assert.equal(audit.lowMarginCount, 2);
  assert.equal(audit.thinMarginCount, 1);
  assert.equal(audit.orders[0].isUnprofitable, false);
  assert.equal(audit.orders[0].isLowMargin, true);
});

test('Validation guards reject negative prices/costs, NaN/Infinity, and >= 100% combined fee + margin rates', () => {
  assert.throws(() => calculateOrderEconomics(null), TypeError);
  assert.throws(() => calculateOrderEconomics({ salePrice: -10 }), RangeError);
  assert.throws(() => calculateOrderEconomics({ salePrice: 40, cogs: -1 }), RangeError);
  assert.throws(() => calculateOrderEconomics({ salePrice: NaN }), RangeError);
  assert.throws(() => calculateOrderEconomics({ salePrice: Infinity }), RangeError);
  assert.throws(() => calculateOrderEconomics({ salePrice: 40, preset: 'unknown_store' }), RangeError);

  assert.throws(
    () =>
      calculateOrderEconomics({
        preset: 'custom',
        salePrice: 40,
        transactionFeePct: 60,
        paymentFeePct: 40
      }),
    RangeError
  );

  const sim = calculateOrderEconomics({
    preset: 'etsy_standard',
    salePrice: 40,
    cogs: 10,
    offsiteAdsPct: 15 // total variable fee = 24.5%
  });
  assert.throws(() => sim.recommendedSalePriceForMargin(75.5), RangeError);
  assert.throws(() => sim.recommendedSalePriceForMargin(80), RangeError);
  assert.throws(() => sim.recommendedSalePriceForMargin(-5), RangeError);

  assert.throws(() => parseCsv('"unclosed quote,12.00'), SyntaxError);
  assert.throws(
    () =>
      auditOrdersCsv(
        [{ 'Item Total': '-5.00' }],
        { salePrice: 'Item Total' },
        { preset: 'etsy_standard' }
      ),
    RangeError
  );
});
