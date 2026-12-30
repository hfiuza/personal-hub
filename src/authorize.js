// The page where the owner approves (or refuses) an app that asks for access to the connector.
import { AuthorizationError, CimdFetchError } from '@cloudflare/workers-oauth-provider';
import { esc } from '../public/core.js';
import { sameOrigin, signedIn } from './auth.js';

const shell = body =>
  `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Connect to your hub</title><link rel="stylesheet" href="/app.css"><main class="login">${body}</main>`;
export async function authorize(req, env) {
  const url = new URL(req.url),
    oauth = env.OAUTH_PROVIDER;
  if (!(await signedIn(req, env)))
    return req.method === 'GET'
      ? Response.redirect(
          `${url.origin}/auth/login?next=${encodeURIComponent(url.pathname + url.search)}`,
          302,
        )
      : new Response('Please sign in', { status: 401 });
  try {
    if (req.method === 'POST') {
      if (!sameOrigin(req)) return new Response('Not allowed', { status: 403 });
      const form = await req.formData(),
        handle = String(form.get('handle'));
      if (form.get('decision') !== 'approve')
        return new Response(null, { status: 302, headers: (await oauth.denyConsent(req, handle)).headers });
      const ok = await oauth.approveConsent(req, handle),
        { redirectTo } = await oauth.completeAuthorization({
          request: ok.request,
          userId: 'owner',
          metadata: {},
          scope: ok.request.scope,
          props: { owner: true },
        });
      ok.headers.set('location', redirectTo);
      return new Response(null, { status: 302, headers: ok.headers });
    }
    const r = await oauth.parseAuthRequest(req),
      d = await oauth.describeConsent(r),
      c = await oauth.beginConsent(r);
    c.headers.set('content-type', 'text/html; charset=utf-8');
    return new Response(
      shell(
        `<h1>Let ${esc(d.clientName)} into your hub?</h1><p>It will be able to read, change and delete your tasks, projects, pages and calendar events.</p><p>${d.clientDomain ? `Published by <b>${esc(d.clientDomain)}</b>.` : 'This app registered itself, so its name is not verified.'} Access will be sent to <b>${esc(d.redirectHost)}</b>.</p>${d.redirectIsLoopback ? '<p><b>This gives access to an app on your computer.</b> Continue only if you just started connecting from it.</p>' : ''}<form method="post"><input type="hidden" name="handle" value="${esc(c.handle)}"><button class="btn main" name="decision" value="approve">Allow</button> <button class="btn" name="decision" value="deny">Don't allow</button></form>`,
      ),
      { headers: c.headers },
    );
  } catch (e) {
    if (e instanceof AuthorizationError && e.redirectTo) return Response.redirect(e.redirectTo, 302);
    if (e instanceof AuthorizationError || e instanceof CimdFetchError)
      return new Response(
        shell(
          `<h1>That didn't work</h1><p>${esc(e.description || 'The app asking for access could not be verified.')}</p><p>Start connecting again from Claude.</p>`,
        ),
        { status: 400, headers: { 'content-type': 'text/html; charset=utf-8' } },
      );
    throw e;
  }
}
