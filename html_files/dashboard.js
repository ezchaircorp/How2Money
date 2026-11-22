// Front-end behaviour for dashboard.html.
// Plain classic script (not a module) loaded with a relative path, so it also
// runs when the HTML is opened directly in a browser.
//
// The dashboard is in prototype mode: there is no login check and no logout.
// It reads and writes the shared prototype profile through the public
// /api/prototype/* endpoints. The server keeps that data in MongoDB, and
// falls back to the local prototype_data_storage.xlsx workbook (demo mode)
// when Mongo is unreachable. The default tab is the stats view, which renders
// its charts with plain SVG.
// When personal profiles are wired up later, only the CONFIG URLs need to
// change.

/* ─────────────────────────────────────────────────
   BACKEND CONFIG — update these endpoints
───────────────────────────────────────────────── */
const CONFIG = {
  profileEndpoint:           '/api/prototype/profile',
  statsEndpoint:             '/api/prototype/stats',
  transactionEndpoint:       '/api/prototype/transactions',
  removeTransactionEndpoint: '/api/prototype/transactions/remove',
  monthlySetupEndpoint:      '/api/prototype/monthly-setup',
  bigPictureEndpoint:        '/api/prototype/big-picture',
};

/* ─────────────────────────────────────────────────
   STATE
───────────────────────────────────────────────── */
const state = {
  profile: {},
  buckets: [],
  monthly: [],
  transactions: [],
  bigPicture: { entries: [], totals: {} },
  advice: null,
  // Tax starts as an estimate from income. Once the person edits the tax row,
  // taxDirty keeps the edit when other actions reload the profile, and
  // taxEstimated says whether the server currently has a manual override.
  taxRates: null,
  taxDirty: false,
  taxEstimated: true,
  // 'mongo' normally; 'demo' when the server fell back to the workbook.
  mode: 'mongo',
  statsPeriod: 'month',
  // Which way the spending chart is drawn: 'total' (default) shows the plain
  // dollar amount spent, 'budget' compares each point with the budget.
  chartView: 'total',
  stats: null,
  statsRequest: 0,
};

// Readable names for the optional breakdown fields in the assessment. These
// are also the fine-grained transaction categories (Fast Food, Shopping, ...).
const DETAIL_LABELS = {
  expense_housing_rent: 'Rent / Mortgage',
  expense_housing_taxes: 'Property Taxes & Fees',
  expense_housing_repairs: 'Repairs & Maintenance',
  expense_housing_utilities: 'Utilities',
  expense_transportation_gas: 'Gas & Fuel',
  expense_transportation_transit: 'Transit, Rideshare & Parking',
  expense_transportation_auto: 'Auto Repairs & Upkeep',
  expense_food_groceries: 'Groceries',
  expense_food_restaurants: 'Restaurants',
  expense_food_fast_food: 'Fast Food',
  expense_subscriptions_entertainment_recurring: 'Recurring Subscriptions',
  expense_subscriptions_entertainment_onetime: 'Items & Events',
  expense_family_childcare: 'Childcare',
  expense_family_kids: "Kids' Activities",
  expense_family_support: 'Child Support',
  expense_pets_food: 'Pet Food & Supplies',
  expense_pets_vet: 'Vet Care',
  expense_pets_grooming: 'Grooming & Boarding',
};

const FREQUENCIES = [
  ['monthly', 'Monthly'],
  ['yearly', 'Yearly'],
  ['weekly', 'Weekly'],
];

const MONTHLY_MULTIPLIER = {
  monthly: 1,
  yearly: 1 / 12,
  weekly: 52 / 12,
};

const BIG_PICTURE_FIELDS = [
  {
    category: 'income', label: 'Income',
    inputId: 'bigPictureIncome', frequencyId: 'bigPictureIncomeFreq',
    monthlyId: 'bigPictureIncomeMonthly',
  },
  {
    category: 'tax', label: 'Tax',
    inputId: 'bigPictureTax', frequencyId: 'bigPictureTaxFreq',
    monthlyId: 'bigPictureTaxMonthly',
  },
  {
    category: 'debt_payment', label: 'Debt payments',
    inputId: 'bigPictureDebt', frequencyId: 'bigPictureDebtFreq',
    monthlyId: 'bigPictureDebtMonthly',
  },
  {
    category: 'schooling', label: 'Schooling expenses',
    inputId: 'bigPictureSchooling', frequencyId: 'bigPictureSchoolingFreq',
    monthlyId: 'bigPictureSchoolingMonthly',
  },
  {
    category: 'insurance_health', label: 'Health insurance',
    inputId: 'bigPictureInsuranceHealth', frequencyId: 'bigPictureInsuranceHealthFreq',
    monthlyId: 'bigPictureInsuranceHealthMonthly',
  },
  {
    category: 'insurance_home', label: 'Home insurance',
    inputId: 'bigPictureInsuranceHome', frequencyId: 'bigPictureInsuranceHomeFreq',
    monthlyId: 'bigPictureInsuranceHomeMonthly',
  },
  {
    category: 'insurance_auto', label: 'Auto insurance',
    inputId: 'bigPictureInsuranceAuto', frequencyId: 'bigPictureInsuranceAutoFreq',
    monthlyId: 'bigPictureInsuranceAutoMonthly',
  },
  {
    category: 'insurance_other', label: 'Other insurance',
    inputId: 'bigPictureInsuranceOther', frequencyId: 'bigPictureInsuranceOtherFreq',
    monthlyId: 'bigPictureInsuranceOtherMonthly',
  },
  {
    category: 'savings', label: 'Savings goals',
    inputId: 'bigPictureSavings', frequencyId: 'bigPictureSavingsFreq',
    monthlyId: 'bigPictureSavingsMonthly',
  },
];

// Used when the profile API is unavailable. It mirrors the 11 buckets in
// database/expense_categories.ts so the forms still render and the page still
// shows how to add a transaction. Saving will fail until the server is back.
const FALLBACK_BUCKETS = [
  {
    bucket: 'housing', label: 'Housing',
    detailFields: [
      'expense_housing_rent', 'expense_housing_taxes',
      'expense_housing_repairs', 'expense_housing_utilities',
    ],
  },
  {
    bucket: 'transportation', label: 'Transportation',
    detailFields: [
      'expense_transportation_gas', 'expense_transportation_transit',
      'expense_transportation_auto',
    ],
  },
  {
    bucket: 'food', label: 'Food',
    detailFields: [
      'expense_food_groceries', 'expense_food_restaurants',
      'expense_food_fast_food',
    ],
  },
  { bucket: 'travel', label: 'Travel', detailFields: [] },
  {
    bucket: 'subscriptions_entertainment', label: 'Subscriptions & Entertainment',
    detailFields: [
      'expense_subscriptions_entertainment_recurring',
      'expense_subscriptions_entertainment_onetime',
    ],
  },
  { bucket: 'shopping', label: 'Shopping', detailFields: [] },
  { bucket: 'health_self_care', label: 'Health & Self-Care', detailFields: [] },
  { bucket: 'education', label: 'Education', detailFields: [] },
  { bucket: 'work_professional', label: 'Work & Professional', detailFields: [] },
  {
    bucket: 'family_pets', label: 'Family & Pets',
    detailFields: [
      'expense_family_childcare', 'expense_family_kids',
      'expense_family_support', 'expense_pets_food',
      'expense_pets_vet', 'expense_pets_grooming',
    ],
  },
  { bucket: 'household', label: 'Household', detailFields: [] },
];

/* ─────────────────────────────────────────────────
   HELPERS
───────────────────────────────────────────────── */
const money = new Intl.NumberFormat('en-US', {
  style: 'currency', currency: 'USD',
  minimumFractionDigits: 2, maximumFractionDigits: 2,
});

const num = v => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };

function todayString() {
  const d = new Date();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${month}-${day}`;
}

function formatDate(value) {
  if (!value) return '';
  const text = value instanceof Date
      ? value
      : (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00` : value);
  const d = new Date(text);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function formatWhen(value) {
  if (!value) return 'Not saved yet';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return 'Not saved yet';

  const diff = Date.now() - d.getTime();
  if (diff < 60_000) return 'just now';
  if (diff < 3_600_000) return Math.floor(diff / 60_000) + ' min ago';
  if (diff < 86_400_000) return Math.floor(diff / 3_600_000) + ' hr ago';
  return formatDate(value);
}

function signedMoney(value) {
  if (Math.abs(value) < 0.005) return money.format(0);
  return (value > 0 ? '+' : '-') + money.format(Math.abs(value));
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = text;
  return node;
}

