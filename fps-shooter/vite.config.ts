import { resolve } from 'node:path'
import { defineConfig } from 'vite'

// Isolated build for the third game: root stays `fps-shooter/`, so the
// first two games' builds are untouched.
export default defineConfig({
  base: './',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    chunkSizeWarningLimit: 1200,
    // Game page + the bot stress page (spec art_08v4uNOl, perf gate).
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        stress: resolve(__dirname, 'stress.html'),
      },
    },
  },
})
