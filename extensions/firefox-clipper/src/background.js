import { EncryptedSync, RelayClient } from '@unkeep/client';
import { ExtensionClientStorage } from './storage.js';
import { buildClip, decodeVaultKey, parseLabels } from './clip.js';

const storage = new ExtensionClientStorage();
const DEVICE_ID_KEY = 'clipper-device-id';

async function settings() {
  const { endpoint, credential, vaultKey, labels } = await browser.storage.local.get([
    'endpoint', 'credential', 'vaultKey', 'labels',
  ]);
  if (!endpoint || !credential || !vaultKey) return null;
  return { endpoint, credential, vaultKey, labels: parseLabels(labels ?? 'clipped') };
}

async function connect(config) {
  const relay = new RelayClient(config.endpoint, config.credential);
  const [status, vault] = await Promise.all([relay.status(), relay.vault()]);
  if (status.instanceId !== vault.vaultId) throw new Error('Relay returned inconsistent vault identity');
  let deviceId = await storage.get(DEVICE_ID_KEY);
  if (!deviceId) {
    deviceId = crypto.randomUUID();
    await storage.set(DEVICE_ID_KEY, deviceId);
  }
  const session = {
    endpoint: relay.endpoint,
    instanceId: status.instanceId,
    deviceId,
    credential: config.credential,
  };
  return new EncryptedSync(session, decodeVaultKey(config.vaultKey), storage);
}

// Runs in the page. Kept self-contained: it is serialized by scripting.executeScript.
function capturePage() {
  const meta = name => document.querySelector(`meta[property="${name}"],meta[name="${name}"]`)?.content?.trim() || '';
  return {
    title: document.title,
    url: location.href,
    selection: String(window.getSelection?.() ?? '').trim(),
    description: meta('og:description') || meta('description'),
  };
}

async function pageDetails(tab) {
  try {
    const [result] = await browser.scripting.executeScript({ target: { tabId: tab.id }, func: capturePage });
    if (result?.result) return result.result;
  } catch {
    // Privileged pages (about:, addons store, reader view) refuse scripts; clip the bare link.
  }
  return { title: tab.title ?? '', url: tab.url ?? '', selection: '', description: '' };
}

async function flash(tabId, ok, message) {
  await browser.action.setBadgeBackgroundColor({ color: ok ? '#2e7d32' : '#c62828', tabId });
  await browser.action.setBadgeText({ text: ok ? '✓' : '!', tabId });
  await browser.action.setTitle({ title: message, tabId });
  setTimeout(() => {
    browser.action.setBadgeText({ text: '', tabId }).catch(() => {});
    browser.action.setTitle({ title: 'Clip to UnKeep', tabId }).catch(() => {});
  }, ok ? 2500 : 8000);
}

function notify(title, message) {
  return browser.notifications.create({
    type: 'basic',
    iconUrl: browser.runtime.getURL('icon.svg'),
    title,
    message,
  }).catch(() => {});
}

let inFlight = Promise.resolve();

function clip(tab, capture) {
  // One clip at a time so concurrent clicks cannot race the sync state.
  const run = inFlight.then(async () => {
    const config = await settings();
    if (!config) {
      await browser.runtime.openOptionsPage();
      return;
    }
    try {
      const details = await capture();
      const note = buildClip(details, config.labels, Date.now());
      const sync = await connect(config);
      await sync.push(note);
      await flash(tab.id, true, `Clipped: ${note.title}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await flash(tab.id, false, `UnKeep clip failed: ${message}`);
      await notify('UnKeep clip failed', message);
    }
  });
  inFlight = run.catch(() => {});
  return run;
}

browser.action.onClicked.addListener(tab => clip(tab, () => pageDetails(tab)));

browser.runtime.onInstalled.addListener(() => {
  browser.contextMenus.create({ id: 'clip-page', title: 'Clip page to UnKeep', contexts: ['page'] });
  browser.contextMenus.create({ id: 'clip-selection', title: 'Clip selection to UnKeep', contexts: ['selection'] });
  browser.contextMenus.create({ id: 'clip-link', title: 'Clip link to UnKeep', contexts: ['link'] });
});

browser.contextMenus.onClicked.addListener((info, tab) => {
  if (!tab) return;
  if (info.menuItemId === 'clip-link') {
    clip(tab, async () => ({
      title: info.linkText?.trim() || info.linkUrl,
      url: info.linkUrl,
      selection: '',
      description: '',
    }));
  } else if (info.menuItemId === 'clip-selection') {
    // info.selectionText is capped at ~16k chars; prefer the live page selection.
    clip(tab, async () => {
      const details = await pageDetails(tab);
      return { ...details, selection: details.selection || info.selectionText || '' };
    });
  } else {
    clip(tab, () => pageDetails(tab));
  }
});

browser.runtime.onMessage.addListener(message => {
  if (message?.type !== 'test-connection') return undefined;
  return (async () => {
    try {
      const config = await settings();
      if (!config) return { ok: false, error: 'Save an endpoint, credential and vault key first.' };
      decodeVaultKey(config.vaultKey);
      const relay = new RelayClient(config.endpoint, config.credential);
      const vault = await relay.vault();
      return { ok: true, vaultId: vault.vaultId };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  })();
});
