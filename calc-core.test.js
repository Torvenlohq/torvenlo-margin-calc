'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const calc = require('./calc-core.js');

function assertApprox(actual, expected, tolerance, message) {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${message || 'Value mismatch'}: expected ~${expected}, got ${actual}`
  );
}

test('Torvenlo benchmark: $286 direct cost -> $343.20 loaded cost -> $457.60 quote @ 25% margin', () => {
  const quote = calc.calculateJobQuote({
    directLabor: 180,
    materials: 86,
    otherDirectCosts: 20,
    overheadReservePct: 12,
    contingencyPct: 8,
    targetMarginPct: 25,
    depositPct: 50
  });

  assert.equal(quote.directCost, 286);
  assert.equal(quote.overheadReserve, 34.32);
  assert.equal(quote.contingency, 22.88);
  assert.equal(quote.loadedCost, 343.2);
  assert.equal(quote.quotePrice, 457.6);
  assert.equal(quote.grossProfit, 114.4);
  assertApprox(quote.equivalentMarkupPct, 33.3333333333, 1e-6, 'Equivalent markup %');
  assertApprox(quote.realizedMarginPct, 25, 1e-6, 'Realized margin %');
  assert.equal(quote.suggestedDeposit, 228.8);
  assert.equal(quote.balanceDue, 228.8);
});

test('Job quote engine handles 0% margin, 0% deposit, 100% deposit, and split cents without drift', () => {
  const zeroMargin = calc.calculateJobQuote({
    directLabor: 286,
    overheadReservePct: 12,
    contingencyPct: 8,
    targetMarginPct: 0,
    depositPct: 0
  });
  assert.equal(zeroMargin.loadedCost, 343.2);
  assert.equal(zeroMargin.quotePrice, 343.2);
  assert.equal(zeroMargin.grossProfit, 0);
  assert.equal(zeroMargin.equivalentMarkupPct, 0);
  assert.equal(zeroMargin.suggestedDeposit, 0);
  assert.equal(zeroMargin.balanceDue, 343.2);

  const oddSplit = calc.calculateJobQuote({
    directLabor: 100,
    materials: 50,
    otherDirectCosts: 1,
    overheadReservePct: 10,
    contingencyPct: 5,
    targetMarginPct: 27,
    depositPct: 33.33
  });
  assert.equal(calc.roundCents(oddSplit.suggestedDeposit + oddSplit.balanceDue), oddSplit.quotePrice);
});

test('Loaded Labor Rate calculator computes exact hourly burden, overhead allocation, and job total', () => {
  const res = calc.calculateLoadedLaborRate({
    baseHourlyWage: 32,
    burdenPct: 28,
    vehicleToolsAdminHourly: 14.5,
    hours: 8
  });

  assert.equal(res.baseHourlyWage, 32);
  assert.equal(res.burdenHourly, 8.96);
  assert.equal(res.wageWithBurden, 40.96);
  assert.equal(res.vehicleToolsAdminHourly, 14.5);
  assert.equal(res.loadedHourlyRate, 55.46);
  assert.equal(res.totalLaborCost, 443.68);
  assertApprox(res.burdenMultiplier, 1.28, 1e-9);
  assertApprox(res.effectiveMultiplier, 55.46 / 32, 1e-9);

  const split = calc.calculateLoadedLaborRate({
    baseHourlyWage: 32,
    burdenPct: 28,
    vehicleHourly: 8,
    toolsHourly: 3.5,
    adminHourly: 3,
    hours: 1
  });
  assert.equal(split.loadedHourlyRate, 55.46);

  const zeroWage = calc.calculateLoadedLaborRate({
    baseHourlyWage: 0,
    burdenPct: 25,
    vehicleToolsAdminHourly: 10
  });
  assert.equal(zeroWage.loadedHourlyRate, 10);
  assert.equal(zeroWage.effectiveMultiplier, 0);
});

test('Markup <-> Margin conversions and cost-basis comparisons are exact', () => {
  assert.equal(calc.markupToMargin(0), 0);
  assert.equal(calc.marginToMarkup(0), 0);
  assert.equal(calc.markupToMargin(25), 20);
  assert.equal(calc.marginToMarkup(20), 25);
  assert.equal(calc.markupToMargin(100), 50);
  assert.equal(calc.marginToMarkup(50), 100);
  assertApprox(calc.marginToMarkup(25), 33.3333333333, 1e-6);
  assertApprox(calc.markupToMargin(33.3333333333), 25, 1e-6);

  for (const margin of [0, 10, 15, 25, 33.33, 50, 75]) {
    const markup = calc.marginToMarkup(margin);
    assertApprox(calc.markupToMargin(markup), margin, 1e-9, `Round-trip for ${margin}%`);
  }

  const comparison = calc.compareMarkupVsMargin({ cost: 1000, pct: 25 });
  assert.equal(comparison.asMarkup.revenue, 1250);
  assert.equal(comparison.asMarkup.profit, 250);
  assert.equal(comparison.asMarkup.resultingMarginPct, 20);
  assert.equal(comparison.asMargin.revenue, 1333.33);
  assert.equal(comparison.asMargin.profit, 333.33);
  assertApprox(comparison.asMargin.requiredMarkupPct, 33.3333333333, 1e-6);
  assert.equal(comparison.revenueDifference, 83.33);
  assert.equal(comparison.profitDifference, 83.33);
});

test('Post-Job Actuals vs. Estimate tracker handles profitable, breakeven, and loss scenarios', () => {
  const profitable = calc.calculatePostJobVariance({
    quotedPrice: 457.6,
    estimatedCost: 343.2,
    actualLabor: 170,
    actualMaterials: 82,
    actualSubs: 0,
    actualOther: 18,
    actualOverhead: 50
  });
  assert.equal(profitable.actualDirectCost, 270);
  assert.equal(profitable.actualTotalCost, 320);
  assert.equal(profitable.actualProfit, 137.6);
  assertApprox(profitable.actualMarginPct, (137.6 / 457.6) * 100, 1e-6);
  assert.equal(profitable.varianceVsQuote, 137.6);
  assert.equal(profitable.costVarianceVsEstimate, -23.2);
  assert.equal(profitable.profitVarianceVsEstimate, 23.2);
  assert.equal(profitable.status, 'PROFITABLE');

  const loss = calc.calculatePostJobVariance({
    quotedPrice: 500,
    estimatedCost: 375,
    actualLabor: 280,
    actualMaterials: 190,
    actualSubs: 60,
    actualOther: 20
  });
  assert.equal(loss.actualTotalCost, 550);
  assert.equal(loss.actualProfit, -50);
  assert.equal(loss.actualMarginPct, -10);
  assert.equal(loss.varianceVsQuote, -50);
  assert.equal(loss.costVarianceVsEstimate, 175);
  assert.equal(loss.profitVarianceVsEstimate, -175);
  assert.equal(loss.status, 'LOSS');

  const breakeven = calc.calculatePostJobVariance({
    quotedPrice: 300,
    actualLabor: 200,
    actualMaterials: 100
  });
  assert.equal(breakeven.actualProfit, 0);
  assert.equal(breakeven.actualMarginPct, 0);
  assert.equal(breakeven.estimatedCost, null);
  assert.equal(breakeven.status, 'BREAKEVEN');
});

test('Validation guards reject negative inputs, margin >= 100%, NaN, Infinity, and bad types', () => {
  assert.throws(() => calc.markupToMargin(-1), RangeError);
  assert.throws(() => calc.markupToMargin(NaN), TypeError);
  assert.throws(() => calc.markupToMargin(Infinity), TypeError);

  assert.throws(() => calc.marginToMarkup(-0.1), RangeError);
  assert.throws(() => calc.marginToMarkup(100), RangeError);
  assert.throws(() => calc.marginToMarkup(105), RangeError);
  assert.throws(() => calc.marginToMarkup(NaN), TypeError);

  assert.throws(() => calc.compareMarkupVsMargin({ cost: -10, pct: 20 }), RangeError);
  assert.throws(() => calc.compareMarkupVsMargin({ cost: 100, pct: 100 }), RangeError);

  assert.throws(
    () => calc.calculateLoadedLaborRate({ baseHourlyWage: -20, burdenPct: 20 }),
    RangeError
  );
  assert.throws(
    () => calc.calculateLoadedLaborRate({ baseHourlyWage: 25, burdenPct: -5 }),
    RangeError
  );
  assert.throws(
    () => calc.calculateLoadedLaborRate({ baseHourlyWage: 25, vehicleToolsAdminHourly: -1 }),
    RangeError
  );
  assert.throws(
    () => calc.calculateLoadedLaborRate({ baseHourlyWage: NaN }),
    TypeError
  );

  assert.throws(
    () => calc.calculateJobQuote({ directLabor: -100, targetMarginPct: 25 }),
    RangeError
  );
  assert.throws(
    () => calc.calculateJobQuote({ directLabor: 286, materials: -1, targetMarginPct: 25 }),
    RangeError
  );
  assert.throws(
    () => calc.calculateJobQuote({ directLabor: 286, overheadReservePct: -5, targetMarginPct: 25 }),
    RangeError
  );
  assert.throws(
    () => calc.calculateJobQuote({ directLabor: 286, contingencyPct: -1, targetMarginPct: 25 }),
    RangeError
  );
  assert.throws(
    () => calc.calculateJobQuote({ directLabor: 286, targetMarginPct: 100 }),
    RangeError
  );
  assert.throws(
    () => calc.calculateJobQuote({ directLabor: 286, targetMarginPct: 120 }),
    RangeError
  );
  assert.throws(
    () => calc.calculateJobQuote({ directLabor: 286, targetMarginPct: -10 }),
    RangeError
  );
  assert.throws(
    () => calc.calculateJobQuote({ directLabor: 286, targetMarginPct: 25, depositPct: 101 }),
    RangeError
  );
  assert.throws(
    () => calc.calculateJobQuote({ directLabor: NaN, targetMarginPct: 25 }),
    TypeError
  );
  assert.throws(
    () => calc.calculateJobQuote({ targetMarginPct: 25 }),
    TypeError
  );

  assert.throws(
    () => calc.calculatePostJobVariance({ quotedPrice: -100, actualLabor: 50 }),
    RangeError
  );
  assert.throws(
    () => calc.calculatePostJobVariance({ quotedPrice: 500, actualMaterials: -25 }),
    RangeError
  );
  assert.throws(
    () => calc.calculatePostJobVariance({ quotedPrice: 500, actualSubs: NaN }),
    TypeError
  );
});

test('Post-job variance supports change-order actualRevenue differing from quotedPrice', () => {
  const res = calc.calculatePostJobVariance({
    quotedPrice: 457.6,
    actualRevenue: 520,
    estimatedCost: 343.2,
    actualLabor: 200,
    actualMaterials: 100,
    actualSubs: 0,
    actualOther: 20
  });
  assert.equal(res.revenueVarianceVsQuote, 62.4);
  assert.equal(res.actualTotalCost, 320);
  assert.equal(res.actualProfit, 200);
  assertApprox(res.actualMarginPct, (200 / 520) * 100, 1e-6);
  assert.equal(res.status, 'PROFITABLE');
});

test('UMD browser global exports TorvenloCalc when module is unavailable', () => {
  const source = fs.readFileSync(path.join(__dirname, 'calc-core.js'), 'utf8');
  const sandbox = {
    Number,
    Math,
    Object,
    TypeError,
    RangeError
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(source, sandbox);

  assert.ok(sandbox.TorvenloCalc);
  const benchmark = sandbox.TorvenloCalc.calculateJobQuote({
    directLabor: 286,
    overheadReservePct: 12,
    contingencyPct: 8,
    targetMarginPct: 25
  });
  assert.equal(benchmark.loadedCost, 343.2);
  assert.equal(benchmark.quotePrice, 457.6);
});