function prettyKey(key) {
  return String(key || '')
      .replace(/^expense_/, '')
      .replace(/_/g, ' ')
      .replace(/\b\w/g, char => char.toUpperCase());
}

async function api(path, options = {}) {
  const res = await fetch(path, { credentials: 'same-origin', ...options });
  let data = {};
  try { data = await res.json(); } catch (_) { /* empty body is fine */ }
  return { ok: res.ok, status: res.status, data };
}

function showStatus(target, type, msg) {
  target.className = `status-msg visible ${type}`;
  target.textContent = msg;
}

function clearStatus(target) {
  target.className = 'status-msg';
  target.textContent = '';
}

function clearLoadWarning() {
  const status = document.getElementById('loadStatus');
  if (status) clearStatus(status);
}

function labelForBucket(bucket) {
  const found = state.buckets.find(b => b.bucket === bucket);
  return found ? found.label : prettyKey(bucket);
}

function categoryLabel(category, bucket) {
  return DETAIL_LABELS[category] || labelForBucket(bucket) || prettyKey(category);
}

/* ─────────────────────────────────────────────────
   STATS CHARTS
   Plain SVG/HTML so the page still has no chart library or build step.
───────────────────────────────────────────────── */
const SVG_NS = 'http://www.w3.org/2000/svg';

function svgNode(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  return node;
}

function chartText(svg, x, y, text, className, anchor = 'middle') {
  const node = svgNode('text', { x, y, class: className, 'text-anchor': anchor });
  node.textContent = text;
  svg.appendChild(node);
  return node;
}

function compactMoney(value) {
  const abs = Math.abs(value);
  if (abs >= 1000) return `$${(value / 1000).toFixed(abs >= 10000 ? 0 : 1)}k`;
  if (abs >= 100) return `$${Math.round(value)}`;
  return money.format(value);
}

function niceCeil(value) {
  if (!(value > 0)) return 1;
  const magnitude = Math.pow(10, Math.floor(Math.log10(value)));
  const normalized = value / magnitude;
  const step = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10;
  return step * magnitude;
}

function periodWord(period) {
  return { week: 'Weekly', month: 'Monthly', six: 'Six-month', year: 'Yearly' }[period] || 'Six-month';
}

function chartEmpty(holder, message) {
  holder.innerHTML = '';
  holder.appendChild(el('p', 'chart-empty', message));
}

function renderSpendingChart(series, yearlyAverage = 0) {
  const holder = document.getElementById('spendingChart');
  holder.innerHTML = '';

  if (!Array.isArray(series) || series.length === 0) {
    chartEmpty(holder, 'No spending data for this period yet.');
    return;
  }

  const W = 1000;
  const H = 400;
  const left = 68;
  const right = 18;
  const top = 18;
  const bottom = 56;
  const plotW = W - left - right;
  const plotH = H - top - bottom;

  // Two views share one renderer, chosen with the chart-view switch:
  // - 'total' (default): bars show the plain dollar amount actually spent per
  //   point, no budget arithmetic involved. A dashed budget line and the yearly
  //   average mark the reference points.
  // - 'budget': bars show the budget position for each point,
  //   expected − actual. Positive bars sit above the baseline (under budget)
  //   and negative bars hang below it (over budget). When nothing overspends
  //   the baseline sits at the bottom edge and the chart reads like a plain
  //   column chart; otherwise it moves to the middle so the negative side has
  //   room. No budget line is drawn here: the bars are already budget-relative.
  const yearlyAvg = num(yearlyAverage);
  const totalView = state.chartView === 'total';

  const remainingFor = point => num(point.expected) - num(point.total);
  const maxTotal = Math.max(0, ...series.map(point => num(point.total)));
  const underMax = Math.max(0, ...series.map(point => remainingFor(point)));
  const overMax = Math.max(0, ...series.map(point => -remainingFor(point)));
  const hasOverspend = overMax > 0;
  // The budget line in the total view plots point.expected, so it must fit the
  // scale too; a period where every point has spending would otherwise push it
  // off the top.
  const maxExpected = Math.max(0, ...series.map(point => num(point.expected)));

  let yScale;
  let zeroY;
  let swing;
  let ticks;
  if (totalView) {
    yScale = niceCeil(Math.max(maxTotal, maxExpected, yearlyAvg, 1) * 1.08);
    zeroY = top + plotH;
    swing = plotH;
    ticks = [0, 0.25, 0.5, 0.75, 1].map(fraction => fraction * yScale);
  } else {
    yScale = niceCeil(Math.max(underMax, overMax, 1) * 1.08);
    swing = hasOverspend ? plotH / 2 : plotH;
    zeroY = hasOverspend ? top + plotH / 2 : top + plotH;
    ticks = hasOverspend
        ? [1, 0.5, 0, -0.5, -1].map(fraction => fraction * yScale)
        : [0, 0.25, 0.5, 0.75, 1].map(fraction => fraction * yScale);
  }

  const yFor = value => zeroY - (value / yScale) * swing;
  const xCenter = index => left + ((index + 0.5) / series.length) * plotW;

  const svg = svgNode('svg', {
    viewBox: `0 0 ${W} ${H}`,
    role: 'img',
    'aria-label': totalView
        ? 'Bar chart of total spending: one bar per point, with a dashed budget line and an average spending line'
        : 'Bar chart of budget position: bars above the baseline are under budget and bars below it are over budget',
  });

  const tickLabel = value => (value === 0 ? '$0'
      : value < 0 ? `-${compactMoney(-value)}` : compactMoney(value));

  for (const value of ticks) {
    const y = yFor(value);
    svg.appendChild(svgNode('line', {
      x1: left, y1: y, x2: W - right, y2: y,
      class: value === 0 ? 'chart-zero-line' : 'chart-grid-line',
    }));
    chartText(svg, left - 8, y + 3, tickLabel(value), 'chart-axis-label', 'end');
  }

  // Reference lines behind the bars. The budget line is total-view only: the
  // budget view already compares each bar against the budget, so a line would
  // just repeat the axis.
  if (totalView) {
    // Budget line: where a bar top would sit with nothing spent that point, so
    // the gap from the bar top to this line is that point's spending.
    const budgetValues = series.map(point => num(point.expected));
    if (budgetValues.some(value => value > 0)) {
      const budgetLine = svgNode('polyline', {
        points: series
            .map((point, index) => `${xCenter(index)},${yFor(num(point.expected))}`)
            .join(' '),
        class: 'chart-line',
      });
      const title = svgNode('title');
      const minBudget = Math.min(...budgetValues);
      const maxBudget = Math.max(...budgetValues);
      title.textContent = minBudget === maxBudget
          ? `Budget: ${money.format(maxBudget)} per point`
          : `Budget varies from ${money.format(minBudget)} to ${money.format(maxBudget)} per point`;
      budgetLine.appendChild(title);
      svg.appendChild(budgetLine);
    }

    // Yearly average spending line: the average amount spent per point so far
    // this year, computed by the server from the whole year so it does not
    // swing with the selected period. This chart plots totals directly, so the
    // average is simply a flat line.
    if (yearlyAvg > 0) {
      const avgLine = svgNode('line', {
        x1: left, y1: yFor(yearlyAvg), x2: W - right, y2: yFor(yearlyAvg),
        class: 'chart-line total-avg',
      });
      const avgTitle = svgNode('title');
      avgTitle.textContent =
          `Average: ${money.format(yearlyAvg)} per point · based on this year's spending`;
      avgLine.appendChild(avgTitle);
      svg.appendChild(avgLine);
    }
  } else {
    // Average leftover line: the mean bar position across the whole period.
    // Drawn edge to edge; bars above it spent less than average and bars below
    // it spent more.
    // Keep the average grounded in recorded history; projected points are a
    // forecast, not actual left-over money.
    const actualPoints = series.filter(point => !point.projected);
    const averagePoints = actualPoints.length > 0 ? actualPoints : series;
    const avgRemaining =
        averagePoints.reduce((sum, point) => sum + remainingFor(point), 0) / averagePoints.length;
    const avgLine = svgNode('line', {
      x1: left, y1: yFor(avgRemaining), x2: W - right, y2: yFor(avgRemaining),
      class: 'chart-line avg',
    });
    const avgTitle = svgNode('title');
    avgTitle.textContent = avgRemaining >= 0
        ? `Average: ${money.format(avgRemaining)} left over per point`
        : `Average: ${money.format(-avgRemaining)} over budget per point`;
    avgLine.appendChild(avgTitle);
    svg.appendChild(avgLine);
  }

  const barWidth = Math.max(2, Math.min(34, (plotW / series.length) * 0.62));
  const showValues = series.length <= 12;

  series.forEach((point, index) => {
    if (totalView) {
      // Total expenditures: one neutral bar per point, straight dollar amount.
      const total = num(point.total);
      if (total < 0.005) return;

      const height = Math.max(1, (total / yScale) * swing);
      const barTop = zeroY - height;

      const projected = Boolean(point.projected);
      const bar = svgNode('rect', {
        x: xCenter(index) - barWidth / 2,
        y: barTop,
        width: barWidth,
        height,
        rx: 1,
        class: `chart-bar total${projected ? ' projected' : ''}`,
      });
      const title = svgNode('title');
      title.textContent = projected
          ? `${point.label}: ${money.format(total)} expected from recurring`
          : `${point.label}: ${money.format(total)} spent`;
      bar.appendChild(title);
      svg.appendChild(bar);

      if (showValues) {
        chartText(svg, xCenter(index), barTop - 5,
            `${projected ? '~' : ''}${compactMoney(total)}`, 'chart-value');
      }
      return;
    }

    const total = num(point.total);
    const expected = num(point.expected);
    const remaining = expected - total;
    const projected = Boolean(point.projected);

    // A future point with no recurring forecast has no bar; the axis diamond
    // still tells the person the section is expected rather than actual.
    if (projected && total < 0.005) return;
    if (Math.abs(remaining) < 0.005) return;

    const kind = remaining > 0 ? 'under' : 'over';
    const height = Math.max(1, (Math.abs(remaining) / yScale) * swing);
    const barTop = remaining > 0 ? zeroY - height : zeroY;

    const bar = svgNode('rect', {
      x: xCenter(index) - barWidth / 2,
      y: barTop,
      width: barWidth,
      height,
      rx: 1,
      class: `chart-bar ${kind}${projected ? ' projected' : ''}`,
    });
    const title = svgNode('title');
    const action = projected ? 'expected recurring' : 'spent';
    const budgetWord = projected ? 'expected ' : '';
    title.textContent = remaining > 0
        ? `${point.label}: ${money.format(total)} ${action} · ${money.format(remaining)} ${budgetWord}under budget`
        : `${point.label}: ${money.format(total)} ${action} · ${money.format(-remaining)} ${budgetWord}over budget`;
    bar.appendChild(title);
    svg.appendChild(bar);

    if (showValues) {
      const valueLabel = remaining > 0 ? compactMoney(remaining) : `-${compactMoney(-remaining)}`;
      chartText(svg, xCenter(index),
          remaining > 0 ? barTop - 5 : zeroY + height + 12,
          `${projected ? '~' : ''}${valueLabel}`,
          'chart-value');
    }
  });

  const labelEvery = series.length > 16 ? Math.ceil(series.length / 8) : 1;
  series.forEach((point, index) => {
    if (index % labelEvery !== 0 && index !== series.length - 1) return;
    chartText(svg, xCenter(index), H - 34, point.label, 'chart-label');
  });

  // NOW under the point that contains today, and a small diamond under every
  // future point fed by the recurring forecast. Both live below the axis label
  // so they read as part of the date/month tick, not the bars.
  series.forEach((point, index) => {
    if (point.current) {
      const badgeWidth = 34;
      const badgeHeight = 14;
      const badge = svgNode('rect', {
        x: xCenter(index) - badgeWidth / 2,
        y: H - 24,
        width: badgeWidth,
        height: badgeHeight,
        rx: 7,
        class: 'chart-now-badge',
      });
      const badgeTitle = svgNode('title');
      badgeTitle.textContent = 'Current period';
      badge.appendChild(badgeTitle);
      svg.appendChild(badge);
      chartText(svg, xCenter(index), H - 13, 'NOW', 'chart-now-text');
    } else if (point.projected) {
      const size = 4.5;
      const icon = svgNode('path', {
        d: `M ${xCenter(index)} ${H - 17 - size} L ${xCenter(index) + size} ${H - 17} ` +
           `L ${xCenter(index)} ${H - 17 + size} L ${xCenter(index) - size} ${H - 17} Z`,
        class: 'chart-expected-icon',
      });
      const iconTitle = svgNode('title');
      iconTitle.textContent = 'Expected from recurring transactions';
      icon.appendChild(iconTitle);
      svg.appendChild(icon);
    }
  });

  holder.appendChild(svg);
}

