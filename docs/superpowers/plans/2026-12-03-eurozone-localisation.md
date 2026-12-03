# Eurozone Localisation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a user pick any of the 21 euro-area EU countries and have the withdrawal-tax rate derived from that country and their own plan, and remove the US anchoring from the shortcut chips and copy.

**Architecture:** A `COUNTRIES` table of `{code, name, headline, equityExemption, caveat?}` drives a `<select>`. The blended tax rate is `headline × (1 − equityExemption) × gainShare`, where `gainShare = 1 − contributed/balance` at retirement. Because the balance path reads only `inv`/`mon`/`rate`/ages — never tax — this is non-circular; a new `accumulate()` helper is called from both `read()` (for the gain share) and `compute()` (for the full series), so `p.tgt` keeps its current meaning and all 46 references to it stay valid.

**Tech Stack:** Single-file HTML/CSS/JS, no build, no dependencies, no network, no storage. Verification is `node tools/check-model.mjs` and `node tools/check-labels.mjs`.

**Spec:** `docs/superpowers/specs/2026-12-03-eurozone-localisation-design.md`

## Global Constraints

- One file. `index.html` stays self-contained and works from `file://`.
- No network requests, no cookies, no `localStorage`/`sessionStorage`.
- Every figure in real (today's euro) terms. No separate inflation adjustment.
- Design tokens unchanged: `--paper #EFEDE6`, `--raised #F7F5F0`, `--ink #182031`, `--slate #565F72`, `--hair #D6D2C8`, `--brass #A67C3D`, `--green #2E6A57`. Fraunces for figures, Inter for body, `tabular-nums` on all figures.
- Copy register: precise, plain, unhurried. No exclamation marks, no marketing language, no emoji.
- Defaults do NOT move: withdrawal rate stays `3.5`, real return stays `5`.
- The password gate stays. `const PW = 'glacier-amber-10'`.
- Germany is the default country. `CHECKED_AS_OF` is rendered in the UI.
- Run both check scripts after any change to the maths or the chart.

## Review Focus

Input classes the spec implies but which no task's happy path exercises. Each has its pinning test assigned to the task that owns the code.

1. **Zero-tax countries** (Belgium, Luxembourg, Malta, Slovakia at 0%): the derived rate is 0, so `gross === annualNet` and nothing divides by zero. → Task 2.
2. **`gainShare` with an empty plan** (`inv: 0, mon: 0`): balance and contributed are both 0, so `1 − 0/0` is `NaN` and every figure downstream poisons. → Task 2.
3. **Override survives plan edits but not a country change**: typing a rate then dragging `mon` must keep the typed rate; switching country must replace it. → Task 3 and Task 4.
4. **Typed tax outside the slider's range**: `min`/`max` on the new number box are validation hints only, exactly as for `cur`/`ret`/`inv`/`mon`. A typed `-5` or `80` must clamp in `read()`. → Task 3.
5. **Caveat countries render their caveat** (NL, ES, FI, SI, SK, GR): selecting one shows the caveat text and the approximation wording, not a bare number. → Task 4.

---

### Task 1: Country data table

**Files:**
- Modify: `index.html` (new `COUNTRIES` constant and `CHECKED_AS_OF`, in the script block near `MAX_AGE`)
- Test: `tools/check-model.mjs` (new section "Country table")

**Interfaces:**
- Produces: `COUNTRIES`, an array of 21 objects `{code: string, name: string, headline: number, equityExemption: number, caveat?: string}` where rates are fractions (Germany `headline: 0.26375`, `equityExemption: 0.30`). `CHECKED_AS_OF`, an ISO date string. `countryByCode(code: string) -> object` returning the Germany entry for an unknown code.

Research the 21 euro-area members (AT, BE, BG, CY, DE, EE, ES, FI, FR, GR, HR, IE, IT, LT, LU, LV, MT, NL, PT, SI, SK) against a national tax authority or a professional country guide (PwC Worldwide Tax Summaries or equivalent). Where sources disagree, store the more conservative (higher) figure and say so in the caveat. `equityExemption` is non-zero only where the regime grants a partial exemption on equity funds (Germany's 30% Teilfreistellung); leave it `0` elsewhere unless research shows otherwise. The six countries listed in the spec as not fitting the model's shape must each carry a `caveat`; the Netherlands caveat states plainly that Box 3 taxes a deemed return on assets rather than withdrawals and the figure is an approximation.

- [ ] **Step 1: Write the failing tests**

```js
console.log('\nCountry table');
{
  const { ctx } = session();
  const C = ctx.COUNTRIES;
  ok = report('covers all 21 euro-area members', C.length === 21, `${C.length} entries`) && ok;
  const codes = C.map(c => c.code);
  for (const want of ['AT','BE','BG','CY','DE','EE','ES','FI','FR','GR','HR','IE','IT','LT','LU','LV','MT','NL','PT','SI','SK'])
    ok = report(`  includes ${want}`, codes.includes(want)) && ok;
  ok = report('no duplicate codes', new Set(codes).size === codes.length) && ok;
  ok = report('every rate is a plausible fraction',
    C.every(c => c.headline >= 0 && c.headline <= 0.6 &&
                 c.equityExemption >= 0 && c.equityExemption < 1)) && ok;
  ok = report('Germany carries the Teilfreistellung',
    countryHas(C,'DE', c => Math.abs(c.headline - 0.26375) < 1e-9 && Math.abs(c.equityExemption - 0.30) < 1e-9)) && ok;
  for (const code of ['NL','ES','FI','SI','SK','GR'])
    ok = report(`  ${code} carries a caveat`,
      countryHas(C, code, c => typeof c.caveat === 'string' && c.caveat.length > 20)) && ok;
  ok = report('NL caveat names the deemed-return problem',
    countryHas(C,'NL', c => /deemed/i.test(c.caveat))) && ok;
  ok = report('CHECKED_AS_OF is an ISO date', /^\d{4}-\d{2}-\d{2}$/.test(ctx.CHECKED_AS_OF)) && ok;
  ok = report('unknown code falls back to Germany', ctx.countryByCode('ZZ').code === 'DE') && ok;
}
```

Add the local helper `const countryHas = (C, code, pred) => { const c = C.find(x => x.code === code); return !!c && pred(c); };` beside the section, and import `session` from `./harness.mjs` alongside the existing imports.

- [ ] **Step 2: Run to verify it fails**

Run: `node tools/check-model.mjs`
Expected: FAIL — `ctx.COUNTRIES` is undefined.

- [ ] **Step 3: Add `COUNTRIES`, `CHECKED_AS_OF` and `countryByCode(code)` to `index.html`**

Place them next to `MAX_AGE`, before `read()`. Each entry gets a trailing comment naming its source. Keep the whole block under ~40 lines.

- [ ] **Step 4: Run to verify it passes**

Run: `node tools/check-model.mjs`
Expected: PASS, and the pre-existing 110 assertions still pass.

- [ ] **Step 5: Commit**

```bash
git add index.html tools/check-model.mjs
git commit -m "Add euro-area country tax table"
```

---

### Task 2: Derive the blended tax rate

**Files:**
- Modify: `index.html` — extract `accumulate()`, call it from `read()`, derive the rate
- Test: `tools/check-model.mjs` (new section "Derived tax rate")

**Interfaces:**
- Consumes: `COUNTRIES`, `countryByCode` from Task 1.
- Produces: `accumulate(inp) -> {series, finalBal, finalContributed}` where `inp` carries `cur`, `ret`, `inv`, `mon`, `rate`, `savingsMode`, `stageCount`, `stages`, `contribFactor`. `read()` gains `country` (code string), `gainShare` (number in `[0,1)`), `derivedTax` (percent, not fraction) on its return object; `p.wtax` becomes the derived value unless overridden.
- Note: `p.tgt` keeps its current meaning and location. Do not move it into `compute()` — 46 call sites depend on it.

`gainShare = finalBal > 0 ? 1 - finalContributed/finalBal : 0`. The guard is load-bearing: an empty plan makes both zero and `0/0` is `NaN`.

- [ ] **Step 1: Write the failing tests**

```js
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
  const zero = scenario({ ...DEFAULTS, country: 'MT' });
  ok = report('zero-tax country derives 0 and gross equals net',
    zero.p.wtax === 0 && Math.abs(zero.p.gross - zero.p.annualNet) < 1e-9) && ok;

  // Review Focus 2: an empty plan must not produce NaN
  const empty = scenario({ ...DEFAULTS, inv: 0, mon: 0 });
  ok = report('empty plan yields a finite gain share and tax',
    Number.isFinite(empty.p.gainShare) && Number.isFinite(empty.p.wtax) &&
    Number.isFinite(empty.p.tgt) && Number.isFinite(empty.c.coastNow),
    `gainShare ${empty.p.gainShare}, wtax ${empty.p.wtax}`) && ok;

  // non-circularity: the balance path must not move when the country does
  const mt = scenario({ ...DEFAULTS, country: 'MT' });
  ok = report('balance path is independent of the tax rate',
    Math.abs(mt.c.finalBal - de.c.finalBal) < 1e-9 &&
    Math.abs(mt.c.series.at(-1).contributed - de.c.series.at(-1).contributed) < 1e-9) && ok;
  ok = report('...but the target is not',
    mt.p.tgt < de.p.tgt) && ok;
}
```

- [ ] **Step 2: Run to verify it fails**

Run: `node tools/check-model.mjs`
Expected: FAIL — `scenario()` rejects the unknown input id `country`, or `p.gainShare` is undefined.

- [ ] **Step 3: Add the hidden `country` input to the markup**

`<input type="hidden" id="country" value="DE">` beside the other hidden inputs, and add `country: $('country')` to the `inputs` object so the harness discovers it. The visible `<select>` arrives in Task 4.

- [ ] **Step 4: Extract `accumulate(inp)` from `compute()`**

Move the `series`/`contributed` loop verbatim into a module-level `accumulate(inp)` returning `{series, finalBal, finalContributed}`. `compute()` calls it and keeps everything downstream unchanged. `annualAt` moves with it.

- [ ] **Step 5: Derive the rate in `read()`**

After `contribFactor` is computed and before `gross`, call `accumulate()` with the already-read accumulation inputs, compute `gainShare` with the zero guard, look up the country, and set `wtax` to `headline × (1 − equityExemption) × gainShare × 100`. Leave the existing `gross`/`tgt` lines untouched below it.

- [ ] **Step 6: Run to verify it passes**

Run: `node tools/check-model.mjs`
Expected: the new section PASSes. Pre-existing anchors that encode the old 14% rate will now FAIL — that is expected and Task 6 fixes them. Record which ones fail.

- [ ] **Step 7: Commit**

```bash
git add index.html tools/check-model.mjs
git commit -m "Derive withdrawal tax from country and plan gain share"
```

---

### Task 3: Rebuild the tax control

**Files:**
- Modify: `index.html` — tax control markup, `read()`, `normalize()`, listener wiring
- Test: `tools/check-model.mjs` (new section "Tax override")

**Interfaces:**
- Consumes: `derivedTax` from Task 2.
- Produces: `taxOverridden: boolean` (module-level), `wtaxRange` (range input id), `wtax` (number input id, authoritative). `read()` returns `p.wtax` = typed value when overridden, `derivedTax` otherwise.

Follow the established dual-input pattern exactly: the number input keeps the id `wtax` and is authoritative; the range is renamed `wtaxRange`, `min="0" max="35" step="0.5"`. `readMoney`-style sanitising applies — clamp the typed value to `[0, 60]` in `read()`, since `min`/`max` are validation hints only.

- [ ] **Step 1: Write the failing tests**

```js
console.log('\nTax override');
{
  const { ctx, els } = session();
  const base = scenario({ ...DEFAULTS, country: 'DE' });
  const derived = base.p.wtax;
  ok = report('unoverridden rate equals the derived rate',
    Math.abs(base.p.wtax - base.p.derivedTax) < 1e-12) && ok;

  // Review Focus 3: a typed rate survives plan edits
  ctx.taxOverridden = true; els.wtax.value = '20';
  ctx.update();
  ok = report('typed rate stands while overridden', Math.abs(ctx.read().wtax - 20) < 1e-9) && ok;
  els.mon.value = '2000'; ctx.update();
  ok = report('...and survives a change to monthly savings',
    Math.abs(ctx.read().wtax - 20) < 1e-9) && ok;

  // Review Focus 4: min/max are hints, so read() must clamp
  els.wtax.value = '-5'; ok = report('negative typed rate clamps to 0', ctx.read().wtax === 0) && ok;
  els.wtax.value = '80'; ok = report('absurd typed rate clamps to 60', ctx.read().wtax === 60) && ok;
  ctx.taxOverridden = false;
  ok = report('clearing the override returns the derived rate',
    Math.abs(ctx.read().wtax - ctx.read().derivedTax) < 1e-12) && ok;
}
```

- [ ] **Step 2: Run to verify it fails**

Run: `node tools/check-model.mjs`
Expected: FAIL — `ctx.taxOverridden` is undefined.

- [ ] **Step 3: Replace the tax control markup**

`<input type="range" id="wtaxRange" min="0" max="35" step="0.5" value="14">` plus `<input type="number" id="wtax" class="ctrl-num" aria-label="Tax on withdrawals, exact value" min="0" max="60" step="0.5" value="14">`, label `for="wtaxRange"`. Add a reset control `<button class="chip hidden" id="taxReset">` whose text Task 4 fills with the country name.

- [ ] **Step 4: Add `taxOverridden` and wire it**

Module-level `let taxOverridden = false;`. Touching `wtax` or `wtaxRange` sets it true; clicking `taxReset` sets it false. `read()` returns the clamped typed value when true, `derivedTax` when false. `render()` writes the derived value into both inputs when false, and toggles `taxReset`'s `hidden` class on `taxOverridden`. Add `wtax` to the `TYPED` set so it reconciles on `change`, not mid-keystroke.

- [ ] **Step 5: Run to verify it passes**

Run: `node tools/check-model.mjs`
Expected: the new section PASSes.

- [ ] **Step 6: Commit**

```bash
git add index.html tools/check-model.mjs
git commit -m "Rebuild the tax control with an explicit override"
```

---

### Task 4: Country picker UI

**Files:**
- Modify: `index.html` — `<select>` markup, `render()`, listener wiring, tooltip
- Test: `tools/check-model.mjs` (extend "Tax override" and the markup contract)

**Interfaces:**
- Consumes: `COUNTRIES`, `CHECKED_AS_OF` (Task 1), `taxOverridden` (Task 3).
- Produces: `#country` becomes a `<select>` carrying the authoritative code; `#countryCaveat` holds the caveat text or is empty.

The `<select>` goes in "Your assumptions", directly above the tax control. 21 `<option>`s sorted by country name, built in markup (not generated), so the harness's `value=` discovery keeps working.

- [ ] **Step 1: Write the failing tests**

```js
// Review Focus 3 (second half) and 5
{
  const { ctx, els } = session();
  scenario({ ...DEFAULTS, country: 'DE' });
  ctx.taxOverridden = true; els.wtax.value = '20'; ctx.update();
  els.country.value = 'IT'; ctx.update();
  ok = report('changing country clears the override', ctx.taxOverridden === false) && ok;
  ok = report('...and re-applies that country\'s estimate',
    Math.abs(ctx.read().wtax - ctx.read().derivedTax) < 1e-12) && ok;

  const nl = scenario({ ...DEFAULTS, country: 'NL' });
  ok = report('caveat country renders its caveat',
    els.countryCaveat.textContent.length > 20 && /deemed/i.test(els.countryCaveat.textContent)) && ok;
  const de2 = scenario({ ...DEFAULTS, country: 'DE' });
  ok = report('non-caveat country renders no caveat', els.countryCaveat.textContent === '') && ok;
  ok = report('the checked-as-of date is shown',
    els.taxAsOf.textContent.includes(ctx.CHECKED_AS_OF)) && ok;
}
```

Extend the existing markup-contract section with: `<select id="country">` has 21 `<option>`s; it has an accessible name (a `label[for="country"]` or `aria-label`).

- [ ] **Step 2: Run to verify it fails**

Run: `node tools/check-model.mjs`
Expected: FAIL — `els.countryCaveat` has no text, option count is 0.

- [ ] **Step 3: Add the `<select>`, caveat line and as-of line to the markup**

Replace the hidden `#country` input from Task 2. Add `<div class="ctrl-sub" id="countryCaveat"></div>` under the tax control and a small `#taxAsOf` line carrying `CHECKED_AS_OF`. Style the caveat with the existing `.ctrl-sub` class.

- [ ] **Step 4: Wire it in `render()` and the listeners**

`render()` sets `countryCaveat.textContent` to the entry's caveat or `''`, sets `taxReset`'s label to `Use the <name> estimate`, and writes `taxAsOf`. The `change`/`input` listener on `#country` sets `taxOverridden = false` before calling `commit()`.

- [ ] **Step 5: Rewrite the withdrawal-tax tooltip**

State: only the gain portion of a withdrawal is taxed; the rate shown is this country's headline rate applied to the gain share of *your* plan; the gain share is taken from the contributing path, so a plan where you actually stop contributing has a higher one; the figure is an editable estimate checked on `CHECKED_AS_OF`, not tax advice; the equity-fund assumption (Germany's exemption applies to equity UCITS, not directly held shares).

- [ ] **Step 6: Run both scripts and check the browser**

Run: `node tools/check-model.mjs && node tools/check-labels.mjs`
Expected: PASS. Then open `index.html`, unlock, and switch between DE, MT and NL confirming the rate, caveat and reset button behave.

- [ ] **Step 7: Commit**

```bash
git add index.html tools/check-model.mjs
git commit -m "Add the euro-area country picker"
```

---

### Task 5: Remove the US anchoring from chips and copy

**Files:**
- Modify: `index.html` — `rateChips`, `swrChips`, the withdrawal-rate tooltip
- Test: `tools/check-model.mjs` (extend the markup contract)

**Interfaces:** none produced; copy and markup only.

Defaults do not move. `rate` stays `5`, `swr` stays `3.5`.

- [ ] **Step 1: Write the failing tests**

```js
const swrGroup = /<div class="chips" id="swrChips"[\s\S]*?<\/div>/.exec(HTML)[0];
ok = report('no US-tilt chip remains', !HTML.includes('US-tilt')) && ok;
ok = report('no 4% withdrawal chip remains', !/data-t="4"/.test(swrGroup)) && ok;
ok = report('the SWR tooltip no longer anchors on the 4% rule',
  !/The 4% rule targets/.test(HTML)) && ok;
ok = report('the SWR tooltip cites developed-market evidence',
  /developed market/i.test(HTML)) && ok;
ok = report('defaults are untouched',
  /<input type="range" id="swr"[^>]*value="3\.5"/.test(HTML) &&
  /<input type="range" id="rate"[^>]*value="5"/.test(HTML)) && ok;
```

- [ ] **Step 2: Run to verify it fails**

Run: `node tools/check-model.mjs`
Expected: FAIL on all but the last.

- [ ] **Step 3: Replace the chips**

`rateChips`: keep `data-t="5"` labelled "5% global", and replace the `6.5` chip with `data-t="4"` labelled "4% cautious" — so the pair spans a central and a cautious assumption instead of global-versus-US. `swrChips`: drop the `4` chip, keep `3` and `3.5`. Keep `aria-pressed="false"` on every chip.

Note the scoping in the test above: a `data-t="4"` chip now legitimately exists in `rateChips`, so the assertion that the 4% *withdrawal* chip is gone must look only inside `swrChips`.

- [ ] **Step 4: Rewrite the withdrawal-rate tooltip**

Keep the SWR-and-reciprocal explanation and the sequence-of-returns point. Replace the "4% rule targets a ~30-year horizon" framing with the developed-market evidence: safe rates across a broad developed-market sample sit materially below US-only estimates, and forward-looking estimates cluster near 3.5–3.9% for 30 years. Match the existing register.

- [ ] **Step 5: Run both scripts**

Run: `node tools/check-model.mjs && node tools/check-labels.mjs`
Expected: PASS. The label sweep matters here — chip changes do not touch the chart, but the sweep is cheap insurance.

- [ ] **Step 6: Commit**

```bash
git add index.html tools/check-model.mjs
git commit -m "Drop US-anchored chips and withdrawal-rate copy"
```

---

### Task 6: Recompute anchors and update CLAUDE.md

**Files:**
- Modify: `tools/check-model.mjs` (anchor values), `CLAUDE.md` (model section, anchor tables, fixed-bugs list, verification note)

**Interfaces:** none.

- [ ] **Step 1: Dump the new anchors**

Write a throwaway script in the scratchpad that prints, for the shipped defaults with Germany selected: target, coast number, balance at 65, crossover, required monthly; then the same for perpetuity, deplete-to-90 and the staged configuration; plus contributed at 65 and the derived tax rate. Expect the target near €1,177,353 and balance at 65 unchanged at €1,552,924.

- [ ] **Step 2: Update the anchor constants in `tools/check-model.mjs`**

Replace only the values that moved. Any anchor that did *not* move (balance at 65, contributed at 65, crossover) must stay — if one of those moved, stop: the tax rate has leaked into the balance path and Task 2's non-circularity is broken.

- [ ] **Step 3: Run both scripts**

Run: `node tools/check-model.mjs && node tools/check-labels.mjs`
Expected: all PASS.

- [ ] **Step 4: Update `CLAUDE.md`**

Add a "Country tax presets" subsection under the model describing the derivation, the gain-share approximation and the equity-UCITS assumption; update every anchor table; add the tax-control rebuild to the "Things that were broken" list with the reason (`wtax` was range-only with `max=20`, which the derived rates exceed); note the new checks in the Verification section; move the country work out of "Open work".

- [ ] **Step 5: Verify in the browser**

Open `index.html`, unlock, confirm no console errors, confirm the readouts match the dumped anchors, and check the layout at 375px width.

- [ ] **Step 6: Commit**

```bash
git add tools/check-model.mjs CLAUDE.md
git commit -m "Recompute anchors for country-derived tax"
```

---

## Notes for the executor

- The password gate blocks the UI until `glacier-amber-10` is entered. The harness bypasses it entirely; a browser check needs it.
- `scenario()` returns the *same* element objects on every call. Snapshot any `textContent` you want to compare across scenarios before running the next one.
- The label sweep takes about two minutes. Run it at the end of a task, not between steps.
