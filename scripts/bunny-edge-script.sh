#!/usr/bin/env bash
# Code van het Edge Script van de licentie-API ophalen of uploaden (#18, spec licentie-API §8.2).
#
#   bunny-edge-script.sh ophalen <pad>    huidige live code naar <pad> (leeg bestand als er nog geen is)
#   bunny-edge-script.sh uploaden <pad>   <pad> als nieuwe code uploaden en publiceren
#
# Omgeving: BUNNY_DEPLOY_KEY (secret, environment license-api-production) en SCRIPT_ID (repo-
# variabele BUNNY_LICENSE_API_SCRIPT_ID).
#
# TE VERIFIËREN BIJ BUNNY vóór de eerste deploy (spec open vraag 4, README "Setup"):
# - de endpoints /compute/script/{id}/code (GET en POST, JSON-veld "Code") en
#   /compute/script/{id}/publish van de Bunny-API;
# - of er een sleutel bestaat die alleen dit ene script kan bijwerken. Zo niet, dan is
#   BUNNY_DEPLOY_KEY een account-API-sleutel, en dat moet de PO eerst aanvaarden in het register.
#
# Waarom curl en geen action van een derde: één leverancier minder in de keten die de sleutel te
# zien krijgt (ADR-0010). De sleutel gaat via stdin (curl --config -), niet op de opdrachtregel,
# zodat hij niet in de proceslijst staat. De API-host staat vast in dit script.
#
# Waarom hier en niet in services/license-api/scripts: dit is CI-gereedschap, zoals de upload naar
# de Storage Zone in deploy.yml. De privacy-guard scant de code die bij gebruikers of in het
# controlevlak draait (apps/, packages/, services/); de API zelf spreekt de Bunny-API nooit aan.
set -euo pipefail

API="https://api.bunny.net"
actie="${1:?actie ontbreekt (ophalen of uploaden)}"
pad="${2:?pad ontbreekt}"

if [[ ! "${SCRIPT_ID:-}" =~ ^[0-9]{1,12}$ ]]; then
  echo "::error::BUNNY_LICENSE_API_SCRIPT_ID ontbreekt of is geen getal."
  exit 1
fi
if [[ -z "${BUNNY_DEPLOY_KEY:-}" || "$BUNNY_DEPLOY_KEY" == *$'\n'* || "$BUNNY_DEPLOY_KEY" == *$'\r'* || "$BUNNY_DEPLOY_KEY" == *'"'* || "$BUNNY_DEPLOY_KEY" == *'\'* ]]; then
  echo "::error::Het secret BUNNY_LICENSE_API_DEPLOY_KEY ontbreekt of is ongeldig."
  exit 1
fi

bunny() {
  # $1 = methode, $2 = pad op de API, $3 = bestand met de body of leeg, $4 = uitvoerbestand
  local methode="$1" apipad="$2" body="${3-}" uit="$4"
  local args=(--config - --fail-with-body --silent --show-error --proto '=https' --tlsv1.2
    --retry 3 --retry-delay 2 --max-time 60 --request "$methode"
    --header "Accept: application/json" --output "$uit")
  if [[ -n "$body" ]]; then args+=(--header "Content-Type: application/json" --data-binary "@$body"); fi
  printf 'header = "AccessKey: %s"\n' "$BUNNY_DEPLOY_KEY" | curl "${args[@]}" "$API$apipad"
}

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

case "$actie" in
  ophalen)
    if bunny GET "/compute/script/$SCRIPT_ID/code" "" "$tmp/antwoord.json"; then
      node -e '
        const fs = require("fs");
        const r = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
        fs.writeFileSync(process.argv[2], typeof r.Code === "string" ? r.Code : "");
      ' "$tmp/antwoord.json" "$pad"
    else
      # Geen antwoordinhoud tonen: die kan code of foutdetails van Bunny bevatten.
      echo "::error::De huidige code van het Edge Script kon niet opgehaald worden."
      exit 1
    fi
    ;;
  uploaden)
    if [[ ! -s "$pad" ]]; then
      echo "::error::Niets om te uploaden."
      exit 1
    fi
    node -e '
      const fs = require("fs");
      fs.writeFileSync(process.argv[2], JSON.stringify({ Code: fs.readFileSync(process.argv[1], "utf8") }));
    ' "$pad" "$tmp/body.json"
    bunny POST "/compute/script/$SCRIPT_ID/code" "$tmp/body.json" /dev/null
    printf '{}' > "$tmp/leeg.json"
    bunny POST "/compute/script/$SCRIPT_ID/publish" "$tmp/leeg.json" /dev/null
    echo "Code geüpload en gepubliceerd ($(sha256sum "$pad" | cut -d' ' -f1))."
    ;;
  *)
    echo "::error::Onbekende actie."
    exit 1
    ;;
esac
