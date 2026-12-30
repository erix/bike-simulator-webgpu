// Copies three.js 0.188.0 (MIT) and the add-ons the page uses into vendor/, following their imports.
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
const root = new URL('../vendor/', import.meta.url).pathname, CDN = 'https://cdn.jsdelivr.net/npm/three@0.188.0/';
const queue = ['build/three.webgpu.min.js', 'build/three.tsl.min.js', 'examples/jsm/tsl/display/TRAANode.js', 'examples/jsm/tsl/display/MotionBlur.js',
  'examples/jsm/tsl/display/BloomNode.js', 'examples/jsm/tsl/display/GTAONode.js', 'examples/jsm/tsl/display/DenoiseNode.js', 'examples/jsm/csm/CSMShadowNode.js',
  'examples/jsm/loaders/GLTFLoader.js', 'examples/jsm/loaders/HDRLoader.js', 'LICENSE'];
const seen = new Set();
while (queue.length) {
  const f = queue.shift(); if (seen.has(f)) continue; seen.add(f);
  if (f.includes('..')) throw new Error(f);
  const to = root + f; mkdirSync(path.dirname(to), { recursive: true });
  if (!existsSync(to)) execFileSync('curl', ['-sSf', '-m', '120', '-o', to, CDN + f]);
  if (!f.endsWith('.js')) continue;
  for (const m of readFileSync(to, 'utf8').matchAll(/(?:from|import)\s*["'](\.{1,2}\/[^"']+)["']/g)) queue.push(path.posix.join(path.posix.dirname(f), m[1]));
}
console.log([...seen].join('\n'));
