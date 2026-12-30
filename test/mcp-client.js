// Connects to the hub the way Claude does: register, approve, get a token, call tools.
import { createHash } from 'node:crypto';
export async function all(base, cookie) {
  const cb = 'https://claude.ai/api/mcp/auth_callback',
    v = 'w'.repeat(50),
    c = await (
      await fetch(base + '/oauth/register', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          client_name: 'Claude',
          redirect_uris: [cb],
          token_endpoint_auth_method: 'none',
        }),
      })
    ).json();
  const q =
    '/authorize?' +
    new URLSearchParams({
      client_id: c.client_id,
      redirect_uri: cb,
      response_type: 'code',
      scope: 'hub',
      state: 's',
      code_challenge: createHash('sha256').update(v).digest('base64url'),
      code_challenge_method: 'S256',
      resource: base + '/mcp',
    });
  const page = await fetch(base + q, { headers: { cookie } }),
    html = await page.text(),
    ck =
      cookie +
      '; ' +
      page.headers
        .getSetCookie()
        .map(x => x.split(';')[0])
        .join('; ');
  const ok = await fetch(base + q, {
    method: 'POST',
    redirect: 'manual',
    headers: { cookie: ck, origin: base },
    body: new URLSearchParams({
      handle: html
        .match(/name="handle" value="([^"]+)"/)[1]
        .replace(/&#(\d+);/g, (m, n) => String.fromCharCode(n)),
      decision: 'approve',
    }),
  });
  const t = await (
    await fetch(base + '/oauth/token', {
      method: 'POST',
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code: new URL(ok.headers.get('location')).searchParams.get('code'),
        client_id: c.client_id,
        redirect_uri: cb,
        code_verifier: v,
        resource: base + '/mcp',
      }),
    })
  ).json();
  return async (name, args = {}) => {
    const r = (
      await (
        await fetch(base + '/mcp', {
          method: 'POST',
          headers: { authorization: 'Bearer ' + t.access_token, 'content-type': 'application/json' },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'tools/call',
            params: { name, arguments: args },
          }),
        })
      ).json()
    ).result;
    return r.isError ? { error: r.content[0].text } : JSON.parse(r.content[0].text);
  };
}
