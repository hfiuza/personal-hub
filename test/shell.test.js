// The app opens offline only if the service worker knows every file it loads.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

test('every module of the app is in the offline list, and nothing else is', () => {
  const worker = readFileSync('public/sw.js', 'utf8');
  const listed = [...worker.matchAll(/'(\/[^']+\.js)'/g)].map(m => m[1]).sort();
  const files = readdirSync('public', { recursive: true })
    .map(f => '/' + f.replaceAll('\\', '/'))
    .filter(f => f.endsWith('.js') && f !== '/sw.js')
    .sort();
  assert.deepEqual(listed, files);
});