function renderRecurringChart(totals) {
  const holder = document.getElementById('recurringChart');
  const legend = document.getElementById('recurringLegend');
  holder.innerHTML = '';
  legend.innerHTML = '';

  const actual = num(totals.actual);
  const recurring = num(totals.recurring);
  const oneTime = num(totals.oneTime);

  if (actual <= 0) {
    chartEmpty(holder, 'No spending in this period yet.');
    return;
  }

  // The server splits the period five ways. Older payloads (or the offline
  // fallback) have no breakdown, so keep the old recurring/one-time donut.
  const breakdown = totals.breakdown;
  const hasBreakdown = breakdown && typeof breakdown === 'object';
  const allSlices = hasBreakdown
      ? [
          ['Housing', num(breakdown.housing), 'housing'],
          ['Transport', num(breakdown.transport), 'transport'],
          ['Recurring', num(breakdown.recurring), 'recurring'],
          ['Groceries', num(breakdown.groceries), 'groceries'],
          ['One-time', num(breakdown.one_time), 'onetime'],
        ]
      : [
          ['Recurring', recurring, 'recurring'],
          ['One-time', oneTime, 'onetime'],
        ];
  const slices = allSlices.filter(([, amount]) => amount > 0.005);
  const sliceTotal = allSlices.reduce((sum, [, amount]) => sum + amount, 0) || actual;
  // Tiny nonzero slices would round to "0%", so show "<1%" instead.
  const percentText = amount => {
    const rounded = Math.round((amount / sliceTotal) * 100);
    return amount > 0 && rounded === 0 ? '<1%' : `${rounded}%`;
  };
  const cx = 100;
  const cy = 100;
  const radius = 70;
  const circumference = 2 * Math.PI * radius;

  const svg = svgNode('svg', {
    viewBox: '0 0 200 200',
    class: 'donut',
    role: 'img',
    'aria-label': `Spending breakdown: ${slices
        .map(([name, amount]) => `${name} ${percentText(amount)}`)
        .join(', ')}`,
  });
  svg.appendChild(svgNode('circle', { cx, cy, r: radius, class: 'donut-track' }));

  // Each slice is a full circle with a dash pattern, rotated so the first one
  // starts at 12 o'clock; the negative offset skips the slices already drawn.
  let offset = 0;
  for (const [, amount, className] of slices) {
    const fraction = amount / sliceTotal;
    svg.appendChild(svgNode('circle', {
      cx, cy, r: radius,
      class: `donut-slice ${className}`,
      transform: `rotate(-90 ${cx} ${cy})`,
      'stroke-dasharray': `${circumference * fraction} ${circumference}`,
      'stroke-dashoffset': `${-circumference * offset}`,
    }));
    offset += fraction;
  }

  chartText(svg, cx, cy - 2, compactMoney(actual), 'donut-total');
  chartText(svg, cx, cy + 18, 'total spent', 'donut-sub');
  holder.appendChild(svg);

  for (const [name, amount, className] of allSlices) {
    const row = el('div', 'donut-legend-row');
    const label = el('span', 'name');
    label.appendChild(el('i', `dot ${className}`));
    label.appendChild(document.createTextNode(name));
    row.appendChild(label);
    row.appendChild(el('span', '', `${money.format(amount)} · ${percentText(amount)}`));
    legend.appendChild(row);
  }
}

