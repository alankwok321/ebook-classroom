// Builds the web app into web/dist
import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const out = path.join(root, 'web/dist');
const watch = process.argv.includes('--watch');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

const pdfjsDir = path.dirname(require.resolve('pdfjs-dist/package.json'));
fs.copyFileSync(path.join(pdfjsDir, 'legacy/build/pdf.worker.min.mjs'), path.join(out, 'pdf.worker.min.mjs'));
fs.cpSync(path.join(pdfjsDir, 'cmaps'), path.join(out, 'cmaps'), { recursive: true });
fs.cpSync(path.join(pdfjsDir, 'standard_fonts'), path.join(out, 'standard_fonts'), { recursive: true });
fs.cpSync(path.join(root, 'web/public'), out, { recursive: true });
fs.copyFileSync(path.join(root, 'web/index.html'), path.join(out, 'index.html'));

const opts = {
  entryPoints: { app: path.join(root, 'web/src/main.jsx') },
  bundle: true, format: 'esm', outdir: out, minify: !watch, sourcemap: true,
  target: ['safari15', 'chrome100'], jsx: 'automatic', loader: { '.js': 'jsx' },
  define: { 'process.env.NODE_ENV': watch ? '"development"' : '"production"' },
  logLevel: 'info',
};
if (watch) { const ctx = await esbuild.context(opts); await ctx.watch(); }
else await esbuild.build(opts);
