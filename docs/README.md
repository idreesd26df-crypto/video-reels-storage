# Project documents

- [Plan v1](plan-v1.md): what the tool does, the free stack, phases (exported from the planning doc, Dec 24 2026).
- [Architecture v1](architecture-v1.md): components, data flows, database schema with row-level security, sync rules, decisions (Dec 24 2026).
- [Changelog](CHANGELOG.md): every release from 0.5.0 on, with deploy steps.
- [architecture-sql/](architecture-sql/): the first schema draft and its role tests (made-up users only).
- [Getting started](GETTING-STARTED.md): set up a computer, run tests, load the extension, release and deploy.
- [research/](research/): how other tools show creator stats and sort videos.

Release packages (extension zip, web zip, Android APK) for every version are in [releases/](../releases/README.md) and on the app's /download page. Server function single-file builds and migrations to paste into the Supabase dashboard are on the `function-bundles` branch. No keys or secrets are kept in this repository: the app reads its public connection settings from a Cloudflare Worker at run time, and server secrets live only in the Supabase dashboard.