function renderBudgetChart(categories) {
  const holder = document.getElementById('budgetChart');
  holder.innerHTML = '';

  const rows = (Array.isArray(categories) ? categories : [])
      .filter(category => num(category.actual) > 0 || num(category.expected) > 0);

  if (rows.length === 0) {
    chartEmpty(holder, 'Set a monthly budget or add a transaction to compare them here.');
    return;
  }

  const maxValue = Math.max(...rows.map(category => Math.max(num(category.actual), num(category.expected))), 1);

  for (const row of rows) {
    const actual = num(row.actual);
    const expected = num(row.expected);
    const difference = num(row.difference);
    const kind = Math.abs(difference) < 0.005 ? 'flat' : difference > 0 ? 'over' : 'under';

    const wrap = el('div', 'budget-row');
    const head = el('div', 'budget-head');
    head.appendChild(el('span', 'budget-name', row.label || prettyKey(row.bucket)));
    head.appendChild(el('span', `delta ${kind}`, signedMoney(difference)));
    wrap.appendChild(head);

    const track = el('div', 'budget-track');
    const fill = el('div', `budget-fill ${kind}`);
    fill.style.width = `${Math.min(100, (actual / maxValue) * 100)}%`;
    track.appendChild(fill);

    if (expected > 0) {
      const marker = el('div', 'budget-marker');
      marker.style.left = `${Math.min(100, (expected / maxValue) * 100)}%`;
      marker.title = `Budget ${money.format(expected)}`;
      track.appendChild(marker);
    }

    wrap.appendChild(track);

    const meta = el('div', 'budget-meta');
    meta.appendChild(el('span', '', `Spent ${money.format(actual)}`));
    meta.appendChild(el('span', '', `Budget ${money.format(expected)}`));
    wrap.appendChild(meta);

    holder.appendChild(wrap);
  }
}

/* ─────────────────────────────────────────────────
   PLAN LEVERS
   Two monthly sliders under the spending chart. Releasing one writes the
   amount straight into the Big Picture plan (debt_payment / savings), so the
   form, the budget, and the charts all follow.
───────────────────────────────────────────────── */
const LEVER_FIELDS = {
  savings: { category: 'savings', inputId: 'savingsLever', outputId: 'savingsLeverValue' },
  debt: { category: 'debt_payment', inputId: 'debtLever', outputId: 'debtLeverValue' },
};
let leversSaving = false;
let leversQueued = false;

function leverValues() {
  return {
    savings: Math.max(0, num(document.getElementById('savingsLever')?.value)),
    debt: Math.max(0, num(document.getElementById('debtLever')?.value)),
  };
}

function refreshLeverOutputs() {
  const values = leverValues();
  for (const [key, field] of Object.entries(LEVER_FIELDS)) {
    const output = document.getElementById(field.outputId);
    if (output) output.textContent = `${money.format(values[key])} / mo`;
  }
}

function renderPlanSliders(totals) {
  const block = document.getElementById('planLevers');
  if (!block) return;

  const sliders = totals.sliders || {};
  const max = Math.max(0, num(sliders.max));
  const usable = Boolean(sliders.configured) && max > 0;

  block.hidden = false;
  block.classList.toggle('disabled', !usable);

  for (const [key, field] of Object.entries(LEVER_FIELDS)) {
    const input = document.getElementById(field.inputId);
    if (!input) continue;
    input.min = '0';
    input.max = String(max);
    input.step = '1';
    input.disabled = !usable;
    const current = Math.min(max, Math.max(0, num(sliders[key])));
    input.value = String(current);
  }
  refreshLeverOutputs();

  const note = document.getElementById('leverNote');
  if (!note) return;
  note.textContent = usable
      ? `Monthly only. Each slider tops out at ${money.format(max)} per month — half of what is left after tax and fixed bills.`
      : 'Monthly only. Add income and recurring bills on the Big Picture tab to use these sliders.';
}

// The planner is replaced wholesale, so rebuild its entries from what the
// server currently has and swap in the two lever amounts (monthly).
function leverEntries(values) {
  const entries = (state.bigPicture.entries || [])
      .filter(entry => entry.category !== 'debt_payment' && entry.category !== 'savings')
      .map(entry => ({
        category: entry.category,
        amount: num(entry.amount),
        frequency: entry.frequency === 'yearly' ? 'yearly' : 'monthly',
      }));
  if (values.debt > 0) entries.push({ category: 'debt_payment', amount: values.debt, frequency: 'monthly' });
  if (values.savings > 0) entries.push({ category: 'savings', amount: values.savings, frequency: 'monthly' });
  return entries;
}

// Put the saved amounts into the Big Picture form too. Other unsaved drafts in
// that form are left alone.
function syncLeverFields(values) {
  for (const [key, field] of Object.entries(LEVER_FIELDS)) {
    const definition = BIG_PICTURE_FIELDS.find(entry => entry.category === field.category);
    if (!definition) continue;
    const input = document.getElementById(definition.inputId);
    const frequency = document.getElementById(definition.frequencyId);
    if (input) input.value = values[key] > 0 ? values[key].toFixed(2) : '';
    setFrequencyValue(frequency, 'monthly');
  }
  updateBigPictureSummary();
}

async function savePlanLevers() {
  const inputs = Object.values(LEVER_FIELDS).map(field => document.getElementById(field.inputId));
  if (inputs.some(input => input && input.disabled)) return;
  if (leversSaving) {
    leversQueued = true;
    return;
  }

  const values = leverValues();
  const status = document.getElementById('statsStatus');
  leversSaving = true;
  clearStatus(status);

  try {
    const result = await api(CONFIG.bigPictureEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ entries: leverEntries(values) }),
    });

    if (!result.ok) {
      showStatus(status, 'error', result.data.error || 'Could not update the plan.');
      return;
    }

    applyProfile(result.data, {
      preserveMonthlyDrafts: true,
      preserveBigPictureDrafts: true,
    });
    syncLeverFields(values);
    clearLoadWarning();
    await loadStats();
  } catch (_) {
    showStatus(status, 'error', 'Could not reach the server. Is it running?');
  } finally {
    leversSaving = false;
    if (leversQueued) {
      leversQueued = false;
      savePlanLevers();
    }
  }
}

function renderStatsSummary(totals) {
  const holder = document.getElementById('statsSummary');
  holder.innerHTML = '';

  const actual = num(totals.actual);
  const expected = num(totals.expected);
  const difference = num(totals.difference);
  const kind = Math.abs(difference) < 0.005 ? 'flat' : difference > 0 ? 'over' : 'under';
  const count = Number(totals.transactionCount) || 0;

  const cards = [
    {
      label: 'Total spent',
      value: money.format(actual),
      sub: `${count} transaction${count === 1 ? '' : 's'} this period`,
      cls: '',
    },
    {
      label: 'Budget',
      value: money.format(expected),
      sub: totals.budgetSource === 'big_picture'
          ? (num(totals.tax) > 0
              ? `Big Picture, after ${totals.taxEstimated ? 'estimated ' : ''}${money.format(num(totals.tax))} tax`
              : 'From the Big Picture plan')
          : expected > 0 ? 'From the monthly setup' : 'Set a budget in Big Picture',
      cls: '',
    },
    {
      label: kind === 'over' ? 'Over budget' : kind === 'under' ? 'Under budget' : 'On budget',
      value: signedMoney(difference),
      sub: 'Actual minus budget',
      cls: kind,
    },
    {
      label: 'Recurring',
      value: `${Math.round(num(totals.recurringShare) * 100)}%`,
      sub: `${money.format(num(totals.recurring))} recurring`,
      cls: '',
    },
  ];

  for (const card of cards) {
    const node = el('div', `stat-card ${card.cls}`.trim());
    node.appendChild(el('span', 'stat-label', card.label));
    node.appendChild(el('span', 'stat-value', card.value));
    node.appendChild(el('span', 'stat-sub', card.sub));
    holder.appendChild(node);
  }
}

function renderStats(data) {
  const totals = data.totals || {};
  const range = data.range || {};
  document.getElementById('statsRange').textContent = range.label
      ? `${range.label} · ${periodWord(data.period)} view`
      : `${periodWord(data.period)} view`;

  renderStatsSummary(totals);
  renderSpendingChart(data.series, num(totals.yearlyAverage));
  renderPlanSliders(totals);
  renderRecurringChart(totals);
  renderBudgetChart(data.categories);
}

async function loadStats() {
  const status = document.getElementById('statsStatus');
  const request = ++state.statsRequest;
  clearStatus(status);

  try {
    const result = await api(`${CONFIG.statsEndpoint}?period=${encodeURIComponent(state.statsPeriod)}`);
    if (request !== state.statsRequest) return;

    if (!result.ok) {
      showStatus(status, 'error', result.data.error || 'Could not load spending stats.');
      return;
    }

    state.stats = result.data;
    setMode(result.data.mode);
    renderStats(result.data);
  } catch (_) {
    if (request !== state.statsRequest) return;
    showStatus(status, 'error', 'Could not reach the server for spending stats. Is it running?');
  }
}

function setStatsPeriod(period) {
  state.statsPeriod = ['week', 'month', 'six', 'year'].includes(period) ? period : 'month';
  document.querySelectorAll('.period-btn:not(.chart-view-btn)').forEach(button => {
    button.classList.toggle('active', button.dataset.period === state.statsPeriod);
  });
  loadStats();
}

