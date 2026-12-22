/**
 * Exchange the stored Pinterest refresh token for an access token.
 *
 * Pinterest refresh tokens last about 60 days and every refresh returns a NEW
 * one. The replacement has to be saved or the sign-in dies ~60 days after it
 * was made (this is what stopped posting on 2026-09-29). In GitHub Actions the
 * replacement is written straight back to the repository secret using GH_PAT.
 */
import { spawnSync } from 'node:child_process';

function saveSecret(name, value) {
  const repo = process.env.GITHUB_REPOSITORY;
  const pat = (process.env.GH_PAT || '').trim();
  if (!repo) throw new Error('GITHUB_REPOSITORY is not set');
  if (!pat) throw new Error('the GH_PAT secret is missing');
  const r = spawnSync('gh', ['secret', 'set', name, '--repo', repo], {
    input: value,
    env: { ...process.env, GH_TOKEN: pat },
    encoding: 'utf8',
  });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error((r.stderr || `gh exited ${r.status}`).trim().slice(0, 300));
}

export async function getAccessToken({ appId, appSecret, refreshToken, tokenUrl, secretName }, save = saveSecret) {
  const res = await fetch(tokenUrl, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${Buffer.from(`${appId}:${appSecret}`).toString('base64')}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refreshToken }),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Token refresh failed: HTTP ${res.status}. Reconnect Pinterest (docs/pinterest-reconnect.md). Body: ${text.slice(0, 300)}`);
  }
  const data = JSON.parse(text);
  if (!data.access_token) throw new Error('Token refresh returned no access_token.');
  const actions = process.env.GITHUB_ACTIONS === 'true';
  if (actions) {
    console.log(`::add-mask::${data.access_token}`);
    if (data.refresh_token) console.log(`::add-mask::${data.refresh_token}`);
  }
  if (data.refresh_token && data.refresh_token !== refreshToken) {
    if (!actions) throw new Error('Pinterest returned a replacement refresh token but this is not running in GitHub Actions, so it cannot be saved.');
    // Fail loudly: carrying on would hide a sign-in that is about to expire.
    try {
      save(secretName, data.refresh_token);
    } catch (err) {
      throw new Error(`Could not save the replacement Pinterest token to ${secretName}: ${err.message}. Check that GH_PAT is valid and has Secrets: Read and write.`);
    }
    console.log(`Saved the replacement Pinterest sign-in to ${secretName}.`);
  }
  return data.access_token;
}
