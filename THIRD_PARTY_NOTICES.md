# Third-party notices

These open-source packages are used as dependencies (installed from npm, not copied):
WXT (MIT), React (MIT), Supabase JS (MIT), Dexie (Apache-2.0), Zod (MIT), Vite (MIT), Vitest (MIT), jsdom (MIT),
Mediabunny (MPL-2.0, unmodified, https://github.com/Vanilagy/mediabunny, joins Instagram's picture and sound files), lucide-react icons (ISC), @dnd-kit/core (MIT). Test tools: Playwright Core (Apache-2.0), fake-indexeddb (Apache-2.0).

No source code from other projects is copied into this repository (only the agent prompt files listed below). The Linkwarden extension (MIT) was considered for
the tag picker; this project uses its own simpler tag field instead.

## Claude Code agents in .claude/agents/
`planner.md`, `architect.md`, `code-reviewer.md`, `typescript-reviewer.md`, `database-reviewer.md`, `security-reviewer.md`,
`tdd-guide.md` and `build-error-resolver.md` are copied unchanged from ECC (https://github.com/affaan-m/ecc, commit 88e768f),
MIT License, Copyright (c) 2026 Affaan Mustafa (full text in .claude/agents/LICENSE-ecc.txt). Only these prompt files are copied; no ECC hooks or install scripts are used.

## yt-dlp (not included, started if installed)

https://github.com/yt-dlp/yt-dlp, Unlicense. `helper/install.bat` can install it through winget, which adds FFmpeg (GPL) and Deno (MIT).
