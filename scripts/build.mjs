import { build } from 'vite';
import react from '@vitejs/plugin-react';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, '..');
const dist = resolve(root, 'dist');
const watch = process.argv.includes('--watch');

function copyStaticAssets() {
  mkdirSync(resolve(dist, 'icons'), { recursive: true });

  const manifestRaw = readFileSync(resolve(root, 'public/manifest.json'), 'utf8');
  const manifest = JSON.parse(manifestRaw);

  const oauthClientId = process.env.VITE_CHROME_OAUTH_CLIENT_ID?.trim();
  if (oauthClientId) {
    manifest.oauth2 = {
      client_id: oauthClientId,
      scopes: [
        'https://www.googleapis.com/auth/drive.file',
        'https://www.googleapis.com/auth/userinfo.email',
      ],
    };
  }

  writeFileSync(resolve(dist, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');

  cpSync(resolve(root, 'public/icons'), resolve(dist, 'icons'), { recursive: true });
  cpSync(resolve(root, 'src/content/web/styles.css'), resolve(dist, 'content-web.css'));
  cpSync(resolve(root, 'src/content/youtube/styles.css'), resolve(dist, 'content-youtube.css'));
}

async function runBuild() {
  if (existsSync(dist)) {
    rmSync(dist, { recursive: true, force: true });
  }

  // A: React UI pages (popup.html & options.html)
  await build({
    root,
    base: './',
    publicDir: false,
    plugins: [react()],
    build: {
      outDir: dist,
      emptyOutDir: true,
      sourcemap: false,
      target: 'es2022',
      rollupOptions: {
        input: {
          popup: resolve(root, 'popup.html'),
          options: resolve(root, 'options.html'),
        },
      },
    },
    logLevel: 'warn',
  });

  // B: Background Service Worker (ES module, self-contained)
  await build({
    root,
    publicDir: false,
    build: {
      outDir: dist,
      emptyOutDir: false,
      sourcemap: false,
      target: 'es2022',
      lib: {
        entry: resolve(root, 'src/background/index.ts'),
        formats: ['es'],
        fileName: () => 'background.js',
      },
      rollupOptions: {
        output: {
          inlineDynamicImports: true,
        },
      },
    },
    logLevel: 'warn',
  });

  // C, D, E: Content Scripts (must be self-contained IIFE bundles)
  const contentEntries = [
    { name: 'QingYiWebContent', entry: 'src/content/web/index.ts', out: 'content-web.js' },
    { name: 'QingYiYouTubeContent', entry: 'src/content/youtube/index.ts', out: 'content-youtube.js' },
    { name: 'QingYiYouTubeInterceptor', entry: 'src/content/youtube/interceptor.ts', out: 'youtube-interceptor.js' },
  ];

  for (const item of contentEntries) {
    await build({
      root,
      publicDir: false,
      build: {
        outDir: dist,
        emptyOutDir: false,
        sourcemap: false,
        target: 'es2022',
        lib: {
          name: item.name,
          entry: resolve(root, item.entry),
          formats: ['iife'],
          fileName: () => item.out,
        },
        rollupOptions: {
          output: {
            inlineDynamicImports: true,
          },
        },
      },
      logLevel: 'warn',
    });
  }

  // F: Manifest, icons, content script CSS
  copyStaticAssets();
  console.log('✓ Build complete -> dist/');
}

runBuild().catch((err) => {
  console.error(err);
  process.exit(1);
});

if (watch) {
  console.log('Watch mode requested: run `pnpm run build` after changes (simple multi-target MV3 build).');
}
