// Tax reference data.
//
// us_tax_rates.json at the repo root is the source of truth for the federal
// brackets, the standard deduction, and the rough state/local estimate. The
// dashboard and the assessment page both use the same calculation, so the
// browser gets this trimmed payload from the API and does the arithmetic with
// html_files/tax.js. Keeping the shape here and in that file in sync is the
// whole contract.

import fs from 'fs';
import path from 'path';

export type TaxBracket = {
    rate: number;
    from: number;
    to: number | null;
};

export type TaxRates = {
    tax_year: number;
    filing_status: 'single';
    standard_deduction: number;
    brackets: TaxBracket[];
    state_local_rate: number;
    state_local_basis: string;
    note: string;
};

export type TaxEstimate = {
    gross: number;
    deduction: number;
    taxable: number;
    federal: number;
    state_local: number;
    total: number;
    effective_rate: number;
};

export type MonthlyTaxEstimate = TaxEstimate & {
    /** The annual total divided by 12, ready for the monthly planner. */
    monthly: number;
};

type RawBracket = {
    rate: number;
    single: { from: number; to: number | null };
};

type RawTaxFile = {
    federal_income_tax: {
        tax_year: number;
        brackets: RawBracket[];
        note?: string;
    };
    standard_deduction: {
        most_current?: Record<string, number | string>;
        current_filing_year?: Record<string, number | string>;
    };
    state_and_local_income_tax: {
        high_side_average_estimate: number;
        estimate_basis?: string;
    };
    metadata?: {
        disclaimer?: string;
    };
};

// Walk up from this file until we find us_tax_rates.json. Works whether the
// app is run from the repo or from the shipped app folder.
function findTaxFile(): string {
    let dir = __dirname;
    for (let i = 0; i < 6; i++) {
        const candidate = path.join(dir, 'us_tax_rates.json');
        if (fs.existsSync(candidate)) return candidate;
        dir = path.dirname(dir);
    }
    throw new Error(
        'Could not find us_tax_rates.json. It is expected at the repo root, one or two levels above How2MoneyLoginInfo/.'
    );
}

let cached: TaxRates | null = null;

function numberOr(value: unknown, fallback: number): number {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
}

export function loadTaxRates(): TaxRates {
    if (cached) return cached;

    const raw = JSON.parse(fs.readFileSync(findTaxFile(), 'utf8')) as RawTaxFile;
    const brackets = (raw.federal_income_tax?.brackets ?? []).map(bracket => ({
        rate: numberOr(bracket.rate, 0),
        from: numberOr(bracket.single?.from, 0),
        to: bracket.single?.to === null || bracket.single?.to === undefined
            ? null
            : numberOr(bracket.single.to, 0),
    }));
    if (brackets.length === 0) {
        throw new Error('us_tax_rates.json did not contain any single-filer brackets.');
    }

    // Pair the 2026 bracket table with the 2026 filing-year deduction. The file
    // also lists the newly announced 2027 deduction; using it here would mix
    // tax years.
    const filing = raw.standard_deduction?.current_filing_year
        ?? raw.standard_deduction?.most_current
        ?? {};
    const standardDeduction = numberOr(filing.single, 0);
    const stateLocalRate = numberOr(raw.state_and_local_income_tax?.high_side_average_estimate, 0);

    const estimateBasis = raw.state_and_local_income_tax?.estimate_basis
        ? ` ${raw.state_and_local_income_tax.estimate_basis}`
        : '';

    cached = {
        tax_year: numberOr(raw.federal_income_tax?.tax_year, new Date().getFullYear()),
        filing_status: 'single',
        standard_deduction: standardDeduction,
        brackets,
        state_local_rate: stateLocalRate,
        state_local_basis: raw.state_and_local_income_tax?.estimate_basis ?? '',
        note:
            'Estimated for a single filer using the standard deduction, federal brackets, ' +
            `and a ${Math.round(stateLocalRate * 100)}% state/local income-tax assumption. ` +
            'Payroll taxes (Social Security and Medicare) are not included.' +
            estimateBasis,
    };
    return cached;
}

// Progressive federal tax on annual gross income, plus the flat state/local
// estimate. The bracket file stores whole-dollar boundaries that meet end to
// end (0–12400, then 12401–50400), so add one dollar to the upper edge to keep
// continuous incomes from falling through the gap.
export function estimateAnnualTax(annualIncome: number, rates: TaxRates = loadTaxRates()): TaxEstimate {
    const gross = Math.max(0, Number(annualIncome) || 0);
    const deduction = Math.max(0, rates.standard_deduction);
    const taxable = Math.max(0, gross - deduction);

    let federal = 0;
    for (const bracket of rates.brackets) {
        const lower = Math.max(0, bracket.from);
        if (taxable <= lower) break;
        const upper = bracket.to === null ? Infinity : bracket.to + 1;
        federal += Math.max(0, Math.min(taxable, upper) - lower) * bracket.rate;
    }

    const stateLocal = gross * rates.state_local_rate;
    const total = federal + stateLocal;
    const cents = (value: number) => Math.round(value * 100) / 100;

    return {
        gross: cents(gross),
        deduction: cents(deduction),
        taxable: cents(taxable),
        federal: cents(federal),
        state_local: cents(stateLocal),
        total: cents(total),
        effective_rate: gross > 0 ? total / gross : 0,
    };
}

export function estimateMonthlyTax(monthlyIncome: number, rates: TaxRates = loadTaxRates()): MonthlyTaxEstimate {
    const annual = estimateAnnualTax(Math.max(0, Number(monthlyIncome) || 0) * 12, rates);
    return { ...annual, monthly: Math.round((annual.total / 12) * 100) / 100 };
}
