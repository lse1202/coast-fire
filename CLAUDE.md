# Coast FIRE Calculator — project context

Single-file interactive Coast FIRE planner. `index.html` is the entire
application: HTML, CSS and JS in one file, no build step, no dependencies, no
network requests at runtime. Open it in a browser and it works, including from
`file://` and offline.

Read this file before changing anything. The constraints below are deliberate
and several of them are load-bearing.

---

## The model

All figures are in **real (today's euro) terms**. There is no separate
inflation adjustment anywhere — that is the point of working in real terms.

```
gross       = annualNet / (1 − taxRate)      # gross up for German withdrawal tax
coastNumber = target / (1 + r)^years         # target discounted to today
```

`target` has three formulas, selected by the "at retirement, the portfolio
should" mode toggle plus the "how forever is defined" sub-choice (only shown
in maintain mode):

```
target = gross / SWR                         # maintain, SWR-based (recommended, default)
target = gross / r                           # maintain, true perpetuity
target = gross · (1 − (1+r)^−n) / r          # deplete, n = planUntilAge − retireAge
```

The SWR-based formula is the original, unchanged default — everything
downstream (`coastNumber`, the accumulation `series`, crossover, required
monthly) only ever consumes `target`, so the accumulation phase (ages
current→retirement) is identical across all three modes. Only the chart and
copy differ in deplete mode (see "Deplete-mode drawdown" below).

Balance path, one step per year:

```
bal = bal · (1 + r) + annualContribution
```

`annualContribution` is either a constant (`mon · 12`, flat mode, the
original behavior) or looked up per elapsed year via `annualAt(y)` in staged
mode — the user configures 2–5 stages, each `{amount, duration}` except the
last, which is open-ended (runs until retirement). `annualAt` walks the
non-final stages accumulating duration; once elapsed years exceed a stage's
window it falls through to the next, and if it walks off the end it falls
through to the final stage. No clamping is needed for durations summing to
more or less than the actual accumulation span — `annualAt` is only ever
called for `y` in `[0, years)`, so stages beyond the horizon are simply
never reached (the per-stage age-range caption in `render()` surfaces this
as "Not reached" rather than leaving it a silent no-op). Everything
downstream of the balance path — crossover, `reqMonthly` — is unchanged by
this; `reqMonthly` in particular stays a flat-rate concept regardless of
mode (see its tooltip): it never reads `stages`.

The **coast threshold** at any age is `target / (1+r)^(retireAge − age)` — the
minimum you'd need at that age to reach the target with no further saving. The
**crossover** is where the balance path meets that threshold, found by linear
interpolation between the two bracketing years. Past it, contributing is
optional.

Required monthly saving to hit the target exactly:

```
grownStart = inv · (1+r)^years
annFactor  = ((1+r)^years − 1) / r
reqMonthly = ((target − grownStart) / annFactor) / 12     # 0 if grownStart ≥ target
```

### Deplete-mode drawdown

In deplete mode, `compute()` appends a `drawdown` array (ages retirement→plan-until)
that tracks the **actual** projected balance — starting from `finalBal`, the
real result of the accumulation phase — not an idealized annuity. Each year:
`bal = bal·(1+r) − gross`. This can run out before the plan-until age (a
`runOutAge` is interpolated, same style as `cross`), land on money left over,
or — if the real return exceeds what the withdrawal draws down — keep
*growing* through "drawdown" (the chart's `yMax` must account for this: it's
`max(target, finalBal, drawdownMax)`, not just the first two). The chart's
label-collision ladder (`placeLadder`/`ladderCands` in `drawChart()`) is
shared across the crossover label and the new "€X left"/"runs out · age N"
callouts, each pushing its resolved position so later labels dodge earlier
ones.

Worth remembering if this is touched again: discounting the drawdown at the
full real return `r` ignores sequence-of-returns risk — the same reason safe
withdrawal rates sit below expected real returns. This is flagged in the
plan-until-age tooltip; no separate lower drawdown-phase return is modeled.

