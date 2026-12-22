import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cp, mkdtemp, readFile, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { getAccessToken } from '../scripts/lib/pinterest-token.mjs';

const args = { appId: 'a', appSecret: 'b', refreshToken: 'old', tokenUrl: 'https://x/', secretName: 'S' };
const reply = (body, status = 200) => { globalThis.fetch = async () => new Response(JSON.stringify(body), { status }); };

test('a replacement refresh token is saved', async () => {
  process.env.GITHUB_ACTIONS = 'true';
  reply({ access_token: 'acc', refresh_token: 'new' });
  const saved = [];
  assert.equal(await getAccessToken(args, (...a) => saved.push(a)), 'acc');
  assert.deepEqual(saved, [['S', 'new']]);
});
test('failing to save the replacement stops the run', async () => {
  reply({ access_token: 'acc', refresh_token: 'new' });
  await assert.rejects(getAccessToken(args, () => { throw new Error('no'); }), /Could not save/);
});
test('an expired sign-in stops the run', async () => {
  reply({ message: 'expired' }, 401);
  await assert.rejects(getAccessToken(args, () => {}), /HTTP 401/);
});

async function publish(edit, existing = []) {
  const root = await mkdtemp(join(tmpdir(), 'pins-'));
  await mkdir(join(root, 'data'));
  await cp('data/curated-pins', join(root, 'data/curated-pins'), { recursive: true });
  const file = join(root, 'data/curated-pins.json');
  const data = JSON.parse(await readFile('data/curated-pins.json', 'utf8'));
  data.enabled = false;
  for (const p of data.pins) Object.assign(p, { approved: false, posted_at: null });
  edit(data);
  await writeFile(file, JSON.stringify(data));
  const mock = join(root, 'mock.mjs');
  await writeFile(mock, `globalThis.fetch = async (u, o = {}) => {
    const p = new URL(u).pathname, m = o.method || 'GET';
    console.log('CALL', m, p);
    const j = p.endsWith('/token') ? { access_token: 't', refresh_token: 'old' } : m === 'POST' ? { id: '9', name: JSON.parse(o.body).name }
      : p.endsWith('/pins') ? { items: ${JSON.stringify(existing)} } : { items: [] };
    return new Response(JSON.stringify(j));
  };`);
  const r = spawnSync('node', ['--import', mock, resolve('scripts/pinterest-curated-publish.mjs')], {
    encoding: 'utf8',
    env: { PATH: process.env.PATH, PINS_ROOT: root, MODE: 'publish', PINTEREST_APP_ID: 'a', PINTEREST_APP_SECRET: 'b', PINTEREST_REFRESH_TOKEN: 'old' },
  });
  assert.equal(r.status, 0, r.stderr);
  return { out: r.stdout, posts: (r.stdout.match(/CALL POST \/v5\/pins/g) || []).length, data: JSON.parse(await readFile(file, 'utf8')) };
}
test('approved Pins do not post while posting is off', async () => {
  const r = await publish((d) => { d.pins[0].approved = true; });
  assert.ok(!r.out.includes('CALL'));
});
test('unapproved Pins never post', async () => {
  assert.equal((await publish((d) => { d.enabled = true; })).posts, 0);
});
test('one approved Pin posts per run and is recorded', async () => {
  const r = await publish((d) => { d.enabled = true; d.pins[1].approved = d.pins[2].approved = true; });
  assert.equal(r.posts, 1);
  assert.deepEqual(r.data.pins.filter((p) => p.posted_at).map((p) => p.id), [r.data.pins[1].id]);
});
test('a Pin already on the board is not posted twice', async () => {
  let title;
  const src = JSON.parse(await readFile('data/curated-pins.json', 'utf8'));
  title = src.pins[0].title;
  const r = await publish((d) => { d.enabled = true; d.pins[0].approved = true; }, [{ title }]);
  assert.equal(r.posts, 0);
  assert.ok(r.data.pins[0].posted_at);
});
