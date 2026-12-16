# Archive

Historical documents kept for context. None of them describes how DigiCon works today;
the README and `docs/DEVELOPER.md` do.

| File | What it was |
|---|---|
| `2026-12-08-production-hardening-plan.md` | The FastAPI-era hardening plan, with a status table showing every task done or superseded by the Supabase move |
| `2026-emergent-living-spec.md` | The original Emergent-generated product and stack spec (FastAPI + MongoDB) |

Files removed in the 16 December 2026 cleanup (the merged hardening patch, unused
images, a dead ESLint config and a stale file-list checker) are recoverable from the
git tag `archive/pre-cleanup-2026-12-16`:

```bash
git fetch origin tag archive/pre-cleanup-2026-12-16
git show archive/pre-cleanup-2026-12-16:public/what-is-digicon.png > what-is-digicon.png
```