// Switch the spending chart between the budget-position view (bars of +/−)
// and the plain total-expenditures view. Re-renders the chart from the stats
// already loaded, so no extra request is needed.
function setChartView(view) {
  state.chartView = view === 'total' ? 'total' : 'budget';
  const totalViewState = state.chartView === 'total';

  document.querySelectorAll('.chart-view-btn').forEach(button => {
    const active = button.dataset.chartView === state.chartView;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  });

  const title = document.getElementById('spendingChartTitle');
  if (title) title.textContent = totalViewState ? 'Total spending' : 'Spending vs budget';
  const budgetLegend = document.getElementById('chartLegendBudget');
  const totalLegend = document.getElementById('chartLegendTotal');
  if (budgetLegend) budgetLegend.hidden = totalViewState;
  if (totalLegend) totalLegend.hidden = !totalViewState;

  if (state.stats) {
    renderSpendingChart(state.stats.series, num(state.stats.totals?.yearlyAverage));
  }
}

/* ─────────────────────────────────────────────────
   RENDERING — PROFILE + TRANSACTIONS
───────────────────────────────────────────────── */
function renderProfile() {
  const profile = state.profile || {};
  const bigPicture = state.bigPicture || {};
  const bigPictureTotals = bigPicture.totals || {};
  const bigPictureBudget = bigPictureTotals.configured
      ? money.format(num(bigPictureTotals.budget))
      : 'Not set';
  const tax = num(bigPictureTotals.tax);
  const taxText = tax > 0
      ? `${money.format(tax)} / mo (${bigPictureTotals.tax_estimated ? 'estimated' : 'custom'})`
      : 'Not set';

  // Signed in: this is the person's own profile. Otherwise the shared demo.
  const account = state.account;
  document.getElementById('profileName').textContent = account
    ? account.name
    : (profile.display_name || 'Prototype profile');
  document.getElementById('profileEmail').textContent = account
    ? account.email
    : 'Shared demo profile. Log in to keep your own budget.';
  for (const note of document.querySelectorAll('.prototype-note, .mode-note')) {
    note.style.display = account ? 'none' : '';
  }

  const list = document.getElementById('profileList');
  list.innerHTML = '';

  const rows = [
    ['Mode', account ? 'Your account' : 'Shared demo'],
    ['Big Picture budget', bigPictureBudget],
    ['Tax', taxText],
    ['Expected per month', money.format(num(profile.total_monthly))],
    ['Actual this month', money.format(num(profile.actual_month))],
    ['Transactions this month', String(Number(profile.transaction_count) || 0)],
    ['Categories set', `${Number(profile.category_count) || 0} of ${state.buckets.length}`],
    ['Last updated', formatWhen(profile.updated_at)],
  ];

  for (const [key, value] of rows) {
    const li = el('li');
    li.appendChild(el('span', 'k', key));
    li.appendChild(el('span', 'v', value));
    list.appendChild(li);
  }

  document.getElementById('profileCard').hidden = false;
}

/* ─────────────────────────────────────────────────
   RENDERING — ADVICE
──────────────────────────────────────────────── */
// The advice card sits above the tabs. The server computes it from the
// profile's recent spending history plus the necessity weights in
// expense_weight.json, so it survives tab and period switches.
function renderAdvice() {
  const card = document.getElementById('adviceCard');
  const advice = state.advice;

  if (!advice || !advice.headline) {
    card.hidden = true;
    return;
  }

  document.getElementById('adviceHeadline').textContent = advice.headline;
  document.getElementById('adviceDetail').textContent = advice.detail || '';

  const note = document.getElementById('adviceNote');
  note.textContent = advice.necessity || '';
  note.hidden = !advice.necessity;

  card.classList.remove('good', 'mixed', 'warning');
  if (['good', 'mixed', 'warning'].includes(advice.tone)) {
    card.classList.add(advice.tone);
  }
  card.hidden = false;
}

function renderTransactions() {
  const list = document.getElementById('transactionsList');
  list.innerHTML = '';

  if (state.transactions.length === 0) {
    list.appendChild(el('li', 'empty-note', 'No transactions yet. Use the Add transaction button and they will show up here.'));
    document.getElementById('transactionsCard').hidden = false;
    return;
  }

  for (const t of state.transactions) {
    const li = el('li', 'history-item');

    const head = el('div', 'history-window');
    head.appendChild(el('span', 'when',
        `${formatDate(t.spent_on)} · ${categoryLabel(t.category, t.bucket)}`));
    head.appendChild(el('span', 'total', money.format(num(t.amount))));
    li.appendChild(head);

    const lines = el('div', 'history-lines transaction-meta');
    const noteWrap = el('span', 'tx-note-wrap');
    noteWrap.appendChild(el('span', 'tx-note', t.note || 'No note'));
    if (t.recurring) noteWrap.appendChild(el('span', 'recurring-badge', 'Recurring'));
    lines.appendChild(noteWrap);
    const remove = el('button', 'btn-remove', 'Remove');
    remove.type = 'button';
    remove.dataset.removeTransaction = t.id;
    lines.appendChild(remove);
    li.appendChild(lines);

    list.appendChild(li);
  }

  document.getElementById('transactionsCard').hidden = false;
}

/* ─────────────────────────────────────────────────
   RENDERING — TRANSACTION CATEGORY PICKER
───────────────────────────────────────────────── */
function transactionCategories() {
  const groups = [];
  for (const bucket of state.buckets) {
    const fields = Array.isArray(bucket.detailFields) ? bucket.detailFields : [];
    const items = fields.length
        ? fields.map(key => ({ key, label: DETAIL_LABELS[key] || prettyKey(key) }))
        : [{ key: bucket.bucket, label: bucket.label }];
    groups.push({ bucket, items });
  }
  return groups;
}

function renderTransactionCategories() {
  const select = document.getElementById('transactionCategory');
  const previous = select.value;
  select.innerHTML = '';

  const placeholder = document.createElement('option');
  placeholder.value = '';
  placeholder.textContent = 'Choose a category';
  placeholder.disabled = true;
  placeholder.selected = true;
  select.appendChild(placeholder);

  for (const group of transactionCategories()) {
    const optgroup = document.createElement('optgroup');
    optgroup.label = group.bucket.label;

    for (const item of group.items) {
      const option = document.createElement('option');
      option.value = item.key;
      option.dataset.bucket = group.bucket.bucket;
      option.textContent = item.label;
      optgroup.appendChild(option);
    }

    select.appendChild(optgroup);
  }

  if (previous && Array.from(select.options).some(option => option.value === previous)) {
    select.value = previous;
  }
}

function selectedTransactionCategory() {
  const select = document.getElementById('transactionCategory');
  const option = select.selectedOptions[0];
  return {
    category: select.value,
    bucket: option ? option.dataset.bucket || '' : '',
    label: option ? option.textContent : '',
  };
}

function updateTransactionHint() {
  const selected = selectedTransactionCategory();
  const amount = num(document.getElementById('transactionAmount').value);
  const date = document.getElementById('transactionDate').value;
  const hint = document.getElementById('transactionHint');

  if (!selected.category) {
    hint.textContent = 'Choose a category and enter an amount.';
    return;
  }

  hint.textContent = amount > 0
      ? `Adds ${money.format(amount)} to ${selected.label}${date ? ` on ${formatDate(date)}` : ''}.`
      : `Pick an amount for ${selected.label}.`;
}

/* ─────────────────────────────────────────────────
   RENDERING — MONTHLY SETUP
───────────────────────────────────────────────── */
// Unsaved monthly inputs survive a transaction add/remove so switching tabs
// in the middle of a setup edit doesn't quietly throw the edit away.
function captureMonthlyDrafts() {
  const drafts = new Map();
  for (const tr of document.querySelectorAll('#monthlyBody tr')) {
    const input = tr.querySelector('.monthly-input');
    const frequency = tr.querySelector('.monthly-freq');
    if (!input || !frequency) continue;
    drafts.set(tr.dataset.bucket, { amount: input.value, frequency: frequency.value });
  }
  return drafts;
}

