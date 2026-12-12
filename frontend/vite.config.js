import process from 'node:process';
import basicSsl from '@vitejs/plugin-basic-ssl';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const useHttps = process.env.VITE_HTTPS === 'true';

const sharedProxy = {
  '/api': {
    target: 'http://127.0.0.1:5000',
    changeOrigin: true,
    configure: (proxy) => {
      proxy.on('proxyReq', (proxyReq) => {
        proxyReq.setHeader('origin', 'http://localhost:5173');
      });
    },
  },
};

export default defineConfig({
  plugins: useHttps ? [react(), tailwindcss(), basicSsl()] : [react(), tailwindcss()],
  server: {
    host: true,
    port: useHttps ? 5174 : 5173,
    allowedHosts: true,
    proxy: sharedProxy,
  },
  preview: {
    host: true,
    port: 5175,
    allowedHosts: true,
    proxy: sharedProxy,
  },
});
