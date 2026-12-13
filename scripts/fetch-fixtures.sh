#!/usr/bin/env bash
# Downloads two real Fortnite replays (from the replay-reader demo project) for
# the integration tests. They are NOT committed: they belong to their authors.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p fixtures
BASE="https://raw.githubusercontent.com/xNocken/replay-reader-demo-project/master/replays"
for f in client-17.40-full.replay server-17.21.replay; do
  if [ ! -s "fixtures/$f" ]; then
    echo "Downloading $f ..."
    curl -fL --retry 3 -o "fixtures/$f" "$BASE/$f"
  fi
done
ls -la fixtures