function normalizeMonthly(monthly, buckets, drafts = null) {
  const byBucket = new Map((Array.isArray(monthly) ? monthly : []).map(m => [m.bucket, m]));

  return buckets.map(bucket => {
    const row = byBucket.get(bucket.bucket) || {};
    const draft = drafts ? drafts.get(bucket.bucket) : null;
    return {
      bucket: bucket.bucket,
      label: row.label || bucket.label,
      categories: row.categories || bucket.categories || [],
      weight: row.weight ?? bucket.weight ?? 0,
      expected: draft ? num(draft.amount) : num(row.expected),
      frequency: draft ? draft.frequency : (row.frequency || 'monthly'),
      expectedMonthly: num(row.expectedMonthly),
      actual: num(row.actual),
      transactionCount: Number(row.transactionCount) || 0,
      detail: row.detail || {},
      updated_at: row.updated_at || null,
    };
  });
}

function renderMonthly() {
  const body = document.getElementById('monthlyBody');
  body.innerHTML = '';

  for (const row of state.monthly) {
    const tr = el('tr');
    tr.dataset.bucket = row.bucket;
    tr.dataset.actual = String(row.actual);

    const nameCell = el('td');
    nameCell.appendChild(el('span', 'plan-name', row.label));
    if (row.transactionCount > 0) {
      nameCell.appendChild(el('span', 'plan-cats',
          `${row.transactionCount} transaction${row.transactionCount === 1 ? '' : 's'} this month`));
    }
    tr.appendChild(nameCell);

    const expectedCell = el('td', 'num');
    const amount = document.createElement('input');
    amount.type = 'number';
    amount.className = 'monthly-input';
    amount.min = '0';
    amount.step = '0.01';
    amount.inputMode = 'decimal';
    amount.placeholder = '0.00';
    amount.value = row.expected > 0 ? row.expected.toFixed(2) : '';
    amount.setAttribute('aria-label', `${row.label} expected monthly amount`);
    expectedCell.appendChild(amount);
    tr.appendChild(expectedCell);

    const frequencyCell = el('td');
    const frequency = document.createElement('select');
    frequency.className = 'monthly-freq';
    frequency.setAttribute('aria-label', `${row.label} frequency`);
    for (const [value, label] of FREQUENCIES) {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = label;
      frequency.appendChild(option);
    }
    frequency.value = MONTHLY_MULTIPLIER[row.frequency] ? row.frequency : 'monthly';
    frequencyCell.appendChild(frequency);
    tr.appendChild(frequencyCell);

    const actualCell = el('td', 'num actual-value', money.format(row.actual));
    actualCell.title = 'Actual spending this month';
    tr.appendChild(actualCell);

    const diffCell = el('td', 'num delta-cell');
    tr.appendChild(diffCell);

    body.appendChild(tr);
  }

  updateMonthlyTotals();
}

function monthlyTotals() {
  const rows = Array.from(document.querySelectorAll('#monthlyBody tr'));
  let expected = 0;
  let actual = 0;
  let count = 0;

  for (const tr of rows) {
    const amount = num(tr.querySelector('.monthly-input').value);
    const frequency = tr.querySelector('.monthly-freq').value;
    expected += amount * (MONTHLY_MULTIPLIER[frequency] ?? 1);
    actual += num(tr.dataset.actual);
    if (amount > 0) count += 1;
  }

  return { rows, expected, actual, count };
}

function updateMonthlyRow(tr) {
  const amount = num(tr.querySelector('.monthly-input').value);
  const frequency = tr.querySelector('.monthly-freq').value;
  const expectedMonthly = amount * (MONTHLY_MULTIPLIER[frequency] ?? 1);
  const actual = num(tr.dataset.actual);
  const cell = tr.querySelector('.delta-cell');

  cell.innerHTML = '';
  cell.className = 'num delta-cell';

  if (amount <= 0) {
    cell.textContent = '—';
    return;
  }

  const difference = actual - expectedMonthly;
  const kind = Math.abs(difference) < 0.005 ? 'flat' : (difference > 0 ? 'over' : 'under');
  const badge = el('span', `delta ${kind}`, signedMoney(difference));
  badge.title = 'Actual minus expected for this month';
  cell.appendChild(badge);
}

function updateMonthlyTotals() {
  const { rows, expected, actual, count } = monthlyTotals();

  document.getElementById('monthlyTotals').textContent =
      `Expected ${money.format(expected)} / month · Actual ${money.format(actual)} this month`;
  document.getElementById('monthlyHint').textContent =
      count ? `${count} of ${rows.length} categories set` : 'No expected amounts yet';

  for (const tr of rows) updateMonthlyRow(tr);
}

/* ─────────────────────────────────────────────────
   RENDERING — BIG PICTURE
 ───────────────────────────────────────────────── */
function bigPictureEntry(category) {
  const entries = Array.isArray(state.bigPicture?.entries) ? state.bigPicture.entries : [];
  return entries.find(entry => entry.category === category) || null;
}

// Live estimate for the tax row while income is being edited. The server does
// the same arithmetic when the profile is loaded or saved; the shared tax.js
// keeps the two from drifting.
function estimateMonthlyTax(monthlyIncome) {
  if (window.H2MTax && state.taxRates) {
    return window.H2MTax.estimateMonthlyTax(state.taxRates, monthlyIncome).monthly;
  }
  return num(state.bigPicture?.totals?.estimated_tax);
}

// The Monthly/Yearly picker is a two-button switch rather than a <select>, so
// read and write its value through these helpers.
function frequencyValue(node) {
  return node?.dataset.value === 'yearly' ? 'yearly' : 'monthly';
}

function setFrequencyValue(node, value) {
  if (!node) return;
  const next = value === 'yearly' ? 'yearly' : 'monthly';
  node.dataset.value = next;
  for (const button of node.querySelectorAll('.freq-switch-btn')) {
    const active = button.dataset.freq === next;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  }
}

function monthlyValueOf(category) {
  const field = BIG_PICTURE_FIELDS.find(entry => entry.category === category);
  if (!field) return 0;
  const amount = num(document.getElementById(field.inputId)?.value);
  const frequency = frequencyValue(document.getElementById(field.frequencyId));
  return amount * (MONTHLY_MULTIPLIER[frequency] ?? 1);
}

// Unsaved planner inputs survive a transaction add/remove, just like the
// monthly setup drafts.
function captureBigPictureDrafts() {
  const drafts = new Map();
  for (const field of BIG_PICTURE_FIELDS) {
    const input = document.getElementById(field.inputId);
    const frequency = document.getElementById(field.frequencyId);
    if (!input || !frequency) continue;
    drafts.set(field.category, { amount: input.value, frequency: frequencyValue(frequency) });
  }
  return drafts;
}

function renderBigPicture(drafts = null) {
  // A fresh payload resets the tax state. Preserved drafts keep the person's
  // unsaved tax edit (and its dirty flag) across transaction adds/removes.
  if (!drafts) {
    state.taxEstimated = !bigPictureEntry('tax');
    state.taxDirty = false;
  }

  for (const field of BIG_PICTURE_FIELDS) {
    const input = document.getElementById(field.inputId);
    const frequency = document.getElementById(field.frequencyId);
    if (!input || !frequency) continue;

    const entry = bigPictureEntry(field.category);
    const draft = drafts ? drafts.get(field.category) : null;

    let amount = draft ? num(draft.amount) : num(entry?.amount);
    let freqValue = draft
        ? draft.frequency
        : (entry?.frequency === 'yearly' ? 'yearly' : 'monthly');

    // No saved tax row means the server is estimating it. Show that estimate
    // as a normal monthly amount until the person edits the row.
    if (field.category === 'tax' && !draft && !entry) {
      amount = num(state.bigPicture?.totals?.estimated_tax);
      freqValue = 'monthly';
    }

    input.value = amount > 0 ? amount.toFixed(2) : '';
    setFrequencyValue(frequency, freqValue);
  }

  updateBigPictureSummary();
}

function bigPictureFormValues() {
  const values = {};
  for (const field of BIG_PICTURE_FIELDS) {
    const input = document.getElementById(field.inputId);
    const frequency = document.getElementById(field.frequencyId);
    const amount = Math.max(0, num(input?.value));
    const freq = frequencyValue(frequency);
    values[field.category] = {
      amount,
      frequency: freq,
      monthly: amount * (MONTHLY_MULTIPLIER[freq] ?? 1),
    };
  }
  return values;
}

