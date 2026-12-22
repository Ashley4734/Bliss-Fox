#!/usr/bin/env node
/**
 * Publishes hand-approved Pins from data/curated-pins.json. Nothing is generated
 * here: image, words, board and link are exactly what was reviewed.
 *
 * Two locks: "enabled" must be true for the file, and "approved" must be true on
 * the Pin. Each Pin is posted once.
 *
 * MODE=verify (default) checks sign-in, boards and files. MODE=check does the same
 * without signing in. MODE=publish posts up to MAX_PER_RUN (default 1).
 */
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { getAccessToken } from './lib/pinterest-token.mjs';

const ROOT = process.env.PINS_ROOT || join(dirname(fileURLToPath(import.meta.url)), '..');
const FILE = join(ROOT, 'data', 'curated-pins.json');
const API = 'https://api.pinterest.com/v5';
const MODE = (process.env.MODE || 'verify').trim().toLowerCase();
const MAX = Math.min(3, Math.max(1, Number.parseInt(process.env.MAX_PER_RUN || '1', 10) || 1));
const norm = (s) => String(s || '').trim().toLowerCase();

async function api(token, path, { method = 'GET', body } = {}) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(API + path, {
      method,
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 429 && attempt < 3) {
      await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)));
      continue;
    }
    const text = await res.text();
    if (!res.ok) throw new Error(`Pinterest API ${res.status} for ${method} ${path}: ${text.slice(0, 300)}`);
    return text ? JSON.parse(text) : {};
  }
}

async function listAll(token, path) {
  const items = [];
  let bookmark = '';
  do {
    const q = new URLSearchParams({ page_size: '100', ...(bookmark ? { bookmark } : {}) });
    const d = await api(token, `${path}?${q}`);
    items.push(...(d.items || []));
    bookmark = d.bookmark || '';
  } while (bookmark);
  return items;
}

export async function validate(data) {
  const errors = [];
  const seen = new Set();
  for (const p of data.pins) {
    const bad = (m) => errors.push(`${p.id}: ${m}`);
    if (!p.id || seen.has(p.id)) bad('missing or repeated id');
    seen.add(p.id);
    if (!p.title || p.title.length > 100) bad('title must be 1-100 characters');
    if (!p.description || p.description.length > 500) bad('description must be 1-500 characters');
    if (!p.alt_text || p.alt_text.length > 500) bad('alt_text must be 1-500 characters');
    if (!/^https:\/\/blissfoxstudio\.com\/listing\/\d+\//.test(p.link || '')) bad('link must be a blissfoxstudio.com/listing/ address');
    if (!data.boards.some((b) => b.name === p.board)) bad(`board "${p.board}" is not in boards`);
    try {
      const img = await readFile(join(ROOT, 'data', 'curated-pins', p.image));
      if (img[0] !== 0xff || img[1] !== 0xd8) bad('image is not a JPEG');
    } catch {
      bad(`image ${p.image} not found`);
    }
  }
  if (errors.length) throw new Error(`Problems in curated-pins.json:\n  ${errors.join('\n  ')}`);
}

async function main() {
  if (!['check', 'verify', 'publish'].includes(MODE)) throw new Error(`Unknown MODE "${MODE}"`);
  const data = JSON.parse(await readFile(FILE, 'utf8'));
  await validate(data);
  const ready = data.pins.filter((p) => p.approved === true && !p.posted_at);
  console.log(`${data.pins.length} Pins; ${ready.length} approved and waiting. Posting is ${data.enabled === true ? 'ON' : 'OFF'}.`);
  if (MODE === 'check') return;
  // Verify still signs in while posting is off; publish does not touch Pinterest.
  if (MODE === 'publish' && data.enabled !== true) return console.log('Posting is off. Nothing posted.');

  const env = (k) => {
    const v = (process.env[k] || '').trim();
    if (!v) throw new Error(`Missing secret ${k}`);
    return v;
  };
  const token = await getAccessToken({
    appId: env('PINTEREST_APP_ID'),
    appSecret: env('PINTEREST_APP_SECRET'),
    refreshToken: env('PINTEREST_REFRESH_TOKEN'),
    tokenUrl: `${API}/oauth/token`,
    secretName: 'PINTEREST_REFRESH_TOKEN',
  });
  const boards = await listAll(token, '/boards');
  if (MODE === 'verify') {
    for (const b of data.boards) console.log(`  board "${b.name}": ${boards.some((x) => norm(x.name) === norm(b.name)) ? 'exists' : 'will be created with its first Pin'}`);
    return console.log('Sign-in works. Nothing posted.');
  }

  for (const p of ready.slice(0, MAX)) {
    let board = boards.find((x) => norm(x.name) === norm(p.board));
    if (!board) {
      const def = data.boards.find((b) => b.name === p.board);
      board = await api(token, '/boards', { method: 'POST', body: { name: def.name, description: def.description } });
      boards.push(board);
      console.log(`  created board "${def.name}"`);
    }
    // If an earlier run posted but could not save its record, do not post twice.
    const dupe = (await listAll(token, `/boards/${board.id}/pins`)).find((x) => norm(x.title) === norm(p.title));
    if (dupe) {
      console.log(`  already on Pinterest: "${p.title}"`);
    } else {
      const image = await readFile(join(ROOT, 'data', 'curated-pins', p.image));
      await api(token, '/pins', {
        method: 'POST',
        body: {
          board_id: board.id,
          title: p.title,
          description: p.description,
          alt_text: p.alt_text,
          link: p.link,
          media_source: { source_type: 'image_base64', content_type: 'image/jpeg', data: image.toString('base64') },
        },
      });
      console.log(`  pinned "${p.title}" to ${p.board}`);
    }
    p.posted_at = new Date().toISOString();
    await writeFile(FILE, JSON.stringify(data, null, 2) + '\n');
  }
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
