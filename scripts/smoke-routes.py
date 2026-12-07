#!/usr/bin/env python3
"""Smoke-test public routes of a built DigiCon SPA in a real browser.

Each route must render without the root error screen ("Something went wrong") and
without console errors. Failed requests to the placeholder Supabase project and to
/api are ignored: the smoke build has no backend.

Usage:
    VITE_SUPABASE_URL=https://placeholder.supabase.co VITE_SUPABASE_ANON_KEY=x npx vite build
    npx vite preview --port 4173 &
    python3 scripts/smoke-routes.py [--base-url http://localhost:4173]

Uses Playwright's bundled Chromium when installed, otherwise /usr/bin/google-chrome
(override with CHROME_PATH). Exit code 0 = all routes passed.
"""

import argparse
import os
import sys

from playwright.sync_api import Error as PlaywrightError
from playwright.sync_api import sync_playwright

ROUTES = ["/", "/login", "/signup", "/pricing", "/support", "/blog", "/about", "/c/test-slug"]
ERROR_SCREEN = "Something went wrong"
IGNORED_HOSTS = ("placeholder.supabase.co",)


def _ignored(text: str) -> bool:
    """Console noise caused only by the missing backend / placeholder Supabase project."""
    if any(host in text for host in IGNORED_HOSTS):
        return True
    if "/api/" in text:
        return True
    # Chrome logs failed fetches without the URL in the message text.
    return text.startswith("Failed to load resource")


def _launch(p):
    try:
        return p.chromium.launch()
    except PlaywrightError:
        return p.chromium.launch(executable_path=os.environ.get("CHROME_PATH", "/usr/bin/google-chrome"))


def check_route(browser, base_url: str, route: str) -> list[str]:
    page = browser.new_page()
    errors: list[str] = []
    page.on(
        "console",
        lambda msg: errors.append(f"console: {(msg.text.splitlines() or [''])[0]}")
        if msg.type == "error" and not _ignored(msg.text)
        else None,
    )
    page.on("pageerror", lambda exc: errors.append(f"pageerror: {exc}"))
    try:
        page.goto(base_url.rstrip("/") + route, wait_until="networkidle", timeout=30_000)
    except PlaywrightError as exc:
        errors.append(f"navigation: {exc}")
    body = page.inner_text("body") if not page.is_closed() else ""
    if ERROR_SCREEN in body:
        detail = body.split(ERROR_SCREEN, 1)[1].strip().splitlines()
        errors.insert(0, f'error screen: "{ERROR_SCREEN}" {detail[0] if detail else ""}'.rstrip())
    page.close()
    return errors


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--base-url", default="http://localhost:4173")
    args = parser.parse_args()

    failures = 0
    with sync_playwright() as p:
        browser = _launch(p)
        for route in ROUTES:
            errors = check_route(browser, args.base_url, route)
            if errors:
                failures += 1
                print(f"FAIL {route}")
                for err in errors:
                    print(f"     {err}")
            else:
                print(f"ok   {route}")
        browser.close()
    print(f"\n{len(ROUTES) - failures}/{len(ROUTES)} routes passed")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
