#!/usr/bin/env bash
# Kiest de commit die de deploy-workflow van de licentie-API bouwt (#18, spec licentie-API §8.2).
#
#   kies-commit.sh <invoer> <main-ref> <huidige-sha>
#
# - lege invoer: de huidige commit (gewone deploy);
# - anders (rollback): exact een volledige SHA van 40 hextekens, die een voorouder is van
#   <main-ref> (meestal origin/main). Anders stopt het script met exit 1.
#
# Waarom zo streng: de invoer komt uit een formulier (workflow_dispatch). Een tak, een tag of een
# korte SHA kan naar code wijzen die nooit gereviewd is of nooit op main stond; een rollback mag
# alleen terug naar iets wat ooit op main stond. De invoer wordt nooit in een shellcommando
# geïnterpoleerd, alleen als argument doorgegeven.
set -euo pipefail

invoer="${1-}"
main_ref="${2:?main-ref ontbreekt}"
huidig="${3:?huidige sha ontbreekt}"

if [[ -z "$invoer" ]]; then
  printf '%s\n' "$huidig"
  exit 0
fi
if [[ ! "$invoer" =~ ^[0-9a-f]{40}$ ]]; then
  echo "::error::De invoer 'commit' moet een volledige SHA van 40 kleine hextekens zijn." >&2
  exit 1
fi
if ! git cat-file -e "${invoer}^{commit}" 2>/dev/null; then
  echo "::error::Die commit bestaat niet in deze repo." >&2
  exit 1
fi
if ! git merge-base --is-ancestor "$invoer" "$main_ref"; then
  echo "::error::Die commit is geen voorouder van main: rollback gestopt." >&2
  exit 1
fi
printf '%s\n' "$invoer"
