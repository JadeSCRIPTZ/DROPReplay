import react from '@vitejs/plugin-react';
import path from 'node:path';
import { defineConfig } from 'vitest/config';

/**
 * GitHub Pages cannot send HTTP headers, so the hosted build carries its Content
 * Security Policy in a <meta> tag (only when VITE_PAGES=1). Scripts and styles
 * must come from the site itself; the only outside connections allowed are the
 * parser server the user chooses to connect.
 */
function pagesSecurity() {
  return {
    name: 'dropreplay-pages-security',
    transformIndexHtml(html: string): string {
      if (process.env.VITE_PAGES !== '1') return html;
      const csp = [
        "default-src 'self'",
        "script-src 'self' 'wasm-unsafe-eval'",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob:",
        "font-src 'self' data:",
        "connect-src 'self' blob: data: http://127.0.0.1:* http://localhost:* https:",
        "worker-src 'self' blob:",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
      ].join('; ');
      return html.replace('<head>', `<head>\n    <meta http-equiv="Content-Security-Policy" content="${csp}" />\n    <meta name="referrer" content="no-referrer" />`);
    },
  };
}

export default defineConfig({
  // Project pages are served from /<repo>/. Set VITE_BASE=/ for a custom domain.
  base: process.env.VITE_BASE ?? '/',
  plugins: [react(), pagesSecurity()],
  resolve: { alias: { '@shared': path.resolve(__dirname, '../shared/src') } },
  server: {
    port: 5173,
    proxy: { '/api': { target: process.env.VITE_API_TARGET || 'http://127.0.0.1:8787', changeOrigin: false } },
  },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1400,
    rollupOptions: {
      output: {
        manualChunks: { three: ['three'], r3f: ['@react-three/fiber', '@react-three/drei'] },
      },
    },
  },
  test: { include: ['test/**/*.test.ts'], environment: 'node' },
});
