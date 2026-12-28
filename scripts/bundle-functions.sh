#!/usr/bin/env bash
# Builds one single-file .js per Supabase edge function into dist-functions/, for pasting into the
# Supabase dashboard's function editor (Edge Functions > <name> > Code > index.ts > Deploy updates).
# With the Supabase CLI you can skip this and run: npx supabase functions deploy <name> --project-ref <ref>
# Usage: scripts/bundle-functions.sh [name ...]   (no names = every function)
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
cd "$ROOT"
mkdir -p dist-functions
NAMES=("$@")
if [ ${#NAMES[@]} -eq 0 ]; then
  for d in supabase/functions/*/; do n=$(basename "$d"); [ "$n" = "_shared" ] || NAMES+=("$n"); done
fi
for n in "${NAMES[@]}"; do
  npx --no-install esbuild "supabase/functions/$n/index.ts" --bundle --format=esm --platform=neutral \
    --log-level=warning --outfile="dist-functions/$n.js"
  echo "dist-functions/$n.js ($(wc -l < "dist-functions/$n.js") lines)"
done
