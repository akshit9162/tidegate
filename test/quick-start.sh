#!/usr/bin/env bash
# Exercise the README quick start against this checkout, with no account or model key.
set -euo pipefail
cd "$(dirname "$0")/.."
scratch=$(mktemp -d)
cleanup() {
  if [[ -n "${pid:-}" ]]; then
    kill "$pid" 2>/dev/null || true
    wait "$pid" 2>/dev/null || true
  fi
  rm -rf "$scratch"
}
trap cleanup EXIT

# Install the proposed CLI instead of testing the last release on npm.
npm install --global --prefix "$scratch" .
export PATH="$scratch/bin:$PATH" TIDEGATE_HOME="$scratch/home" TIDEGATE_API=http://localhost:8787
cp -R examples/support-reply "$scratch/support-reply"
cd "$scratch/support-reply"
tidegate dev >"$scratch/dev.log" 2>&1 &
pid=$!
for ((i = 0; i < 120; i++)); do
  grep -q 'Tidegate is running on' "$scratch/dev.log" && break
  kill -0 "$pid" 2>/dev/null || break
  sleep 1
done
if ! grep -q 'Tidegate is running on' "$scratch/dev.log"; then
  cat "$scratch/dev.log"
  exit 1
fi

tidegate deploy | tee "$scratch/initial"
grep -q '^Live:' "$scratch/initial"
tidegate invoke reply '{"email": "Where is my order?"}'
tidegate invoke reply '{"email": "My parcel is late"}'

deploy_refused() {
  local status=0
  tidegate deploy >"$scratch/result" 2>&1 || status=$?
  cat "$scratch/result"
  test "$status" -eq 1
}

# Start with the two emails in the README. Exit 1 alone could mean
# either insufficient data or a regression. Only the latter proves the gate.
for count in 2 3; do
  sed -i.bak 's/get back to you shortly/guarantee a fix by tomorrow/' reply.py
  deploy_refused
  mv reply.py.bak reply.py

  if [[ "$count" == 2 ]] && grep -Fq 'the gate needs 3 per agent and reply has 2.' "$scratch/result"; then
    # The restored version also lacks data. Add one CI-only input to the
    # still-live original, then repeat the comparison without changing config.
    deploy_refused
    grep -Fq 'the gate needs 3 per agent and reply has 2.' "$scratch/result"
    tidegate invoke reply '{"email": "Can I change the delivery address?"}'
    continue
  fi

  grep -Fq "Blocked: worse than the live version on $count real inputs." "$scratch/result"
  tidegate deploy | tee "$scratch/restored"
  grep -Fq "Gate passed: no worse than the live version on $count real inputs." "$scratch/restored"
  grep -q '^Live:' "$scratch/restored"
  break
done
