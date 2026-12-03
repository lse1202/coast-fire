# Eurozone localisation — design

**Date:** 2026-12-03
**Status:** awaiting approval

## Intent

The calculator is aimed at a European audience but carries two kinds of US
inheritance: assumption defaults rooted in US market history (the 4% rule, a
"US-tilt" return chip), and a tax model hard-wired to Germany alone. The goal
is a tool that a person living anywhere in the euro area can open and find
their own situation already described, without it pretending to a precision it
cannot maintain.

The "why" is audience, not accuracy for its own sake: Linda wants this usable
by people across the EU, with the country being something you choose rather
than something baked in.

## Goals

1. A country selector covering the 21 euro-area EU members, defaulting to
   Germany.
2. The withdrawal-tax figure derived from the selected country rather than
   typed blind — and still fully overridable.
3. Copy and shortcut chips that stop treating US market history as the
   reference point — **without moving the default numbers**. See "Decided by
   Linda" below.
4. No loss of the existing character: one file, no network, no storage, every
   figure explained.

## Non-goals

- Non-euro EU states (Czechia, Denmark, Hungary, Poland, Romania, Sweden).
  Excluded by decision: the whole page is EUR and `de-DE` formatted, and
  multi-currency is a separate, larger piece of work.
- Modelling a change of tax residence during the plan (save in Germany, retire
  in Portugal). Explicitly deferred; this design is the foundation it would
  build on.
- Per-country state pension (gesetzliche Rente and equivalents). Still on the
  backlog, still out of scope.
- **Moving the default withdrawal rate (3.5%) or real return (5%).** Decided
  against; see below.
- Removing the password gate. It stays, so the practical audience is whoever
  Linda shares it with, not the open public. The country selector still earns
  its place — those people are spread across the euro area — but this design
  does not claim to open the tool up.

## Anti-goals

Things that would make this a failure even if it worked:

- **Looking authoritative about tax law.** This is a static file with no update
  path. A number that is wrong but looks official is worse than an editable
  estimate that admits what it is.
- **Turning a planning tool into a tax calculator.** The model's value is that
  it explains itself in ten lines of arithmetic. Allowances, bands and
  holding-period rules would bury that.
- Breaking the "every figure is explained" property by introducing a number the
  user cannot trace.

## Constraints

- Single file, no network, no storage, offline-capable. Unchanged.
- Tax law changes and this file cannot update itself. Anything shipped needs a
  visible "checked as of" date and must remain editable.
