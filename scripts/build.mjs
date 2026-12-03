// Builds the web app into web/dist
import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const out = path.join(root, 'web/dist');
const watch = process.argv.includes('--watch');
const firebase = process.argv.includes('--firebase') || process.env.BACKEND === 'firebase';
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

const pdfjsDir = path.dirname(require.resolve('pdfjs-dist/package.json'));
fs.copyFileSync(path.join(pdfjsDir, 'legacy/build/pdf.worker.min.mjs'), path.join(out, 'pdf.worker.min.mjs'));
fs.cpSync(path.join(pdfjsDir, 'cmaps'), path.join(out, 'cmaps'), { recursive: true });
fs.cpSync(path.join(pdfjsDir, 'standard_fonts'), path.join(out, 'standard_fonts'), { recursive: true });
fs.cpSync(path.join(root, 'web/public'), out, { recursive: true });
fs.copyFileSync(path.join(root, 'web/index.html'), path.join(out, 'index.html'));

const plugins = [];
if (firebase) plugins.push({
  name: 'firebase-backend',
  setup(build) {
    build.onResolve({ filter: /^\.\/api\.js$/ }, (args) => (args.importer.includes(`${path.sep}src${path.sep}`) && !/(firebase|demo)/.test(args.importer) ? { path: path.join(root, 'web/src/firebase/api-firebase.js') } : undefined));
    build.onResolve({ filter: /^https:\/\// }, (args) => ({ path: args.path, external: true }));
  },
});
const opts = {
  plugins,
  entryPoints: { app: path.join(root, 'web/src/main.jsx') },
  bundle: true, format: 'esm', outdir: out, minify: !watch, sourcemap: true,
  target: ['safari15', 'chrome100'], jsx: 'automatic', loader: { '.js': 'jsx' },
  define: { 'process.env.NODE_ENV': watch ? '"development"' : '"production"' },
  logLevel: 'info',
};
if (watch) { const ctx = await esbuild.context(opts); await ctx.watch(); }
else {
  await esbuild.build(opts);
  // cache-bust: index.html points at this build's files, so devices never keep an old version
  const { createHash } = await import('node:crypto');
  const h = createHash('sha1').update(fs.readFileSync(path.join(out, 'app.js'))).update(fs.readFileSync(path.join(out, 'app.css'))).digest('hex').slice(0, 10);
  const idx = path.join(out, 'index.html');
  fs.writeFileSync(idx, fs.readFileSync(idx, 'utf8').replace('/app.css"', `/app.css?v=${h}"`).replace('/app.js"', `/app.js?v=${h}"`));
}
