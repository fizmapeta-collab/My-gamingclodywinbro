import { defineConfig } from 'vite'

// Isolated build for the second game: root stays `god-sim/`, so the first
// game's root-level Vite build is untouched.
export default defineConfig({
  base: './',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    chunkSizeWarningLimit: 1200,
  },
})