function updateBigPictureSummary() {
  // While the tax row is still on the estimate, keep it in step with income as
  // the person types. Once edited, the number is theirs and stays put.
  if (state.taxEstimated && !state.taxDirty) {
    const estimate = estimateMonthlyTax(monthlyValueOf('income'));
    const taxInput = document.getElementById('bigPictureTax');
    if (taxInput) taxInput.value = estimate > 0 ? estimate.toFixed(2) : '';
  }

  const values = bigPictureFormValues();

  for (const field of BIG_PICTURE_FIELDS) {
    const monthly = document.getElementById(field.monthlyId);
    if (monthly) monthly.textContent = `${money.format(values[field.category].monthly)} / mo`;
  }

  const income = values.income.monthly;
  const tax = values.tax.monthly;
  const recurring =
      values.debt_payment.monthly +
      values.schooling.monthly +
      values.insurance_health.monthly +
      values.insurance_home.monthly +
      values.insurance_auto.monthly +
      values.insurance_other.monthly;
  const savings = values.savings.monthly;
  const budget = income - tax - recurring - savings;

  document.getElementById('bigPictureIncomeValue').textContent = money.format(income);
  document.getElementById('bigPictureTaxValue').textContent = money.format(tax);
  document.getElementById('bigPictureRecurringValue').textContent = money.format(recurring);
  document.getElementById('bigPictureSavingsValue').textContent = money.format(savings);
  document.getElementById('bigPictureBudgetValue').textContent = money.format(budget);

  const estimated = state.taxEstimated && !state.taxDirty;
  document.getElementById('bigPictureTaxSource').textContent =
      estimated ? 'estimated from income' : 'custom amount';
  const taxBadge = document.getElementById('bigPictureTaxBadge');
  if (taxBadge) taxBadge.textContent = estimated ? 'estimated' : 'custom';

  const taxNote = document.getElementById('bigPictureTaxNote');
  if (taxNote) {
    taxNote.textContent = estimated
        ? 'Estimated from your income'
        : 'Custom amount — clear it or use “Use estimate” to go back';
  }

  const resetTax = document.getElementById('resetTaxBtn');
  if (resetTax) resetTax.hidden = estimated;

  const budgetCard = document.getElementById('bigPictureBudgetCard');
  budgetCard.classList.toggle('over', budget < -0.005);

  const formula = document.getElementById('bigPictureFormula');
  const hint = document.getElementById('bigPictureHint');

  if (income <= 0 && tax <= 0 && recurring <= 0 && savings <= 0) {
    formula.className = 'big-picture-formula';
    formula.textContent = 'Enter income to calculate the monthly budget.';
    hint.textContent = 'No planner amounts yet';
    return;
  }

  if (budget < -0.005) {
    formula.className = 'big-picture-formula negative';
    formula.textContent =
        `${money.format(income)} income − ${money.format(tax)} tax − ` +
        `${money.format(recurring)} recurring payments − ${money.format(savings)} savings = ` +
        `${money.format(budget)} budget. ` +
        'That is over income, so the Stats tab treats the budget as $0 until this is balanced.';
    hint.textContent = 'Budget is over income';
    return;
  }

  formula.className = 'big-picture-formula';
  formula.textContent =
      `${money.format(income)} income − ${money.format(tax)} tax − ` +
      `${money.format(recurring)} recurring payments − ${money.format(savings)} savings = ` +
      `${money.format(budget)} budget per month.`;
  hint.textContent = 'This budget drives the Stats tab';
}

/* ─────────────────────────────────────────────────
   APPLYING A PAYLOAD
───────────────────────────────────────────────── */
function fallbackPayload() {
  return {
    profile: {
      key: 'prototype',
      display_name: 'Prototype profile',
      category_count: 0,
      total_monthly: '0.00',
      actual_month: '0.00',
      transaction_count: 0,
      updated_at: null,
    },
    buckets: FALLBACK_BUCKETS,
    monthly: [],
    big_picture: {
      entries: [],
      totals: {
        income: 0, tax: 0, tax_estimated: true, tax_source: 'estimated', estimated_tax: 0,
        debt_payment: 0, schooling: 0, insurance: 0,
        insurance_health: 0, insurance_home: 0, insurance_auto: 0, insurance_other: 0,
        recurring: 0, savings: 0, budget: 0, configured: false,
      },
    },
    advice: null,
    tax_rates: null,
    transactions: [],
  };
}

// 'mongo' normally, 'demo' when the server fell back to the workbook. The
// banner is shown whenever the last response said demo, including a mid-session
// fallback noticed by the stats request.
function setMode(mode) {
  state.mode = mode === 'demo' ? 'demo' : 'mongo';
  const banner = document.getElementById('demoBanner');
  if (banner) banner.hidden = state.mode !== 'demo';
}

function applyProfile(data, options = {}) {
  const drafts = options.preserveMonthlyDrafts ? captureMonthlyDrafts() : null;
  const bigPictureDrafts = options.preserveBigPictureDrafts ? captureBigPictureDrafts() : null;

  state.profile = data.profile || {};
  state.account = data.account || null;
  setMode(data.mode);
  state.buckets = Array.isArray(data.buckets) && data.buckets.length ? data.buckets : FALLBACK_BUCKETS;
  state.monthly = normalizeMonthly(data.monthly, state.buckets, drafts);
  state.bigPicture = data.big_picture || { entries: [], totals: {} };
  state.taxRates = data.tax_rates || state.taxRates;
  state.transactions = Array.isArray(data.transactions) ? data.transactions : [];
  state.advice = data.advice || null;

  renderProfile();
  renderAdvice();
  renderTransactions();
  renderMonthly();
  renderBigPicture(bigPictureDrafts);

  if (document.getElementById('transactionCategory').options.length === 0) {
    renderTransactionCategories();
  }
  if (!document.getElementById('transactionDate').value) {
    document.getElementById('transactionDate').value = todayString();
  }
  updateTransactionHint();
}

/* ─────────────────────────────────────────────────
   TABS
───────────────────────────────────────────────── */
function showPanel(name) {
  for (const panel of ['stats', 'bigPicture', 'monthly']) {
    const active = panel === name;
    const section = document.getElementById(`${panel}Panel`);
    const tab = document.getElementById(`${panel}Tab`);
    if (section) section.hidden = !active;
    if (tab) {
      tab.classList.toggle('active', active);
      tab.setAttribute('aria-selected', String(active));
    }
  }

  if (name === 'stats') loadStats();
}

document.querySelectorAll('.option-tab').forEach(tab => {
  tab.addEventListener('click', () => showPanel(tab.dataset.panel));
});

/* ─────────────────────────────────────────────────
   ADD TRANSACTION MODAL
───────────────────────────────────────────────── */
const transactionModal = document.getElementById('transactionModal');

function openTransactionModal() {
  transactionModal.hidden = false;
  updateTransactionHint();
  document.getElementById('transactionCategory').focus();
}

function closeTransactionModal() {
  transactionModal.hidden = true;
  // Hand focus back to the button that opened it, without scrolling the page.
  document.getElementById('addTransactionBtn')?.focus({ preventScroll: true });
}

document.getElementById('addTransactionBtn').addEventListener('click', openTransactionModal);
document.getElementById('closeTransactionModal').addEventListener('click', closeTransactionModal);

// A click on the dark backdrop (not on the card itself) dismisses the modal.
transactionModal.addEventListener('mousedown', (event) => {
  if (event.target === transactionModal) closeTransactionModal();
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !transactionModal.hidden) closeTransactionModal();
});

document.querySelectorAll('.period-btn:not(.chart-view-btn)').forEach(button => {
  button.addEventListener('click', () => setStatsPeriod(button.dataset.period));
});

document.querySelectorAll('.chart-view-btn').forEach(button => {
  button.addEventListener('click', () => setChartView(button.dataset.chartView));
});

// Plan levers: the labels follow while dragging, and letting go saves the plan.
for (const field of Object.values(LEVER_FIELDS)) {
  const input = document.getElementById(field.inputId);
  if (!input) continue;
  input.addEventListener('input', refreshLeverOutputs);
  input.addEventListener('change', () => {
    refreshLeverOutputs();
    savePlanLevers();
  });
}

/* ─────────────────────────────────────────────────
   TRANSACTION FORM
───────────────────────────────────────────────── */
document.getElementById('transactionDate').value = todayString();
document.getElementById('transactionCategory').addEventListener('change', updateTransactionHint);
document.getElementById('transactionAmount').addEventListener('input', updateTransactionHint);
document.getElementById('transactionDate').addEventListener('change', updateTransactionHint);

