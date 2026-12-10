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

*Actions* → *Backup* → einen erfolgreichen Lauf öffnen → unten unter *Artifacts* die Datei `dartclub-…` laden
(eine ZIP-Datei mit `dartclub-….tar.gz.gpg` darin).

Entschlüsseln und entpacken:

```sh
gpg -d dartclub-2026-12-10_0217.tar.gz.gpg > backup.tar.gz   # fragt nach dem Passwort
tar xzf backup.tar.gz
```

Darin: `schema.sql`, `roles.sql`, `data.sql`.

Tipp: Gelegentlich eine Sicherung zusätzlich lokal ablegen (z. B. NAS). Dann sind die Daten auch unabhängig von GitHub und Supabase vorhanden.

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
