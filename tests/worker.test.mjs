// Offline test of cloudflare-worker/worker.js: fake KV, Telegram and GitHub.
// Run: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../cloudflare-worker/worker.js';

function setup() {
  const store = new Map(), sent = [], gh = new Map();
  const kv = {
    get: async (k, o) => { const v = store.get(k); return v == null ? null : (o?.type === 'json' ? JSON.parse(v) : v); },
    put: async (k, v) => { store.set(k, v); },
  };
  globalThis.fetch = async (url, init = {}) => {
    url = String(url);
    if (url.startsWith('https://api.telegram.org/')) {
      sent.push({ method: url.split('/').pop(), body: JSON.parse(init.body) });
      return new Response(JSON.stringify({ ok: true, result: {} }));
    }
    if (url.startsWith('https://api.github.com/')) {
      assert.ok(init.headers['User-Agent'], 'GitHub calls need a User-Agent');
      const file = url.split('/contents/')[1];
      if ((init.method || 'GET') === 'PUT') { gh.set(file, JSON.parse(init.body)); return new Response('{}'); }
      return gh.has(file) ? new Response(JSON.stringify({ sha: 'x', content: gh.get(file).content })) : new Response('{}', { status: 404 });
    }
    throw new Error(`unexpected fetch ${url}`);
  };
  const env = { EVENTS_KV: kv, BOT_TOKEN: 't', WEBHOOK_SECRET: 's', GITHUB_PAT: 'p' };
  const waits = [];
  const ctx = { waitUntil: (p) => waits.push(p) };
  const call = async (method, path, body, headers = {}) => {
    const res = await worker.fetch(new Request(`https://w.example${path}`, {
      method, headers: { 'Content-Type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined,
    }), env, ctx);
    await Promise.all(waits.splice(0));
    return { status: res.status, json: await res.json().catch(() => null) };
  };
  // Telegram signs real updates with the secret derived from BOT_TOKEN.
  const signed = async () => {
    const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`tg-webhook:${env.BOT_TOKEN}`));
    return { 'X-Telegram-Bot-Api-Secret-Token': [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('') };
  };
  const press = async (data, chatId = 7) => call('POST', '/webhook', { callback_query: { id: 'c', data, message: { chat: { id: chatId } } } }, await signed());
  return { store, sent, gh, call, press, kv, env, signed };
}

const RU = '1. 🎤 Концерт\nОписание\n🕐 Когда: сб\n📍 Где: Клуб\n🎫 Билеты: 50 zł';
const EN = 'November 13–15\n\n1. 🎤 Concert\nText\n🕐 When: Sat\n📍 Where: Club\n🎫 Tickets: 50 zł';

test('menu after language selection shows both lists', async () => {
  const t = setup();
  await t.press('lang:en');
  const kb = t.sent.find((m) => m.method === 'sendMessage').body.reply_markup.inline_keyboard;
  const data = kb.flat().map((b) => b.callback_data);
  assert.ok(data.includes('menu:events') && data.includes('menu:picks'));
});

test('old API calls without feed still update the-warsaw list', async () => {
  const t = setup();
  assert.equal((await t.call('POST', '/events', { text: RU, date_range: '13–15 ноября' })).status, 401);
  const r = await t.call('POST', '/events', { text: RU, date_range: '13–15 ноября' }, { 'X-Secret': 's' });
  assert.equal(r.json.feed, 'warsaw');
  assert.ok(t.store.has('current_event') && !t.store.has('current_picks'));
  assert.ok(t.gh.has('data/events.json'));
});

