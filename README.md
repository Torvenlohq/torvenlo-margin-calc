# Torvenlo Margin, Markup & Seller Fee Calculators (MIT)

Zero-dependency JavaScript calculation engines (`calc-core.js` and `ecom-core.js`) for independent contractors, tradespeople, and e-commerce sellers.

- **Live Free Contractor Margin & Markup Calculator**: https://torvenlo-calculator.pages.dev/
- **Live Free E-Commerce Fee & 15% Offsite-Ads Simulator**: https://torvenlo-ecom-calculator.pages.dev/

## Why These Calculators Exist

1. **The Markup vs. Margin Trap (`calc-core.js`)**: Adding `25%` markup to a `$286.00` job quotes `$357.50` (`20.0%` gross margin), whereas pricing for a true `25%` gross margin (`Cost / (1 - 0.25)`) quotes `$381.33` — preventing `$23.83` of silent margin loss per job.
2. **The E-Commerce 15% Offsite Ads Cliff (`ecom-core.js`)**: Models Etsy US stacked fees (`$0.20` listing + `6.5%` transaction on item + shipping + `3.0% + $0.25` payment + optional `15%`/`12%` Offsite Ads), Shopify Basic, Gumroad Direct, Payhip Free, and Break-Even / Target-Margin price solving.

## Quick Usage (Node.js or Browser)

```js
const calc = require('./calc-core.js');
const ecom = require('./ecom-core.js');

// $286 direct cost + 12% overhead + 8% contingency -> $343.20 loaded -> $457.60 @ 25% margin
console.log(calc.calculateJobQuote({
  laborCost: 180,
  materialsCost: 86,
  otherDirectCost: 20,
  overheadPct: 12,
  contingencyPct: 8,
  targetMarginPct: 25
}));

// $40 Etsy order with 15% Offsite Ads -> $10.25 total fees (25.63%)
console.log(ecom.calculateOrderEconomics({
  preset: 'etsy_standard',
  salePrice: 40,
  offsiteAdsPct: 15,
  cogs: 14,
  packagingCost: 1.5,
  shippingPaid: 3
}));
```

## Run Tests

```bash
node --test calc-core.test.js ecom-core.test.js
```

## Offline Pro Desktop/Mobile Apps (Optional, One-Time Purchase)

- [Free Contractor Margin Field Guide + Offline HTML Calculator ($0+)](https://torvenlo.gumroad.com/l/ntdklx)
- [Contractor Change Order & Client Quote Pro — Offline App ($19)](https://torvenlo.gumroad.com/l/kvxysh)
- [Contractor Profit Toolkit — Excel Estimator & 40-Job Tracker ($19)](https://torvenlo.gumroad.com/l/ceuqql)
- [E-Commerce Fee & Margin Auditor Pro — Client-Side CSV Bleed Auditor ($15)](https://torvenlo.gumroad.com/l/gassyt)

## License

MIT License — see `LICENSE`.
