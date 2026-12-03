# Publishing: private code, public page

The goal here is a repository nobody else can read, and a calculator anyone
with the link can use. Those are two separate things, and GitHub alone can't
give you both on a free account.

## Why not GitHub Pages

On a free GitHub account, **Pages only publishes from a public repository**.
Private repos get Pages on Pro, Team and Enterprise. So making the repo private
on the free plan takes the site offline — the two goals collide.

Note also what "private" buys on the paid plans: it hides the *source*, not the
page. A Pages site built from a private repo is still publicly visible. Truly
access-controlled Pages is an organisation/Enterprise Cloud feature.

## The arrangement that works

Keep the code on GitHub, private. Let a hosting service build the site from it.

```
GitHub (private repo)  ──build──▶  Vercel or Netlify  ──▶  public URL
   only you can read                                        anyone can open
```

Both Vercel's Hobby plan and Netlify's free tier connect to private personal
repositories and publish the result publicly, at no cost. You authorise their
GitHub app once; it keeps read access to that repo even though it's private.

Vercel's Hobby plan is restricted to **non-commercial, personal use**, which a
personal finance calculator is. If you ever put it behind a paywall or attach
it to consulting work, that becomes a Pro plan.

---

## Step 1 — Create the repository as private

If it doesn't exist yet:

1. <https://github.com/new>
2. **Repository name:** `coast-fire`
3. Select **Private**.
4. Leave "Add a README" unticked — there's one in the project.
5. **Create repository.**

**If you already created it as public,** switch it: **Settings** → scroll to
**Danger Zone** → **Change repository visibility** → **Make private** →
type the repo name to confirm.

One honest caveat on retracting: anything that was public may already have been
cloned, forked or indexed. For this project that's harmless — it's a
calculator, there are no secrets in it — but the general rule is that making a
repo private hides it going forward, it doesn't un-publish the past.

## Step 2 — Get the files in

Easiest without a terminal: on the empty repo page, click **uploading an
existing file**, then drag in everything from the project folder:

```
index.html   privacy.html   FONT-LICENSES.txt   README.md
CLAUDE.md    .gitignore     .nojekyll           docs/   tools/
```

**`.nojekyll` and `.gitignore` are hidden files.** Press **Cmd+Shift+.** in
Finder to show them before dragging. (`.nojekyll` only matters for GitHub
Pages, so if you're going the Vercel route it's harmless either way.)

Or let Claude Code do it: "initialise a git repo, commit everything, and push
it to my private GitHub repo" — it will walk you through authenticating.

## Step 3 — Connect the host

### Vercel (recommended — you've seen it work with Loopfinder)

1. <https://vercel.com/signup> → **Continue with GitHub**.
2. **Add New → Project**.
3. Find `coast-fire` in the list. If private repos don't appear, click
   **Adjust GitHub App Permissions** and grant access to that repository.
4. **Framework Preset:** Other. **Build Command:** leave empty.
   **Output Directory:** leave empty (the repo root is the site).
5. **Deploy.**

You get `https://coast-fire-<something>.vercel.app`. Rename it under
**Settings → Domains** if you want something tidier.

### Netlify (equivalent)

1. <https://app.netlify.com/signup> → **GitHub**.
2. **Add new site → Import an existing project → GitHub**, pick `coast-fire`.
3. Build command: empty. Publish directory: `.` (the root).
4. **Deploy site**, then rename under **Site configuration**.

## Step 4 — After the first deploy

Every push to the repo now rebuilds the site automatically. Edit a file in
GitHub's web editor, commit, and the live page updates in a minute or two. The
URL never changes.

---

## Before anyone else sees it

**Fill in the privacy notice.** `privacy.html` contains `[NAME]`,
`[ANSCHRIFT]` and `[E-MAIL]` under „Verantwortliche Stelle". Art. 13 GDPR
requires an identifiable controller, so these must be real before the page is
public.

**Update the host named in it.** The notice currently names GitHub as the
host. If you deploy on Vercel, that section needs to say Vercel Inc. instead —
it's the company actually receiving visitors' IP addresses. Ask Claude Code to
swap it; the German and English sections both mention it.

**Impressum.** A purely private, non-commercial page generally doesn't need one
under §5 DDG. The line blurs if the page reads as institutional or
professional. Publishing as a private individual is very likely fine; anything
presented alongside KIT work is worth checking with them first.

None of this is legal advice — it's the shape of the issue so you know what to
check.

---

## If you'd rather keep it all in one place

GitHub Pro is about $4/month and enables Pages from a private repo, so you'd
skip Vercel entirely. Fewer moving parts, one bill. The page is still publicly
visible either way — you're paying to hide the source, not the site.
