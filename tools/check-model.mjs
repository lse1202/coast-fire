// node tools/check-model.mjs
// Re-derives the regression anchors in CLAUDE.md and sweeps the slider extremes
// for non-finite output. Exits non-zero on any failure.

import { scenario, fmt, report, HTML, session } from './harness.mjs';

let ok = true;

console.log('\nRegression anchors (shipped defaults)');
const DEFAULTS = { cur: 25, ret: 65, inv: 10000, mon: 1000, rate: 5, net: 3000, swr: 3.5, wtax: 14 };
const { p, c } = scenario(DEFAULTS);

const anchors = [
  ['independence target', Math.round(p.tgt), 1177353],
  ['coast number today', Math.round(c.coastNow), 167238],
  ['balance at retirement', Math.round(c.finalBal), 1552924],
  ['crossover age (×10)', Math.round(c.cross * 10), 460],
  ['required monthly', Math.round(c.reqMonthly), 747],
];
for (const [name, got, want] of anchors) {
  ok = report(name, got === want, `got ${fmt(got)}, expected ${fmt(want)}`) && ok;
}

console.log('\nEdge cases — every figure must be finite');
const cases = {
  'minimum span (54→55)': { ...DEFAULTS, cur: 54, ret: 55 },
  'no pot, no savings': { ...DEFAULTS, inv: 0, mon: 0 },
  'big pot, no savings': { ...DEFAULTS, inv: 600000, mon: 0 },
  'already coasting': { ...DEFAULTS, inv: 300000 },
  'max tax, min SWR': { cur: 18, ret: 70, inv: 0, mon: 5000, rate: 2, net: 8000, swr: 2.5, wtax: 20 },
  'zero tax, max SWR': { ...DEFAULTS, wtax: 0, swr: 5 },
  'min return': { ...DEFAULTS, rate: 2 },
  'max return': { ...DEFAULTS, rate: 8 },
  'max spend': { ...DEFAULTS, net: 8000 },
  'min spend': { ...DEFAULTS, net: 1000 },
};
for (const [name, inp] of Object.entries(cases)) {
  const { p, c } = scenario(inp);
  const vals = [p.tgt, p.gross, c.coastNow, c.finalBal, c.reqMonthly];
  const finite = vals.every(Number.isFinite);
  const crossOk = c.cross === null || Number.isFinite(c.cross);
  ok = report(name, finite && crossOk,
    `tgt ${fmt(p.tgt)} · coast ${fmt(c.coastNow)} · final ${fmt(c.finalBal)} · cross ${c.cross === null ? '—' : c.cross.toFixed(1)}`) && ok;
}

console.log('\nInvariants');
{
  const { p, c } = scenario(DEFAULTS);
  ok = report('coast number below target', c.coastNow < p.tgt) && ok;
  ok = report('threshold at retirement equals target',
    Math.abs(c.series.at(-1).thr - p.tgt) < 1) && ok;
  ok = report('balance path is non-decreasing',
    c.series.every((d, i) => i === 0 || d.bal >= c.series[i - 1].bal)) && ok;
}
{
  // retirement age must never be allowed to sit at or below current age
  const { p } = scenario({ ...DEFAULTS, cur: 55, ret: 40 });
  ok = report('age clamp holds (cur 55, ret forced to 40)', p.ret > p.cur, `ret=${p.ret}`) && ok;
}
{
  // Saving more can never delay the crossover. cross === null means "never
  // reaches it", which has to sort as infinity, not compare as null.
  const at = (mon) => scenario({ ...DEFAULTS, mon }).c.cross ?? Infinity;
  const monotone = [0, 250, 500, 1000, 2000, 5000].map(at);
  ok = report('more saving ⇒ crossover never later',
    monotone.every((v, i) => i === 0 || v <= monotone[i - 1]),
    monotone.map((v) => (v === Infinity ? 'never' : v.toFixed(1))).join(' → ')) && ok;
}
{
  // A higher target can never bring the crossover forward.
  const at = (net) => scenario({ ...DEFAULTS, net }).c.cross ?? Infinity;
  const spends = [1000, 2000, 3000, 4000, 6000].map(at);
  ok = report('higher spending ⇒ crossover never earlier',
    spends.every((v, i) => i === 0 || v >= spends[i - 1]),
    spends.map((v) => (v === Infinity ? 'never' : v.toFixed(1))).join(' → ')) && ok;
}

