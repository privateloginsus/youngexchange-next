const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const rp = require('../reset-password.js');

const root = path.resolve(__dirname, '..');

// Regole password, robustezza e confronto.
assert.deepEqual(rp.rules('abc'), { length: false, case: false, number: false, symbol: false });
assert.deepEqual(rp.rules('Abcdefghijk1!'), { length: true, case: true, number: true, symbol: true });
assert.equal(rp.rules('Abcdefghij1!').length, true, '12 characters is enough');
assert.equal(rp.rules('Abcdefghi1!').length, false, '11 characters is not');
assert.equal(rp.rules('abcdefghijkl1!').case, false, 'uppercase required');
assert.equal(rp.rules('ABCDEFGHIJKL1!').case, false, 'lowercase required');
assert.equal(rp.rules('Abcdefghijkl!').number, false);
assert.equal(rp.rules('Abcdefghijkl1').symbol, false);
assert.equal(rp.rules('Abcdefghijk 1').symbol, false, 'a space is not a symbol');
assert.equal(rp.strength(''), 0);
assert.equal(rp.strength('abc'), 1);
assert.equal(rp.strength('abcdefghijkl'), 1);
assert.equal(rp.strength('Abcdefghijkl'), 2);
assert.equal(rp.strength('Abcdefghijkl1'), 3);
assert.equal(rp.strength('Abcdefghijkl1!'), 4);
assert.equal(rp.mismatch('Abcdefghijkl1!', ''), false, 'no mismatch message while confirm is empty');
assert.equal(rp.mismatch('Abcdefghijkl1!', 'Abcdefghijkl1'), true);
assert.equal(rp.canSubmit('Abcdefghijkl1!', 'Abcdefghijkl1!'), true);
assert.equal(rp.canSubmit('Abcdefghijkl1!', 'Abcdefghijkl1?'), false, 'passwords must match');
assert.equal(rp.canSubmit('abcdefghijkl1!', 'abcdefghijkl1!'), false, 'all rules must pass');

// Lettura del link.
const loc = (search, hash) => ({ pathname: '/reset-password.html', search, hash });
assert.deepEqual(rp.readCallback(loc('', '#access_token=a&refresh_token=r&type=recovery&expires_in=3600')),
  { kind: 'tokens', type: 'recovery', accessToken: 'a', refreshToken: 'r' });
assert.deepEqual(rp.readCallback(loc('?code=xyz', '')), { kind: 'code', code: 'xyz' });
assert.deepEqual(rp.readCallback(loc('?token_hash=th&type=recovery', '')), { kind: 'token_hash', tokenHash: 'th', type: 'recovery' });
assert.equal(rp.readCallback(loc('', '#error=access_denied&error_code=otp_expired&error_description=x')).kind, 'error');
assert.equal(rp.readCallback(loc('', '')).kind, 'none');

function fakeWin(search, hash, extra = {}) {
  const win = {
    location: loc(search, hash),
    document: { title: 'T' },
    navigator: { onLine: true },
    history: {
      calls: [],
      replaceState(state, title, url) {
        this.calls.push(url);
        const u = new URL(url, 'https://youngexchange.eu');
        win.location.search = u.search; win.location.hash = u.hash; win.location.pathname = u.pathname;
      }
    },
    ...extra
  };
  return win;
}
function fakeSb(overrides = {}) {
  const calls = [];
  let listener = null;
  const auth = {
    onAuthStateChange(cb) { listener = cb; return { data: { subscription: { unsubscribe() { calls.push('unsubscribe'); } } } }; },
    async setSession(s) { calls.push(['setSession', s]); return { data: { session: { user: { id: 'u' } } }, error: null }; },
    async exchangeCodeForSession(c) { calls.push(['exchange', c]); return { data: { session: {} }, error: null }; },
    async verifyOtp(o) { calls.push(['verifyOtp', o]); return { data: { session: {} }, error: null }; },
    async updateUser(u) { calls.push(['updateUser', u]); return { data: {}, error: null }; },
    async signOut(o) { calls.push(['signOut', o]); return { error: null }; },
    ...overrides
  };
  return { auth, calls, emit: (event, session) => listener && listener(event, session) };
}
const urlClean = win => {
  const href = win.location.pathname + win.location.search + win.location.hash;
  assert.doesNotMatch(href, /token|code=|type=|error/, 'no token or code left in the address: ' + href);
  for (const url of win.history.calls) assert.doesNotMatch(url, /token|code=/);
};