- The existing model works in real (today's euro) terms throughout. The tax
  input is a *blended effective rate on withdrawals*, not a headline rate,
  because only the gain portion of a withdrawal is taxable.

## Approaches

Three were considered. Linda picked B, with the steer "close to reality but not
overcomplicating the model".

**A — Picker sets a stored blended rate per country.** Smallest change, no
model change. Rejected: it requires inventing 21 blended estimates that cannot
be properly sourced, and a stored constant cannot reflect the user's own plan.

**B — Picker stores each country's headline rate; the tool derives the blended
rate. CHOSEN.** Two numbers per country (headline rate, equity-fund exemption).
The blended rate falls out of data the model already computes. Adapts to the
user's plan; honest about its derivation; suits a tool that shows its working.
Costs: a real model change, and the slider must stay overridable.

**C — Model each regime properly** (allowances, bands, holding periods).
Rejected on both of Linda's criteria: far more work, and it goes stale
invisibly behind an authoritative-looking surface.

## The design

### Deriving the blended rate

Only the gain portion of a withdrawal is taxed. The model already tracks the
principal paid in — it draws the `contributed` line — so the gain share of the
portfolio at retirement is available for free:

```
gainShare = 1 − contributed / balance        (both at retirement age)
blended   = headline × (1 − equityExemption) × gainShare
```

**This is not circular.** The balance path depends on `inv`, `mon` and `r`
only; `contributed` likewise. Neither reads the tax rate. Tax flows forward
into `gross` → `target` → `coastNumber`/`reqMonthly`, and never back into the
balance path. The builder should keep it that way: if a future change makes the
accumulation path depend on tax, this derivation breaks and must be revisited.

Worked example, shipped defaults with Germany selected:

| Quantity | Value |
|---|---|
| contributed at 65 | €490,000 |
| balance at 65 | €1,552,924 |
| gain share | 0.6845 |
| headline (25% + 5.5% Soli) | 26.375% |
| after 30% equity-fund exemption | 18.46% |
| **derived blended rate** | **12.64%** |

That replaces the current fixed 14% default, which moves the SWR target from
€1,196,013 to €1,177,353. The new figure is better grounded — it lands inside
the 12–15% band the existing tooltip already recommends, but now derived rather
than asserted.

### Simplification, stated plainly

A single blended rate fixed at the retirement date is an approximation: in
reality the gain share rises through the drawdown as principal is spent. This
is deliberate and in keeping with the existing model's spirit. It belongs in
the tooltip, not hidden.

### Country data

Each country is two numbers plus optional notes:

```js
{ code:'DE', name:'Germany', headline:0.26375, equityExemption:0.30, note:'...' }
```

**The table is a deliverable, not an assumption.** It must be verified against
official or professional sources before shipping, and carry a `CHECKED_AS_OF`
constant rendered in the UI. Figures gathered so far are provisional and
incomplete: Germany ~26.375% (+30% Teilfreistellung), France ~30% PFU, Italy
26%, Austria 27.5%, Portugal 28%, Ireland 33%, Belgium / Luxembourg / Malta /
Slovakia ~0% on long-held listed shares, Greece 15% headline but commonly 0%
for retail. Several are contested between sources.

### Countries that do not fit the model's shape

These need a decision, not a number:

- **Netherlands.** Box 3 taxes a *deemed return on assets* — a wealth tax —
  not realized gains on withdrawal. A reform toward taxing actual and then
  realized gains is working through parliament with dates in flux (2028–2030).
  A "withdrawal tax rate" has no clean equivalent.
- **Spain** (progressive 19%→23%+), **Finland** (30% / 34% above €30k):
  the rate depends on the size of the gain, which the model does not track.
- **Slovenia, Slovakia:** rate depends on holding period.
- **Greece:** headline and practice diverge for retail investors.

Proposal: every entry carries an optional `caveat` string. Where one exists the
tooltip shows it and the UI states that the preset is a planning approximation
for that country. The Netherlands gets the strongest wording and a best-effort
equivalent rate rather than being omitted — omitting a member state is worse
than including it with an honest caveat.

### Defaults that stop leaning US

Worth being precise about where the US lean actually is. The **5% real return
default is already a global figure**, not a US one — it describes a globally
diversified equity index, which is what a euro-area reader holds. The US-ness
sits in two specific places:

- The **"6.5% US-tilt"** return chip. Replaced with a lower-side option, so the
  pair spans a cautious and a central assumption rather than global-versus-US.
- The **4% withdrawal chip** and the tooltip sentence anchored on "the 4%
  rule". The chip goes; the tooltip is rewritten to cite developed-market
  evidence (Anarkulova, Cederburg, O'Doherty & Sias, *JPEF* 24(3), 2025, who
  find safe rates materially below US estimates; Morningstar's *State of
  Retirement Income 2025*, 3.9% over 30 years and 3.5% over 35) rather than
  presenting 4% as the benchmark everything else deviates from.

The **default numbers do not move**: 3.5% withdrawal, 5% real return. The
evidence points downward and the tooltip now says so, but the tool states the
case rather than making the choice for the reader.

### UI placement and the override

The country selector belongs in "Your assumptions", directly above the tax
control it drives, since it is an input about the user rather than a plan
setting.

**Correction after review.** An earlier draft claimed the existing
`normalize()` pattern already supports an input that is both set and
overridden. It does not. `wtax` is a range slider *only* — `min=0 max=20
step=1`, integer display — with no paired number box, and nothing in the file
carries preset-versus-overridden state. The derived German figure (12.64%)
does not exist on a step-1 grid, and Ireland lands near 22.6%, above the
current maximum. So the control has to change:

- `wtax` gains a paired number input, following the established pattern:
  the number box keeps the id and is authoritative, the range is renamed
  `wtaxRange` and is drag-only. Bounds widen to 0–35, step 0.5.
- A module-level `taxOverridden` flag starts false. Touching either control
  sets it; selecting a different country clears it and re-applies that
  country's preset.
- While false, the rate is recomputed on every render from the current plan.
  While true, the typed value stands and a "use the <country> estimate" reset
  appears beside the control.
- The override deliberately survives changes to `inv`/`mon`/`rate`/ages, which
  move `gainShare` underneath it. A number the user typed is not silently
  replaced.

## What is left to the builder

- Exact copy for tooltips and caveats, in the established voice (precise,
  plain, lightly technical, no marketing register).
- Whether the country control is a `<select>` or the existing chip pattern —
  21 options almost certainly means a `<select>`, but the visual call is the
  builder's.
- Where `CHECKED_AS_OF` is rendered.
- All regression anchors move again; they must be recomputed and `CLAUDE.md`
  updated, as in the previous two changes.
- Tests: the derivation must be pinned (gain share, non-circularity, override
  behaviour), and the markup contract extended to the new control.

## Calls settled after the builder check

Raised by the review, decided here rather than passed back. All follow from
the steer "close to reality but not overcomplicating the model", and all are
Linda's to overturn.

1. **The tax control is rebuilt**, as described under "UI placement and the
   override" above. This was a genuine gap in the first draft.
2. **The country table is researched as part of this work**, not supplied.
   The bar is a national tax authority or a professional country guide (PwC
   Worldwide Tax Summaries or equivalent). Where sources disagree, the more
   conservative (higher) figure is stored and the disagreement goes in the
   caveat. Every entry carries its source and a `CHECKED_AS_OF` date shown in
   the UI. Nothing is presented as authoritative.
3. **The Netherlands is included with a caveated withdrawal-equivalent rate.**
   The review correctly notes that an annual deemed-return wealth tax is more
   faithfully modelled as a drag on the real return `r` than as a withdrawal
   tax. That is a better model and a wider change — a per-country adjustment
   to a second input — so it is out of scope here and recorded as the honest
   alternative. The NL caveat says plainly that Box 3 is not a withdrawal tax
   and the figure is an approximation.
4. **Progressive and holding-period countries store one representative rate**
   plus a caveat naming the real structure — not a per-country function. The
   model does know the annual gross withdrawal and could pick a band from it;
   that is rejected as overcomplication.
5. **`equityExemption` assumes the user holds equity UCITS**, which is what
   Germany's 30% Teilfreistellung requires. A direct-share holder's real rate
   is roughly 5.4pp higher — 18.05% against 12.64% on the defaults. (An
   earlier draft said 8pp, which is the gap at a 100% gain share, not at this
   plan's.) This is stated in the tooltip rather than made into
   a second control.
6. **The derived rate recomputes live**, on every render, including mid-drag.
   That it moves with the plan is the point of approach B.
7. **`gainShare` is taken from the contributing path**, and this is a known
   approximation worth stating. Someone who actually coasts from today
   contributes nothing further, so their gain share at retirement is higher
   (≈86% against ≈68% on the shipped defaults) and their true blended rate is
   nearer 15.8% than 12.6%. The displayed rate describes the plan the user
   entered, not the coasting counterfactual. The tooltip says so.

## Decided by Linda

Asked after the builder check, answered 2026-12-03:

- **Defaults: chips and copy only.** The 3.5% withdrawal rate and 5% real
  return stay. The "6.5% US-tilt" chip and the 4% chip go, and the tooltips
  stop treating the 4% rule as the reference point. Headline figures on first
  open are unchanged by this part of the work.
- **The password gate stays.** Opening the page up is a separate decision with
  its own privacy-notice consequences, not folded in here.

## Expected movement in the anchors

The defaults decision means the SWR target is untouched by the copy changes.
The *tax* change still moves things: Germany's derived rate of 12.64% replaces
the fixed 14%, so on the shipped defaults

| Quantity | Now | After |
|---|---|---|
| gross withdrawal | €41,860 | €41,207 |
| independence target (SWR) | €1,196,013 | €1,177,353 |

Balance at 65, the contributed line and the crossover are unaffected — none of
them reads the tax rate. Every anchor in `CLAUDE.md` must be recomputed and
re-verified against `tools/check-model.mjs` regardless, as in the previous two
changes.
