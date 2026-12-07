// End-to-end check of the bundled background script against a real relay:
// a toolbar click must produce a note another vault client can decrypt.
// Run after `node extensions/firefox-clipper/build.mjs`:
//   node --test extensions/firefox-clipper/test/clip.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from '@unkeep/server/test';
import { DeviceKeyStore, EncryptedSync, MemoryClientStorage, RelayClient } from '@unkeep/client';
import { buildClip, decodeVaultKey, parseBundle } from '../src/clip.js';

function fakeBrowser(settings, page) {
  const local = new Map(Object.entries(settings));
  const listeners = {};
  const event = name => ({ addListener: fn => { listeners[name] = fn; } });
  const badges = [];
  return {
    listeners,
    badges,
    browser: {
      storage: {
        local: {
          async get(keys) {
            const out = {};
            for (const key of [keys].flat()) if (local.has(key)) out[key] = structuredClone(local.get(key));
            return out;
          },
          async set(values) { for (const [k, v] of Object.entries(values)) local.set(k, structuredClone(v)); },
          async remove(keys) { for (const key of [keys].flat()) local.delete(key); },
        },
      },
      scripting: { executeScript: async () => [{ result: page }] },
      action: {
        onClicked: event('action'),
        setBadgeText: async ({ text }) => { badges.push(text); },
        setBadgeBackgroundColor: async () => {},
        setTitle: async () => {},
      },
      runtime: {
        onInstalled: event('installed'),
        onMessage: event('message'),
        openOptionsPage: async () => { badges.push('options'); },
        getURL: path => path,
      },
      contextMenus: { create() {}, onClicked: event('menu') },
      notifications: { create: async options => { badges.push(`notify:${options.message}`); } },
    },
  };
}

test('parses both provision bundle formats', () => {
  const env = parseBundle('UNKEEP_ENDPOINT=https://a.example\nexport UNKEEP_CREDENTIAL="c"\nUNKEEP_VAULT_KEY=k\nUNKEEP_SCOPE=read-write');
  assert.deepEqual(env, { endpoint: 'https://a.example', credential: 'c', vaultKey: 'k', scope: 'read-write' });
  assert.equal(parseBundle('{"UNKEEP_ENDPOINT":"https://b.example"}').endpoint, 'https://b.example');
});

test('decodes base64url and hex vault keys and rejects short ones', () => {
  const bytes = new Uint8Array(32).map((_, i) => i * 7);
  const b64 = Buffer.from(bytes).toString('base64url');
  assert.deepEqual(decodeVaultKey(b64), bytes);
  assert.deepEqual(decodeVaultKey(Buffer.from(bytes).toString('hex')), bytes);
  assert.throws(() => decodeVaultKey('abcd'), /32 bytes/);
});

test('uses the selection, otherwise the description', () => {
  const withSelection = buildClip({ title: 'T', url: 'https://x', selection: 'a\n\nb', description: 'd' }, [], 1);
  assert.equal(withSelection.content, 'a\n\nb\n\nhttps://x');
  assert.equal(withSelection.labels, undefined);
  const bare = buildClip({ title: '', url: 'https://x', selection: '', description: 'd' }, ['clipped'], 1);
  assert.equal(bare.title, 'https://x');
  assert.equal(bare.content, 'd\n\nhttps://x');
  assert.deepEqual(bare.labels, ['clipped']);
});

test('a toolbar click stores an encrypted note the vault can read', async () => {
  const relay = await startTestServer();
  try {
    const deviceId = 'owner-device';
    const claimed = await new RelayClient(relay.endpoint).claimSetup(relay.setupToken, relay.instanceId, deviceId, 'owner');
    const owner = { endpoint: relay.endpoint, instanceId: claimed.instanceId, deviceId, credential: claimed.deviceCredential };
    const { masterKey } = await new DeviceKeyStore(new MemoryClientStorage()).provisionFirstDevice(owner.instanceId);
    const minted = await new RelayClient(relay.endpoint, owner.credential).mintServiceCredential('firefox clipper', 'read-write');

    const page = { title: 'Example page', url: 'https://example.com/post', selection: 'the good bit', description: '' };
    const fake = fakeBrowser({
      endpoint: relay.endpoint,
      credential: minted.serviceCredential,
      vaultKey: Buffer.from(masterKey).toString('base64url'),
      labels: 'clipped, web',
    }, page);
    globalThis.browser = fake.browser;
    await import('../dist/background.js');
    // The badge reset timer outlives the test; keep the stub installed for it.

    await fake.listeners.action({ id: 1, title: 'ignored', url: page.url });
    assert.equal(fake.badges[0], '✓', `badges: ${fake.badges.join(' | ')}`);

    const test = await fake.listeners.message({ type: 'test-connection' });
    assert.deepEqual(test, { ok: true, vaultId: owner.instanceId });

    const pulled = await new EncryptedSync(owner, masterKey, new MemoryClientStorage()).pull();
    const clip = pulled.notes.find(note => note.title === 'Example page');
    assert.ok(clip, 'clip was not pulled');
    assert.equal(clip.content, 'the good bit\n\nhttps://example.com/post');
    assert.deepEqual(clip.labels, ['clipped', 'web']);
  } finally {
    await relay.stop();
    await relay.cleanup?.();
  }
});
