import { defineConfig } from 'vite';

export default defineConfig({
  base: '/sanskara-fight-club/',
  build: {
    rollupOptions: {
      input: {
        main: 'index.html',
        admin: 'admin.html',
      },
    },
  },
});
