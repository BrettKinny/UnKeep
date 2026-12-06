import { decodeVaultKey, parseBundle } from './clip.js';

const fields = ['endpoint', 'credential', 'vaultKey', 'labels'];
const input = id => document.getElementById(id);
const status = input('status');

function show(message, ok) {
  status.textContent = message;
  status.className = ok ? 'ok' : 'err';
}

async function load() {
  const stored = await browser.storage.local.get(fields);
  for (const field of fields) input(field).value = stored[field] ?? (field === 'labels' ? 'clipped' : '');
}

input('bundle').addEventListener('input', () => {
  try {
    const bundle = parseBundle(input('bundle').value);
    for (const field of ['endpoint', 'credential', 'vaultKey']) {
      if (bundle[field]) input(field).value = bundle[field];
    }
    if (bundle.scope && bundle.scope !== 'read-write') {
      show(`This bundle's scope is "${bundle.scope}"; the clipper needs read-write.`, false);
    } else if (bundle.endpoint) {
      show('Bundle read. Press Save.', true);
    }
  } catch {
    // Partial paste; wait for more input.
  }
});

input('save').addEventListener('click', async () => {
  // Must run synchronously in the click handler so the permission prompt is allowed.
  let origin;
  try {
    const url = new URL(input('endpoint').value.trim());
    if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error();
    // Match patterns cannot carry a port; a host pattern covers every port.
    origin = `${url.protocol}//${url.hostname}/*`;
  } catch {
    show('Enter the relay endpoint as an http(s) URL.', false);
    return;
  }
  const granted = browser.permissions.request({ origins: [origin] });
  try {
    decodeVaultKey(input('vaultKey').value);
    if (!input('credential').value.trim()) throw new Error('Enter the service credential.');
    if (!(await granted)) throw new Error(`Access to ${origin} is needed to reach the relay.`);
    await browser.storage.local.set({
      endpoint: input('endpoint').value.trim(),
      credential: input('credential').value.trim(),
      vaultKey: input('vaultKey').value.trim(),
      labels: input('labels').value,
    });
    input('bundle').value = '';
    show('Saved. Click the toolbar button (or Ctrl+Shift+U) on any page to clip it.', true);
  } catch (error) {
    show(error instanceof Error ? error.message : String(error), false);
  }
});

input('test').addEventListener('click', async () => {
  show('Testing…', true);
  const result = await browser.runtime.sendMessage({ type: 'test-connection' });
  if (result?.ok) show(`Connected to vault ${result.vaultId}.`, true);
  else show(`Connection failed: ${result?.error ?? 'no response'}`, false);
});

load();