console.log('\nMaintain vs deplete mode');
{
  const perp = scenario({ ...DEFAULTS, maintainDef: 'perpetuity' });
  ok = report('perpetuity target', Math.round(perp.p.tgt) === 846301,
    `got ${fmt(perp.p.tgt)}, expected ${fmt(846301)}`) && ok;

  const dep = scenario({ ...DEFAULTS, mode: 'deplete', planAge: 90 });
  ok = report('deplete target', Math.round(dep.p.tgt) === 596386,
    `got ${fmt(dep.p.tgt)}, expected ${fmt(596386)}`) && ok;
  ok = report('deplete coast number', Math.round(dep.c.coastNow) === 84714,
    `got ${fmt(dep.c.coastNow)}, expected ${fmt(84714)}`) && ok;
  ok = report('deplete required monthly', Math.round(dep.c.reqMonthly) === 355,
    `got ${fmt(dep.c.reqMonthly)}, expected ${fmt(355)}`) && ok;

  const maint = scenario(DEFAULTS);
  ok = report('finalBal unchanged by mode (accumulation phase is decoupled)',
    Math.round(dep.c.finalBal) === Math.round(maint.c.finalBal),
    `deplete ${fmt(dep.c.finalBal)} vs maintain ${fmt(maint.c.finalBal)}`) && ok;

  // Annuity self-check: draining p.tgt itself (not finalBal) forward n years
  // at the drawdown formula must land within a cent of zero — this is the
  // identity the deplete target formula is derived from.
  const { p, c } = dep;
  const n = p.planAge - p.ret;
  let bal = p.tgt;
  for (let i = 0; i < n; i++) bal = bal * (1 + c.r) - p.grossEff;  // monthly spending, in advance
  ok = report('deplete target drains to ~0 at plan-until age', Math.abs(bal) < 0.01, `residual ${bal.toExponential(2)}`) && ok;

  const depLow = scenario({ ...DEFAULTS, mode: 'deplete', planAge: 90, mon: 100 });
  ok = report('early run-out is finite and inside (ret, planAge)',
    Number.isFinite(depLow.c.runOutAge) && depLow.c.runOutAge > DEFAULTS.ret && depLow.c.runOutAge < 90,
    `runOutAge ${depLow.c.runOutAge?.toFixed(1)}`) && ok;

  // Perpetuity vs SWR direction: swrTarget = gross*100/swr, perpetuityTarget =
  // gross*100/rate, so swrTarget > perpetuityTarget iff rate > swr. Sweep
  // both directions since the UI ranges (swr 2.5-5, rate 2-8) overlap.
  const dirCases = [
    { swr: 3.5, rate: 5 },   // rate > swr
    { swr: 4.5, rate: 2.5 }, // swr > rate
    { swr: 3, rate: 3 },     // equal
  ];
  const dirOk = dirCases.every(({ swr, rate }) => {
    const swrT = scenario({ ...DEFAULTS, swr, rate, maintainDef: 'swr' }).p.tgt;
    const perpT = scenario({ ...DEFAULTS, swr, rate, maintainDef: 'perpetuity' }).p.tgt;
    return (swrT > perpT) === (rate > swr) || (swrT === perpT) === (rate === swr);
  });
  ok = report('perpetuity vs SWR target direction holds both ways', dirOk) && ok;

  // Deplete target must always sit below the perpetuity target at the same
  // rate, for any finite plan-until age (annuity-PV approaches but never
  // reaches the perpetuity value as planAge -> infinity).
  const planAges = [DEFAULTS.ret + 1, 90, 105];
  const belowPerp = planAges.every((planAge) => {
    const depT = scenario({ ...DEFAULTS, mode: 'deplete', planAge }).p.tgt;
    const perpT = scenario({ ...DEFAULTS, maintainDef: 'perpetuity' }).p.tgt;
    return depT < perpT;
  });
  ok = report('deplete target always below perpetuity target', belowPerp) && ok;
}

console.log('\nMaintain/deplete edge cases — every figure must be finite');
const modeCases = {
  'plan until ret+1 (minimum horizon)': { ...DEFAULTS, mode: 'deplete', planAge: DEFAULTS.ret + 1 },
  'plan until 105, ret 40 (widest domain)': { ...DEFAULTS, mode: 'deplete', ret: 40, planAge: 105 },
  'deplete, min return': { ...DEFAULTS, mode: 'deplete', planAge: 90, rate: 2 },
  'deplete, max return': { ...DEFAULTS, mode: 'deplete', planAge: 90, rate: 8 },
  'perpetuity, min return': { ...DEFAULTS, maintainDef: 'perpetuity', rate: 2 },
  'perpetuity, max return': { ...DEFAULTS, maintainDef: 'perpetuity', rate: 8 },
};
for (const [name, inp] of Object.entries(modeCases)) {
  const { p, c } = scenario(inp);
  const vals = [p.tgt, p.gross, c.coastNow, c.finalBal, c.reqMonthly, ...c.drawdown.map((d) => d.bal)];
  const finite = vals.every(Number.isFinite);
  const runOutOk = c.runOutAge === null || Number.isFinite(c.runOutAge);
  ok = report(name, finite && runOutOk,
    `tgt ${fmt(p.tgt)} · coast ${fmt(c.coastNow)} · final ${fmt(c.finalBal)} · runOut ${c.runOutAge === null ? '—' : c.runOutAge.toFixed(1)}`) && ok;
}

console.log('\nStaged savings mode');
{
  // Consistency invariant: a uniform staged plan (every stage the same
  // amount as some flat rate, durations summing to >= years-to-retirement)
  // must reproduce flat mode exactly. This is the generalization proof —
  // it doesn't depend on any hand-derived number.
  const FLAT_MON = 1200;
  const flat = scenario({ ...DEFAULTS, mon: FLAT_MON });
  const staged = scenario({ ...DEFAULTS, savingsMode: 'staged', stageCount: 3,
    stage1Amt: FLAT_MON, stage1Dur: 15, stage2Amt: FLAT_MON, stage2Dur: 15, stage3Amt: FLAT_MON });
  ok = report('uniform staged plan matches flat mode exactly',
    Math.round(staged.c.finalBal) === Math.round(flat.c.finalBal) &&
    Math.abs(staged.c.coastNow - flat.c.coastNow) < 1 &&
    Math.abs(staged.c.cross - flat.c.cross) < 0.01,
    `finalBal ${fmt(staged.c.finalBal)} vs ${fmt(flat.c.finalBal)}`) && ok;

  // Concrete regression anchor, captured from an actual run (never hand-derived).
  const anchor = scenario({ ...DEFAULTS, savingsMode: 'staged', stageCount: 3,
    stage1Amt: 500, stage1Dur: 10, stage2Amt: 1500, stage2Dur: 15, stage3Amt: 3000 });
  // The target used to be identical in flat and staged mode, because no target
  // formula read `stages`. That invariant is gone on purpose: the tax rate is
  // now derived from the gain share, and a staged plan that pays in more
  // principal has less taxable gain, so it is taxed less and needs less.
  // The relationship, not the old equality, is what gets pinned.
  const flatRef = scenario(DEFAULTS);
  ok = report('staged plan pays in more principal, so a smaller share is gain',
    anchor.p.gainShare < flatRef.p.gainShare,
    `${anchor.p.gainShare.toFixed(4)} vs ${flatRef.p.gainShare.toFixed(4)}`) && ok;
  ok = report('...so its derived rate and target come out lower',
    anchor.p.wtax < flatRef.p.wtax && anchor.p.tgt < flatRef.p.tgt,
    `${anchor.p.wtax.toFixed(2)}% vs ${flatRef.p.wtax.toFixed(2)}%`) && ok;
  ok = report('staged target', Math.round(anchor.p.tgt) === 1148426, `got ${fmt(anchor.p.tgt)}`) && ok;
  ok = report('staged required monthly', Math.round(anchor.c.reqMonthly) === 727,
    `got ${fmt(anchor.c.reqMonthly)}`) && ok;
  ok = report('staged balance at retirement', Math.round(anchor.c.finalBal) === 2024275,
    `got ${fmt(anchor.c.finalBal)}, expected ${fmt(2024275)}`) && ok;
  ok = report('staged crossover age (×100)', Math.round(anchor.c.cross * 100) === 4793,
    `got ${Math.round(anchor.c.cross * 100)}, expected 4793`) && ok;
}

