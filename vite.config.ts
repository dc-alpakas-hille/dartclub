import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import pkg from './package.json' with { type: 'json' };

// BASE_PATH: bei GitHub Pages z. B. "/dartclub/", bei eigener Adresse "/"
const base = process.env.BASE_PATH || '/';

// MOCK=1: Datenbank im Speicher statt Supabase (für Tests und Vorführung)
const mock = process.env.MOCK === '1';

export default defineConfig({
  base,
  resolve: mock ? { alias: [{ find: /^(\.{1,2}\/)+(data\/)?supabase$/, replacement: fileURLToPath(new URL('./src/data/supabase.mock.ts', import.meta.url)) }] } : undefined,
  define: { __MOCK__: JSON.stringify(mock), __APP_VERSION__: JSON.stringify(`${pkg.version} (${new Date().toISOString().slice(0, 10)})`) },
  plugins: [
    VitePWA({
      registerType: 'prompt',   // Update erst übernehmen, wenn kein Spiel läuft (siehe src/main.ts)
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'DC Alpakas Hille',
        short_name: 'Alpakas',
        description: 'Vereins-App: Termine, Zusagen, Training, Turniere, Statistik',
        lang: 'de',
        theme_color: '#141414',
        background_color: '#0e0e0e',
        display: 'standalone',
        start_url: base,
        scope: base,
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        navigateFallback: 'index.html',
        runtimeCaching: [{
          urlPattern: ({ url }) => url.origin === 'https://fonts.googleapis.com' || url.origin === 'https://fonts.gstatic.com',
          handler: 'CacheFirst',
          options: { cacheName: 'fonts', expiration: { maxEntries: 20, maxAgeSeconds: 60 * 60 * 24 * 365 } },
        }, {   // Ansagen nur dort laden, wo sie gebraucht werden (Rechner am Board), nicht bei allen
          urlPattern: ({ url }) => url.pathname.includes('/ansage/'),
          handler: 'CacheFirst',
          options: { cacheName: 'ansage' },
        }],
      },
    }),
  ],
});
