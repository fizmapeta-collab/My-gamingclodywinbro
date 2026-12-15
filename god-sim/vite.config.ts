import { resolve } from 'node:path'
import { defineConfig } from 'vite'

// Isolated build for the second game: root stays `god-sim/`, so the first
// game's root-level Vite build is untouched.
export default defineConfig({
  base: './',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    chunkSizeWarningLimit: 1200,
    // Main game + the 50-villager fps stress page (spec §2 perf gate).
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        stress: resolve(__dirname, 'stress.html'),
      },
    },
  },
})