### Contributed line (chart)

Each `series`/`drawdown` entry also carries `contributed` — a parallel
running sum of principal paid in (starts at `inv`, adds each year's
`annualAt(y)`, no compounding). Structurally always `<= bal`: `bal`
compounds every contribution at `r` (slider floor 2%, always positive),
`contributed` sums the same contributions at 1×. Carried **flat** through
deplete-mode's drawdown (no more contributions happen once retired) — this
is why `yMax` never needed to account for it. Drawn as a slate dotted
polyline in `drawChart()`, distinct from the brass-dashed coast threshold.

### Chart hover

`drawChart()` appends four always-present but initially-hidden overlay
elements (`hoverGuide` line, `hoverBalDot`/`hoverThrDot`/`hoverContribDot`
circles, all `opacity="0"`) as part of its own SVG output — this matters
because `$('chart').innerHTML = s` runs on every `render()`, so anything
*not* re-emitted by `drawChart()` itself would be orphaned by the very next
slider drag. It also stashes `{X, Y, xMin, xMax, mL, pw, combined}` into a
module-level `lastChart`, read by a mousemove listener wired once (not
re-wired per render, since the `<svg id="chart">` element itself is never
replaced, only its children). The listener converts `evt.clientX` to
viewBox-space via `rect.width`/640 (the SVG has `width="100%"`, no explicit
height, so the browser derives rendered height purely from the 640:380
`viewBox` aspect ratio — the scale factor is exact, not approximate),
inverts `X(age)` to find the nearest age, and **snaps to the nearest
computed year** rather than interpolating — a value between two yearly
points isn't something the model actually computed, so showing one would
imply false precision.

Pointer handling is split: `showHover(clientX, clientY)` does the work and
`hideHover()` undoes it, so **touch reuses the same path as the mouse**
(`touchstart`/`touchmove` → `showHover`, `touchend`/`touchcancel` →
`hideHover`). Without that the chart was simply inert on a phone, which is
where the readout is most wanted — there is no hover there to fall back on.
The touch listeners are deliberately `{passive:true}`: scrolling a page whose
chart is this tall would be miserable if a vertical swipe starting on it were
swallowed, so the tooltip just follows the finger instead.

The tooltip text itself lives in a plain HTML `<div id="chartTip">`
(`position:fixed`, positioned from the pointer coordinates), not inside the
SVG — deliberately a **new** `.chart-tip` class rather than reusing the
existing `.tip` tooltip style, because `.tip`'s visibility is CSS-gated to a
`.info:hover`/`.info:focus`/`.info.open` ancestor selector a chart tooltip
has no relationship to; reusing it verbatim renders permanently invisible.
Keeping tooltip text in HTML (not SVG `<text>`) also means
`tools/check-labels.mjs`'s `<text>`-regex label sweep needs no changes for
this feature at all — hover adds zero `<text>` nodes, and `scenario()` never
dispatches mouse events regardless.

The bubble sets its own text **before** measuring, then clamps: if
`clientX + 14 + width` would overrun the right edge it flips to the left of
the pointer, and it is clamped on all four sides with a 10px pad. This is the
same class of problem `placeTip()` solves for the `.info` tooltips, but it
needs its own solution — `.info` bubbles are centred on a fixed icon and
nudged with a `--shift` variable, while this one is positioned off a moving
pointer. Neither is testable in `tools/`: the DOM shim has no layout engine,
so `offsetWidth` is undefined there and this path is browser-verified only.

`tools/harness.mjs`'s `fakeEl` needed one new stub for this:
`setAttribute(){}` — the hover handler calls it on every mousemove-equivalent
DOM update, and without the stub every `scenario()` call would throw the
moment `render()` ran under test.

### Page layout