console.log('\nStaged savings edge cases — every figure must be finite');
const stagedCases = {
  'stageCount=5, minimum span (54→55)': { ...DEFAULTS, cur: 54, ret: 55, savingsMode: 'staged', stageCount: 5,
    stage1Amt: 500, stage1Dur: 1, stage2Amt: 1000, stage2Dur: 1, stage3Amt: 1500, stage3Dur: 1, stage4Amt: 2000, stage4Dur: 1, stage5Amt: 2500 },
  'durations sum far beyond horizon': { ...DEFAULTS, savingsMode: 'staged', stageCount: 2, stage1Amt: 1000, stage1Dur: 40, stage2Amt: 5000 },
  'all-zero staged amounts': { ...DEFAULTS, savingsMode: 'staged', stageCount: 2, stage1Amt: 0, stage1Dur: 10, stage2Amt: 0 },
  'stageCount=5 full ramp': { ...DEFAULTS, savingsMode: 'staged', stageCount: 5,
    stage1Amt: 0, stage1Dur: 5, stage2Amt: 500, stage2Dur: 10, stage3Amt: 1500, stage3Dur: 10, stage4Amt: 3000, stage4Dur: 5, stage5Amt: 5000 },
};
for (const [name, inp] of Object.entries(stagedCases)) {
  const { p, c } = scenario(inp);
  const vals = [p.tgt, p.gross, c.coastNow, c.finalBal, c.reqMonthly];
  const finite = vals.every(Number.isFinite);
  const crossOk = c.cross === null || Number.isFinite(c.cross);
  ok = report(name, finite && crossOk,
    `tgt ${fmt(p.tgt)} · coast ${fmt(c.coastNow)} · final ${fmt(c.finalBal)} · cross ${c.cross === null ? '—' : c.cross.toFixed(1)}`) && ok;
}
{
  // Raising an early stage's amount (holding everything else fixed) must
  // never make the crossover age later — same pattern as the existing
  // flat-mode "more saving ⇒ crossover never later" invariant.
  const at = (stage1Amt) => scenario({ ...DEFAULTS, savingsMode: 'staged', stageCount: 2, stage1Amt, stage1Dur: 20, stage2Amt: 1000 }).c.cross ?? Infinity;
  const monotone = [0, 500, 1000, 2000, 5000].map(at);
  ok = report('raising an early stage amount ⇒ crossover never later',
    monotone.every((v, i) => i === 0 || v <= monotone[i - 1]),
    monotone.map((v) => (v === Infinity ? 'never' : v.toFixed(1))).join(' → ')) && ok;
}

console.log('\nContributed line (pure running sum, no compounding)');
{
  const { p, c } = scenario(DEFAULTS);
  ok = report('contributed starts at invested-today', c.series[0].contributed === p.inv) && ok;
  ok = report('contributed is non-decreasing',
    c.series.every((d, i) => i === 0 || d.contributed >= c.series[i - 1].contributed)) && ok;
  ok = report('balance never below contributed (r>=2% floor, contributions>=0)',
    c.series.every((d) => d.bal >= d.contributed - 1e-9)) && ok;
  ok = report('contributed at retirement matches inv + flat annual sum',
    Math.abs(c.series.at(-1).contributed - (p.inv + p.mon * 12 * c.years)) < 1,
    `got ${fmt(c.series.at(-1).contributed)}`) && ok;
}
{
  const dep = scenario({ ...DEFAULTS, mode: 'deplete', planAge: 90 });
  ok = report('contributed stays flat through drawdown',
    dep.c.drawdown.every((d) => d.contributed === dep.c.series.at(-1).contributed)) && ok;
}
{
  const FLAT_MON = 1200;
  const flat = scenario({ ...DEFAULTS, mon: FLAT_MON });
  const staged = scenario({ ...DEFAULTS, savingsMode: 'staged', stageCount: 3,
    stage1Amt: FLAT_MON, stage1Dur: 15, stage2Amt: FLAT_MON, stage2Dur: 15, stage3Amt: FLAT_MON });
  ok = report('uniform staged plan matches flat mode contributed exactly',
    Math.round(staged.c.series.at(-1).contributed) === Math.round(flat.c.series.at(-1).contributed)) && ok;
}

