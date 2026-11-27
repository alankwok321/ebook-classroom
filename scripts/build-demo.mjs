// Builds the self-contained interactive demo (no backend) into web/demo-dist
import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const out = path.join(root, 'web/demo-dist');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, 'books'), { recursive: true });

const pdfjsDir = path.dirname(require.resolve('pdfjs-dist/package.json'));
fs.copyFileSync(path.join(pdfjsDir, 'legacy/build/pdf.worker.min.mjs'), path.join(out, 'pdf.worker.min.mjs'));
fs.cpSync(path.join(pdfjsDir, 'standard_fonts'), path.join(out, 'standard_fonts'), { recursive: true });
for (const f of ['index.html', 'app.html']) fs.copyFileSync(path.join(root, 'web/demo', f), path.join(out, f));
const books = path.join(root, 'web/demo/books');
if (fs.existsSync(books)) fs.cpSync(books, path.join(out, 'books'), { recursive: true });

const swapApi = {
  name: 'swap-api',
  setup(b) {
    b.onResolve({ filter: /^\.\/api\.js$/ }, (args) => (args.importer.includes(`${path.sep}src${path.sep}`) && !args.importer.includes(`${path.sep}demo${path.sep}`) ? { path: path.join(root, 'web/src/demo/api-demo.js') } : undefined));
  },
};
await esbuild.build({
  entryPoints: { app: path.join(root, 'web/src/demo/app-entry.jsx'), parent: path.join(root, 'web/src/demo/parent.js') },
  bundle: true, format: 'esm', outdir: out, minify: true,
  target: ['safari15', 'chrome100'], jsx: 'automatic', loader: { '.js': 'jsx' },
  define: { 'process.env.NODE_ENV': '"production"' }, plugins: [swapApi], logLevel: 'info',
});
