#!/usr/bin/env bash
# Upload van een statische build naar een Storage Zone van Bunny.net (#110, spec website §4.6).
#
#   BUNNY_STORAGE_HOST=storage.bunnycdn.com BUNNY_STORAGE_ZONE=binnenzak-site \
#   BUNNY_STORAGE_PASSWORD=… scripts/bunny-upload.sh apps/site/dist
#
# Dezelfde aanpak als de upload in .github/workflows/deploy.yml (app), met de map als parameter,
# zodat de site er geen kopie van nodig heeft. De app stapt in een apart vervolgissue over.
#
# Waarom zo:
# - curl en geen action van een derde: één partij minder die het wachtwoord ziet (ADR-0010).
# - Het wachtwoord van de Storage Zone, nooit de API-sleutel van het account: het kan alleen
#   naar deze ene zone schrijven (register, "Toegang vanuit CI").
# - Het wachtwoord via stdin (curl --config -), niet op de opdrachtregel: zo staat het niet in de
#   proceslijst en niet in een log.
# - Host en zone worden gevalideerd vóór er iets vertrekt: een tikfout of een gewijzigde variabele
#   mag het wachtwoord nooit naar een andere host sturen.
# - Eerst alles wat geen HTML is, dan de pagina's, index.html als laatste: een live pagina
#   verwijst zo nooit naar een asset die er nog niet staat.
# - Niets verwijderen: oude gehashte assets blijven voor wie nog een oude pagina in de cache
#   heeft. Een verwijderde pagina wis je manueel (docs/hosting/bunny.md §10, rollback).
set -euo pipefail

fout() {
  # ::error:: is de annotatie van GitHub Actions; lokaal is het gewoon tekst.
  echo "::error::$1" >&2
  exit 1
}

map="${1:-}"
[[ -n "$map" && -d "$map" ]] || fout "Gebruik: scripts/bunny-upload.sh <map met de build>."
[[ -f "$map/index.html" ]] || fout "Geen index.html in de map: upload gestopt."

if [[ ! "${BUNNY_STORAGE_HOST:-}" =~ ^([a-z]{2,3}\.)?storage\.bunnycdn\.com$ ]]; then
  fout "BUNNY_STORAGE_HOST ontbreekt of is geen storage-host van Bunny."
fi
if [[ ! "${BUNNY_STORAGE_ZONE:-}" =~ ^[a-z0-9-]{1,64}$ ]]; then
  fout "BUNNY_STORAGE_ZONE ontbreekt of is ongeldig."
fi
if [[ -z "${BUNNY_STORAGE_PASSWORD:-}" || "$BUNNY_STORAGE_PASSWORD" == *$'\n'* || "$BUNNY_STORAGE_PASSWORD" == *$'\r'* ]]; then
  fout "Het wachtwoord van de Storage Zone ontbreekt of is ongeldig."
fi
# Escapen voor de configsyntax van curl (tussen dubbele aanhalingstekens).
sleutel="${BUNNY_STORAGE_PASSWORD//\\/\\\\}"
sleutel="${sleutel//\"/\\\"}"

# Alle bestanden eerst oplijsten en controleren: een onverwachte naam stopt de upload voordat er
# één bestand vertrokken is, zodat de live site niet half vervangen wordt.
assets=()
paginas=()
while IFS= read -r -d '' f; do
  pad="${f#"$map"/}"
  # Alleen veilige tekens in een URL-pad; Vite maakt nooit andere bestandsnamen.
  if [[ ! "$pad" =~ ^[A-Za-z0-9._/-]+$ || "$pad" == *..* || "$pad" == /* ]]; then
    fout "Onverwachte bestandsnaam in de build: upload gestopt."
  fi
  if [[ "$pad" == "index.html" ]]; then
    continue
  elif [[ "$pad" == *.html ]]; then
    paginas+=("$pad")
  else
    assets+=("$pad")
  fi
done < <(find "$map" -type f -print0 | LC_ALL=C sort -z)

upload() {
  local pad="$1"
  local checksum
  checksum="$(sha256sum "$map/$pad" | cut -d' ' -f1 | tr 'a-f' 'A-F')"
  # Bunny controleert de Checksum en weigert een afwijkende upload.
  printf 'header = "AccessKey: %s"\n' "$sleutel" | curl \
    --config - \
    --fail-with-body --silent --show-error \
    --proto '=https' --tlsv1.2 \
    --retry 3 --retry-delay 2 \
    --request PUT \
    --header "Content-Type: application/octet-stream" \
    --header "Checksum: $checksum" \
    --data-binary "@$map/$pad" \
    --output /dev/null \
    "https://${BUNNY_STORAGE_HOST}/${BUNNY_STORAGE_ZONE}/${pad}"
  echo "geüpload: /$pad"
}

for pad in ${assets[@]+"${assets[@]}"}; do upload "$pad"; done
for pad in ${paginas[@]+"${paginas[@]}"}; do upload "$pad"; done
upload index.html