// Input handling: read() is the only place ages are rounded and ordered, and
// it must do so without writing back into the input elements — a box rewritten
// mid-keystroke cannot be typed into. scenario() calls the page's own update(),
// so a regression that reintroduces the write-back shows up as a changed box.
console.log('\nInput handling (rounding + non-destructive clamp)');
{
  const frac = scenario({ ...DEFAULTS, cur: '25.5' });
  ok = report('fractional age is rounded', frac.p.cur === 26, `got ${frac.p.cur}`) && ok;
  ok = report('series ends exactly at retirement age',
    frac.c.series.at(-1).age === frac.p.ret, `${frac.c.series.at(-1).age} vs ${frac.p.ret}`) && ok;
  ok = report('coast line reaches the target at retirement',
    Math.abs(frac.c.series.at(-1).thr - frac.p.tgt) < 1e-6) && ok;

  const half = scenario({ ...DEFAULTS, ret: '64.5' });
  ok = report('fractional retirement age is rounded too', half.p.ret === 65, `got ${half.p.ret}`) && ok;
  ok = report('whole number of accumulation years', Number.isInteger(half.c.years)) && ok;
}
{
  const low = scenario({ ...DEFAULTS, ret: 3 });
  ok = report('retirement below current age clamps in the model',
    low.p.ret === low.p.cur + 1, `ret ${low.p.ret}, cur ${low.p.cur}`) && ok;
  ok = report('...without rewriting the box being typed into',
    low.els.ret.value === '3', `box reads "${low.els.ret.value}"`) && ok;

  const blank = scenario({ ...DEFAULTS, ret: '' });
  ok = report('cleared retirement box still yields a valid pair',
    blank.p.ret === blank.p.cur + 1 && blank.els.ret.value === '') && ok;

  const plan = scenario({ ...DEFAULTS, mode: 'deplete', ret: 65, planAge: 40 });
  ok = report('plan-until age clamps above retirement',
    plan.p.planAge === plan.p.ret + 1, `got ${plan.p.planAge}`) && ok;
}
{
  // min/max on an <input type=number> are validation hints, not constraints:
  // .value returns whatever was typed, so read() has to do the clamping.
  const negMon = scenario({ ...DEFAULTS, mon: -500 });
  ok = report('negative monthly saving clamps to zero', negMon.p.mon === 0) && ok;
  ok = report('...so the balance line never goes below the axis',
    negMon.c.series.every((d) => d.bal >= 0)) && ok;

  const negInv = scenario({ ...DEFAULTS, inv: -50000 });
  ok = report('negative invested-today clamps to zero', negInv.p.inv === 0) && ok;

  const negAge = scenario({ ...DEFAULTS, cur: -10 });
  ok = report('negative current age clamps to zero', negAge.p.cur === 0) && ok;

  const blankInv = scenario({ ...DEFAULTS, inv: '' });
  ok = report('empty money box reads as zero, not NaN',
    blankInv.p.inv === 0 && Number.isFinite(blankInv.c.finalBal)) && ok;
}
{
  const old = scenario({ ...DEFAULTS, cur: 500 });
  ok = report('absurd current age clamps below the ceiling',
    old.p.cur === 118, `got ${old.p.cur}`) && ok;
  ok = report('...leaving room for retirement under it',
    old.p.ret === 119 && old.p.ret <= 120, `ret ${old.p.ret}`) && ok;

  const oldDep = scenario({ ...DEFAULTS, mode: 'deplete', cur: 500, ret: 500, planAge: 500 });
  ok = report('the whole age chain stays ordered and capped',
    oldDep.p.cur < oldDep.p.ret && oldDep.p.ret < oldDep.p.planAge && oldDep.p.planAge <= 120,
    `${oldDep.p.cur} < ${oldDep.p.ret} < ${oldDep.p.planAge}`) && ok;
  ok = report('...and still produces finite figures',
    [oldDep.p.tgt, oldDep.c.coastNow, oldDep.c.finalBal, oldDep.c.reqMonthly].every(Number.isFinite)) && ok;
}

// Markup contract. These read index.html as text rather than through the DOM
// shim, because what they assert is in the markup, not the model: a control
// with no accessible name is invisible to a screen reader however correctly
// it computes. Layout-dependent behaviour (the chart tooltip's viewport
// clamp) can't be checked here — there is no layout engine — and is verified
// in a browser instead.
console.log('\nMarkup contract (accessible names, chip state, link previews)');
{
  const ids = (re) => [...HTML.matchAll(re)].map((m) => m[1]);
  const labelled = new Set(ids(/<label[^>]*\sfor="(\w+)"/g));
  const selfNamed = new Set(ids(/<input[^>]*id="(\w+)"[^>]*aria-label=/g));

  const controls = [...HTML.matchAll(/<input[^>]*type="(range|number)"[^>]*id="(\w+)"[^>]*>/g)]
    .map((m) => m[2])
    .filter((id) => id !== 'gatePw');
  const unnamed = controls.filter((id) => !labelled.has(id) && !selfNamed.has(id));
  ok = report('every slider and number box has an accessible name',
    unnamed.length === 0, unnamed.length ? `missing: ${unnamed.join(', ')}` : `${controls.length} controls`) && ok;

  const groups = [...HTML.matchAll(/<div class="chips" id="(\w+)"([^>]*)>/g)];
  ok = report('every chip group is a named group',
    groups.length === 7 && groups.every(([, , attrs]) =>
      /role="group"/.test(attrs) && /aria-label(ledby)?="/.test(attrs)),
    `${groups.length} groups`) && ok;

  const targets = ids(/aria-labelledby="(\w+)"/g);
  ok = report('every aria-labelledby points at an id that exists',
    targets.length > 0 && targets.every((t) => HTML.includes(`id="${t}"`)),
    `${targets.length} references`) && ok;

  const chips = (HTML.match(/<button class="chip"/g) || []).length;
  const pressed = (HTML.match(/<button class="chip" aria-pressed="/g) || []).length;
  ok = report('every chip ships with aria-pressed', chips > 0 && chips === pressed,
    `${pressed}/${chips}`) && ok;

  ok = report('chart hover is wired for touch as well as mouse',
    HTML.includes("'touchstart'") && HTML.includes("'touchmove'") && HTML.includes("'touchend'")) && ok;
}
{
  const og = /<meta property="og:url" content="(https:\/\/[^"]+)">/.exec(HTML);
  ok = report('og:url is a real absolute URL', !!og, og ? og[1] : 'missing or relative') && ok;
  ok = report('no CANONICAL_URL placeholder left behind', !HTML.includes('CANONICAL_URL')) && ok;
  const card = /<meta name="twitter:card" content="([^"]+)">/.exec(HTML);
  const hasImage = /^\s*<meta property="og:image"/m.test(HTML);
  ok = report('twitter:card matches whether an og:image exists',
    !!card && (hasImage ? card[1] === 'summary_large_image' : card[1] === 'summary'),
    `card=${card && card[1]}, image=${hasImage}`) && ok;
}