`.grid` is two equal-width `.panel`s side by side (`grid-template-columns:1fr 1fr`,
collapses to one column under 760px): "Your assumptions" (raw numeric inputs
only — age, retirement age, invested today, monthly savings, real return, net
income, withdrawal rate, tax) and "Plan settings" (everything that changes
*how* the numbers are used — monthly-savings mode + the staged-savings stage
cards, at-retirement mode + its sub-choices, and the derived independence-target
box). The chart, its legend, and the four readout tiles live in a full-width
section *below* `.grid`, not inside it — this used to be the second grid
column, but a tall "Plan settings" column (especially with 5 staged-savings
stages) made a narrow chart column look cramped and unbalanced next to it.
The staged-savings stage cards (`#stagesPanel`, `.stage-row`/`.stage-card`)
nest inside the "Plan settings" panel now, not their own standalone `.panel`
— same ids, same `render()` toggle logic, purely relocated markup.

### Regression anchors

With the shipped defaults — age 25 → 65, €10,000 invested, €1,000/month, 5%
real, €3,000/month net wanted, 3.5% SWR, 14% tax, maintain/SWR-based mode:

| Quantity | Value |
|---|---|
| Independence target | €1,196,013 |
| Coast number today | €169,889 |
| Balance at 65 | €1,519,997 |
| Crossover age | 47.5 |
| Required monthly | €777 (displayed €780, rounded up to nearest 10) |

Same defaults, other modes:

| Quantity | Value |
|---|---|
| Independence target, true perpetuity | €837,209 |
| Independence target, deplete to age 90 | €589,979 |
| Coast number today, deplete to age 90 | €83,804 |
| Required monthly, deplete to age 90 | €358 |
| Balance at 65, deplete to age 90 | €1,519,997 (unchanged — confirms the accumulation phase is decoupled from mode) |

Staged savings — same defaults, `stageCount:3, stage1: €500/10yr, stage2:
€1,500/15yr, stage3: €3,000` (final, covers the remaining 15 years):

| Quantity | Value |
|---|---|
| Independence target | €1,196,013 (unchanged — target formulas never read `stages`) |
| Required monthly | €777 (unchanged — a flat-rate concept regardless of mode) |
| Balance at 65 | €1,980,879 |
| Crossover age | 49.78 |

Contributed line — shipped defaults (flat mode), age 25→65, €1,000/mo:

| Quantity | Value |
|---|---|
| Contributed at 65 | €490,000 (= €10,000 invested + €1,000×12×40 years — no compounding, exact) |

The strongest check isn't a captured anchor at all: a uniform staged plan
(every stage the same amount, durations summing to ≥ years-to-retirement)
must reproduce flat mode's `finalBal`/`coastNow`/`cross` exactly — this is
checked directly rather than via a hardcoded number, since it's the proof
the staged generalization is sound.

If a change moves these and you didn't intend it, something broke.
`tools/check-model.mjs` re-derives them.

---

## Hard constraints

**No network requests, ever.** Fraunces and Inter are embedded as base64 woff2,
subsetted to the characters the page uses. This is not a performance choice —
it's data protection. Loading fonts from Google would transmit visitor IPs to a
third party, which is the exact issue the Landgericht München I ruled on in
2022 (3 O 17493/20). Do not reintroduce `@import` from fonts.googleapis.com, a
CDN, an analytics snippet, or any other external resource.

**No cookies, no localStorage, no sessionStorage.** Everything lives in the
DOM and in JS variables. The privacy notice states this; keep it true.

**Ship `FONT-LICENSES.txt` alongside `index.html`.** Both typefaces are SIL
Open Font License 1.1, which permits embedding but requires the notice travel
with the file.

**Keep it one file.** `index.html` is self-contained on purpose — it works from
a file path, inside a sandboxed viewer, and on any static host without
configuration.

---

## Dual range + number inputs (cur/ret/inv/mon)

Current age, retirement age, invested today, and monthly savings each have
**two** input elements. The **number input keeps the original id**
(`cur`/`ret`/`inv`/`mon`) and is the authoritative value `read()` and the
test harness consume; the range slider is renamed (`curRange`/`retRange`/
`invRange`/`monRange`) and is a secondary, drag-only convenience for typical
values. This is deliberate and matters if either is touched again:

