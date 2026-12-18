# DigiCon Scan-to-Capture and Relationship Value — Implementation Notes

**Repo:** `secretariatlivable/digicon` · **Branch:** `feat/scan-capture-relationship-value` · **Date:** 2026-12-18
**In the repo:** design `docs/superpowers/specs/2026-12-18-scan-capture-relationship-value-design.md`, decision `docs/adr/0001-business-card-photo-reading.md`

## What changed for the user

"Add connection" opens on three tabs:

| Tab | What happens | Source recorded |
|---|---|---|
| **Scan QR** (default) | Live camera, or upload a photo. A DigiCon card QR (`…/c/:slug`) fills the record from the public card. vCard, MECARD, `mailto:` and `tel:` are parsed. Other links go to Website. | `qr_scan` |
| **Scan card** | Photograph a paper card. It is read by the `scan-business-card` Edge Function. | `card_scan` |
| **Type it in** | The same form, empty. | `manual` |

- Every scan lands on a **review form**. Nothing is saved until the user confirms.
- **Duplicates:** if the email or phone (last 10 digits) matches someone already in the network, the user can **Update {name}** (merges the scanned fields, appends notes, logs "Met in person") or **Save as new**.
- **Smart form:** Relationship type, Their role (Decision-maker / Influencer / Gatekeeper / Peer), interest chips, status with its stage probability, a currency picker (PHP default), tag chips suggested from the network, and Company and event autocomplete. Email, phone, website and notes sit under "Contact details and notes" and open automatically when a scan filled them.
- **Interactions** now have a type: Note, Call, Meeting, Message sent, Reply received.

## Decision: how card photos are read

**Server-side vision model** (chosen 2026-12-18), not on-device OCR.

- **Flow:** the browser downsizes the photo to a JPEG with a longest edge of 1600 px. The Edge Function calls the Anthropic Messages API (default model `claude-haiku-5-5`, override with `CARD_SCAN_MODEL`) with a forced tool call, so the fields come back labelled.
- **Privacy:** the image is never stored or logged. The UI says: *"The photo is sent to our AI provider to read the text, then discarded. It is never stored."*
- **Quota:** each scan is counted in `card_scans` **before** the provider is called. Placeholder limits are **10 a month free, 300 paid** (Asia/Manila calendar month).
- **Why not Tesseract.js:** it returns unlabelled text (name vs title vs company is the hard part), has a 2–4 MB first download, and is weak on stylised cards.

## The Relationship Value Model

Implemented once, in `src/lib/relationshipValue.ts`, and unit-tested.

**Strength** S (0–1, shown as 0–100; replaces the manual Health slider):

`S = 0.35·R + 0.25·F + 0.25·Q + 0.15·D`

- R (recency) = `2^(−days since last contact / 30)`
- F (frequency) = `1 − e^(−n/3)`, where n = interactions in the last 90 days
- Q (reciprocity) = `0.5·I + 0.5·W`. I = 1 if they shared their details (public card, QR or card scan), 0.5 if typed. W = share of interactions that were two-way.
- D (depth) = filled details out of 7

**Face value**, worth today: `FV = V · p(status) · S`
Stage probabilities: New 5% · Connected 10% · Prospect 15% · Follow Up 20% · Qualified 25% · In Progress 40% · Opportunity 50% · Active 70% · Partner 80% · Customer 90% · Dormant 2%.

**Potential value**, could become: `PV = V · [p + (0.90 − p) · S · A] + κ · M · A · S`
- A, the authority weight from Their role: Decision-maker 1.0 · Influencer 0.7 · Peer or unknown 0.5 · Gatekeeper 0.4
- M = the network's median non-zero deal in the same currency; κ = 0.25 (the value of one introduction)
- PV is never below FV

**Worked examples:** a contact scanned today with five details filled scores Strength 78; the same contact typed in scores 59.

**Grounding:** Granovetter (1973) on tie strength and weak ties, Marsden & Campbell (1984) and Gilbert & Karahalios (2009) on tie-strength predictors, Burt (1992, 2000) on brokerage and tie decay. Face value follows weighted-pipeline expected value.

## Database (`20261218020000_scan_capture_relationship_value.sql`)

- New columns `relationships.decision_role` and `relationships.currency`. Existing rows were labelled **USD**, as the old form promised; new rows default to PHP.
- `source` now also allows `qr_scan` and `card_scan`. `public_card` stays reserved for `connect_from_public_card()`.
- A scanned capture opens its timeline with a two-way "Met in person" interaction.
- `relationships_with_next_action` gains `interactions_90d` and `two_way_90d`.
- New `card_scans` table: RLS on, readable by its owner, written only by the service role.
- The cutover migration now drops and recreates the view, so re-running it stays idempotent.

## Verification (2026-12-18)

- `tsc -b`: 0 errors · `oxlint`: clean · `vitest`: 160/160 (33 new) · preflight ✓ · `vite build` ✓
- `deno check`: all 6 Edge Functions ✓
- `supabase/tests/run.sh`: 142/142 assertions (11 new), migrations idempotent. The USD relabel was checked by hand.
- Headless Chrome: no console errors. A vCard QR decoded through jsQR (the iOS path) filled all six fields.
- **Not verified:** the camera on real phones; a real card read against the API (no key in the sandbox).

## Before card scanning goes live

1. `supabase secrets set ANTHROPIC_API_KEY=…`
2. Name the AI processor in the privacy notice (Data Privacy Act).
3. Confirm the quota numbers (`supabase/functions/_shared/cardScan.ts`).

## Open items

- Stored `health` is a snapshot written on save, so the dashboard average drifts between saves. Fix with a nightly refresh (pg_cron) or a SQL port of Strength.
- Network totals are shown per currency, with no conversion.
- `get_public_card` counts a QR scan as a card view, which is probably right but worth confirming.