// The derived-target caption and the legend both describe what the model did.
// Both used to be written for maintain/SWR mode only and stayed that way in
// the other two, describing a formula that produced a different number from
// the one shown beside them.
console.log('\nCaption and legend track the active mode');
{
  // scenario() hands back the SAME element objects every call, so the text has
  // to be snapshotted per run — reading .els afterwards shows the last mode only.
  const snap = (inp) => {
    const { p, c, els } = scenario(inp);
    return { p, c,
      calc: els.derivedCalc.textContent,
      warn: els.derivedWarn.textContent,
      legendBal: els.legendBal.textContent,
      legendTgt: els.legendTgt.textContent,
      implied: (p.gross / p.tgt) * 100 };
  };

  const swr = snap(DEFAULTS);
  ok = report('SWR caption divides by the withdrawal rate', swr.calc.includes('\u00f7 3.5%')) && ok;
  ok = report('SWR mode implies exactly the rate on the slider',
    Math.abs(swr.implied - swr.p.swr) < 1e-9, `${swr.implied.toFixed(3)}%`) && ok;
  ok = report('...so no over-draw note is shown', swr.warn === '', `note: "${swr.warn}"`) && ok;

  const perp = snap({ ...DEFAULTS, maintainDef: 'perpetuity' });
  ok = report('perpetuity caption names the real return, not the SWR',
    perp.calc.includes('real return') && !perp.calc.includes('\u00f7 3.5%')) && ok;
  // The cash you draw is below r, because spending monthly in advance means
  // the portfolio never earns a full year on the money: implied = r/drawFactor.
  ok = report('perpetuity implied cash rate = r / drawFactor',
    Math.abs(perp.implied - perp.p.rate/perp.p.drawFactor) < 1e-9,
    `${perp.implied.toFixed(3)}% vs r=${perp.p.rate}%`) && ok;
  ok = report('perpetuity note explains the missing margin',
    perp.warn.includes('perpetuity spends the entire real return')) && ok;

  const dep = snap({ ...DEFAULTS, mode: 'deplete', planAge: 95 });
  ok = report('deplete caption names the horizon, not a division',
    dep.calc.includes('for 30 years') && !dep.calc.includes('\u00f7'), dep.calc) && ok;
  ok = report('deplete implied rate is well above the SWR slider',
    dep.implied > dep.p.swr * 1.5, `${dep.implied.toFixed(2)}% vs ${dep.p.swr}%`) && ok;
  ok = report('deplete shows the over-draw note',
    dep.warn.includes(`${dep.implied.toFixed(1)}%`) && dep.warn.includes('above the 3.5%'),
    dep.warn.slice(0, 60)) && ok;

  // the implied rate must invert back to whatever target the mode produced
  for (const [name, sc] of [['SWR', swr], ['perpetuity', perp], ['deplete', dep]]) {
    ok = report(`${name}: implied rate inverts back to the target`,
      Math.abs(sc.p.gross / (sc.implied / 100) - sc.p.tgt) < 1e-6) && ok;
  }

  ok = report('legend renames the balance line in deplete mode',
    dep.legendBal.includes('drawing down') && swr.legendBal === 'Balance if you keep saving',
    `deplete: "${dep.legendBal}"`) && ok;
  ok = report('legend qualifies the target line in deplete mode',
    dep.legendTgt === 'Target at retirement' && swr.legendTgt === 'Target') && ok;
}

