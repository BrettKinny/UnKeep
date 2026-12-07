// ClientStorage backed by browser.storage.local, namespaced so sync state
// never collides with the clipper's own settings. The background script is
// the only writer, so a promise queue is enough to make update/transact
// atomic with respect to each other.

const PREFIX = 'sync:';

export class ExtensionClientStorage {
  #queue = Promise.resolve();

  #serialize(operation) {
    const run = this.#queue.then(operation);
    this.#queue = run.then(() => undefined, () => undefined);
    return run;
  }

  async get(key) {
    const name = PREFIX + key;
    const stored = await browser.storage.local.get(name);
    return Object.hasOwn(stored, name) ? structuredClone(stored[name]) : null;
  }

  set(key, value) {
    return this.#serialize(() => browser.storage.local.set({ [PREFIX + key]: value }));
  }

  delete(key) {
    return this.#serialize(() => browser.storage.local.remove(PREFIX + key));
  }

  update(key, change) {
    return this.#serialize(async () => {
      const current = await this.get(key);
      const next = change(current);
      if (next === null) await browser.storage.local.remove(PREFIX + key);
      else await browser.storage.local.set({ [PREFIX + key]: next });
    });
  }

  transact(keys, change) {
    return this.#serialize(async () => {
      const allowed = new Set(keys);
      const names = [...allowed].map(key => PREFIX + key);
      const stored = await browser.storage.local.get(names);
      const next = new Map();
      for (const key of allowed) {
        if (Object.hasOwn(stored, PREFIX + key)) next.set(key, structuredClone(stored[PREFIX + key]));
      }
      const assertAllowed = key => {
        if (!allowed.has(key)) throw new Error(`Client storage transaction did not declare key: ${key}`);
      };
      const returned = change({
        get: key => { assertAllowed(key); return next.has(key) ? next.get(key) : null; },
        set: (key, value) => { assertAllowed(key); next.set(key, structuredClone(value)); },
        delete: key => { assertAllowed(key); next.delete(key); },
      });
      if (returned && typeof returned.then === 'function') {
        throw new Error('Client storage transaction callback must be synchronous');
      }
      const writes = {};
      const removals = [];
      for (const key of allowed) {
        if (next.has(key)) writes[PREFIX + key] = next.get(key);
        else removals.push(PREFIX + key);
      }
      if (removals.length) await browser.storage.local.remove(removals);
      if (Object.keys(writes).length) await browser.storage.local.set(writes);
    });
  }
}
