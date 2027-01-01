// Lets a test draw the visuals themselves: Node does not read JSX, so the compiler that Next.js brings along turns it into JavaScript.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import swc from 'next/dist/build/swc/index.js';

let ready;
export async function load(url, context, next) {
  if (!url.endsWith('.jsx')) return next(url, context);
  await (ready ??= swc.loadBindings());
  const { code } = await swc.transform(readFileSync(fileURLToPath(url), 'utf8'), { jsc: { parser: { syntax: 'ecmascript', jsx: true }, transform: { react: { runtime: 'automatic' } }, target: 'es2022' }, module: { type: 'es6' } });
  return { format: 'module', source: code, shortCircuit: true };
}