- Native `<input type=range>.value` **clamps silently** to its own min/max on
  assignment; `<input type=number>` does not. Since the whole point of the
  paired number box is to allow typing values *beyond* the slider's range
  (e.g. €50M invested, tested manually), the number input has to be the one
  `read()` trusts — a range-backed value would silently truncate anything
  typed outside its bounds.
- Keeping the *original* id on the number input (not the range) means
  `tools/harness.mjs`'s auto-discovery and every existing `scenario({cur:...})`
  call across both test files needed **zero changes** — they already only
  care about an element with that id and a `value`, not its type.
- Sync is one-directional and centralized: the range's `input` listener
  writes into the number input then calls `commit()`; every `render()` call
  unconditionally sets `rangeEl.value = p.X` (browser clamps the display if
  `p.X` is outside the range's bounds — harmless, the underlying value is
  unaffected).
- Two entry points, and the difference matters. `update()` is render-only and
  is what the four free-text boxes (`cur`/`ret`/`inv`/`mon`) fire on `input`,
  via `normalize(k)` — which reconciles every age box *except* the one being
  typed into. `commit()` is `normalize()` + `render()`, reconciling all of
  them, and is what sliders, chips and the boxes' own `change` (blur/Enter)
  fire, since none of those can be mid-entry. A handler that writes to the
  box the user is typing in reintroduces fixed bug 1 below.

Current bounds: age slider 0–100 (number input 0–120), invested-today slider
€0–10,000,000 step €10,000 (number input unbounded above), monthly-savings
slider €0–50,000 step €100 (number input unbounded above).

Those `min`/`max`/`step` attributes are **validation hints, not constraints** —
`.value` returns whatever was typed, so `"25.5"`, `"-500"` and `"500"` all
reach the model unless something stops them. `read()` is that something:
`readAge()` rounds, `readMoney()` floors at zero, and the three ages are
clamped in a chain, each bounded below by its predecessor and above by
`MAX_AGE`. `cur` tops out at `MAX_AGE - 2` so that `ret` and then `planAge`
still have room above it — otherwise the ordering rule and the ceiling
contradict each other at the top of the range. Nothing downstream re-checks
any of this; `read()` is the only gate.

Unbounded above is still true for the two money boxes, deliberately (€50M
invested is a legitimate thing to type). Only the lower bound is enforced.

---

## Design language

Do not drift from this. It's consistent throughout and the consistency is most
of the effect.

| Token | Value | Use |
|---|---|---|
| `--paper` | `#EFEDE6` | page background |
| `--raised` | `#F7F5F0` | cards, panels |
| `--ink` | `#182031` | text, target line |
| `--slate` | `#565F72` | secondary text |
| `--hair` | `#D6D2C8` | borders, gridlines |
| `--brass` | `#A67C3D` | accent, coast line, crossover |
| `--green` | `#2E6A57` | balance line |

- **Fraunces** (serif) for numbers and headings, **Inter** for body text.
- `font-variant-numeric: tabular-nums` on all figures so they don't jitter
  while a slider moves.
- Minimal text, generous whitespace. The top subtitle and bottom explainer
  span the full container width — no character-width cap on those two.
- The four judgment-call inputs (real return, net income, withdrawal rate,
  tax) each carry an "i" tooltip. The register is precise and lightly
  technical but still readable: `r_real ≈ r_nominal − π`, SWR and its
  target-multiple reciprocal, sequence-of-returns risk, Abgeltungssteuer on
  realized gains. Match that voice if you add more.

### Known cosmetic detail

`≈`, `⇒` and `→` don't exist in Inter, so the browser falls back to the system
sans for those three glyphs in the tooltips. This was equally true when the
page used Google Fonts. `π` renders correctly — it comes from a separate
one-glyph `@font-face` with `unicode-range: U+03C0`, because π lives in Inter's
Greek subset rather than the Latin one.

---

## Things that were broken and are now fixed

