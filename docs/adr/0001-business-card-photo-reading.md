# ADR-0001: Read photos of paper business cards with a server-side vision model

**Status:** Accepted
**Date:** 2026-12-18
**Deciders:** Alvin Silva (product owner, systems architect)

## Context

DigiCon users meet people who hand them paper cards. Typing those cards in is the slowest step in capture, and capture is the link the product competes on. We need to turn a phone photo of a card into labelled fields (name, position, company, email, phone, website) for the user to review before saving.

Forces:

- **Accuracy matters more than raw text.** The output has to be *labelled*. Telling a name from a job title from a company is the hard part, and Filipino cards often mix English, Filipino and stylised logos.
- **DigiCon is a PWA.** It has no native SDKs. It runs on iOS Safari and on low-end Android phones on mobile data.
- **Data Privacy Act (RA 10173).** The card belongs to a third party. Processing must be proportionate, disclosed, and kept to a minimum.
- **Cost.** Free-tier users must not be able to run up an unbounded provider bill.

## Decision

Send a downsized JPEG (longest edge 1600 px) to a Supabase Edge Function, `scan-business-card`. It calls a vision-capable LLM (Anthropic Messages API, default model `claude-haiku-5-5`, configurable through `CARD_SCAN_MODEL`) with a forced tool call that returns the fields as structured JSON. The image is held in memory for that one request and never written to storage or logs. Each scan is counted against a monthly per-plan quota before the provider is called. The user always reviews the fields before anything is saved.

## Options considered

### Option A: On-device OCR (Tesseract.js)
| Dimension | Assessment |
|-----------|------------|
| Complexity | Medium: OCR plus heuristics to label lines |
| Cost | Free per scan |
| Scalability | Unlimited (runs on the client) |
| Team familiarity | Medium |

**Pros:** the image never leaves the device; works offline once cached; no quota needed.
**Cons:** a 2–4 MB language-data download on first use; weak on stylised or low-contrast cards; returns unlabelled text, so name and title detection is brittle; slow on low-end phones.

### Option B: Server-side vision model (chosen)
| Dimension | Assessment |
|-----------|------------|
| Complexity | Low on the client; one Edge Function |
| Cost | About ₱0.10–₱1 per scan, capped by quota |
| Scalability | Bounded by quota and provider rate limits |
| Team familiarity | High: same Edge Function pattern as the Stripe functions |

**Pros:** returns labelled fields directly; robust to layout, fonts and mixed languages; tiny client footprint; the model can be upgraded without shipping client code.
**Cons:** the image goes to a processor (needs disclosure); costs money per scan; needs network.

### Option C: Native SDKs (Google ML Kit / Apple Vision)
Not available to a PWA. Rejected.

## Trade-off analysis

The deciding factor is labelled output. Option A's text would still need a labelling step, and doing that well on-device means either brittle regexes or shipping a model. Option B gives labelled fields in one call, and its privacy cost is contained by three measures: the image is discarded after the request, the purpose is disclosed at the point of capture, and only the fields the user confirms are stored. Cost is bounded by the quota.

## Consequences

- **Easier:** fast, accurate capture from paper cards; swapping the model or provider touches only the Edge Function.
- **Harder:** card scanning needs network and a configured `ANTHROPIC_API_KEY`. Without them the UI falls back to QR and typing.
- **Revisit:** the quota numbers once real cost data exists; adding Tesseract.js as an offline fallback if users ask for it; naming the processor in the privacy notice.

## Action items

1. [x] `scan-business-card` Edge Function with quota (`card_scans` table) and forced-tool structured output.
2. [x] Client downscaling and a disclosure line on the Scan card tab.
3. [ ] Add `ANTHROPIC_API_KEY` as a GitHub repository secret, then run **Deploy Supabase**. The workflow now copies it to the function (`docs/deploy-supabase.md`).
4. [x] Privacy Policy names the AI processor (sections 2 and 7, updated December 18, 2026).
5. [ ] Confirm the quota. Defaults stay 10 free and 300 paid a month, now changeable without code through the `CARD_SCAN_LIMIT_FREE` / `CARD_SCAN_LIMIT_PAID` GitHub variables (`0` makes a tier scan-free).
