import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const source = resolve(root, 'node_modules/pdfjs-dist');
const target = resolve(root, 'public/pdf');

rmSync(target, { recursive: true, force: true });
mkdirSync(target, { recursive: true });

for (const directory of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
  const from = resolve(source, directory);
  if (existsSync(from)) {
    cpSync(from, resolve(target, directory), { recursive: true });
  }
}

console.log('PDF assets copied to public/pdf');