Don't reintroduce these.

1. **Clamp inside `read()`, never by writing into the inputs.** The ordering
   rules (retire after current, plan beyond retirement) are applied where the
   model reads its values, so no frame can ever be painted against an invalid
   pair. This replaces two successive bugs. The first: the clamp was a
   separate listener registered *after* the render listener, so dragging
   current age into retirement age painted an invalid frame and never
   repainted. The fix for that wrote corrected values straight back into the
   input elements before rendering — which caused the second: a number box
   rewritten on every keystroke cannot be typed into. Typing "70" into
   retirement age clamped the intermediate "7" up to cur+1, so the box went
   26, then 260, and no retirement age below the current age's successor was
   reachable by typing at all. Keep the clamp derived, not destructive.
2. **Ages are rounded in `read()`.** `step="1"` on a number input is
   validation-only — `.value` still hands back a typed `"25.5"`. A fractional
   age ended the yearly series half a year before `ret`, so the chart's final
   dot (drawn at `X(p.ret)`) detached from the end of its own polylines and
   the coast line stopped short of the target line. `readAge()` rounds; the
   boxes catch up via `normalize()`.
3. **Money is floored at zero, ages are capped.** Same root cause as 2, three
   more symptoms: a typed `-500`/mo drove the balance line below the axis and
   reported a plan "short" by more than the whole target; a negative current
   age put the crossover at "age -8"; and `max="120"` being advisory meant a
   typed `500` produced a retirement plan for age 501. `readMoney()` and the
   clamp chain handle all three. An **empty** box still reads as 0 — that is
   a real value, shown honestly by every live readout — and `normalize()`
   writes the 0 into the box once it is left, so box and model never disagree
   after a commit.
4. **Crossover label collisions.** The "stop saving · age N" label walks a
   ladder of candidate offsets and picks the first that stays inside the plot
   and clears the target and final-balance labels by 14px. Swept over ~139k
   slider combinations with zero collisions; `tools/check-labels.mjs` re-runs
   that sweep.
5. **Firefox range thumb** was 14px against Chrome's 18px, and Firefox drew its
   default bordered track. Both are now explicitly styled.
6. **Tooltip overflow, twice.** The `.info` tooltips are centred on an icon
   that can sit near the panel edge, so `placeTip()` measures and sets a
   `--shift` variable to keep the bubble inside the viewport, with the arrow
   staying on the icon. The chart tooltip had the same bug and did not
   inherit the fix, because it tracks a pointer rather than an icon: at 375px
   wide it ran ~120px off the right edge. It now flips and clamps itself (see
   "Chart hover").
7. **Controls with no accessible name.** Every `<label>` was bare — no `for`,
   not wrapping — so all 22 sliders and number boxes were anonymous to a
   screen reader and clicking a label focused nothing. Labels now point at
   their slider; the paired number boxes carry their own `aria-label` (two
   controls, one visible label); the four chip groups backed by a hidden
   input are named with `aria-labelledby`, since a `<label for>` cannot
   address a hidden input; and chips expose `aria-pressed` alongside the
   `.on` class, which `setChips()` keeps in step. `tools/check-model.mjs`
   asserts all of this against the markup.

---

## Verification

There is no test framework. There are two Node scripts under `tools/`, both
run with plain `node`, no install:

```
node tools/check-model.mjs     # re-derives the regression anchors, sweeps edge cases for NaN/Infinity,
                               # checks input sanitizing (rounding, clamps, non-destructive write-back)
                               # and the markup contract (accessible names, chip state, link previews)
node tools/check-labels.mjs    # 4 sweeps (~300k scenarios total: maintain, perpetuity, deplete, staged) for chart label collisions, ~2min
```

Run both after any change to the maths or the chart. They read `index.html`
directly, so they can't drift from the shipped code.

For anything touching the maths, also sanity-check the extremes by hand: age
55 → 56 (minimum span), zero savings with zero pot, 20% tax with 2.5% SWR, and
`inv` above the coast number (the "already coasting" branch).

