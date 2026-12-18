#!/usr/bin/env bash
# Lokale tegenhanger van .github/workflows/ci.yml (B-69): dezelfde stappen, in een schone
# worktree op een detached HEAD (geen verouderde tsbuildinfo die typefouten verbergt).
# Gebruik: scripts/lokale-ci.sh <branch>
# Optioneel: PW_CHROMIUM=/pad/naar/chromium voor de e2e-tests (anders de Chrome van Playwright),
# LOG=/pad/naar/log voor het volledige logboek. Draai het vóór een PR "ready for review" wordt,
# en vóór een merge als GitHub Actions niet beschikbaar is.
set -uo pipefail
BRANCH="$1"
REPO="$(git rev-parse --show-toplevel)"
WT="$(mktemp -d)/ci-wt"
LOG="${LOG:-$(mktemp)}"
cd "$REPO"

git fetch -q origin "$BRANCH" || exit 1
SHA=$(git rev-parse FETCH_HEAD)
git worktree remove --force "$WT" 2>/dev/null; rm -rf "$WT"
git worktree add -q --detach "$WT" "$SHA" || exit 1
cd "$WT"
: > "$LOG"
RESULT=()
stap() {
  local naam="$1"; shift
  echo "=== $naam" >> "$LOG"
  if "$@" >> "$LOG" 2>&1; then RESULT+=("$naam=ok"); else RESULT+=("$naam=FOUT"); fi
}
stap npm-ci npm ci --no-audit --no-fund
# controle
stap lint npm run lint
stap test npm test
stap guard npm run guard
stap build npm run build
stap guard-dist npm run guard:dist
stap headers npm run headers:build
stap headers-shell npm run headers:build:shell
stap headers-sp npm run headers:build:signaleringsplan
stap guard-site npm run guard:site
stap bundel node services/license-api/scripts/controleer-bundel.mjs services/license-api/dist/license-api.mjs
# audit
stap audit-prod npm audit --omit=dev --audit-level=high
stap audit-alles npm audit --audit-level=critical
# reproduceerbaar
repro() {
  export SOURCE_DATE_EPOCH="$(git log -1 --format=%ct)"
  manifest() {
    (cd dist && find . -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum)
    (cd apps/shell/dist && find . -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum | sed 's#  \./#  shell/#')
    (cd apps/signaleringsplan/dist && find . -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum | sed 's#  \./#  signaleringsplan/#')
    (cd apps/site/dist && find . -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum | sed 's#  \./#  site/#')
  }
  npm run build && manifest > "$WT.b1.sha"
  rm -rf dist apps/shell/dist apps/signaleringsplan/dist apps/site/dist
  npm run build && manifest > "$WT.b2.sha"
  diff -u "$WT.b1.sha" "$WT.b2.sha"
}
stap reproduceerbaar repro
# e2e: met PW_CHROMIUM een andere Chromium dan de Google Chrome van CI
e2e() {
  local app="$1"
  # Zonder PW_CHROMIUM: de config zoals in CI (Google Chrome van het toestel, geen download).
  if [ -z "${PW_CHROMIUM:-}" ]; then (cd "apps/$app" && CI=1 npx playwright test --trace off); return $?; fi
  cat > "apps/$app/playwright.lokaal.config.ts" <<'EOF'
import base from './playwright.config'
const lo = { channel: undefined, launchOptions: { executablePath: process.env.PW_CHROMIUM } }
export default { ...base, use: { ...base.use, ...lo }, projects: (base.projects ?? []).map((p) => ({ ...p, use: { ...p.use, ...lo } })) }
EOF
  (cd "apps/$app" && CI=1 npx playwright test -c playwright.lokaal.config.ts --trace off)
  local rc=$?
  rm -f "apps/$app/playwright.lokaal.config.ts"
  return $rc
}
stap e2e-gezinsplan e2e gezinsplan
stap e2e-shell e2e shell
stap e2e-site e2e site
echo "SHA $SHA"
echo "LOG $LOG"
printf '%s\n' "${RESULT[@]}"
cd "$REPO"; git worktree remove --force "$WT"