test('picks feed is stored, translated and shown separately', async () => {
  const t = setup();
  await t.call('POST', '/events', { text: 'warsaw list', date_range: 'x' }, { 'X-Secret': 's' });
  const r = await t.call('POST', '/events', { feed: 'picks', text: RU, date_range: '13–15 ноября' }, { 'X-Secret': 's' });
  assert.equal(r.json.feed, 'picks');
  const tr = await t.call('POST', '/translate', { feed: 'picks', lang: 'en', text: EN }, { 'X-Secret': 's' });
  assert.equal(tr.json.events, 1);
  assert.ok(t.gh.has('data/picks.json'));
  const dbg = (await t.call('GET', '/debug', undefined, { 'X-Secret': 's' })).json;
  assert.deepEqual(dbg.feeds.picks.translations, { en: '1ev' });
  assert.deepEqual(dbg.translations, {}); // top level = warsaw feed, unchanged
  await t.press('lang:en'); t.sent.length = 0;
  await t.press('menu:picks');
  const text = t.sent.map((m) => m.body.text).join('\n');
  assert.match(text, /Top picks in Warsaw/);
  assert.match(text, /Concert/);
  assert.doesNotMatch(text, /warsaw list/);
  for (const m of t.sent.filter((x) => x.method === 'sendMessage')) {
    assert.equal(m.body.link_preview_options?.is_disabled, true, 'messages must not get a link preview card');
  }
});

test('a long list shows 10 titles; numbers open an event in the same message; top picks first', async () => {
  const t = setup();
  const list = Array.from({ length: 25 }, (_, i) => `${i + 1}. 🎤 Event${i + 1}\nAbout\n🕐 When: Sat ${i + 1}, 19:00\n📍 Where: Club`).join('\n\n');
  await t.call('POST', '/events', { text: list, date_range: 'x' }, { 'X-Secret': 's' });
  const open = async (data, method) => {
    t.sent.length = 0;
    await t.press(data);
    const msgs = t.sent.filter((m) => m.method !== 'answerCallbackQuery');
    assert.deepEqual(msgs.map((m) => m.method), [method]);
    return { text: msgs[0].body.text, keys: msgs[0].body.reply_markup.inline_keyboard.flat().map((b) => b.callback_data) };
  };
  const p1 = await open('menu:events', 'sendMessage');
  assert.deepEqual(p1.keys.slice(0, 2), ['item:warsaw:0:1', 'item:warsaw:1:1']);
  assert.deepEqual(p1.keys.slice(10, 14), ['noop', 'page:warsaw:1:1', 'menu:picks', 'menu:events']);
  assert.match(p1.text, /1\. 🎤 Event1\n      🕐 Sat 1, 19:00\n2\./);
  assert.doesNotMatch(p1.text, /About|Club|11\. /);
  const one = await open('item:warsaw:12:1', 'editMessageText');
  assert.match(one.text, /^13\. 🎤 Event13\nAbout\n🕐 When: Sat 13/);
  assert.equal(one.keys[0], 'page:warsaw:1:1', 'back returns to the page it came from');
  const p3 = await open('page:warsaw:2:1', 'editMessageText');
  assert.match(p3.text, /^21\. [\s\S]*25\. [\s\S]*🌟/);
  assert.deepEqual(p3.keys.slice(0, 8), ['item:warsaw:20:1', 'item:warsaw:21:1', 'item:warsaw:22:1', 'item:warsaw:23:1', 'item:warsaw:24:1', 'page:warsaw:1:1', 'noop', 'menu:picks']);
  assert.match((await open('item:warsaw:2:99', 'editMessageText')).text, /^📅/, 'a button from an older list starts over');
  t.sent.length = 0;
  await t.press('noop');
  assert.deepEqual(t.sent.map((m) => m.method), ['answerCallbackQuery']);
});

test('unknown feed is rejected; empty picks shows a friendly message', async () => {
  const t = setup();
  assert.equal((await t.call('POST', '/events', { feed: 'nope', text: RU }, { 'X-Secret': 's' })).status, 400);
  await t.press('menu:picks');
  assert.match(t.sent.at(-1).body.text, /готовится/);
});

