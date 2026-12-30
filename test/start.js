// Starts the real Worker on this computer, wired to the pretend servers.
import { spawn } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { server } from './mock.js';
export async function start(port, mockPort) {
  await new Promise(r => server.listen(mockPort, '127.0.0.1', r));
  const dir = mkdtempSync(join(tmpdir(), 'hub-')),
    env = join(dir, 'vars'),
    key = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({
      type: 'pkcs8',
      format: 'pem',
    });
  writeFileSync(
    env,
    Object.entries({
      API_MOCK: `http://127.0.0.1:${mockPort}`,
      ALLOWED_EMAIL: 'owner@example.com',
      GOOGLE_CLIENT_ID: 'client',
      GOOGLE_CLIENT_SECRET: 'secret',
      TODOIST_TOKEN: 'todo',
      GOOGLE_SERVICE_ACCOUNT: JSON.stringify({ client_email: 'robot@example.com', private_key: key }),
    })
      .map(([k, v]) => `${k}='${v}'`)
      .join('\n'),
  );
  const p = spawn(
    'node_modules/.bin/wrangler',
    [
      'dev',
      '--port',
      port,
      '--ip',
      '127.0.0.1',
      '--persist-to',
      dir,
      '--env-file',
      env,
      '--test-scheduled',
      '--show-interactive-dev-session=false',
    ],
    {
      env: {
        ...process.env,
        WRANGLER_SEND_METRICS: 'false',
        WRANGLER_HIDE_BANNER: 'true',
        HTTPS_PROXY: '',
        HTTP_PROXY: '',
        https_proxy: '',
        http_proxy: '',
      },
      detached: true,
    },
  );
  let out = '';
  p.stdout.on('data', d => (out += d));
  p.stderr.on('data', d => (out += d));
  const base = `http://localhost:${port}`;
  for (let i = 0; ; i++) {
    try {
      if ((await fetch(base + '/api/state')).status === 401) break;
    } catch {}
    if (i > 90) throw new Error('The Worker did not start:\n' + out);
    await new Promise(r => setTimeout(r, 500));
  }
  return {
    base,
    log: () => out,
    stop: () => {
      try {
        process.kill(-p.pid);
      } catch {}
      server.close();
      server.closeAllConnections();
    },
  };
}