document.getElementById('transactionForm').addEventListener('submit', async (event) => {
  event.preventDefault();

  const status = document.getElementById('transactionStatus');
  clearStatus(status);

  const selected = selectedTransactionCategory();
  const amount = num(document.getElementById('transactionAmount').value);
  const spentOn = document.getElementById('transactionDate').value || todayString();
  const note = document.getElementById('transactionNote').value.trim();
  const recurring = document.getElementById('transactionRecurring').checked;

  if (!selected.category || !selected.bucket) {
    showStatus(status, 'error', 'Pick a category first.');
    return;
  }

  if (!(amount > 0)) {
    showStatus(status, 'error', 'Enter an amount greater than zero.');
    return;
  }

  const button = document.getElementById('transactionBtn');
  button.disabled = true;

  try {
    const result = await api(CONFIG.transactionEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        category: selected.category,
        bucket: selected.bucket,
        amount,
        spent_on: spentOn,
        note,
        recurring,
      }),
    });

    if (!result.ok) {
      showStatus(status, 'error', result.data.error || 'Could not save that transaction.');
      return;
    }

    applyProfile(result.data, { preserveMonthlyDrafts: true, preserveBigPictureDrafts: true });
    clearLoadWarning();
    document.getElementById('transactionAmount').value = '';
    document.getElementById('transactionNote').value = '';
    document.getElementById('transactionRecurring').checked = false;
    updateTransactionHint();
    clearStatus(status);
    closeTransactionModal();
    // The modal's own status line is hidden once it closes, so the confirmation
    // lands on the page-level status above the tabs instead.
    showStatus(document.getElementById('loadStatus'), 'success',
        `${money.format(amount)} added to ${selected.label}.`);
    loadStats();
  } catch (_) {
    showStatus(status, 'error', 'Could not reach the server. Is it running?');
  } finally {
    button.disabled = false;
  }
});

// One listener handles every Remove button, including the ones rendered after
// an add.
document.getElementById('transactionsList').addEventListener('click', async (event) => {
  const target = event.target;
  const button = target instanceof Element ? target.closest('[data-remove-transaction]') : null;
  if (!button) return;

  const status = document.getElementById('transactionStatus');
  const id = button.dataset.removeTransaction;
  clearStatus(status);
  button.disabled = true;

  try {
    const result = await api(CONFIG.removeTransactionEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ transaction_id: id }),
    });

    if (!result.ok) {
      showStatus(status, 'error', result.data.error || 'Could not remove that transaction.');
      return;
    }

    applyProfile(result.data, { preserveMonthlyDrafts: true, preserveBigPictureDrafts: true });
    clearLoadWarning();
    showStatus(status, 'success', 'Transaction removed.');
    loadStats();
  } catch (_) {
    showStatus(status, 'error', 'Could not reach the server. Is it running?');
  } finally {
    button.disabled = false;
  }
});

/* ─────────────────────────────────────────────────
   MONTHLY SETUP
───────────────────────────────────────────────── */
document.getElementById('monthlyBody').addEventListener('input', (event) => {
  const target = event.target;
  if (target instanceof Element && target.matches('.monthly-input, .monthly-freq')) {
    updateMonthlyTotals();
  }
});

document.getElementById('monthlyBody').addEventListener('change', (event) => {
  const target = event.target;
  if (target instanceof Element && target.matches('.monthly-input, .monthly-freq')) {
    updateMonthlyTotals();
  }
});

document.getElementById('saveMonthlyBtn').addEventListener('click', async () => {
  const status = document.getElementById('monthlyStatus');
  const button = document.getElementById('saveMonthlyBtn');
  clearStatus(status);

  const entries = [];
  for (const tr of document.querySelectorAll('#monthlyBody tr')) {
    const amount = num(tr.querySelector('.monthly-input').value);
    if (!(amount > 0)) continue;
    entries.push({
      bucket: tr.dataset.bucket,
      amount,
      frequency: tr.querySelector('.monthly-freq').value,
    });
  }

  button.disabled = true;

  try {
    const result = await api(CONFIG.monthlySetupEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ entries }),
    });

    if (!result.ok) {
      showStatus(status, 'error', result.data.error || 'Could not save the monthly setup.');
      return;
    }

    applyProfile(result.data, { preserveBigPictureDrafts: true });
    clearLoadWarning();
    showStatus(status, 'success', 'Monthly setup saved.');
    loadStats();
  } catch (_) {
    showStatus(status, 'error', 'Could not reach the server. Is it running?');
  } finally {
    button.disabled = false;
  }
});

/* ─────────────────────────────────────────────────
   START
───────────────────────────────────────────────── */
/* ─────────────────────────────────────────────────
   BIG PICTURE
 ───────────────────────────────────────────────── */
for (const eventName of ['input', 'change']) {
  document.getElementById('bigPictureForm').addEventListener(eventName, (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (!target.matches('[data-big-category]')) return;

    // Editing the tax row counts as an override, so the income estimate stops
    // overwriting it.
    if (target.matches('[data-big-category="tax"]')) state.taxDirty = true;
    updateBigPictureSummary();
  });
}

// Clicking either side of a Monthly/Yearly switch carries the amount over to
// the new timeframe, so the money itself stays put: $1,000 monthly becomes
// $12,000 yearly, and switching back lands on $1,000 again.
document.getElementById('bigPictureForm').addEventListener('click', (event) => {
  const target = event.target;
  const button = target instanceof Element ? target.closest('.freq-switch-btn') : null;
  if (!button) return;
  const control = button.closest('[data-big-frequency]');
  if (!control) return;

  const category = control.dataset.bigFrequency;
  const previous = frequencyValue(control);
  const next = button.dataset.freq === 'yearly' ? 'yearly' : 'monthly';
  if (next === previous) return;

  const field = BIG_PICTURE_FIELDS.find(entry => entry.category === category);
  if (field) {
    const input = document.getElementById(field.inputId);
    const monthly = num(input?.value) * (MONTHLY_MULTIPLIER[previous] ?? 1);
    if (input) {
      input.value = monthly > 0 ? (monthly / (MONTHLY_MULTIPLIER[next] ?? 1)).toFixed(2) : '';
    }
  }

  setFrequencyValue(control, next);
  if (category === 'tax') state.taxDirty = true;
  updateBigPictureSummary();
});

document.getElementById('resetTaxBtn').addEventListener('click', () => {
  const estimate = estimateMonthlyTax(monthlyValueOf('income'));
  const taxInput = document.getElementById('bigPictureTax');
  const taxFrequency = document.getElementById('bigPictureTaxFreq');
  if (taxInput) taxInput.value = estimate > 0 ? estimate.toFixed(2) : '';
  setFrequencyValue(taxFrequency, 'monthly');
  state.taxDirty = false;
  state.taxEstimated = true;
  updateBigPictureSummary();
});

document.getElementById('bigPictureForm').addEventListener('submit', async (event) => {
  event.preventDefault();

  const status = document.getElementById('bigPictureStatus');
  const button = document.getElementById('saveBigPictureBtn');
  clearStatus(status);

  const values = bigPictureFormValues();
  const entries = [];
  for (const field of BIG_PICTURE_FIELDS) {
    const value = values[field.category];
    if (!(value.amount > 0)) continue;
    // Leave an untouched estimate out of the save so the server keeps deriving
    // it from income. A saved row is a custom override, and edits are sent.
    if (field.category === 'tax' && state.taxEstimated && !state.taxDirty) continue;
    entries.push({
      category: field.category,
      amount: value.amount,
      frequency: value.frequency,
    });
  }

  button.disabled = true;

  try {
    const result = await api(CONFIG.bigPictureEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ entries }),
    });

    if (!result.ok) {
      showStatus(status, 'error', result.data.error || 'Could not save the Big Picture.');
      return;
    }

    applyProfile(result.data, { preserveMonthlyDrafts: true });
    clearLoadWarning();
    showStatus(status, 'success', 'Big Picture saved. The Stats tab now uses this budget.');
    loadStats();
  } catch (_) {
    showStatus(status, 'error', 'Could not reach the server. Is it running?');
  } finally {
    button.disabled = false;
  }
});

async function init() {
  const loading = document.getElementById('loadingState');
  const content = document.getElementById('dashContent');
  const loadStatus = document.getElementById('loadStatus');

  try {
    const result = await api(CONFIG.profileEndpoint);
    if (!result.ok) {
      throw new Error(result.data.error || 'Could not load the prototype profile.');
    }
    applyProfile(result.data);
  } catch (err) {
    // Keep the dashboard usable even when the profile API is down. The forms
    // stay visible with empty fallback categories, and saving reports its own
    // error instead of hiding the page behind a generic error card.
    applyProfile(fallbackPayload());
    showStatus(loadStatus, 'error',
        'The saved profile could not load. The forms are still visible, but saving will fail until the server is running.');
    console.error(err);
  } finally {
    loading.hidden = true;
    content.hidden = false;
  }

  loadStats();
}

init();