(async () => {
  // Flusso implicito: token nell'hash → sessione, indirizzo ripulito prima della verifica.
  {
    const sb = fakeSb({
      async setSession(s) {
        assert.equal(win.location.hash, '', 'address cleaned before the server call');
        sb.calls.push(['setSession', s]);
        return { data: { session: {} }, error: null };
      }
    });
    const win = fakeWin('', '#access_token=AT&refresh_token=RT&type=recovery');
    assert.deepEqual(await rp.recover({ sb, win }), { ok: true });
    assert.deepEqual(sb.calls[0], ['setSession', { access_token: 'AT', refresh_token: 'RT' }]);
    urlClean(win);
  }
  // PKCE e token_hash.
  {
    const sb = fakeSb(), win = fakeWin('?code=C1', '');
    assert.deepEqual(await rp.recover({ sb, win }), { ok: true });
    assert.deepEqual(sb.calls[0], ['exchange', 'C1']);
    urlClean(win);
    const sb2 = fakeSb(), win2 = fakeWin('?token_hash=H&type=recovery', '');
    assert.deepEqual(await rp.recover({ sb: sb2, win: win2 }), { ok: true });
    assert.deepEqual(sb2.calls[0], ['verifyOtp', { token_hash: 'H', type: 'recovery' }]);
    urlClean(win2);
  }
  // Evento PASSWORD_RECOVERY senza dati nel link.
  {
    const sb = fakeSb(), win = fakeWin('', '');
    const pending = rp.recover({ sb, win, timeout: 500 });
    setTimeout(() => sb.emit('PASSWORD_RECOVERY', { user: {} }), 20);
    assert.deepEqual(await pending, { ok: true });
  }
  // Link non valido: errore Supabase nell'hash, token di altro tipo, codice rifiutato, nessun dato (dopo l'attesa).
  {
    const win = fakeWin('', '#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid');
    const sb = fakeSb();
    assert.deepEqual(await rp.recover({ sb, win }), { ok: false, reason: 'invalid' });
    assert.equal(sb.calls.filter(c => Array.isArray(c)).length, 0, 'no server call for an error link');
    urlClean(win);
    const signup = fakeWin('', '#access_token=AT&refresh_token=RT&type=signup');
    assert.equal((await rp.recover({ sb: fakeSb(), win: signup })).ok, false, 'only recovery links open the form');
    urlClean(signup);
    const rejected = fakeSb({ async exchangeCodeForSession() { return { data: { session: null }, error: { message: 'invalid flow state', status: 400 } }; } });
    assert.deepEqual(await rp.recover({ sb: rejected, win: fakeWin('?code=bad', '') }), { ok: false, reason: 'invalid' });
    const started = Date.now();
    assert.deepEqual(await rp.recover({ sb: fakeSb(), win: fakeWin('', ''), timeout: 120 }), { ok: false, reason: 'invalid' });
    assert.ok(Date.now() - started >= 100, 'waits before concluding the link is invalid');
    const offline = fakeSb({ async setSession() { throw new TypeError('Failed to fetch'); } });
    assert.deepEqual(await rp.recover({ sb: offline, win: fakeWin('', '#access_token=a&refresh_token=r&type=recovery') }), { ok: false, reason: 'network' });
    assert.deepEqual(await rp.recover({ sb: null, win: fakeWin('', '') }), { ok: false, reason: 'unavailable' });
  }
  // Salvataggio riuscito: updateUser poi signOut globale.
  {
    const sb = fakeSb();
    assert.deepEqual(await rp.save({ sb, password: 'Abcdefghijkl1!', win: fakeWin('', '') }), { ok: true });
    assert.deepEqual(sb.calls, [['updateUser', { password: 'Abcdefghijkl1!' }], ['signOut', { scope: 'global' }]]);
  }
  // Errori: nessun signOut, chiave di messaggio tradotto.
  const failing = error => fakeSb({ async updateUser() { return { data: null, error }; } });
  const cases = [
    [{ code: 'weak_password', message: 'Password is known to be weak and easy to guess', status: 422 }, 'rpErrWeak'],
    [{ code: 'same_password', message: 'New password should be different from the old password.', status: 422 }, 'rpErrSame'],
    [{ code: 'session_not_found', message: 'Session from session_id claim in JWT does not exist', status: 403 }, 'rpErrExpired'],
    [{ name: 'AuthRetryableFetchError', message: 'Failed to fetch', status: 0 }, 'rpErrNetwork'],
    [{ code: 'over_request_rate_limit', message: 'rate limit', status: 429 }, 'rpErrRateLimit'],
    [{ message: 'boom', status: 500 }, 'rpErrGeneric']
  ];
  for (const [error, key] of cases) {
    const sb = failing(error);
    assert.deepEqual(await rp.save({ sb, password: 'Abcdefghijkl1!', win: fakeWin('', '') }), { ok: false, key }, key);
    assert.ok(!sb.calls.some(c => Array.isArray(c) && c[0] === 'signOut'), 'no sign-out when the update fails');
  }
  const thrown = fakeSb({ async updateUser() { throw new TypeError('Failed to fetch'); } });
  assert.deepEqual(await rp.save({ sb: thrown, password: 'x', win: fakeWin('', '') }), { ok: false, key: 'rpErrNetwork' });

  // Client solo in memoria: nessun token salvato nel browser.
  let opts;
  rp.createClient({ YEX_CONFIG: { supabaseUrl: 'u', supabasePublishableKey: 'k' }, supabase: { createClient: (u, k, o) => { opts = o; return {}; } } });
  assert.deepEqual(opts.auth, { detectSessionInUrl: false, persistSession: false, autoRefreshToken: false });

  // Tutti i testi della pagina esistono nelle cinque lingue; nessun log nel modulo.
  const html = fs.readFileSync(path.join(root, 'reset-password.html'), 'utf8');
  const js = fs.readFileSync(path.join(root, 'reset-password.js'), 'utf8');
  assert.match(html, /<meta name="robots" content="noindex,nofollow">/);
  assert.match(html, /<meta name="referrer" content="no-referrer">/);
  assert.equal((html.match(/autocomplete="new-password"/g) || []).length, 2);
  assert.doesNotMatch(js, /console\.|localStorage/);
  const keys = new Set([...html.matchAll(/data-rp-t="(\w+)"/g)].map(m => m[1]));
  const ids = new Set([...html.matchAll(/id="(\w+)"/g)].map(m => m[1]));
  for (const k of js.matchAll(/'(rp[A-Z]\w+)'/g)) if (!ids.has(k[1])) keys.add(k[1]);
  for (const n of [1, 2, 3, 4]) keys.add('rpStrength' + n);
  for (const lang of ['it', 'en', 'fr', 'de', 'es']) {
    const ctx = { window: {} };
    require('node:vm').runInNewContext(fs.readFileSync(path.join(root, 'i18n', lang + '.js'), 'utf8'), ctx);
    const dict = ctx.window['YE_TRANSLATIONS_' + lang.toUpperCase()];
    for (const k of keys) assert.equal(typeof dict[k], 'string', `${lang}: ${k}`);
    assert.equal(typeof dict.loginPasswordUpdated, 'string');
  }
  console.log('ye-reset-password: ok');
})().catch(err => { console.error(err); process.exit(1); });
