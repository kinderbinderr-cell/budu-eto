#!/bin/bash
# Called by cron on the price server. Each run gets an empty observations directory.
set -euo pipefail
state=${1:?server state directory required}
target=${2:?public feed path required}
shift 2
base=$(cd "$(dirname "$0")/.." && pwd)
exec 9>"$state/collect.lock"
flock -n 9 || exit 0
run=$(mktemp -d "$state/run.XXXXXXXX")
trap 'rm -rf -- "$run"' EXIT
start=$(date +%s%3N)
collect_flags=(--discover)
pack_flags=()
if [[ ${1:-} == --local-hours ]]; then
  shift
  collect_flags+=(--local-hours --repair-from "$target")
  pack_flags+=(--repair)
elif [[ ${1:-} == --repair ]]; then
  shift
  collect_flags+=(--repair-from "$target")
  pack_flags+=(--repair)
fi
if (( $# )); then
  [[ $1 == --cities && $# -ge 2 ]] || { echo "Expected --cities and city IDs" >&2; exit 2; }
  collect_flags+=("$@")
  pack_flags=(--repair)
fi
python3 -u "$base/server/collect-regional-html.py" "${collect_flags[@]}" --seed "$state/targets.json" --output "$run" --workers 3
if [[ -z $(find "$run" -type f -name '*.json' -print -quit) ]]; then exit 0; fi
python3 "$base/scripts/pack-regional-feed.py" "$run" "$target" "$start" "${pack_flags[@]}"
