// Pure helpers, kept free of browser APIs so they can be unit-tested in Node.

const MAX_SELECTION = 200_000;
const MAX_TITLE = 300;

export function parseLabels(value) {
  return [...new Set(String(value).split(',').map(label => label.trim()).filter(Boolean))];
}

export function decodeVaultKey(value) {
  const encoded = String(value).trim();
  let bytes;
  if (/^[0-9a-f]{64}$/i.test(encoded)) {
    bytes = new Uint8Array(encoded.match(/../g).map(pair => parseInt(pair, 16)));
  } else {
    if (!/^[A-Za-z0-9_-]+={0,2}$/.test(encoded)) throw new Error('Vault key must be base64url or hex');
    const base64 = encoded.replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '');
    const binary = atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4));
    bytes = Uint8Array.from(binary, character => character.charCodeAt(0));
  }
  if (bytes.byteLength !== 32) throw new Error('Vault key must contain exactly 32 bytes');
  return bytes;
}

/** Parse the KEY=VALUE (or JSON) bundle printed by `unkeep provision`. */
export function parseBundle(text) {
  const trimmed = String(text).trim();
  let fields = {};
  if (trimmed.startsWith('{')) {
    fields = JSON.parse(trimmed);
  } else {
    for (const line of trimmed.split(/\r?\n/)) {
      const match = line.match(/^\s*(?:export\s+)?(UNKEEP_[A-Z_]+)\s*=\s*(.*?)\s*$/);
      if (match) fields[match[1]] = match[2].replace(/^(['"])(.*)\1$/, '$2');
    }
  }
  return {
    endpoint: fields.UNKEEP_ENDPOINT,
    credential: fields.UNKEEP_CREDENTIAL,
    vaultKey: fields.UNKEEP_VAULT_KEY,
    scope: fields.UNKEEP_SCOPE,
  };
}

export function buildClip(details, labels, now) {
  const url = String(details.url ?? '');
  const title = (String(details.title ?? '').trim() || url || 'Clipped page').slice(0, MAX_TITLE);
  let selection = String(details.selection ?? '').trim();
  if (selection.length > MAX_SELECTION) selection = `${selection.slice(0, MAX_SELECTION)}…`;
  const description = String(details.description ?? '').trim();

  const parts = [];
  if (selection) parts.push(selection);
  else if (description) parts.push(description);
  if (url) parts.push(url);

  const note = {
    id: crypto.randomUUID(),
    title,
    content: parts.join('\n\n'),
    createdAt: now,
    updatedAt: now,
    pinned: false,
    archived: false,
  };
  if (labels.length) note.labels = labels;
  return note;
}
