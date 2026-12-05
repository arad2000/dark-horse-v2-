# Supervisor order — round 29

Date: 2026-10-19 · Branch: `arena/dcb80cff-dark-horse-v2` · PR #406 stays Draft.

## The order, verbatim intent

1. **PR #406 must not merge.**
2. Separate the counsellor programme from the `micro_motives.json` rewrite.
3. The scientific file, `app.js`, and the purchase effect must not be touched in that PR.
4. The counsellor page and `?ref=` capture, **if they stay**, go in a **fresh Draft based on `main`** — nothing else.
5. Until the server has `plan_code` and the application form endpoint, the **live purchase page must not change**.
6. No commission, no counsellor panel, no pack may be activated.
7. It stays a Draft. Merge only on a supervisor order.

## What was actually on the branch when the order arrived

Recovery note: the sandbox lost the object database between turns. The pushed
branch was re-fetched from `origin` and the working tree restored to
`a34a443`; nothing was lost from the remote.

Branch contents at `a34a443`:

| commit | contents | verdict |
|---|---|---|
| `3c98d80` … `ae34d23` | the audit docs and the `micro_motives.json` rewrite (217 texts) | **not mine**, stays with PR #406 only |
| `6e7ba00` | merge of `origin/main` into the branch (brought `main`'s own `micro_motives v2` key into `docs/app.js`, re-locked 2 sha256 fingerprints) | sync only; belongs to the PR-#406 line |
| `d8def6c` | counsellor page, `?ref=` capture, purchase-dialog change | mixed — violates items 2, 3, 5 |
| `a34a443` | design record `docs/CONSULTANT_PROGRAM_V1.md` | doc only |

So the work was **not** separated. That is the violation this round fixes.

## How it is separated

New branch, cut from `origin/main` (`b3f4ceb`) — `feat/consultant-program-draft`.

**Goes in (FRONT-ONLY):**
- `docs/consultants.html` — three tracks, application form that only files an
  application; no code issuance, no rate, no payout.
- `docs/referral_code_capture_v1.js` — `?ref=` → 60-day local storage →
  pre-fills **empty** referral inputs. No `fetch`, no account, no commission.
- `docs/privacy.html` — disclosure of the 60-day storage, what a referrer can
  and cannot see, and the application form's data.
- `scripts/frontend/build_public_artifact.py` + `public_allowlist.json` —
  the two new files must be allowlisted or the Liara build refuses them.
- `tests/test_referral_capture_and_consultants.js` (front-only assertions).
- `docs/CONSULTANT_PROGRAM_V1.md` — design record, with the status corrected.

**Does NOT go in:**
- `docs/data/micro_motives.json` — untouched.
- `docs/app.js` — untouched (so **both** sha256 fingerprint tests are untouched too).
- `docs/commercial_ui.js`, `docs/commercial_ui_bridge_v2.js`,
  `docs/auth_api_client.js`, `docs/post_auth_flow_policy.js`,
  `docs/shell.js`, `docs/index.html` — the purchase surface stays exactly as
  `main` ships it. No price, no pack, no `plan_code`.
- `tests/test_pack_tiers.js` and the `test_p0_…` / `test_security_contracts`
  edits — they only exist to assert the purchase change, which is deferred.
- The audit docs — they belong to the `micro_motives` line.

**Net effect on the live purchase flow: zero.** No file that draws the price,
the modal, the payment request or the profile button is modified, and
`docs/index.html` is not modified at all (so no cache-bust, no new script tag).

## Deferred (do not build until the server can support it)

1. `GET /billing/packs` returning the tiers — exists but carries the old data.
2. `POST /billing/create-payment` accepting `plan_code` — not implemented.
3. `POST /api/v1/consultant-applications` — does not exist.
4. Deactivating `pack_3_tests` — server-side decision, not taken.
5. Counsellor panel, commission accrual for counsellors, any pack switch —
   **not activated**. The existing marketer machinery stays as it is.

## Open question for the supervisor

Item 5 says the live purchase page must not change. The counsellor page as
written promises commission "from purchases, 30-day delay". Two readings:

- **(a)** the page may go live as a *programme description + application form*
  while the purchase surface is frozen — commission then exists only in the
  signed contract, nothing accrues in the app;
- **(b)** nothing goes live until the server exists — ship it as a Draft only.

This Draft implements (a) with explicit wording that nothing is activated
automatically, and (b) is satisfied by simply not merging. Say which.

---

## Round 30 order — both PRs stay Draft

1. **Neither #406 nor #423 merges.** #406 stays Draft because of the
   `micro_motives` rewrite; #423 stays Draft until the server really has the
   application endpoint and the commission.
2. **If the counsellor page is ever published**, it must say the programme is
   not open yet.
3. **The page may not say «درخواست ثبت شد»** while the server has not stored
   anything.

Applied on `feat/consultant-program-draft`:

| item | before | now |
|---|---|---|
| programme status | nowhere on the page | banner: «برنامه هنوز باز نیست» + lists what is not active |
| form note | "your details will be stored" | "the form is not connected to the server; nothing is stored" |
| button | «ارسال درخواست» | «آماده‌سازی درخواست» |
| success path | any 2xx = «درخواست ثبت شد» | only `body.stored === true` may say that; anything else falls back |
| fallback card | «درخواست برای بررسی ثبت شد» + «درخواست شما ثبت شد» | «درخواست شما هنوز ثبت نشده است» + «هنوز جایی ذخیره نشده» |
| FAQ payout | described as if live | "no payment is in progress; the programme is not open" |

Locked by three new mutations (banner removed, `stored` check removed, fallback
claims review) — all three are caught by
`tests/test_referral_capture_and_consultants.js`.

Still untouched, byte-identical to `main`: `docs/app.js`,
`docs/data/micro_motives.json`, `docs/commercial_ui.js`,
`docs/auth_api_client.js`, `docs/commercial_ui_bridge_v2.js`,
`docs/post_auth_flow_policy.js`, `docs/shell.js`, `docs/index.html`.