// Intra-year timing. The series steps a year at a time but money moves
// monthly, so contributions and withdrawals are scaled by two factors. These
// are meant to be EXACT, not approximations — the check is a month-by-month
// simulation, which is the only thing that can tell the difference.
console.log('\nMonthly timing is exact, not approximated');
{
  for (const inp of [
    { ...DEFAULTS },
    { ...DEFAULTS, rate: 2 },
    { ...DEFAULTS, rate: 8, cur: 30, ret: 55, inv: 50000, mon: 2000 },
  ]) {
    const { p, c } = scenario(inp);
    const r = p.rate/100, m = Math.pow(1+r,1/12)-1, N = p.ret-p.cur;
    const tag = `r=${p.rate}%`;

    ok = report(`${tag}: (1+m)^12 === 1+r`, Math.abs(Math.pow(1+m,12)-(1+r)) < 1e-12) && ok;

    // contribute at the end of each month for the whole accumulation span
    let b = p.inv;
    for (let i=0;i<N*12;i++) b = b*(1+m) + p.mon;
    ok = report(`${tag}: balance matches monthly investing`,
      Math.abs(c.finalBal - b) < 1e-6*b, `${fmt(c.finalBal)} vs ${fmt(b)}`) && ok;

    // the required monthly must land on the target under that same simulation
    if (c.reqMonthly > 0) {
      let q = p.inv;
      for (let i=0;i<N*12;i++) q = q*(1+m) + c.reqMonthly;
      ok = report(`${tag}: reqMonthly lands on the target`,
        Math.abs(q - p.tgt) < 1e-6*p.tgt) && ok;
    }

    // spend gross/12 at the START of each month: the target must hit zero
    const dep = scenario({ ...inp, mode:'deplete', planAge: Math.min(105, p.ret+30) });
    const n = dep.p.planAge - dep.p.ret;
    let t = dep.p.tgt;
    for (let i=0;i<n*12;i++) t = (t - dep.p.gross/12)*(1+m);
    ok = report(`${tag}: deplete target drains to zero, month by month`,
      Math.abs(t) < 1e-6*dep.p.tgt, `residual ${t.toExponential(2)}`) && ok;

    // a perpetuity must hold its balance indefinitely under monthly spending
    const per = scenario({ ...inp, maintainDef:'perpetuity' });
    let v = per.p.tgt;
    for (let i=0;i<12*50;i++) v = (v - per.p.gross/12)*(1+m);
    ok = report(`${tag}: perpetuity holds its balance for 50 years`,
      Math.abs(v - per.p.tgt) < 1e-6*per.p.tgt, `${fmt(v)} vs ${fmt(per.p.tgt)}`) && ok;
  }

  // the SWR target is a definition, not a cash-flow simulation: it must NOT
  // pick up the timing adjustment, or it stops meaning "x% of the pot".
  const swr = scenario(DEFAULTS);
  ok = report('SWR target stays gross/SWR, unscaled',
    Math.abs(swr.p.tgt - swr.p.gross/(swr.p.swr/100)) < 1e-9) && ok;
  ok = report('...while the drawdown modes do pick it up',
    swr.p.grossEff > swr.p.gross && Math.abs(swr.p.grossEff/swr.p.gross - swr.p.drawFactor) < 1e-12,
    `drawFactor ${swr.p.drawFactor.toFixed(6)}`) && ok;
  ok = report('contributed line is principal only, never scaled',
    Math.abs(swr.c.series.at(-1).contributed - (swr.p.inv + swr.p.mon*12*swr.c.years)) < 1e-9) && ok;
}

// Country tax presets. These are data, not behaviour, so the checks are about
// shape and completeness: a missing member state, or a country whose regime
// does not fit the model and says nothing about it, is a quiet wrong answer
// for whoever lives there.
//
// Everything goes through countryByCode(), the accessor render() uses. The
// table itself is a `const`, which in a vm context is a lexical binding and
// never a property of the context object — exposing it just for the test
// would mean putting `var` into a file that uses `const` throughout.
const EURO_AREA = ['AT','BE','BG','CY','DE','EE','ES','FI','FR','GR','HR','IE',
                   'IT','LT','LU','LV','MT','NL','PT','SI','SK'];
console.log('\nCountry table');
{
  const { ctx } = session();
  const by = ctx.countryByCode || (() => undefined);
  const entries = EURO_AREA.map(code => by(code)).filter(Boolean);

  const missing = EURO_AREA.filter(code => { const c = by(code); return !c || c.code !== code; });
  ok = report('every euro-area member resolves to its own entry', missing.length === 0,
    missing.length ? `missing: ${missing.join(', ')}` : '21/21') && ok;
  ok = report('every rate is a plausible fraction',
    entries.length === 21 && entries.every(c => c.headline >= 0 && c.headline <= 0.6 &&
      c.equityExemption >= 0 && c.equityExemption < 1)) && ok;
  ok = report('every entry has a name and names its source',
    entries.length === 21 && entries.every(c =>
      typeof c.name === 'string' && c.name.length > 2 &&
      typeof c.source === 'string' && c.source.length > 2)) && ok;
  ok = report('Germany carries the Teilfreistellung',
    (c => !!c && Math.abs(c.headline - 0.26375) < 1e-9 && Math.abs(c.equityExemption - 0.30) < 1e-9)(by('DE'))) && ok;

  // Countries whose regime does not fit a single withdrawal rate must say so.
    // LV's 28.5% is 25.5% plus a high-income surcharge, the same construction
  // as FR's 34% and FI's 34% — so it owes the reader the same explanation.
  const needCaveat = ['NL','ES','FI','SI','SK','GR','BE','PT','LU','CY','MT','IE','LV','FR'];
  const silent = needCaveat.filter(code => { const c = by(code); return !c || typeof c.caveat !== 'string' || c.caveat.length < 20; });
  ok = report('every country whose regime does not fit carries a caveat', silent.length === 0,
    silent.length ? `silent: ${silent.join(', ')}` : `${needCaveat.length} caveats`) && ok;
  ok = report('NL caveat names the deemed-return problem',
    (c => !!c && /deemed/i.test(c.caveat || ''))(by('NL'))) && ok;

  ok = report('unknown code falls back to Germany', (by('ZZ') || {}).code === 'DE') && ok;
  const asOf = /const CHECKED_AS_OF = '(\d{4}-\d{2}-\d{2})'/.exec(HTML);
  ok = report('the table carries an ISO as-of date', !!asOf, asOf ? asOf[1] : 'absent') && ok;
}