---

## Open work

**Shipped — deplete vs. maintain.** The mode toggle ("last forever" vs
"deplete by an age"), the maintain sub-choice (SWR-based vs true perpetuity),
and the adjustable plan-until-age slider are all built — see "Deplete-mode
drawdown" above and the regression anchors for the exact formulas and values.

**Shipped — staged monthly savings.** A "Flat rate" vs "Staged" toggle;
staged mode supports 2–5 stages, each `{amount, duration}` except the last
(open-ended, runs to retirement). See the `annualAt` note under "Balance
path" above and the staged regression anchors for exact values. The stage
editor itself lives in its own full-width `#stagesPanel` below the main
grid (horizontal row of `.stage-card`s), not in the left assumptions column
— moved there because it was making that column much taller than the chart.

**Shipped — contributed line + chart hover.** A slate dotted "Contributed
(no growth)" line on the chart, and hovering anywhere on the chart shows a
guide line, marker dots, and an exact-value tooltip (age, balance,
contributed, and coast threshold where applicable). See "Contributed line
(chart)" and "Chart hover" above for the exact mechanics.

**Also discussed, not started:**

- State pension input (gesetzliche Rente) reducing the income the portfolio
  must cover. Biggest realism gain for a German user.
- Nominal/real toggle, re-expressing figures in future euros at an inflation
  assumption while keeping the real model underneath.
- Year-by-year data table under the chart, with CSV copy.
- Print stylesheet so a scenario prints as a clean one-pager.

---

## Deployment

**Live** at https://lse1202.github.io/coast-fire/, source at
https://github.com/lse1202/coast-fire (public repo — nothing sensitive in it,
just app source; going private would need paid GitHub Pro and wouldn't add
any real protection to the live page anyway, since GitHub Pages has no
auth). Pushing to `main` redeploys automatically in a minute or two.

**Password gate.** `index.html` shows a full-page password prompt before
revealing the calculator (search for "Password gate" in the `<script>`).
This is a casual deterrent, not real security — it's a static file with no
backend, so the password is visible to anyone who reads the page source.
Per the no-persistence hard constraint above, it uses no
sessionStorage/localStorage, so it re-prompts on every reload. Current
password: `glacier-amber-10`.

`og:url` and `rel=canonical` name the live GitHub Pages address, so **both
have to change if the site moves** (`docs/DEPLOY.md` covers the move). There
is no preview image in the repo, so `og:image` stays commented out rather
than pointing at a 404 and `twitter:card` is `summary`, not
`summary_large_image` — the large card renders badly with nothing to put in
it. Add a ~1200x630 PNG beside `index.html` and the two go back together;
`check-model.mjs` asserts they stay consistent.

`privacy.html`'s `[NAME]` and `[E-MAIL]` are filled in (Linda Sagnier /
linda.sagnier@gmail.com). `[ANSCHRIFT]` (postal address) is still a
placeholder — Art. 13 GDPR requires a full address for an identifiable
controller, not just name + email. A P.O. box or c/o address works fine if a
home address isn't wanted public.

`docs/DEPLOY.md` covers hosting, including the private-repo question: on a
free GitHub account Pages only publishes from a **public** repo, so making
this repo private would take the live site down. The arrangement that gives
private source *and* a public page is a private repo built by Vercel or
Netlify. That file also covers what to change in `privacy.html` if the host
stops being GitHub — the notice names the company receiving visitors' IPs, so
it has to match reality.

(It replaced `docs/DEPLOY-github-pages.md`, which assumed a public repo and
GitHub Pages throughout. The manual no-terminal upload path is still in there
as step 2, for re-deploying from scratch by hand.)

---

## Tone for user-facing copy

Precise, plain, unhurried. No exclamation marks, no marketing register, no
emoji. Numbers do the persuading. The footer disclaimer ("not financial
advice", and the explicit list of what the model ignores — sequence-of-returns
risk, German tax nuance, state pension) stays visible on any published version.
