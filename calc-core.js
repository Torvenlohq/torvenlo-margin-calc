/**
 * Torvenlo Contractor Profit Suite — Core Calculation Engine
 * UMD/CommonJS + Browser Global (`window.TorvenloCalc`)
 * Zero external dependencies. Exact contractor margin & job-costing math.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.TorvenloCalc = factory();
  }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /**
   * Round a numeric value to 2 decimal places (cents) safely.
   * @param {number} value
   * @returns {number}
   */
  function roundCents(value) {
    if (!Number.isFinite(value)) {
      throw new RangeError('Cannot round non-finite value.');
    }
    var rounded = Math.round((value + Number.EPSILON) * 100) / 100;
    return Object.is(rounded, -0) ? 0 : rounded;
  }

  /**
   * Validate that a value is a finite, non-negative number.
   * @param {*} value
   * @param {string} label
   * @returns {number}
   */
  function validateNonNegative(value, label) {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new TypeError(label + ' must be a valid finite number.');
    }
    if (value < 0) {
      throw new RangeError(label + ' cannot be negative.');
    }
    return value;
  }

  /**
   * Validate an optional non-negative number; undefined falls back to defaultValue.
   * Passing null, NaN, Infinity, or negative still throws.
   * @param {*} value
   * @param {string} label
   * @param {number} defaultValue
   * @returns {number}
   */
  function validateOptionalNonNegative(value, label, defaultValue) {
    if (value === undefined) {
      return defaultValue;
    }
    return validateNonNegative(value, label);
  }

  /**
   * Validate target gross margin percentage: must be finite and in [0, 100).
   * @param {*} marginPct
   * @param {string} [label='Target margin %']
   * @returns {number}
   */
  function validateMarginPct(marginPct, label) {
    var field = label || 'Target margin %';
    validateNonNegative(marginPct, field);
    if (marginPct >= 100) {
      throw new RangeError(field + ' must be less than 100%.');
    }
    return marginPct;
  }

  /**
   * Validate a percentage bounded in [0, 100].
   * @param {*} pct
   * @param {string} label
   * @returns {number}
   */
  function validateBoundedPct(pct, label) {
    validateNonNegative(pct, label);
    if (pct > 100) {
      throw new RangeError(label + ' cannot exceed 100%.');
    }
    return pct;
  }

  /**
   * Convert Markup % to Gross Margin %.
   * Formula: margin = markup / (1 + markup)
   * @param {number} markupPct
   * @returns {number} Margin percentage (0 to <100)
   */
  function markupToMargin(markupPct) {
    validateNonNegative(markupPct, 'Markup %');
    var markupRate = markupPct / 100;
    return (markupRate / (1 + markupRate)) * 100;
  }

  /**
   * Convert Gross Margin % to Markup %.
   * Formula: markup = margin / (1 - margin)
   * @param {number} marginPct
   * @returns {number} Markup percentage (>= 0)
   */
  function marginToMarkup(marginPct) {
    validateMarginPct(marginPct, 'Margin %');
    var marginRate = marginPct / 100;
    return (marginRate / (1 - marginRate)) * 100;
  }

  /**
   * Compare revenue and profit on a cost basis when applying a percentage
   * as Markup vs. as Target Gross Margin.
   * @param {Object} params
   * @param {number} params.cost - Direct/loaded cost basis ($)
   * @param {number} params.pct - Percentage to compare (must be in [0, 100) for margin pricing)
   * @returns {Object}
   */
  function compareMarkupVsMargin(params) {
    if (!params || typeof params !== 'object') {
      throw new TypeError('Input parameters object is required.');
    }
    var cost = validateNonNegative(params.cost, 'Cost basis');
    var pct = validateMarginPct(params.pct, 'Comparison %');

    var rate = pct / 100;
    var markupRevenue = roundCents(cost * (1 + rate));
    var markupProfit = roundCents(markupRevenue - cost);
    var actualMarginAtMarkup = markupToMargin(pct);

    var marginRevenue = roundCents(cost / (1 - rate));
    var marginProfit = roundCents(marginRevenue - cost);
    var requiredMarkupForMargin = marginToMarkup(pct);

    var revenueDifference = roundCents(marginRevenue - markupRevenue);
    var profitDifference = roundCents(marginProfit - markupProfit);

    return {
      cost: roundCents(cost),
      pct: pct,
      asMarkup: {
        revenue: markupRevenue,
        profit: markupProfit,
        appliedMarkupPct: pct,
        resultingMarginPct: actualMarginAtMarkup
      },
      asMargin: {
        revenue: marginRevenue,
        profit: marginProfit,
        targetMarginPct: pct,
        requiredMarkupPct: requiredMarkupForMargin
      },
      revenueDifference: revenueDifference,
      profitDifference: profitDifference
    };
  }

  /**
   * Calculate Loaded Labor Rate and optional job labor total.
   * Formula: loadedHourlyRate = baseHourlyWage * (1 + burdenPct / 100) + vehicleToolsAdminHourly
   * @param {Object} params
   * @param {number} params.baseHourlyWage - Base hourly wage ($/hr)
   * @param {number} [params.burdenPct=0] - Payroll taxes & workers-comp burden (%)
   * @param {number} [params.vehicleToolsAdminHourly=0] - Combined vehicle/tools/admin allocation ($/hr)
   * @param {number} [params.vehicleHourly] - Optional vehicle $/hr (used if vehicleToolsAdminHourly is omitted)
   * @param {number} [params.toolsHourly] - Optional tools $/hr (used if vehicleToolsAdminHourly is omitted)
   * @param {number} [params.adminHourly] - Optional admin $/hr (used if vehicleToolsAdminHourly is omitted)
   * @param {number} [params.hours=1] - Hours worked for total labor cost projection
   * @returns {Object}
   */
  function calculateLoadedLaborRate(params) {
    if (!params || typeof params !== 'object') {
      throw new TypeError('Labor parameters object is required.');
    }

    var baseHourlyWage = validateNonNegative(params.baseHourlyWage, 'Base hourly wage');
    var burdenPct = validateOptionalNonNegative(params.burdenPct, 'Payroll/workers-comp burden %', 0);
    var hours = validateOptionalNonNegative(params.hours, 'Labor hours', 1);

    var overheadHourly;
    if (params.vehicleToolsAdminHourly !== undefined) {
      overheadHourly = validateNonNegative(
        params.vehicleToolsAdminHourly,
        'Vehicle/tools/admin hourly allocation'
      );
    } else {
      var vehicle = validateOptionalNonNegative(params.vehicleHourly, 'Vehicle hourly allocation', 0);
      var tools = validateOptionalNonNegative(params.toolsHourly, 'Tools hourly allocation', 0);
      var admin = validateOptionalNonNegative(params.adminHourly, 'Admin hourly allocation', 0);
      overheadHourly = vehicle + tools + admin;
    }

    var exactBurdenHourly = baseHourlyWage * (burdenPct / 100);
    var burdenHourly = roundCents(exactBurdenHourly);
    var wageWithBurden = roundCents(baseHourlyWage + exactBurdenHourly);
    var vehicleToolsAdminHourly = roundCents(overheadHourly);
    var exactLoadedHourly = baseHourlyWage + exactBurdenHourly + overheadHourly;
    var loadedHourlyRate = roundCents(exactLoadedHourly);
    var totalLaborCost = roundCents(exactLoadedHourly * hours);
    var burdenMultiplier = 1 + burdenPct / 100;
    var effectiveMultiplier = baseHourlyWage > 0 ? exactLoadedHourly / baseHourlyWage : 0;

    return {
      baseHourlyWage: roundCents(baseHourlyWage),
      burdenPct: burdenPct,
      burdenHourly: burdenHourly,
      wageWithBurden: wageWithBurden,
      vehicleToolsAdminHourly: vehicleToolsAdminHourly,
      loadedHourlyRate: loadedHourlyRate,
      hours: hours,
      totalLaborCost: totalLaborCost,
      burdenMultiplier: burdenMultiplier,
      effectiveMultiplier: effectiveMultiplier
    };
  }

  /**
   * Calculate Job Estimate & Quote from direct costs, overhead, contingency, and target margin.
   * Formula:
   *   directCost = directLabor + materials + otherDirectCosts
   *   overheadReserve = directCost * (overheadReservePct / 100)
   *   contingency = directCost * (contingencyPct / 100)
   *   loadedCost = directCost + overheadReserve + contingency
   *   quotePrice = loadedCost / (1 - targetMarginPct / 100)
   * @param {Object} params
   * @param {number} [params.directLabor=0]
   * @param {number} [params.materials=0]
   * @param {number} [params.otherDirectCosts=0]
   * @param {number} [params.overheadReservePct=0]
   * @param {number} [params.contingencyPct=0]
   * @param {number} params.targetMarginPct - Must be in [0, 100)
   * @param {number} [params.depositPct=50] - Must be in [0, 100]
   * @returns {Object}
   */
  function calculateJobQuote(params) {
    if (!params || typeof params !== 'object') {
      throw new TypeError('Job quote parameters object is required.');
    }

    if (
      params.directLabor === undefined &&
      params.materials === undefined &&
      params.otherDirectCosts === undefined
    ) {
      throw new TypeError('At least one direct cost field (directLabor, materials, otherDirectCosts) is required.');
    }

    var directLabor = validateOptionalNonNegative(params.directLabor, 'Direct labor', 0);
    var materials = validateOptionalNonNegative(params.materials, 'Materials', 0);
    var otherDirectCosts = validateOptionalNonNegative(params.otherDirectCosts, 'Other direct costs', 0);
    var overheadReservePct = validateOptionalNonNegative(params.overheadReservePct, 'Overhead reserve %', 0);
    var contingencyPct = validateOptionalNonNegative(params.contingencyPct, 'Contingency %', 0);
    var targetMarginPct = validateMarginPct(params.targetMarginPct, 'Target gross margin %');
    var depositPct = validateBoundedPct(
      params.depositPct === undefined ? 50 : params.depositPct,
      'Deposit %'
    );

    var directCost = roundCents(directLabor + materials + otherDirectCosts);
    var exactOverhead = directCost * (overheadReservePct / 100);
    var exactContingency = directCost * (contingencyPct / 100);
    var overheadReserve = roundCents(exactOverhead);
    var contingency = roundCents(exactContingency);
    var exactLoadedCost = directCost + exactOverhead + exactContingency;
    var loadedCost = roundCents(exactLoadedCost);

    var marginRate = targetMarginPct / 100;
    var exactQuotePrice = exactLoadedCost / (1 - marginRate);
    var quotePrice = roundCents(exactQuotePrice);
    var grossProfit = roundCents(quotePrice - loadedCost);
    var equivalentMarkupPct = marginToMarkup(targetMarginPct);
    var realizedMarginPct = quotePrice > 0 ? (grossProfit / quotePrice) * 100 : 0;

    var suggestedDeposit = roundCents(quotePrice * (depositPct / 100));
    var balanceDue = roundCents(quotePrice - suggestedDeposit);

    return {
      directLabor: roundCents(directLabor),
      materials: roundCents(materials),
      otherDirectCosts: roundCents(otherDirectCosts),
      directCost: directCost,
      overheadReservePct: overheadReservePct,
      overheadReserve: overheadReserve,
      contingencyPct: contingencyPct,
      contingency: contingency,
      loadedCost: loadedCost,
      targetMarginPct: targetMarginPct,
      realizedMarginPct: realizedMarginPct,
      equivalentMarkupPct: equivalentMarkupPct,
      quotePrice: quotePrice,
      grossProfit: grossProfit,
      depositPct: depositPct,
      suggestedDeposit: suggestedDeposit,
      balanceDue: balanceDue
    };
  }

  /**
   * Calculate Post-Job Actuals vs. Estimate / Quote Variance.
   * @param {Object} params
   * @param {number} params.quotedPrice - Original quote price ($)
   * @param {number} [params.estimatedCost] - Optional estimated loaded cost ($)
   * @param {number} [params.actualRevenue] - Optional collected revenue ($); defaults to quotedPrice
   * @param {number} [params.actualLabor=0]
   * @param {number} [params.actualMaterials=0]
   * @param {number} [params.actualSubs=0]
   * @param {number} [params.actualOther=0]
   * @param {number} [params.actualOverhead=0]
   * @returns {Object}
   */
  function calculatePostJobVariance(params) {
    if (!params || typeof params !== 'object') {
      throw new TypeError('Post-job variance parameters object is required.');
    }

    var quotedPrice = validateNonNegative(params.quotedPrice, 'Quoted price');
    var actualRevenue = params.actualRevenue === undefined
      ? quotedPrice
      : validateNonNegative(params.actualRevenue, 'Actual revenue');

    var hasEstimatedCost = params.estimatedCost !== undefined && params.estimatedCost !== null;
    var estimatedCost = hasEstimatedCost
      ? validateNonNegative(params.estimatedCost, 'Estimated cost')
      : null;

    var actualLabor = validateOptionalNonNegative(params.actualLabor, 'Actual labor', 0);
    var actualMaterials = validateOptionalNonNegative(params.actualMaterials, 'Actual materials', 0);
    var actualSubs = validateOptionalNonNegative(params.actualSubs, 'Actual subcontractors', 0);
    var actualOther = validateOptionalNonNegative(params.actualOther, 'Actual other costs', 0);
    var actualOverhead = validateOptionalNonNegative(params.actualOverhead, 'Actual overhead', 0);

    var actualDirectCost = roundCents(actualLabor + actualMaterials + actualSubs + actualOther);
    var actualTotalCost = roundCents(actualDirectCost + actualOverhead);
    var actualProfit = roundCents(actualRevenue - actualTotalCost);
    var actualMarginPct = actualRevenue > 0 ? (actualProfit / actualRevenue) * 100 : 0;

    // Variance vs. Quote: positive means actual cost stayed below quoted price (remained profitable against quote)
    var varianceVsQuote = roundCents(quotedPrice - actualTotalCost);
    var revenueVarianceVsQuote = roundCents(actualRevenue - quotedPrice);
    var costToQuotePct = quotedPrice > 0 ? (actualTotalCost / quotedPrice) * 100 : 0;

    var estimatedProfit = hasEstimatedCost ? roundCents(quotedPrice - estimatedCost) : null;
    var estimatedMarginPct = hasEstimatedCost && quotedPrice > 0
      ? ((quotedPrice - estimatedCost) / quotedPrice) * 100
      : (hasEstimatedCost ? 0 : null);
    var costVarianceVsEstimate = hasEstimatedCost ? roundCents(actualTotalCost - estimatedCost) : null;
    var profitVarianceVsEstimate = hasEstimatedCost ? roundCents(actualProfit - estimatedProfit) : null;
    var marginVariancePct = hasEstimatedCost ? actualMarginPct - estimatedMarginPct : null;

    var status = 'BREAKEVEN';
    if (actualProfit > 0) {
      status = 'PROFITABLE';
    } else if (actualProfit < 0) {
      status = 'LOSS';
    }

    return {
      quotedPrice: roundCents(quotedPrice),
      actualRevenue: roundCents(actualRevenue),
      revenueVarianceVsQuote: revenueVarianceVsQuote,
      actualLabor: roundCents(actualLabor),
      actualMaterials: roundCents(actualMaterials),
      actualSubs: roundCents(actualSubs),
      actualOther: roundCents(actualOther),
      actualOverhead: roundCents(actualOverhead),
      actualDirectCost: actualDirectCost,
      actualTotalCost: actualTotalCost,
      actualProfit: actualProfit,
      actualMarginPct: actualMarginPct,
      varianceVsQuote: varianceVsQuote,
      costToQuotePct: costToQuotePct,
      estimatedCost: estimatedCost !== null ? roundCents(estimatedCost) : null,
      estimatedProfit: estimatedProfit,
      estimatedMarginPct: estimatedMarginPct,
      costVarianceVsEstimate: costVarianceVsEstimate,
      profitVarianceVsEstimate: profitVarianceVsEstimate,
      marginVariancePct: marginVariancePct,
      status: status
    };
  }

  return {
    roundCents: roundCents,
    validateNonNegative: validateNonNegative,
    validateMarginPct: validateMarginPct,
    markupToMargin: markupToMargin,
    marginToMarkup: marginToMarkup,
    compareMarkupVsMargin: compareMarkupVsMargin,
    calculateLoadedLaborRate: calculateLoadedLaborRate,
    calculateJobQuote: calculateJobQuote,
    calculatePostJobVariance: calculatePostJobVariance
  };
}));
