# Scan-to-capture and the Relationship Value Model — design

**Date:** 2026-12-18 · **Owner:** Alvin Silva · **Branch:** `feat/scan-capture-relationship-value`

## Intent

Capture is the link in DigiCon's chain (Identity → Share → Connect → **Capture** → Organize → Follow up → Measure → Grow) where the product earns its keep, and today it is a 10-field blank form. The north-star metric, *Meaningful Connections Created*, rises only if adding a connection takes seconds and the record is good enough to act on later. This work does three things:

1. **Scan instead of type.** Point the phone at a QR code or a paper business card; the form fills itself.
2. **A smarter form.** Dropdowns, chips and autocomplete from the user's own network replace free text.
3. **A stated formula** for what a relationship is worth now (*face value*) and what it could become (*potential value*), replacing the hand-set Health slider with a computed **Strength**.

## Goals, non-goals, anti-goals

- **Goals:** a connection captured from a QR in under 10 seconds; from a paper card in under 20; every scan reviewed by the user before saving; duplicates caught; values explainable to the user in one sentence each.
- **Non-goals:** bulk import of card stacks; CRM sync; machine-learned scoring; currency conversion.
- **Anti-goals:** saving anything the user didn't confirm; storing card photos; a score nobody can explain; a form wall longer than the old one.

## Constraints

- Stack: React 19 + react-router + TanStack Query + Supabase (Postgres, RLS, Edge Functions). Data access goes through `src/lib/api.ts` routes.
- Philippine Data Privacy Act: the user is recording a third party's details, so processing must be minimal and disclosed.
- iOS Safari has no `BarcodeDetector`; camera access needs HTTPS and a user gesture; a photo-upload fallback is mandatory.
- Edge Function browser bodies are capped at 16 KB by the shared `readJson`; the scan function needs its own cap.

## Approaches considered

**Reading a paper card**

| Option | Trade-off |
|---|---|
| On-device OCR (Tesseract.js) | Free and private, but 2–4 MB first download, middling accuracy on stylised cards, and it returns raw text, so names vs titles need guesswork heuristics. |
| **Server-side vision model (chosen)** | Labelled fields directly and high accuracy; about ₱0.10–₱1 per scan and the image goes to a processor. Mitigated by discarding the image immediately and a per-plan monthly quota. |
| Native-app SDK (ML Kit / Vision) | Best on-device quality, but DigiCon is a PWA. Ruled out. |

Chosen by Alvin on 2026-12-18. Rationale and consequences: `docs/adr/0001-business-card-photo-reading.md`.

**Reading QR codes:** native `BarcodeDetector` where present, `jsqr` (≈45 KB, lazy-loaded) everywhere else. A server round-trip for QR was rejected: QR decoding is cheap and exact on-device.

**Where the formula runs:** one pure TypeScript module (`src/lib/relationshipValue.ts`) used by the form preview, the list, and the detail page, with interaction counts supplied by the `relationships_with_next_action` view. A SQL port was rejected for now because two implementations drift. Consequence: the stored `health` column is a snapshot written on each save (see Open items).

## The capture flow

```
Add connection
 ┌ Scan QR ┐  Scan card   Type it in
 │ [ live camera ]  · or upload a photo
 └─────────┘
      ↓ decoded
 Review  ── "Already in your network: Maria Santos · Update her instead?"
 Name / Position / Company / …   (prefilled, editable)
 [ Save connection ]
```

- **Scan QR** decodes and classifies the payload:
  - DigiCon card URL (`…/c/:slug`) → fetch the public card (`GET /public/cards/:slug`) and prefill name, title, company, email, phone, website, avatar. Source: `qr_scan`.
  - vCard (2.1/3.0/4.0) or MECARD → parse FN/N, ORG, TITLE, TEL, EMAIL, URL. Source: `qr_scan`.
  - `mailto:` / `tel:` → that field. Any other URL → Website. Other text → Notes.
- **Scan card** captures or uploads a photo, downsizes it in the browser (longest edge 1600 px, JPEG), posts it to the `scan-business-card` Edge Function, and prefills the returned fields. Source: `card_scan`. A line under the camera says: *"The photo is sent to our AI provider to read the text, then discarded. It is never stored."*
- **Type it in** opens the same form empty. Source: `manual`.
- **Duplicates:** before save, the candidate is compared with the user's network (email case-insensitive; phone by the last 10 digits). A match offers *Update {name}* (merging non-empty scanned fields into the existing record) or *Save as new*.

## The smart form

| Field | Control |
|---|---|
| Name* · Position · Company | text; Company autocompletes from your network |
| Relationship type (`category`) | select: Client, Prospect client, Partner, Investor, Mentor, Talent, Supplier, Peer, Contact |
| Their role (`decision_role`, new) | select: Decision-maker, Influencer, Gatekeeper, Peer / unknown |
| Where you met · Date met | text with your past events suggested · date (today) |
| Interest | one-tap chips (Partnership, Buying from me, Selling to me, Hiring, Job seeking, Investment, Mentorship, Referral, Collaboration) or free text |
| Relationship status | select, each option showing its stage probability |
| Opportunity value | currency select (`currency`, new, default PHP) + amount |
| Tags | chip input; suggestions from your existing tags |
| Email · Phone · Website · Notes | under "More details" when empty, open when a scan filled them |
| Live preview | Strength, face value, potential value update as you type |

## The Relationship Value Model