// The withdrawal rate is no longer typed blind: it is the selected country's
// headline rate applied to the gain share of the user's own plan, since only
// the gain portion of a withdrawal is taxable.
console.log('\nDerived tax rate');
{
  const de = scenario({ ...DEFAULTS, country: 'DE' });
  ok = report('gain share matches 1 - contributed/balance',
    Math.abs(de.p.gainShare - (1 - de.c.series.at(-1).contributed / de.c.finalBal)) < 1e-12,
    de.p.gainShare.toFixed(5)) && ok;
  ok = report('Germany derives ~12.64%', Math.abs(de.p.wtax - 12.64) < 0.02, `${de.p.wtax.toFixed(2)}%`) && ok;
  ok = report('derivation is headline x (1-exemption) x gainShare',
    Math.abs(de.p.wtax/100 - 0.26375 * 0.70 * de.p.gainShare) < 1e-12) && ok;

  // Review Focus 1: a 0% country must not divide by zero
  const mt = scenario({ ...DEFAULTS, country: 'MT' });
  ok = report('zero-tax country derives 0 and gross equals net',
    mt.p.wtax === 0 && Math.abs(mt.p.gross - mt.p.annualNet) < 1e-9,
    `wtax ${mt.p.wtax}, gross ${Math.round(mt.p.gross)} vs net ${Math.round(mt.p.annualNet)}`) && ok;

  // Review Focus 2: an empty plan makes balance and contributed both zero, so
  // an unguarded 1 - 0/0 is NaN and poisons every figure downstream.
  const empty = scenario({ ...DEFAULTS, inv: 0, mon: 0 });
  ok = report('empty plan yields a finite gain share and tax',
    Number.isFinite(empty.p.gainShare) && Number.isFinite(empty.p.wtax) &&
    Number.isFinite(empty.p.tgt) && Number.isFinite(empty.c.coastNow),
    `gainShare ${empty.p.gainShare}, wtax ${empty.p.wtax}`) && ok;

  // Non-circularity. If this ever fails, the tax rate has leaked into the
  // accumulation path and the whole derivation is invalid.
  ok = report('balance path is independent of the tax rate',
    Math.abs(mt.c.finalBal - de.c.finalBal) < 1e-9 &&
    Math.abs(mt.c.series.at(-1).contributed - de.c.series.at(-1).contributed) < 1e-9,
    `${Math.round(mt.c.finalBal)} vs ${Math.round(de.c.finalBal)}`) && ok;
  ok = report('...but the target is not', mt.p.tgt < de.p.tgt,
    `MT ${Math.round(mt.p.tgt)} < DE ${Math.round(de.p.tgt)}`) && ok;

  // A higher-tax country must need a bigger pot for the same net income.
  const ie = scenario({ ...DEFAULTS, country: 'IE' });
  ok = report('a higher headline rate yields a higher target', ie.p.tgt > de.p.tgt,
    `IE ${Math.round(ie.p.tgt)} > DE ${Math.round(de.p.tgt)}`) && ok;
}

// The derived rate is a starting point, not a verdict: a user who knows their
// own situation must be able to type over it. The override lives in a hidden
// input rather than a module variable, matching how mode/savingsMode/country
// already work — DOM state is what the model reads and what a test can drive.
console.log('\nTax override');
{
  const base = scenario({ ...DEFAULTS, country: 'DE' });
  ok = report('unoverridden rate equals the derived rate',
    Math.abs(base.p.wtax - base.p.derivedTax) < 1e-12, `${base.p.wtax.toFixed(2)}%`) && ok;
  const ignored = scenario({ ...DEFAULTS, country: 'DE', taxOverride: '0', wtax: '20' });
  ok = report('a typed box is ignored while not overridden',
    Math.abs(ignored.p.wtax - ignored.p.derivedTax) < 1e-12, `${ignored.p.wtax.toFixed(2)}%`) && ok;

  // Review Focus 3: a typed rate survives edits to the rest of the plan
  const over = scenario({ ...DEFAULTS, country: 'DE', taxOverride: '1', wtax: '20' });
  ok = report('typed rate stands while overridden', over.p.wtax === 20, `${over.p.wtax}%`) && ok;
  const moved = scenario({ ...DEFAULTS, country: 'DE', taxOverride: '1', wtax: '20', mon: 2000 });
  ok = report('...and survives a change to monthly savings', moved.p.wtax === 20) && ok;
  ok = report('...while the derived rate underneath it does move',
    Math.abs(moved.p.derivedTax - over.p.derivedTax) > 0.01,
    `${over.p.derivedTax.toFixed(2)}% -> ${moved.p.derivedTax.toFixed(2)}%`) && ok;

  // Review Focus 4: min/max on a number box are hints, so read() must clamp
  ok = report('negative typed rate clamps to 0',
    scenario({ ...DEFAULTS, taxOverride: '1', wtax: '-5' }).p.wtax === 0) && ok;
  ok = report('absurd typed rate clamps to 60',
    scenario({ ...DEFAULTS, taxOverride: '1', wtax: '80' }).p.wtax === 60) && ok;
  ok = report('an overridden rate still feeds the target',
    scenario({ ...DEFAULTS, taxOverride: '1', wtax: '30' }).p.tgt >
    scenario({ ...DEFAULTS, taxOverride: '1', wtax: '10' }).p.tgt) && ok;
}

