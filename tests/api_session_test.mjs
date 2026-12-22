import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html = fs.readFileSync(new URL('../app/ui/DesktopGuiHtml.h', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const start = html.indexOf("let apiSessionToken = '';");
const end = html.indexOf('async function fetchJson(url)');
assert.ok(start >= 0 && end > start, 'Brak bloku apiFetch w DesktopGuiHtml.h');
const apiSrc = html.slice(start, end);

function makeServer(initialToken) {
  const server = { token: initialToken, calls: [], sessionDown: false };
  server.fetch = async (url, opts = {}) => {
    server.calls.push({ url, opts });
    if (url === '/api/session') {
      if (server.sessionDown) throw new Error('offline');
      return { ok: true, status: 200, json: async () => ({ token: server.token }) };
    }
    const ok = (opts.method || 'GET') === 'GET' || opts.headers?.['X-Gitara-Token'] === server.token;
    return { ok, status: ok ? 200 : 403 };
  };
  const ctx = vm.createContext({ fetch: server.fetch, String });
  vm.runInContext(`${apiSrc}\nglobalThis.apiFetch = apiFetch;`, ctx);
  server.apiFetch = ctx.apiFetch;
  return server;
}

// 1. POST pobiera token raz, dokleja go i zachowuje pozostałe opcje
{
  const s = makeServer('aaa');
  const opts = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"x":1}' };
  const results = await Promise.all([s.apiFetch('/api/save_settings', opts), s.apiFetch('/api/heartbeat', { method: 'POST' })]);
  assert.deepEqual(results.map(r => r.status), [200, 200]);
  assert.equal(s.calls.filter(c => c.url === '/api/session').length, 1);
  const save = s.calls.find(c => c.url === '/api/save_settings');
  assert.equal(save.opts.body, '{"x":1}');
  assert.equal(save.opts.headers['Content-Type'], 'application/json');
  assert.equal('X-Gitara-Token' in opts.headers, false, 'apiFetch nie może modyfikować opcji wywołującego');
  console.log('[OK] API Test 1: Token pobierany raz i dołączany do POST');
}

// 2. Po restarcie aplikacji na tym samym porcie stare okno odświeża token i ponawia zapis
{
  const s = makeServer('stary');
  await s.apiFetch('/api/heartbeat', { method: 'POST' });
  s.token = 'nowy';
  const res = await s.apiFetch('/api/library/save?category=tabs&id=a', { method: 'POST', body: '{}' });
  assert.equal(res.status, 200);
  console.log('[OK] API Test 2: Odświeżenie tokenu po odpowiedzi 403');
}

// 3. Trwała odmowa nie zapętla się, a GET nie wymaga tokenu
{
  const s = makeServer('aaa');
  s.sessionDown = true;
  const res = await s.apiFetch('/api/heartbeat', { method: 'POST' });
  assert.equal(res.status, 403);
  assert.equal(s.calls.filter(c => c.url === '/api/heartbeat').length, 2);
  s.calls.length = 0;
  assert.equal((await s.apiFetch('/api/library')).status, 200);
  assert.equal(s.calls.length, 1);
  console.log('[OK] API Test 3: Jedna ponowna próba i GET bez tokenu');
}

// 4. Żaden endpoint zmieniający dane nie jest wołany zwykłym fetch() z pominięciem tokenu
{
  assert.equal(/(?<![A-Za-z])fetch\(\s*['"`]\/api\/(save_settings|library\/|heartbeat|closing)/.test(html), false,
    'Endpointy zmieniające dane muszą używać apiFetch()');
  assert.ok(html.includes('createUserLibraryStore({ fetchFn: apiFetch'), 'Biblioteka użytkownika musi używać apiFetch()');
  assert.ok(/sendBeacon\(`\/api\/closing\?token=/.test(html), 'sendBeacon musi przekazywać token');
  console.log('[OK] API Test 4: Wszystkie zapisy przechodzą przez apiFetch');
}