All three numbers are computed from data DigiCon already holds. Weights are named constants so they can be tuned without changing the shape.

### 1. Strength S ∈ [0, 1] (shown as 0–100, replaces Health)

Based on tie-strength research (Granovetter 1973; Marsden & Campbell 1984; Gilbert & Karahalios 2009), which finds that recency, frequency, reciprocity and depth together predict how strong a tie is.

```
S = 0.35·R + 0.25·F + 0.25·Q + 0.15·D
```

| Term | Formula | Meaning |
|---|---|---|
| Recency R | `2^(−d / 30)` | d = days since last contact. Halves every 30 days without contact (exponential tie decay, Burt 2000). |
| Frequency F | `1 − e^(−n / 3)` | n = interactions in the last 90 days, counting the first meeting if it falls in that window. Saturates: 1 → 0.28, 3 → 0.63, 6 → 0.86. |
| Reciprocity Q | `0.5·I + 0.5·W` | I = 1 if they shared their details with you (public card, QR, card), 0.5 if typed in. W = share of those n interactions that were two-way (meeting, call, reply received). |
| Depth D | filled / 7 | Of: email, phone, company, position, where met, interest, notes. |

Worked examples (unit-tested): a contact scanned today with five details filled scores **78**; the same contact typed in scores **59**, because nothing yet shows the tie is two-way. Logging a call or meeting closes most of that gap. Sixty days without contact takes about 26 points off either.

### 2. Face value FV: what the relationship is worth today

Risk-adjusted expected value, as in a weighted sales pipeline, discounted by tie strength:

```
FV = V · p(status) · S
```

V = stated opportunity value. p(status): New 0.05 · Connected 0.10 · Prospect 0.15 · Follow Up 0.20 · Qualified 0.25 · In Progress 0.40 · Opportunity 0.50 · Active 0.70 · Partner 0.80 · Customer 0.90 · Dormant 0.02.

### 3. Potential value PV: what it could become if nurtured

```
PV = V · [ p + (p_max − p) · S · A ]  +  B
B  = κ · M · A · S
```

- `p_max = 0.90`: the best reachable stage (Customer).
- `(p_max − p) · S · A`: the share of the remaining gap that this relationship can realistically close. Stronger ties with more authority close more of it.
- `A`, the authority weight from Their role: Decision-maker 1.0 · Influencer 0.7 · Peer / unknown 0.5 · Gatekeeper 0.4.
- `B`, the introduction value: the expected worth of one referral through this person (weak-tie and brokerage effects; Granovetter 1973, Burt 1992). `M` = median non-zero opportunity value in the user's network in the same currency (0 if none); `κ = 0.25`.
- Properties: `PV ≥ V·p ≥ FV`. A contact with no stated deal still has potential through B.

Each number carries a one-line explanation in the UI, for example: *"Strength 76: met today, details shared by them, 5 of 7 details filled."*

## Data changes (migration `20261218020000_scan_capture_relationship_value.sql`)

- `relationships.decision_role text NOT NULL DEFAULT ''` (checked against the four roles or empty).
- `relationships.currency text NOT NULL DEFAULT 'PHP'` (`^[A-Z]{3}$`).
- `relationships_source_check` widened to `manual | public_card | qr_scan | card_scan`; the guard trigger lets a user label their own capture as a scan but still reserves `public_card` for `connect_from_public_card()`.
- A scanned capture opens its timeline with a two-way "Met in person" interaction (typed captures keep "Added to network").
- `relationships_with_next_action` recreated with `interactions_90d` and `two_way_90d`.
- `card_scans` table (user_id, created_at) for the monthly quota. Users can read their own rows; only the service role writes.

## The `scan-business-card` Edge Function

POST `{ image: <base64 JPEG>, media_type }` with the user's JWT → `{ fields: {name, position, company, email, phone, website, address?}, remaining }`.

- Requires a signed-in first-party user (`requireUser`). Body cap 3 MB.
- Quota per calendar month: free 10, pro and business 300, counted in `card_scans` *before* the provider call. Over quota → 402 with an upgrade message.
- Calls the Anthropic Messages API (`CARD_SCAN_MODEL`, default `claude-haiku-5-5`) with a forced tool call whose schema is the field set, so the output is structured. The image is never written to storage or logs.
- Secrets: `ANTHROPIC_API_KEY`; optional `CARD_SCAN_MODEL`. Missing key → 503 "Card scanning is not configured", and the UI falls back to QR or typing.

## Interaction kinds

Logging an interaction gains a type: Note, Call, Meeting, Message sent, Reply received. Call, Meeting and Reply received count as two-way for W.

## Left to the builder

Component structure, the camera hook, chip-input styling, exact copy, and test layout.

## Open items for Alvin

1. Monthly quota numbers (10 free / 300 paid) are placeholders. Now configurable through GitHub variables without a code change.
2. ~~The stored `health` drifts between saves.~~ Resolved in `20261218030000_relationship_strength_live.sql`: `digicon_strength()` is a SQL port of S, the view exposes live `strength`, and the dashboard averages it. Parity with the TypeScript is pinned by `supabase/tests/05_relationship_strength.sql`.
3. Network totals are shown per currency; no conversion. The dashboard and Analytics now also keep currencies apart (`opportunity_value_by_currency`).
4. ~~The privacy notice should name the AI processor.~~ Done: Privacy Policy sections 2 and 7.
