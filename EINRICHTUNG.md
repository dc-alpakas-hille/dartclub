# Einrichtung

Einmalig, etwa 30 Minuten. Kosten: keine (kostenlose Tarife von Supabase und GitHub).

## 1. Supabase-Projekt anlegen (Datenbank)

1. Auf **supabase.com** ein Konto anlegen, am besten mit einer Vereins-E-Mail.
2. **New project**: Name `dartclub`, Region **Frankfurt (eu-central-1)**, ein sicheres **Datenbank-Passwort** wählen und notieren.
3. Unter **Project Settings → API** notieren:
   - **Project URL** (z. B. `https://abcd1234.supabase.co`)
   - **anon / public key** (langer Schlüssel; darf in der App stehen)
   - **Project ID / Reference** (der Teil `abcd1234` aus der URL)
4. Unter **Account → Access Tokens** einen Token erzeugen und notieren.
5. Unter **Authentication → Sign In / Providers**: **„Allow new users to sign up“ ausschalten**. E-Mail als Anbieter bleibt an. Neue Spieler legt nur ein Admin in der App an.

## 2. GitHub-Organisation und Repository anlegen (Programmcode und Veröffentlichung)

1. Auf **github.com** ein persönliches Konto anlegen (falls noch nicht vorhanden).
2. Oben rechts **+ → New organization → Free**, Name **`dc-alpakas-hille`**. So gehört alles dem Verein, und weitere Admins lassen sich hinzufügen.
3. In der Organisation ein neues Repository anlegen:
   - mit eigener Domain später: Name `dartclub`
   - ohne eigene Domain: Name **`dc-alpakas-hille.github.io`**, dann läuft die App direkt unter `https://dc-alpakas-hille.github.io`

   **Öffentlich** ist in Ordnung, im Code stehen keine Passwörter (GitHub Pages ist für private Repositories kostenpflichtig).
3. Den Code hochladen (das übernimmt Claude, wenn du das Repository freigibst).
4. Unter **Settings → Secrets and variables → Actions → New repository secret** diese fünf Einträge anlegen (dazu `BACKUP_PASSPHRASE` für die Sicherung, siehe docs/BACKUP.md):

| Name | Wert |
|---|---|
| `SUPABASE_ACCESS_TOKEN` | Access Token aus Schritt 1.4 |
| `SUPABASE_PROJECT_REF` | Project Reference aus Schritt 1.3 |
| `SUPABASE_DB_PASSWORD` | Datenbank-Passwort aus Schritt 1.2 |
| `VITE_SUPABASE_URL` | Project URL aus Schritt 1.3 |
| `VITE_SUPABASE_ANON_KEY` | anon key aus Schritt 1.3 |

5. Unter **Settings → Pages → Build and deployment → Source** „**GitHub Actions**“ wählen.
6. Unter **Actions → Veröffentlichen → Run workflow** starten. Nach 3 bis 5 Minuten ist die App online.

## 2b. Eigene Adresse (optional, z. B. app.dc-alpakas-hille.de)

Am besten **bevor** die Spieler die App installieren, sonst müssen sie sie nach dem Umzug neu installieren.

1. Domain auf den Verein registrieren (z. B. IONOS, Strato, INWX).
2. Beim Domain-Anbieter einen DNS-Eintrag anlegen: **CNAME** `app` → `dc-alpakas-hille.github.io`
3. Im Repository unter **Settings → Secrets and variables → Actions → Variables** die Variable `APP_DOMAIN` = `app.dc-alpakas-hille.de` anlegen.
4. Unter **Settings → Pages → Custom domain** `app.dc-alpakas-hille.de` eintragen und **Enforce HTTPS** anhaken.
5. Workflow erneut starten.

Jede spätere Änderung am Code wird automatisch genauso veröffentlicht. Alle Geräte laden die neue Version beim nächsten Öffnen.

## 3. Erste Anmeldung

1. App öffnen, **Vereinscode `ALPAKA`** eingeben.
2. **Gerrit** wählen, PIN **1234**, danach eine eigene PIN festlegen.
3. Vereinscode ändern: in Supabase unter **SQL Editor** ausführen:
   ```sql
   update app_settings set value = to_jsonb('NEUERCODE'::text) where key = 'club_code';
   ```
4. Unter **Kader** die Spieler anlegen. Jeder bekommt die Start-PIN 1234 und legt beim ersten Anmelden eine eigene fest.
5. Vereinstablets: auf dem Tablet als Admin anmelden, **Konto → Dieses Gerät als Vereinsgerät einrichten**.

## 4. Auf Handy und Tablet installieren

- **Android (Chrome):** Seite öffnen, Chrome bietet „App installieren“ an. Sonst Menü ⋮ → „Installieren“ bzw. „Zum Startbildschirm hinzufügen“.
- **iPhone/iPad (Safari):** Teilen-Symbol → „Zum Home-Bildschirm“.
- **Windows/Mac (Chrome oder Edge):** Installieren-Symbol in der Adressleiste.

## Gut zu wissen

- **Kostenloser Supabase-Tarif:** Projekte ohne Aktivität werden nach einer Woche pausiert und lassen sich im Dashboard mit einem Klick wieder starten. Der nächtliche Backup-Lauf greift täglich auf die Datenbank zu und verhindert das.
- **Sicherung:** Im kostenlosen Tarif sichert Supabase nicht selbst. Die App sichert sich jede Nacht verschlüsselt über GitHub Actions, auf Wunsch zusätzlich auf ein NAS; siehe [docs/BACKUP.md](docs/BACKUP.md).
- **Gäste:** ihre Statistik wird jede Nacht gelöscht (03:15 UTC), außer ein Admin übernimmt sie als Vereinsmitglied.
- **PIN vergessen:** ein Admin setzt sie unter **Kader → Bearbeiten → PIN zurücksetzen** auf 1234.
- **Datenschutz:** gespeichert werden Name, Mannschaft, Zusagen und Wurfdaten. Die PIN liegt nur verschlüsselt vor. Die App ist nur mit Vereinscode und PIN erreichbar.