// Picking a country is the one action that should discard a typed rate: the
// user has just told the tool something that changes the estimate's basis.
// selectCountry() is the select's handler, extracted so it can be exercised
// here — the DOM shim's addEventListener is a no-op, so a listener body that
// stays inline is a listener body that is never tested.
console.log('\nCountry picker');
{
  const { ctx, els } = session();
  scenario({ ...DEFAULTS, country: 'DE', taxOverride: '1', wtax: '20' });
  ok = report('precondition: the override is in force', ctx.read().wtax === 20) && ok;
  ctx.selectCountry('IT');
  ok = report('changing country clears the override', els.taxOverride.value === '0') && ok;
  ok = report('...and re-applies that country\'s estimate',
    Math.abs(ctx.read().wtax - ctx.read().derivedTax) < 1e-12 && els.country.value === 'IT',
    `${ctx.read().wtax.toFixed(2)}%`) && ok;

  // Review Focus 5: a regime that does not fit must say so on screen
  scenario({ ...DEFAULTS, country: 'NL' });
  ok = report('caveat country renders its caveat',
    els.countryCaveat.textContent.length > 20 && /deemed/i.test(els.countryCaveat.textContent)) && ok;
  scenario({ ...DEFAULTS, country: 'DE' });
  ok = report('non-caveat country renders nothing', els.countryCaveat.textContent === '',
    `"${els.countryCaveat.textContent.slice(0,40)}"`) && ok;
  ok = report('the as-of date is on screen', els.taxAsOf.textContent.includes('2026-03-09'),
    els.taxAsOf.textContent) && ok;
  ok = report('the reset names the selected country',
    els.taxReset.textContent === 'Use the estimate for Germany') && ok;

  // The <select> carries no value= attribute for the harness to seed, so an
  // unset country must still resolve rather than blanking the whole model.
  const unset = scenario({ ...DEFAULTS, country: '' });
  ok = report('an unset country falls back to Germany',
    unset.p.ctry.code === 'DE' && Number.isFinite(unset.p.tgt)) && ok;
}
{
  const sel = /<select[^>]*id="country"[\s\S]*?<\/select>/.exec(HTML);
  ok = report('the country select exists', !!sel) && ok;
  const opts = sel ? (sel[0].match(/<option /g) || []).length : 0;
  ok = report('it offers all 21 euro-area members', opts === 21, `${opts} options`) && ok;
  ok = report('it has an accessible name',
    /<label[^>]*\sfor="country"/.test(HTML) || (!!sel && /aria-label=/.test(sel[0]))) && ok;
}

// The shortcut chips and the withdrawal-rate copy treated US market history as
// the reference point everything else deviates from. The default NUMBERS stay
// where they are — the tool states the case rather than making the choice.
console.log('\nChips and copy are not US-anchored');
{
  const swrGroup = (/<div class="chips" id="swrChips"[\s\S]*?<\/div>/.exec(HTML) || [''])[0];
  const rateGroup = (/<div class="chips" id="rateChips"[\s\S]*?<\/div>/.exec(HTML) || [''])[0];
  ok = report('no US-tilt chip remains', !HTML.includes('US-tilt')) && ok;
  ok = report('no 4% withdrawal chip remains', !/data-t="4"/.test(swrGroup),
    swrGroup.replace(/\s+/g,' ').slice(0,90)) && ok;
  ok = report('the return chips offer a cautious option', /data-t="4"/.test(rateGroup),
    rateGroup.replace(/\s+/g,' ').slice(0,90)) && ok;
  ok = report('the withdrawal tooltip no longer anchors on the 4% rule',
    !/The 4% rule targets/.test(HTML)) && ok;
  ok = report('...and cites developed-market evidence instead',
    /developed market/i.test(HTML)) && ok;
  ok = report('defaults are untouched',
    /<input type="range" id="swr"[^>]*value="3\.5"/.test(HTML) &&
    /<input type="range" id="rate"[^>]*value="5"/.test(HTML)) && ok;
  ok = report('every chip still carries aria-pressed',
    (HTML.match(/<button class="chip"/g) || []).length ===
    (HTML.match(/<button class="chip" aria-pressed="/g) || []).length) && ok;
}

// Final-review fixes.
console.log('\nControl stays in sync with an overridden rate');
{
  const { ctx, els } = session();
  scenario({ ...DEFAULTS, country: 'DE', taxOverride: '1', wtax: '30' });
  // The slider is never the element being typed into, so leaving it parked on
  // the old estimate means the next drag silently discards the typed rate.
  ok = report('the slider follows an overridden rate',
    Math.abs(+els.wtaxRange.value - 30) < 0.5,
    `range ${els.wtaxRange.value}, box ${els.wtax.value}`) && ok;
  // read() clamps, so the box must not keep showing a number the model refused.
  els.wtax.value = '80'; ctx.commit();
  ok = report('a clamped rate is written back to the box', +els.wtax.value === 60,
    `box ${els.wtax.value}, model ${ctx.read().wtax}`) && ok;
  els.wtax.value = '-5'; ctx.commit();
  ok = report('...at the bottom end too', +els.wtax.value === 0, `box ${els.wtax.value}`) && ok;
  // and the un-overridden path must not get the raw float written into it
  scenario({ ...DEFAULTS, country: 'DE' });
  ok = report('an un-overridden box shows the rounded estimate', els.wtax.value === '12.64',
    `box ${els.wtax.value}`) && ok;
}

console.log('\nLong-form copy is country-neutral');
{
  const meta = (/<meta name="description" content="([^"]*)"/.exec(HTML) || ['',''])[1];
  ok = report('the page description does not promise German tax', !/German/i.test(meta)) && ok;
  const explainer = HTML.slice(HTML.indexOf('id="explainerView"'), HTML.indexOf('<script>'));
  ok = report('the explainer does not attribute the gross-up to one country',
    !/Abgeltungssteuer/.test(explainer)) && ok;
  ok = report('the explainer names the actual derivation',
    /gain share/i.test(explainer)) && ok;
  const body = HTML.slice(HTML.indexOf('<body>'), HTML.indexOf('<script>'));
  ok = report('the footer does not call the ignored nuance German',
    !/German tax nuance|German withdrawal tax/i.test(body)) && ok;
  ok = report('...while Germany is still named where it belongs',
    /Teilfreistellung/.test(HTML)) && ok;
}

console.log(ok ? '\nAll model checks passed.\n' : '\nMODEL CHECKS FAILED.\n');
process.exit(ok ? 0 : 1);
