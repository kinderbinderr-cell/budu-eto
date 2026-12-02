#!/bin/bash
# Runs from a dedicated checkout. The profile's browser is never used.
set -euo pipefail
state=${1:?supply collector state directory}
shift
base=$(cd "$(dirname "$0")/.." && pwd)
cd "$state/repo"
git fetch --quiet origin main
git checkout --quiet --detach origin/main
"$state/venv/bin/python" -u "$base/server/collect-city-shelves.py" --channel chrome --workers 2 --output "$state/observations" "$@"
for attempt in 1 2 3; do
  git fetch --quiet origin main
  git checkout --quiet --detach origin/main
  "$state/venv/bin/python" "$base/scripts/publish-city-shelves.py" "$state/observations" data/city-retail.js
  git add -- data/city-retail.js
  if git diff --cached --quiet; then exit 0; fi
  git -c user.name='Budu Eto Prices' -c user.email='regional-prices@users.noreply.github.com' commit -qm 'Update verified regional grocery prices'
  if git push --quiet origin HEAD:main; then exit 0; fi
done
exit 1
