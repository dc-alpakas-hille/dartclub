# Dart-Vereins-App · DC Alpakas Hille

Installierbare Web-App (PWA) für Android, iPhone/iPad, Mac und Windows.

- **Termine:** Ligaspiele und Pokal, Zu- und Absagen je Mannschaft
- **Kader:** Ligaspieler, Vereinsmitglieder ohne Liga, Gäste (nur für einen Tag)
- **Training:** X01, Cricket, Around the Clock, Bob's 27; Eingabe pro Aufnahme (60) oder pro Dart (T20)
- **Turniere:** K.-o., Gruppen + K.-o., Jeder gegen jeden; Best of je Runde; Boards
- **Statistik:** jede Aufnahme wird einzeln gespeichert; Trend, Ø, First 9, Checkout-Quote, Ligawerte zuschaltbar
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