test('GitHub backup keeps every translation when saves collide', async () => {
  const t = setup();
  // Stricter fake GitHub: a write with an out-of-date sha is refused with 409,
  // like the real API, and each write takes a moment so saves overlap.
  const files = new Map(); // file -> { sha, content }
  let n = 0;
  const base = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    url = String(url);
    if (!url.startsWith('https://api.github.com/')) return base(url, init);
    const file = url.split('/contents/')[1];
    const cur = files.get(file);
    if ((init.method || 'GET') === 'PUT') {
      await new Promise((r) => setTimeout(r, 30));
      const b = JSON.parse(init.body);
      const now = files.get(file); // check against the file as it is when the write lands
      if (now && b.sha !== now.sha) return new Response('{}', { status: 409 });
      files.set(file, { sha: `s${++n}`, content: b.content });
      return new Response('{}');
    }
    return cur ? new Response(JSON.stringify(cur)) : new Response('{}', { status: 404 });
  };
  const H = { 'X-Secret': 's' };
  assert.equal((await t.call('POST', '/events', { text: RU, date_range: '13–15 ноября' }, H)).status, 200);

  // A publish run posts the five translations back to back, so their
  // background GitHub saves overlap. Collect them and wait for all at the end.
  const langs = ['en', 'pl', 'be', 'uk', 'de'];
  const pending = [];
  const env = { EVENTS_KV: t.kv, BOT_TOKEN: 't', WEBHOOK_SECRET: 's', GITHUB_PAT: 'p' };
  for (const lang of langs) {
    const res = await worker.fetch(new Request('https://w.example/translate', {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...H }, body: JSON.stringify({ lang, text: EN }),
    }), env, { waitUntil: (p) => pending.push(p) });
    assert.equal(res.status, 200);
  }
  await Promise.all(pending);

  const saved = JSON.parse(Buffer.from(files.get('data/events.json').content, 'base64').toString('utf8'));
  assert.deepEqual(Object.keys(saved.translations).sort(), [...langs].sort());
});

test('security: unsigned or wrongly signed updates are refused', async () => {
  const t = setup();
  t.env.ADMIN_USER_ID = '42';
  // A forged admin message that would replace the week's events.
  const forged = { message: { chat: { id: 42 }, from: { id: 42 }, text: 'FAKE EVENTS' } };
  assert.equal((await t.call('POST', '/webhook', forged)).status, 403);
  assert.equal((await t.call('POST', '/webhook', forged, { 'X-Telegram-Bot-Api-Secret-Token': 'wrong' })).status, 403);
  assert.equal(t.store.get('current_event'), undefined, 'nothing stored from a forged update');
  assert.equal(t.sent.length, 0);
  // The same update signed by Telegram is accepted.
  assert.equal((await t.call('POST', '/webhook', forged, await t.signed())).status, 200);
  assert.ok(JSON.parse(t.store.get('current_event')).raw.includes('FAKE EVENTS'));
});

test('security: /securewebhook from the admin registers the webhook with the secret', async () => {
  const t = setup();
  t.env.ADMIN_USER_ID = '42';
  const cmd = (from) => ({ message: { chat: { id: from }, from: { id: from }, text: '/securewebhook' } });
  assert.equal((await t.call('POST', '/webhook', cmd(99))).status, 403, 'not from the admin: refused');
  assert.equal((await t.call('POST', '/webhook', cmd(42))).status, 200);
  const set = t.sent.find((m) => m.method === 'setWebhook');
  assert.ok(set, 'setWebhook was called');
  assert.equal(set.body.url, 'https://w.example/webhook');
  assert.deepEqual({ 'X-Telegram-Bot-Api-Secret-Token': set.body.secret_token }, await t.signed());
  assert.equal(set.body.allowed_updates, undefined, 'keeps Telegram\'s current allowed_updates');
});

test('security: admin endpoints need X-Secret; only the public list allows other sites', async () => {
  const t = setup();
  assert.equal((await t.call('GET', '/debug')).status, 401);
  assert.equal((await t.call('GET', '/debug', undefined, { 'X-Secret': 'nope' })).status, 401);
  assert.equal((await t.call('POST', '/admin/secure-webhook')).status, 401);
  t.env.WEBHOOK_SECRET = '';
  assert.equal((await t.call('GET', '/debug', undefined, { 'X-Secret': '' })).status, 401, 'no secret configured = locked');
  t.env.WEBHOOK_SECRET = 's';
  const dbg = await worker.fetch(new Request('https://w.example/debug', { headers: { 'X-Secret': 's' } }), t.env, { waitUntil() {} });
  assert.equal(dbg.headers.get('Access-Control-Allow-Origin'), null);
  await t.call('POST', '/events', { text: RU, date_range: 'x' }, { 'X-Secret': 's' });
  const pub = await worker.fetch(new Request('https://w.example/events'), t.env, { waitUntil() {} });
  assert.equal(pub.headers.get('Access-Control-Allow-Origin'), '*');
});
