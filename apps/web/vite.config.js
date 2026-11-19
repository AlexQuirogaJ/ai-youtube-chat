import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const local = {
  headers: {
    'Referrer-Policy': 'no-referrer-when-downgrade',
    'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
  },
  proxy: { '/api': 'http://127.0.0.1:8001' },
};

export default defineConfig({
  plugins: [react()],
  server: local,
  preview: local,
});
