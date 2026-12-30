// This repository is meant to be public. Fail if a key or a personal file ever gets in.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
test('no keys or personal files in the repository', () => {
  for (const f of execSync('git ls-files -co --exclude-standard').toString().trim().split('\n')) {
    assert.ok(!/(^|\/)\.dev\.vars(?!\.example)|\.pem$|hub-backup-|service-account.*\.json$/.test(f), f);
    if (/\.png$|package-lock/.test(f)) continue;
    const s = readFileSync(f, 'utf8');
    assert.ok(
      !/-----BEGIN [A-Z ]*PRIVATE KEY-----\\?n?[A-Za-z0-9+/]{20}|GOCSPX-[\w-]{10}|AIza[\w-]{30}|gh[pousr]_\w{30}|@[a-z0-9-]+\.iam\.gserviceaccount\.com|@gmail\.com/.test(
        s,
      ),
      `${f} looks like it holds a key or a personal address`,
    );
  }
});
