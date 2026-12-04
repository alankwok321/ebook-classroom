// Loads the Firebase build's modules with the Firebase SDK stubbed out, to catch errors that
// happen while the code is first evaluated (which would leave every page blank).
import * as esbuild from 'esbuild';
import { writeFileSync } from 'node:fs';
import { readFileSync, readdirSync } from 'node:fs';
const names = new Set();
for (const f of readdirSync('web/src/firebase')) {
  const src = readFileSync('web/src/firebase/' + f, 'utf8');
  for (const m of src.matchAll(/import\s*\{([^}]*)\}\s*from\s*['"]https:/g)) m[1].split(',').map((x) => x.trim().split(/\s+as\s+/)[0]).filter(Boolean).forEach((n) => names.add(n));
}
const stub = `const f = () => new Proxy(function () {}, { get: (t, k) => (k === 'then' ? undefined : f()), apply: () => f(), construct: () => f() });\n`
  + [...names].map((n) => `export const ${n} = f();`).join('\n') + '\nexport default {};';
const r = await esbuild.build({
  entryPoints: ['web/src/firebase/api-firebase.js'], bundle: true, format: 'esm', write: false, platform: 'neutral', logLevel: 'silent',
  plugins: [{ name: 'stub-cdn', setup(b) {
    b.onResolve({ filter: /^https:\/\// }, (a) => ({ path: a.path, namespace: 'stub' }));
    b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: stub, loader: 'js' }));
  } }],
});
writeFileSync('/tmp/smoke-fb.mjs', r.outputFiles[0].text);
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.location = { origin: 'https://example.test', hash: '' };
try { const m = await import('/tmp/smoke-fb.mjs?' + Date.now()); console.log('ok:', Object.keys(m).length, 'exports'); }
catch (e) { console.error('FAILED while loading the Firebase build:', e.message); process.exit(1); }
