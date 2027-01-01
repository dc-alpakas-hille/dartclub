# Dart-Vereins-App · DC Alpakas Hille

Installierbare Web-App (PWA) für Android, iPhone/iPad, Mac und Windows.

- **Termine:** Ligaspiele und Pokal, Zu- und Absagen je Mannschaft
- **Kader:** Ligaspieler, Vereinsmitglieder ohne Liga, Gäste (nur für einen Tag)
- **Training:** X01 (301–2001), Cricket, Around the Clock (1–5 Treffer je Feld), Around the World (Punkte je Feld), Bob's 27, Highscore, 121, 170, Check80, Warmup (10/20/30 Runden); Eingabe pro Aufnahme, Rest oder pro Dart
- **Turniere:** K.-o., Gruppen + K.-o., Jeder gegen jeden, Doppel; wöchentliches Trainingsturnier; Spielstatistik je Partie
- **Live:** laufende Spiele auf allen Geräten, Zuschauer-Modus für Fernseher (6-stelliger Code)
- **Sicherung:** nächtlich verschlüsselt, siehe [docs/BACKUP.md](docs/BACKUP.md)
- **Statistik:** jede Aufnahme wird einzeln gespeichert; Trend, Ø, First 9, Checkout-Quote, Ligawerte zuschaltbar; geworfene Darts für Tag, Woche, Monat, Jahr und gesamt über alle Spielarten
- **Autodarts:** jeder Spieler kann unter Konto sein Autodarts-Konto verbinden (Code per Mail oder Passwort, gespeichert wird nur eine Anmeldung); die 501-Spiele gegen echte Gegner (ohne Bots und Solo) erscheinen in der Statistik als „Autodarts“ und lassen sich dort ein- und ausschalten
- **Sichtbarkeit:** Statistiken sehen alle angemeldeten Mitglieder; unter Konto kann jeder seine Trainings- und Autodarts-Spiele für andere ausblenden (durchgesetzt von der Datenbank). Liga- und Turnierspiele bleiben sichtbar
- **Eigene Spieler:** jedes Mitglied kann Mitspieler von außerhalb des Vereins dauerhaft anlegen (Training, Kader oder Statistik → Eigene Spieler). Sie und ihre Werte sieht nur das Mitglied selbst, auch Admins nicht (durchgesetzt von der Datenbank). Die eigenen Werte aus diesen Spielen zählen in der normalen Statistik nur, wenn man den Schalter dort einschaltet. Turniere und Vereinsgeräte sind ausgenommen
- **Board-Modus:** auf dem Rechner am Board trägt die App im Training jeden Dart automatisch ein, den [OpenDarts](https://github.com/richiela/opendarts) über die Kameras erkennt (Training → Dart-Erkennung am Board). Verbindung nur lokal über `ws://localhost:8420/api/live`; gebucht wird beim Ziehen der Darts, Turniere sind ausgenommen. Abschaltbare Zusätze: OpenDarts beim Spielstart nach der Rückfrage „Board leer?“ starten, Board von vorne als Live-Bild einer Kamera (einmal ausrichten: Doppel 20, 6, 3, 11 antippen; bis dahin Foto mit Einstichen), Punkte der Aufnahme ansagen (`public/ansage`, erzeugt mit Piper, Stimme de_DE-thorsten-medium, CC0; wahlweise Englisch, `public/ansage/en`, erzeugt mit Chatterbox Multilingual, MIT). Erkennungsquote in Prozent (Training, unter der Dart-Erkennung, und nach jedem Spiel): jeder korrigierte, nachgetragene oder nicht lesbare Dart zählt als Fehler; dauerhaft im eigenen Konto gespeichert und nur dort sichtbar (`src/data/recog.ts`, Tabelle `board_recog`). Heatmap der erkannten Einstiche je Spieler in der Statistik und nach jedem Spiel (`src/domain/heat.ts`, Spalte `visits.spots`, mm ab Bullmitte; sichtbar wie die Aufnahme selbst)
- **Offline:** funktioniert ohne Netz und lädt Änderungen später hoch; mehrere Tablets sehen Änderungen sofort

## Aufbau

| Teil | Technik | Ordner |
|---|---|---|
| App | TypeScript, lit-html, Vite, vite-plugin-pwa | `src/` |
| Spiellogik | reine Funktionen mit Tests | `src/domain/` |
| Datenbank | Supabase (Postgres, Row Level Security) | `supabase/migrations/` |
| Anmeldung | Name + PIN über Edge Function | `supabase/functions/` |
| Veröffentlichung | GitHub Actions → GitHub Pages | `.github/workflows/deploy.yml` |

Der Spielstand wird immer aus den gespeicherten Aufnahmen berechnet. Der Turnierbaum wird aus
Teilnehmern und Ergebnissen abgeleitet, dadurch können mehrere Geräte gleichzeitig Ergebnisse eintragen.

## Entwicklung

```bash
npm install
npm run demo      # App mit Beispieldaten im Speicher, ohne Server (Vereinscode ALPAKA, PIN 1234)
npm test          # Spiellogik-Tests
npm run build     # Produktionsversion (braucht .env, siehe .env.example)
```

Einrichtung für den Verein: siehe [EINRICHTUNG.md](EINRICHTUNG.md).
