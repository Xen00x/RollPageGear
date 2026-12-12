import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

function resolveBuildSha(): string {
  try {
    return execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim();
  } catch {
    return 'dev';
  }
}

function resolveAppVersion(): string {
  const fromEnv = process.env.VITE_APP_VERSION?.trim();
  if (fromEnv) return fromEnv.replace(/^v/, '');
  try {
    const pkgPath = fileURLToPath(new URL('./package.json', import.meta.url));
    const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as { version?: string };
    return pkg.version ?? '0.0.0';
  } catch {
    return '0.0.0';
  }
}

function stagingHtmlMetaPlugin(appEnv: string): Plugin {
  let outDir = 'dist';
  return {
    name: 'rollpagegear-staging-meta',
    configResolved(config) {
      outDir = config.build.outDir;
    },
    transformIndexHtml(html) {
      if (appEnv !== 'staging') return html;
      const prefixedHtml = html.replace(
        /<title>([\s\S]*?)<\/title>/i,
        (_match, title: string) =>
          `<title>${title.startsWith('[Staging]') ? title : `[Staging] ${title}`}</title>`,
      );
      return {
        html: prefixedHtml,
        tags: [
          {
            tag: 'meta',
            attrs: { name: 'robots', content: 'noindex, nofollow' },
            injectTo: 'head-prepend',
          },
        ],
      };
    },
    closeBundle() {
      if (appEnv !== 'staging') return;
      writeFileSync(resolve(outDir, 'robots.txt'), 'User-agent: *\nDisallow: /\n', 'utf8');
    },
  };
}

export default defineConfig(({ mode }) => {
  const appEnv =
    process.env.VITE_APP_ENV?.trim() ||
    (mode === 'development' ? 'development' : 'production');
  const appVersion = resolveAppVersion();
  const isStaging = appEnv === 'staging';

  return {
    define: {
      __APP_BUILD_SHA__: JSON.stringify(resolveBuildSha()),
      __APP_VERSION__: JSON.stringify(appVersion),
      __APP_ENV__: JSON.stringify(appEnv),
    },
    plugins: [
      react(),
      stagingHtmlMetaPlugin(appEnv),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: [
          'icons/icon-192.png',
          'icons/icon-512.png',
          'icons/apple-touch-icon.png',
          'LICENSE',
          'NOTICE',
          'licenses.txt',
          'compendium/NOTICE.txt',
        ],
        workbox: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg,json,woff2,txt}'],
          globIgnores: ['robots.txt', 'sitemap.xml'],
          maximumFileSizeToCacheInBytes: 25 * 1024 * 1024,
          cleanupOutdatedCaches: true,
          clientsClaim: true,
          skipWaiting: true,
          navigateFallbackDenylist: [
            /^\/assets\//,
            /^\/compendium\//,
            /^\/robots\.txt$/,
            /^\/sitemap\.xml$/,
          ],
        },
        manifest: {
          name: isStaging ? 'RollPageGear (Staging)' : 'RollPageGear',
          short_name: isStaging ? 'RPG Stage' : 'RPG',
          description:
            'Character Sheets for 5e 2014+2024 — local-first offline PWA with dice roller and custom compendium',
          id: '/',
          start_url: '/',
          scope: '/',
          display: 'standalone',
          display_override: ['window-controls-overlay', 'standalone', 'minimal-ui'],
          orientation: 'any',
          categories: ['games', 'entertainment', 'utilities'],
          background_color: '#131112',
          theme_color: '#131112',
          icons: [
            {
              src: '/icons/icon-192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/icons/icon-192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'maskable',
            },
            {
              src: '/icons/icon-512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/icons/icon-512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
      }),
    ],
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
      },
    },
    worker: {
      format: 'es',
    },
  };
});
