import { defineConfig } from 'vite';

export default defineConfig({
  base: '/sanskara-fight-club/',
  build: {
    rolldownOptions: {
      input: {
        main: 'index.html',
        admin: 'admin.html',
      },
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/three')) return 'three-vendor';
        },
      },
    },
  },
});
