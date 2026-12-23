import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import { studioDevPlugin } from './vite-plugin-studio';

function htmlMetaPlugin(mode: string): Plugin {
  return {
    name: 'portfolio-html-meta',
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        const env = loadEnv(mode, process.cwd(), 'VITE_');
        const title = env.VITE_SITE_TITLE?.trim() || 'Portfolio & CV Cá Nhân';
        const desc =
          env.VITE_SITE_DESCRIPTION?.trim() ||
          'Hồ sơ năng lực, dự án tiêu biểu và CV chuẩn A4 trực tuyến.';
        const ogImage = env.VITE_OG_IMAGE?.trim() || './og-cover.jpg';

        const escapeAttr = (val: string) =>
          val
            .replace(/&/g, '&amp;')
            .replace(/"/g, '&quot;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;');

        return html
          .replace(/%VITE_SITE_TITLE%/g, escapeAttr(title))
          .replace(/%VITE_SITE_DESCRIPTION%/g, escapeAttr(desc))
          .replace(/%VITE_OG_IMAGE%/g, escapeAttr(ogImage));
      },
    },
  };
}

export default defineConfig(({ command, mode }) => ({
  base: command === 'build' ? './' : '/',
  plugins: [react(), tailwindcss(), htmlMetaPlugin(mode), studioDevPlugin()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/react/') || id.includes('node_modules/react-dom/')) {
            return 'react-vendor';
          }
          if (id.includes('node_modules/lucide-react/')) {
            return 'icons';
          }
          if (id.includes('node_modules/firebase/auth') || id.includes('@firebase/auth')) {
            return 'firebase-auth';
          }
          if (
            id.includes('node_modules/firebase/firestore') ||
            id.includes('@firebase/firestore') ||
            id.includes('node_modules/firebase/app') ||
            id.includes('@firebase/app')
          ) {
            return 'firebase-db';
          }
        },
      },
    },
  },
  server: {
    watch: {
      ignored: ['**/public/uploads/**', '**/public/themes/**'],
    },
  },
}));
