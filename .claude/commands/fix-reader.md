---
description: Fix a TikTok / Instagram / YouTube page reader after the site changed
argument-hint: <site and what broke, e.g. "instagram followers show as missing">
---
A page reader broke: $ARGUMENTS
1. Find the reader in `packages/core/src` (grep for the site name) and its tests in `packages/core/test`.
2. Ask me to paste the relevant part of the page's HTML (or save it) if you don't have it. Replace any real names,
   handles, numbers and captions with made-up ones before saving it as a fixture in `packages/core/test/fixtures/`.
3. Write a failing test against the new fixture first, then fix the reader so both old and new fixtures pass.
4. Read only what the page already shows: no extra requests, no scrolling (Auto scroll is a separate button the user presses).
5. Run /test-all, then tell me how to check it live (rebuild, reload the extension, reload the site tab).
