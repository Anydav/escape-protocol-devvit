import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const clientDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  root: clientDir,
  base: './',
  build: {
    outDir: path.resolve(clientDir, '../../dist/client'),
    emptyOutDir: true,
    // Vite only builds "index.html" by default. Now that there are two entry
    // points (the inline splash + the full game), both need to be declared
    // explicitly here or the build will silently only emit one of them.
    rollupOptions: {
      input: {
        splash: path.resolve(clientDir, 'splash.html'),
        game: path.resolve(clientDir, 'game.html'),
      },
    },
  },
});