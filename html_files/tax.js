// Shared tax estimate for the dashboard and the assessment page.
//
// The rates themselves come from us_tax_rates.json through the server
// (GET /api/expense-weights and the prototype profile payload). This file only
// holds the arithmetic so both pages produce the same number. Plain classic
// script, no modules, so the pages still work as static files once the rate
// payload is available.

(function (global) {
  const round = value => Math.round((Number(value) || 0) * 100) / 100;

  // Progressive federal tax on annual gross income, plus the flat state/local
  // estimate. The JSON stores whole-dollar bracket edges that meet end to end
  // (0–12400, then 12401–50400), so add a dollar to the upper edge so a
  // continuous income never lands in the one-dollar gap.
  function estimateAnnualTax(rates, annualIncome) {
    const gross = Math.max(0, Number(annualIncome) || 0);
    const deduction = Math.max(0, Number(rates && rates.standard_deduction) || 0);
    const taxable = Math.max(0, gross - deduction);
    const brackets = (rates && Array.isArray(rates.brackets)) ? rates.brackets : [];

    let federal = 0;
    for (const bracket of brackets) {
      const lower = Math.max(0, Number(bracket.from) || 0);
      if (taxable <= lower) break;
      const upper = bracket.to === null || bracket.to === undefined
        ? Infinity
        : Number(bracket.to) + 1;
      federal += Math.max(0, Math.min(taxable, upper) - lower) * (Number(bracket.rate) || 0);
    }

    const stateLocal = gross * (Number(rates && rates.state_local_rate) || 0);
    const total = federal + stateLocal;

    return {
      gross: round(gross),
      deduction: round(deduction),
      taxable: round(taxable),
      federal: round(federal),
      stateLocal: round(stateLocal),
      total: round(total),
      effectiveRate: gross > 0 ? total / gross : 0,
    };
  }

  function estimateMonthlyTax(rates, monthlyIncome) {
    const annual = estimateAnnualTax(rates, Math.max(0, Number(monthlyIncome) || 0) * 12);
    return {
      ...annual,
      monthly: round(annual.total / 12),
    };
  }

  global.H2MTax = { estimateAnnualTax, estimateMonthlyTax };
})(window);
