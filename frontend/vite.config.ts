import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'path'
import { readFileSync } from 'fs'

// Mistwarden, 2026-12-05: PDF.js loads its worker and its JavaScript image
// decoders by URL, the decoders under fixed names in the `wasmUrl` folder
// (src/components/documents/PdfViewer.tsx), so a hashed asset cannot stand
// in for them. They are copied to assets/pdfjs-<version>/, the version in
// the path because nginx caches .js files as immutable. The worker is
// renamed .js: nginx serves .mjs as application/octet-stream, which a
// browser refuses as a worker script under nosniff. The decoders' licences
// go with them.
function pdfjsFiles(): Plugin {
  const pkg = path.resolve(import.meta.dirname, 'node_modules/pdfjs-dist');
  const { version } = JSON.parse(readFileSync(`${pkg}/package.json`, 'utf8')) as { version: string };
  const files: Record<string, string> = {
    'pdf.worker.min.js': 'legacy/build/pdf.worker.min.mjs',
    'openjpeg_nowasm_fallback.js': 'wasm/openjpeg_nowasm_fallback.js',
    'jbig2_nowasm_fallback.js': 'wasm/jbig2_nowasm_fallback.js',
    ...Object.fromEntries(
      ['LICENSE_OPENJPEG', 'LICENSE_PDFJS_OPENJPEG', 'LICENSE_JBIG2', 'LICENSE_PDFJS_JBIG2'].map((f) => [f, `wasm/${f}`])
    ),
  };
  return {
    name: 'mistwarden-pdfjs-files',
    apply: 'build',
    generateBundle() {
      for (const [name, from] of Object.entries(files)) {
        this.emitFile({ type: 'asset', fileName: `assets/pdfjs-${version}/${name}`, source: readFileSync(`${pkg}/${from}`) });
      }
    },
  };
}

// The bundle visualizer (a devDependency), loaded only for npm run build:analyze
const visualizerPlugin = process.env.ANALYZE === 'true'
  ? (await import('rollup-plugin-visualizer')).visualizer({
      open: true,
      filename: 'dist/stats.html',
      gzipSize: true,
      brotliSize: true,
    })
  : null;

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  // The dev server's own settings, from the environment it is started in or
  // else from frontend/.env (and .env.local, .env.<mode>): this file is read
  // before Vite loads those for the app, so they are loaded here.
  const env = loadEnv(mode, import.meta.dirname, 'VITE_');
  const proxyTarget = env.VITE_PROXY_TARGET || env.VITE_API_URL || 'http://localhost:4000';

  return {
    plugins: [
      react(),
      tailwindcss(),
      pdfjsFiles(),
      ...(visualizerPlugin ? [visualizerPlugin] : []),
    ],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, './src'),
      },
    },
    build: {
      // Raise the warning threshold slightly: vendor chunks are expected to be large
      chunkSizeWarningLimit: 600,
      rolldownOptions: {
        // Remove console.log, info, debug and trace calls from the production
        // bundle: they print chat messages, secret rolls and token details.
        // console.error and console.warn stay, so real problems still reach the
        // browser console. The minifier already drops `debugger` statements.
        // The dev server (`vite`) bundles nothing, so development keeps every
        // log.
        treeshake: {
          manualPureFunctions: ['console.log', 'console.info', 'console.debug', 'console.trace'],
        },
        output: {
          // Split vendor libraries into named chunks so they are cached independently.
          // Browsers re-download a chunk only when its content changes; app code changes
          // far more often than React or framer-motion, so splitting keeps those cached.
          // A group also takes in the modules its packages import.
          codeSplitting: {
            groups: [
              { name: 'vendor-react', test: /[\\/]node_modules[\\/](react|react-dom|react-router)[\\/]/ },
              { name: 'vendor-framer', test: /[\\/]node_modules[\\/]framer-motion[\\/]/ },
              { name: 'vendor-socket', test: /[\\/]node_modules[\\/]socket\.io-client[\\/]/ },
              { name: 'vendor-lucide', test: /[\\/]node_modules[\\/]lucide-react[\\/]/ },
              { name: 'vendor-markdown', test: /[\\/]node_modules[\\/]react-markdown[\\/]/ },
            ],
          },
        },
      },
    },
    server: {
      host: '0.0.0.0', // Bind to all interfaces (required for Docker)
      port: 3000,
      allowedHosts: [
        'localhost', // Always allow localhost for development
        // Add custom domains via VITE_ALLOWED_HOSTS env var (comma-separated)
        ...(env.VITE_ALLOWED_HOSTS?.split(',').map(h => h.trim()).filter(Boolean) || []),
      ].filter(Boolean),
      proxy: {
        '/api': {
          target: proxyTarget,
          changeOrigin: true,
        },
        '/socket.io': {
          target: proxyTarget,
          ws: true,
        },
      },
    },
  };
})
