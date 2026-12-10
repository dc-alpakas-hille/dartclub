#!/bin/sh
# Holt die neueste verschlüsselte Datensicherung von GitHub und legt sie auf dem NAS ab.
# Gedacht für den Synology-Aufgabenplaner (täglich, z. B. 05:00 Uhr), läuft aber auf jedem Linux mit curl.
#
# Aufruf:  sh synology-backup.sh /volume1/Backups/Dartclub
# Im Zielordner muss die Datei .github-token oder github-token.txt liegen (nur der Token, eine Zeile; Rechte 600).
# Token: GitHub → Settings → Developer settings → Fine-grained tokens → nur Repository
#        dc-alpakas-hille/dartclub, Berechtigung „Actions: Read-only“.
# Die Dateien bleiben verschlüsselt; öffnen siehe docs/BACKUP.md (gpg + Backup-Passwort).

set -eu
REPO="dc-alpakas-hille/dartclub"
DIR="${1:?Zielordner angeben, z. B. /volume1/Backups/Dartclub}"
KEEP="${KEEP:-120}"                      # so viele Sicherungen behalten (Standard: ca. 4 Monate)
# Token-Datei: .github-token oder github-token.txt (Windows/File Station hängen gern .txt an)
TOKEN_FILE="$DIR/.github-token"; [ -r "$TOKEN_FILE" ] || TOKEN_FILE="$DIR/github-token.txt"
LOG="$DIR/backup.log"

log() { echo "$(date '+%Y-%m-%d %H:%M:%S') $*" | tee -a "$LOG"; }
[ -r "$TOKEN_FILE" ] || { echo "Token-Datei fehlt: $TOKEN_FILE" >&2; exit 1; }
TOKEN=$(tr -d ' \r\n' < "$TOKEN_FILE")
mkdir -p "$DIR"

api() { curl -fsSL -H "Authorization: Bearer $TOKEN" -H "Accept: application/vnd.github+json" "$@"; }

# Neueste Sicherung (die Liste ist nach Datum absteigend sortiert)
LIST=$(api "https://api.github.com/repos/$REPO/actions/artifacts?per_page=30") || { log "FEHLER: GitHub nicht erreichbar oder Token ungültig"; exit 1; }
ENTRY=$(printf '%s' "$LIST" | tr -d '\n' | sed 's/},[[:space:]]*{/}\n{/g' | grep '"name": *"dartclub-' | grep -v '"expired": *true' | head -n 1)
[ -n "$ENTRY" ] || { log "FEHLER: keine Sicherung gefunden (BACKUP_PASSPHRASE gesetzt?)"; exit 1; }
NAME=$(printf '%s' "$ENTRY" | grep -o '"name": *"dartclub-[^"]*"' | head -n 1 | sed 's/.*"\(dartclub-[^"]*\)"/\1/')
URL=$(printf '%s' "$ENTRY" | grep -o '"archive_download_url": *"[^"]*"' | head -n 1 | sed 's/.*"\(https[^"]*\)"/\1/')

OUT="$DIR/$NAME.zip"
if [ -s "$OUT" ]; then log "aktuell: $NAME ist schon vorhanden"; exit 0; fi
api -o "$OUT.part" "$URL" || { rm -f "$OUT.part"; log "FEHLER: Download von $NAME fehlgeschlagen"; exit 1; }
mv "$OUT.part" "$OUT"
log "gespeichert: $NAME.zip ($(wc -c < "$OUT") Bytes)"

# Alte Sicherungen aufräumen
ls -1t "$DIR"/dartclub-*.zip 2>/dev/null | tail -n +"$((KEEP + 1))" | while read -r f; do rm -f "$f"; log "gelöscht (alt): $(basename "$f")"; done
# Log kurz halten
tail -n 500 "$LOG" > "$LOG.tmp" && mv "$LOG.tmp" "$LOG"
