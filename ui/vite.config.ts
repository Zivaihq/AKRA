import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig } from 'vite';

// The typing bar is built straight into resources/typing-bar, which is what
// main.js serves and electron-builder ships as an extraResource. Everything
// Tailwind emits stays scoped to this app: the board never loads these styles.
export default defineConfig(() => {
  return {
    base: '/',
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
        // Local copy of robot-heads with a 20 fps ticker. The software 3D
        // canvas renderer ran at 60 fps and used most of the bar's CPU.
        'robot-heads': path.resolve(__dirname, './vendor/robot-heads/index.js'),
      },
    },
    build: {
      outDir: path.resolve(__dirname, '../resources/typing-bar'),
      emptyOutDir: true,
      assetsDir: 'assets',
    },
    server: {
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
