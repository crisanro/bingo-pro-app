import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      // El usuario decide cuándo actualizar (ver src/components/UpdatePrompt.jsx)
      registerType: 'prompt',
      // El registro del service worker lo hace UpdatePrompt con virtual:pwa-register/react
      injectRegister: false,
      // Los íconos ya entran en el precache por globPatterns; así no se duplican
      includeManifestIcons: false,
      manifest: {
        name: 'Bingo Pro',
        short_name: 'Bingo Pro',
        description: 'Lleva tus tablas de bingo y marca los números cantados, incluso sin conexión.',
        lang: 'es',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        background_color: '#f8fafc',
        theme_color: '#ffffff',
        icons: [
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Precache del app shell completo: HTML, JS, CSS e íconos (el manifest lo añade el plugin)
        globPatterns: ['**/*.{js,css,html,svg,png}'],
        navigateFallback: '/index.html',
        cleanupOutdatedCaches: true,
      },
    }),
  ],
})
