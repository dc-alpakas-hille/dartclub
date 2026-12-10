# Datensicherung und Wiederherstellung

Die Vereinsdatenbank (Supabase) wird automatisch gesichert:

- **jede Nacht** gegen 03:17 Uhr (Workflow „Backup“)
- **vor jedem Datenbank-Update**, also vor jeder neuen App-Version

Jede Sicherung enthält Struktur, Rollen und alle Daten (Spieler, Spiele, Würfe, Statistik, Turniere, Anmeldungen).
Sie ist mit AES-256 verschlüsselt, weil dieses Repository öffentlich ist, und wird 90 Tage aufbewahrt.

## Einmalig einrichten

1. Ein langes Passwort ausdenken (z. B. 5–6 zufällige Wörter) und **sicher aufbewahren** (Passwortmanager, Vorstandsordner).
   Ohne dieses Passwort lässt sich keine Sicherung öffnen.
2. GitHub → Repository → *Settings* → *Secrets and variables* → *Actions* → *New repository secret*
   - Name: `BACKUP_PASSPHRASE`
   - Wert: das Passwort
3. *Actions* → *Backup* → *Run workflow*: erste Sicherung sofort erstellen und prüfen, dass der Lauf grün ist.

## Sicherung herunterladen

*Actions* → *Backup* (oder *Veröffentlichen*) → einen erfolgreichen Lauf öffnen → unten unter *Artifacts* die Datei `dartclub-…` laden
(eine ZIP-Datei mit `dartclub-….tar.gz.gpg` darin).

Entschlüsseln und entpacken:

```sh
gpg -d dartclub-2026-12-10_0217.tar.gz.gpg > backup.tar.gz   # fragt nach dem Passwort
tar xzf backup.tar.gz
```

Darin: `schema.sql`, `roles.sql`, `data.sql`.

## Automatisch auf die Synology (zweite Kopie, unabhängig von GitHub und Supabase)

Das Skript `scripts/synology-backup.sh` holt jeden Tag die neueste Sicherung und legt sie auf dem NAS ab.
Die Dateien bleiben verschlüsselt. Behalten werden die letzten 120 Sicherungen (ca. 4 Monate).

1. **Token erstellen:** GitHub → Profilbild → *Settings* → *Developer settings* → *Personal access tokens* → *Fine-grained tokens* → *Generate new token*
   - Name: `Dartclub Backup NAS`, Ablauf: 1 Jahr (Kalendererinnerung zum Erneuern setzen)
   - *Resource owner*: `dc-alpakas-hille`, *Repository access*: nur `dartclub`
   - *Permissions* → *Actions*: **Read-only** (sonst nichts)
2. **Ordner auf der Synology:** z. B. gemeinsamer Ordner `Backups`, darin `Dartclub`.
   In diesen Ordner zwei Dateien legen (z. B. per File Station):
   - `synology-backup.sh` (aus diesem Repository, Ordner `scripts`)
   - `github-token.txt` (oder `.github-token`) mit nur dem Token als Inhalt
3. **Aufgabe anlegen:** DSM → *Systemsteuerung* → *Aufgabenplaner* → *Erstellen* → *Geplante Aufgabe* → *Benutzerdefiniertes Script*
   - Allgemein: Name `Dartclub Backup`, Benutzer `root`
   - Zeitplan: täglich, 05:00 Uhr
   - Aufgabeneinstellungen → Befehl:
     ```sh
     sh /volume1/Backups/Dartclub/synology-backup.sh /volume1/Backups/Dartclub
     ```
     Optional: „Ausführungsdetails per E-Mail senden“ und „nur wenn das Script fehlerhaft beendet wird“ anhaken.
4. Aufgabe markieren → *Ausführen*. Danach liegt `dartclub-….zip` im Ordner, und `backup.log` zeigt „gespeichert: …“.

Die ZIP-Datei enthält die verschlüsselte `.tar.gz.gpg`. Öffnen wie unten beschrieben.
Der Ordner sollte selbst in die NAS-Sicherung (Hyper Backup) einbezogen sein.

## Wiederherstellen

In ein **neues, leeres** Supabase-Projekt (oder nach Rücksprache in das bestehende):

```sh
psql "<Datenbank-Verbindung des Zielprojekts>" -f roles.sql
psql "<Datenbank-Verbindung des Zielprojekts>" -f schema.sql
psql "<Datenbank-Verbindung des Zielprojekts>" -c "SET session_replication_role = replica" -f data.sql
```

Die Verbindung steht im Supabase-Dashboard unter *Connect*. Danach in GitHub die Secrets
`SUPABASE_PROJECT_REF`, `SUPABASE_DB_PASSWORD`, `VITE_SUPABASE_URL` und `VITE_SUPABASE_ANON_KEY` auf das neue Projekt umstellen
und einmal *Veröffentlichen* laufen lassen.

## Wach halten

Projekte im kostenlosen Supabase-Plan werden nach etwa 7 Tagen ohne Aktivität pausiert.
Der nächtliche Backup-Lauf greift jeden Tag auf die Datenbank zu und verhindert das.
GitHub schaltet geplante Workflows in öffentlichen Repositories nach 60 Tagen ohne Änderung am Repository ab
und schickt vorher eine E-Mail. Dann unter *Actions* → *Backup* auf *Enable workflow* klicken.
