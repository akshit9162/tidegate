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
tidegate invoke reply '{"email": "Can I change the delivery address?"}'

sed -i.bak 's/get back to you shortly/guarantee a fix by tomorrow/' reply.py
status=0
tidegate deploy >"$scratch/blocked" 2>&1 || status=$?
cat "$scratch/blocked"
# Missing inputs and failed checks can also exit 1.
test "$status" -eq 1
grep -Fq 'Blocked: worse than the live version on 3 real inputs.' "$scratch/blocked"

mv reply.py.bak reply.py
tidegate deploy | tee "$scratch/restored"
grep -Fq 'Gate passed: no worse than the live version on 3 real inputs.' "$scratch/restored"
grep -q '^Live:' "$scratch/restored"
