(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.TorvenloEcomCore = factory();
  }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var FEE_PRESETS = {
    etsy_standard: {
      id: 'etsy_standard',
      label: 'Etsy Standard (US)',
      listingFeeFixed: 0.20,
      transactionFeePct: 6.5,
      paymentFeePct: 3.0,
      paymentFeeFixed: 0.25
    },
    shopify_basic: {
      id: 'shopify_basic',
      label: 'Shopify Basic (US Payments)',
      listingFeeFixed: 0,
      transactionFeePct: 0,
      paymentFeePct: 2.9,
      paymentFeeFixed: 0.30
    },
    gumroad_direct: {
      id: 'gumroad_direct',
      label: 'Gumroad Direct (10% + $0.50 + Card)',
      listingFeeFixed: 0.50,
      transactionFeePct: 10.0,
      paymentFeePct: 2.9,
      paymentFeeFixed: 0.30
    },
    payhip_free: {
      id: 'payhip_free',
      label: 'Payhip Free (5% + Card)',
      listingFeeFixed: 0,
      transactionFeePct: 5.0,
      paymentFeePct: 2.9,
      paymentFeeFixed: 0.30
    },
    custom: {
      id: 'custom',
      label: 'Custom Marketplace',
      listingFeeFixed: 0,
      transactionFeePct: 0,
      paymentFeePct: 0,
      paymentFeeFixed: 0
    }
  };

  function round2(num) {
    if (typeof num !== 'number' || !Number.isFinite(num)) {
      throw new RangeError('Value to round must be a finite number');
    }
    var sign = num < 0 ? -1 : 1;
    var scaled = Math.abs(num) * 100;
    var rounded = sign * (Math.round(scaled + scaled * Number.EPSILON * 8) / 100);
    return rounded === 0 ? 0 : rounded;
  }

  function assertFiniteNonNeg(value, label) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
      throw new RangeError(label + ' must be a finite number >= 0');
    }
  }

  function toNonNegNumber(raw, label, defaultVal) {
    if (raw === undefined) {
      if (defaultVal !== undefined) {
        return defaultVal;
      }
      throw new RangeError(label + ' is required and must be a finite number >= 0');
    }
    assertFiniteNonNeg(raw, label);
    return raw;
  }

  function resolveFeeConfig(input) {
    if (!input || typeof input !== 'object') {
      throw new TypeError('Fee configuration object is required');
    }
    var preset = input.preset !== undefined ? String(input.preset) : 'etsy_standard';
    if (!Object.prototype.hasOwnProperty.call(FEE_PRESETS, preset)) {
      throw new RangeError('Unsupported fee preset: ' + preset);
    }

    var base = FEE_PRESETS[preset];
    var isCustom = preset === 'custom';

    var listingFeeFixed = isCustom
      ? toNonNegNumber(input.listingFeeFixed, 'listingFeeFixed', 0)
      : base.listingFeeFixed;
    var transactionFeePct = isCustom
      ? toNonNegNumber(input.transactionFeePct, 'transactionFeePct', 0)
      : base.transactionFeePct;
    var paymentFeePct = isCustom
      ? toNonNegNumber(input.paymentFeePct, 'paymentFeePct', 0)
      : base.paymentFeePct;
    var paymentFeeFixed = isCustom
      ? toNonNegNumber(input.paymentFeeFixed, 'paymentFeeFixed', 0)
      : base.paymentFeeFixed;

    var offsiteAdsPct = toNonNegNumber(input.offsiteAdsPct, 'offsiteAdsPct', 0);
    var otherRaw = input.otherFeePct !== undefined ? input.otherFeePct : input.regulatoryFeePct;
    var otherLabel = input.otherFeePct !== undefined ? 'otherFeePct' : 'regulatoryFeePct';
    var otherFeePct = toNonNegNumber(otherRaw, otherLabel, 0);

    var totalVariableFeePct = transactionFeePct + paymentFeePct + offsiteAdsPct + otherFeePct;
    if (totalVariableFeePct >= 100) {
      throw new RangeError('Total variable fee rate must be < 100%');
    }

    return {
      preset: preset,
      listingFeeFixed: listingFeeFixed,
      transactionFeePct: transactionFeePct,
      paymentFeePct: paymentFeePct,
      paymentFeeFixed: paymentFeeFixed,
      offsiteAdsPct: offsiteAdsPct,
      otherFeePct: otherFeePct,
      totalFixedFees: round2(listingFeeFixed + paymentFeeFixed),
      totalVariableFeePct: totalVariableFeePct
    };
  }

  function computeRecommendedSalePrice(costsAndFees, targetNetMarginPct) {
    assertFiniteNonNeg(targetNetMarginPct, 'targetNetMarginPct');
    if (costsAndFees.totalVariableFeePct + targetNetMarginPct >= 100) {
      throw new RangeError('Total variable fee rate + targetNetMarginPct must be < 100%');
    }
    var denominator = 1 - (costsAndFees.totalVariableFeePct + targetNetMarginPct) / 100;
    var requiredGross = (costsAndFees.totalFixedFees + costsAndFees.totalDirectCost) / denominator;
    var recommended = round2(requiredGross - costsAndFees.shippingCharged);
    return recommended < 0 ? 0 : recommended;
  }

  /**
   * Calculate complete single-order marketplace fees, net profit, break-even price,
   * and target-margin solver function.
   */
  function calculateOrderEconomics(input) {
    if (!input || typeof input !== 'object') {
      throw new TypeError('input object is required');
    }

    var salePrice = toNonNegNumber(input.salePrice, 'salePrice');
    var shippingCharged = toNonNegNumber(input.shippingCharged, 'shippingCharged', 0);
    var cogs = toNonNegNumber(input.cogs, 'cogs', 0);
    var packaging = toNonNegNumber(input.packaging, 'packaging', 0);
    var shippingPaid = toNonNegNumber(input.shippingPaid, 'shippingPaid', 0);

    var fees = resolveFeeConfig(input);

    var grossCollected = round2(salePrice + shippingCharged);
    var listingFee = round2(fees.listingFeeFixed);
    var transactionFee = round2(grossCollected * (fees.transactionFeePct / 100));
    var paymentFee = round2(grossCollected * (fees.paymentFeePct / 100) + fees.paymentFeeFixed);
    var offsiteAdsFee = round2(grossCollected * (fees.offsiteAdsPct / 100));
    var otherFee = round2(grossCollected * (fees.otherFeePct / 100));
    var totalFees = round2(listingFee + transactionFee + paymentFee + offsiteAdsFee + otherFee);
    var effectiveFeePct = grossCollected > 0 ? round2((totalFees / grossCollected) * 100) : 0;

    var totalDirectCost = round2(cogs + packaging + shippingPaid);
    var netProfit = round2(grossCollected - totalFees - totalDirectCost);
    var netMarginPct = grossCollected > 0 ? round2((netProfit / grossCollected) * 100) : 0;

    var solverContext = {
      totalVariableFeePct: fees.totalVariableFeePct,
      totalFixedFees: fees.totalFixedFees,
      totalDirectCost: totalDirectCost,
      shippingCharged: shippingCharged
    };

    function recommendedSalePriceForMargin(targetNetMarginPct) {
      return computeRecommendedSalePrice(solverContext, targetNetMarginPct);
    }

    var breakevenSalePrice = recommendedSalePriceForMargin(0);
    var result = {
      preset: fees.preset,
      salePrice: round2(salePrice),
      shippingCharged: round2(shippingCharged),
      grossCollected: grossCollected,
      cogs: round2(cogs),
      packaging: round2(packaging),
      shippingPaid: round2(shippingPaid),
      totalDirectCost: totalDirectCost,
      feeBreakdown: {
        listingFee: listingFee,
        transactionFee: transactionFee,
        paymentFee: paymentFee,
        offsiteAdsFee: offsiteAdsFee,
        otherFee: otherFee
      },
      totalFixedFees: fees.totalFixedFees,
      totalVariableFeePct: round2(fees.totalVariableFeePct),
      totalFees: totalFees,
      effectiveFeePct: effectiveFeePct,
      netProfit: netProfit,
      netMarginPct: netMarginPct,
      breakevenSalePrice: breakevenSalePrice,
      recommendedSalePriceForMargin: recommendedSalePriceForMargin,
      isUnprofitable: netProfit < 0,
      isLowMargin: netMarginPct < 15
    };

    if (input.targetNetMarginPct !== undefined) {
      result.recommendedSalePrice = recommendedSalePriceForMargin(input.targetNetMarginPct);
    }

    return result;
  }

  /**
   * Solve required sale price for a target net margin without needing a current salePrice.
   */
  function recommendedSalePriceForMargin(input, targetNetMarginPct) {
    if (!input || typeof input !== 'object') {
      throw new TypeError('input object is required');
    }
    var shippingCharged = toNonNegNumber(input.shippingCharged, 'shippingCharged', 0);
    var cogs = toNonNegNumber(input.cogs, 'cogs', 0);
    var packaging = toNonNegNumber(input.packaging, 'packaging', 0);
    var shippingPaid = toNonNegNumber(input.shippingPaid, 'shippingPaid', 0);
    var fees = resolveFeeConfig(input);
    var totalDirectCost = round2(cogs + packaging + shippingPaid);

    return computeRecommendedSalePrice(
      {
        totalVariableFeePct: fees.totalVariableFeePct,
        totalFixedFees: fees.totalFixedFees,
        totalDirectCost: totalDirectCost,
        shippingCharged: shippingCharged
      },
      targetNetMarginPct
    );
  }

  /**
   * RFC-4180-safe CSV parser. Handles BOM, CRLF/LF/CR, quoted commas,
   * multiline quoted fields, and escaped double quotes ("").
   */
  function parseCsv(text) {
    if (typeof text !== 'string') {
      throw new TypeError('CSV text must be a string');
    }
    var clean = text.charCodeAt(0) === 0xFEFF ? text.slice(1) : text;
    if (clean.trim() === '') {
      return { headers: [], rows: [] };
    }

    var records = [];
    var currentRow = [];
    var currentField = '';
    var inQuotes = false;

    for (var i = 0; i < clean.length; i++) {
      var ch = clean[i];
      if (inQuotes) {
        if (ch === '"') {
          if (i + 1 < clean.length && clean[i + 1] === '"') {
            currentField += '"';
            i++;
          } else {
            inQuotes = false;
          }
        } else {
          currentField += ch;
        }
      } else {
        if (ch === '"') {
          inQuotes = true;
        } else if (ch === ',') {
          currentRow.push(currentField);
          currentField = '';
        } else if (ch === '\r') {
          if (i + 1 < clean.length && clean[i + 1] === '\n') {
            i++;
          }
          currentRow.push(currentField);
          records.push(currentRow);
          currentRow = [];
          currentField = '';
        } else if (ch === '\n') {
          currentRow.push(currentField);
          records.push(currentRow);
          currentRow = [];
          currentField = '';
        } else {
          currentField += ch;
        }
      }
    }

    if (inQuotes) {
      throw new SyntaxError('Malformed CSV: unclosed quoted field');
    }

    if (currentField.length > 0 || currentRow.length > 0) {
      currentRow.push(currentField);
      records.push(currentRow);
    }

    // Filter completely blank lines
    var nonEmptyRecords = [];
    for (var r = 0; r < records.length; r++) {
      var rec = records[r];
      var hasContent = false;
      for (var c = 0; c < rec.length; c++) {
        if (rec[c].trim() !== '') {
          hasContent = true;
          break;
        }
      }
      if (hasContent) {
        nonEmptyRecords.push(rec);
      }
    }

    if (nonEmptyRecords.length === 0) {
      return { headers: [], rows: [] };
    }

    var rawHeaders = nonEmptyRecords[0];
    var headers = [];
    var seen = {};
    for (var h = 0; h < rawHeaders.length; h++) {
      var headerName = rawHeaders[h].trim() || ('Column ' + (h + 1));
      if (Object.prototype.hasOwnProperty.call(seen, headerName)) {
        seen[headerName] += 1;
        headerName = headerName + ' (' + seen[headerName] + ')';
      } else {
        seen[headerName] = 1;
      }
      headers.push(headerName);
    }

    var rows = [];
    for (var rowIdx = 1; rowIdx < nonEmptyRecords.length; rowIdx++) {
      var cells = nonEmptyRecords[rowIdx];
      var obj = {};
      for (var colIdx = 0; colIdx < headers.length; colIdx++) {
        obj[headers[colIdx]] = colIdx < cells.length ? cells[colIdx] : '';
      }
      rows.push(obj);
    }

    return { headers: headers, rows: rows };
  }

  function autoDetectCsvMapping(headers) {
    if (!Array.isArray(headers)) {
      return {};
    }
    var lowerMap = {};
    for (var i = 0; i < headers.length; i++) {
      lowerMap[headers[i].toLowerCase().trim()] = headers[i];
    }

    function pick(candidates) {
      for (var j = 0; j < candidates.length; j++) {
        if (Object.prototype.hasOwnProperty.call(lowerMap, candidates[j])) {
          return lowerMap[candidates[j]];
        }
      }
      for (var k = 0; k < headers.length; k++) {
        var norm = headers[k].toLowerCase();
        for (var m = 0; m < candidates.length; m++) {
          if (norm.indexOf(candidates[m]) !== -1) {
            return headers[k];
          }
        }
      }
      return '';
    }

    return {
      orderId: pick(['order id', 'order_id', 'order number', 'order #', 'receipt id', 'name']),
      itemName: pick(['item name', 'item_name', 'title', 'product', 'sku', 'lineitem name']),
      salePrice: pick(['item total', 'sale price', 'sale_price', 'item price', 'subtotal', 'price', 'order value', 'gross sales']),
      shippingCharged: pick(['shipping charged', 'shipping_charged', 'buyer shipping', 'shipping collected', 'shipping']),
      cogs: pick(['cogs', 'unit cost', 'item cost', 'cost of goods', 'material cost', 'cost']),
      packaging: pick(['packaging', 'packaging cost', 'box cost', 'supplies']),
      shippingPaid: pick(['shipping paid', 'shipping_paid', 'postage', 'label cost', 'carrier cost', 'actual shipping']),
      offsiteAds: pick(['offsite ads', 'offsite_ads', 'offsite ads %', 'offsite_ads_pct', 'ad fee'])
    };
  }

  function parseCsvCurrency(rawVal, rowNum, fieldLabel, defaultVal, required) {
    if (rawVal === undefined || rawVal === null) {
      if (!required && defaultVal !== undefined) {
        return defaultVal;
      }
      throw new RangeError('Row ' + rowNum + ': missing required value for ' + fieldLabel);
    }
    if (typeof rawVal === 'number') {
      assertFiniteNonNeg(rawVal, 'Row ' + rowNum + ' ' + fieldLabel);
      return rawVal;
    }
    var text = String(rawVal).trim();
    if (text === '') {
      if (!required && defaultVal !== undefined) {
        return defaultVal;
      }
      throw new RangeError('Row ' + rowNum + ': empty value for required field ' + fieldLabel);
    }
    var cleaned = text.replace(/[$,\s%]/g, '');
    if (cleaned === '' || !/^[-+]?\d*\.?\d+$/.test(cleaned)) {
      throw new RangeError('Row ' + rowNum + ': invalid number "' + text + '" for ' + fieldLabel);
    }
    var num = Number(cleaned);
    assertFiniteNonNeg(num, 'Row ' + rowNum + ' ' + fieldLabel);
    return num;
  }

  function parseRowOffsiteAdsPct(rawVal, defaultOffsitePct, rowNum) {
    if (rawVal === undefined || rawVal === null) {
      return defaultOffsitePct;
    }
    if (typeof rawVal === 'number') {
      assertFiniteNonNeg(rawVal, 'Row ' + rowNum + ' offsiteAds');
      return rawVal;
    }
    var text = String(rawVal).trim().toLowerCase();
    if (text === '') {
      return defaultOffsitePct;
    }
    if (text === 'no' || text === 'false' || text === 'n' || text === 'off') {
      return 0;
    }
    if (text === 'yes' || text === 'true' || text === 'y' || text === 'on') {
      return defaultOffsitePct > 0 ? defaultOffsitePct : 15;
    }
    var cleaned = text.replace(/[%\s]/g, '');
    if (!/^[-+]?\d*\.?\d+$/.test(cleaned)) {
      throw new RangeError('Row ' + rowNum + ': invalid Offsite Ads value "' + rawVal + '"');
    }
    var pct = Number(cleaned);
    assertFiniteNonNeg(pct, 'Row ' + rowNum + ' offsiteAds');
    return pct;
  }

  /**
   * Audit an array of parsed CSV order rows (or { rows } from parseCsv) against a fee stack.
   */
  function auditOrdersCsv(rowsInput, mapping, feeConfig) {
    var rows = Array.isArray(rowsInput)
      ? rowsInput
      : (rowsInput && Array.isArray(rowsInput.rows) ? rowsInput.rows : null);
    if (!rows) {
      throw new TypeError('rows must be an array or { rows: [...] }');
    }

    var map = mapping && typeof mapping === 'object' ? mapping : {};
    var cfg = feeConfig && typeof feeConfig === 'object' ? feeConfig : { preset: 'etsy_standard' };
    var baseFees = resolveFeeConfig(cfg);

    var defaultCogs = map.defaultCogs !== undefined ? toNonNegNumber(map.defaultCogs, 'defaultCogs', 0) : 0;
    var defaultPackaging = map.defaultPackaging !== undefined ? toNonNegNumber(map.defaultPackaging, 'defaultPackaging', 0) : 0;
    var defaultShippingPaid = map.defaultShippingPaid !== undefined ? toNonNegNumber(map.defaultShippingPaid, 'defaultShippingPaid', 0) : 0;

    var orders = [];
    var totalRevenue = 0;
    var totalSalePrice = 0;
    var totalShippingCharged = 0;
    var totalFees = 0;
    var totalCogs = 0;
    var totalPackaging = 0;
    var totalShippingPaid = 0;
    var totalDirectCost = 0;
    var totalNetProfit = 0;
    var unprofitableCount = 0;
    var lowMarginCount = 0;
    var thinMarginCount = 0;

    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      if (!row || typeof row !== 'object') {
        throw new TypeError('Row ' + (i + 1) + ' must be an object');
      }
      var rowNum = i + 1;

      var orderId = map.orderId && row[map.orderId] !== undefined && String(row[map.orderId]).trim() !== ''
        ? String(row[map.orderId]).trim()
        : ('Order #' + rowNum);
      var itemName = map.itemName && row[map.itemName] !== undefined
        ? String(row[map.itemName]).trim()
        : '';

      var salePrice = map.salePrice
        ? parseCsvCurrency(row[map.salePrice], rowNum, map.salePrice, undefined, true)
        : parseCsvCurrency(row.salePrice, rowNum, 'salePrice', undefined, true);
      var shippingCharged = map.shippingCharged
        ? parseCsvCurrency(row[map.shippingCharged], rowNum, map.shippingCharged, 0, false)
        : 0;
      var cogs = map.cogs
        ? parseCsvCurrency(row[map.cogs], rowNum, map.cogs, defaultCogs, false)
        : defaultCogs;
      var packaging = map.packaging
        ? parseCsvCurrency(row[map.packaging], rowNum, map.packaging, defaultPackaging, false)
        : defaultPackaging;
      var shippingPaid = map.shippingPaid
        ? parseCsvCurrency(row[map.shippingPaid], rowNum, map.shippingPaid, defaultShippingPaid, false)
        : defaultShippingPaid;

      var rowOffsiteAdsPct = map.offsiteAds
        ? parseRowOffsiteAdsPct(row[map.offsiteAds], baseFees.offsiteAdsPct, rowNum)
        : baseFees.offsiteAdsPct;

      var econ = calculateOrderEconomics({
        preset: baseFees.preset,
        listingFeeFixed: baseFees.listingFeeFixed,
        transactionFeePct: baseFees.transactionFeePct,
        paymentFeePct: baseFees.paymentFeePct,
        paymentFeeFixed: baseFees.paymentFeeFixed,
        offsiteAdsPct: rowOffsiteAdsPct,
        otherFeePct: baseFees.otherFeePct,
        salePrice: salePrice,
        shippingCharged: shippingCharged,
        cogs: cogs,
        packaging: packaging,
        shippingPaid: shippingPaid
      });

      totalRevenue += econ.grossCollected;
      totalSalePrice += econ.salePrice;
      totalShippingCharged += econ.shippingCharged;
      totalFees += econ.totalFees;
      totalCogs += econ.cogs;
      totalPackaging += econ.packaging;
      totalShippingPaid += econ.shippingPaid;
      totalDirectCost += econ.totalDirectCost;
      totalNetProfit += econ.netProfit;

      if (econ.isUnprofitable) {
        unprofitableCount += 1;
      }
      if (econ.isLowMargin) {
        lowMarginCount += 1;
      }
      if (!econ.isUnprofitable && econ.isLowMargin) {
        thinMarginCount += 1;
      }

      orders.push({
        rowIndex: rowNum,
        orderId: orderId,
        itemName: itemName,
        salePrice: econ.salePrice,
        shippingCharged: econ.shippingCharged,
        grossCollected: econ.grossCollected,
        cogs: econ.cogs,
        packaging: econ.packaging,
        shippingPaid: econ.shippingPaid,
        totalDirectCost: econ.totalDirectCost,
        offsiteAdsPct: rowOffsiteAdsPct,
        totalFees: econ.totalFees,
        effectiveFeePct: econ.effectiveFeePct,
        netProfit: econ.netProfit,
        netMarginPct: econ.netMarginPct,
        breakevenSalePrice: econ.breakevenSalePrice,
        isUnprofitable: econ.isUnprofitable,
        isLowMargin: econ.isLowMargin
      });
    }

    var roundedRevenue = round2(totalRevenue);
    var roundedFees = round2(totalFees);
    var roundedDirect = round2(totalDirectCost);
    var roundedProfit = round2(totalNetProfit);

    return {
      orderCount: orders.length,
      totalRevenue: roundedRevenue,
      totalSalePrice: round2(totalSalePrice),
      totalShippingCharged: round2(totalShippingCharged),
      totalFees: roundedFees,
      totalCogs: round2(totalCogs),
      totalPackaging: round2(totalPackaging),
      totalShippingPaid: round2(totalShippingPaid),
      totalDirectCost: roundedDirect,
      totalCogsAndShipping: roundedDirect,
      totalNetProfit: roundedProfit,
      blendedEffectiveFeePct: roundedRevenue > 0 ? round2((roundedFees / roundedRevenue) * 100) : 0,
      blendedNetMarginPct: roundedRevenue > 0 ? round2((roundedProfit / roundedRevenue) * 100) : 0,
      unprofitableCount: unprofitableCount,
      lowMarginCount: lowMarginCount,
      thinMarginCount: thinMarginCount,
      orders: orders
    };
  }

  return {
    FEE_PRESETS: FEE_PRESETS,
    round2: round2,
    calculateOrderEconomics: calculateOrderEconomics,
    recommendedSalePriceForMargin: recommendedSalePriceForMargin,
    parseCsv: parseCsv,
    autoDetectCsvMapping: autoDetectCsvMapping,
    auditOrdersCsv: auditOrdersCsv
  };
}));
