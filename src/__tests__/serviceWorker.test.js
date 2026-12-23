import { describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import vm from 'vm';

const SW_SOURCE = readFileSync(join(process.cwd(), 'public/sw.js'), 'utf8');
const CACHE_NAME = SW_SOURCE.match(/CACHE_NAME = '([^']+)'/)[1];
const SHELL_HTML =
  '<script src="./assets/index.js"></script><link href="./assets/index.css" rel="stylesheet">';
const ORIGIN = 'https://dash.local';

class FakeResponse {
  constructor(body, init = {}) {
    this.body = body;
    this.status = init.status ?? 200;
    this.ok = this.status >= 200 && this.status < 300;
  }

  clone() {
    return new FakeResponse(this.body, { status: this.status });
  }

  async text() {
    return this.body;
  }
}

function createWorker(shell = SHELL_HTML) {
  const listeners = new Map();
  const stores = new Map();
  const fetched = [];

  const caches = {
    open: async (name) => {
      if (!stores.has(name)) stores.set(name, new Map());
      const store = stores.get(name);
      return {
        put: async (request, response) => store.set(request.url ?? String(request), response),
        match: async (request) => store.get(request.url ?? String(request)),
      };
    },
    keys: async () => [...stores.keys()],
    delete: async (name) => stores.delete(name),
  };

  let offline = false;
  const clientNavigations = [];

  const sandbox = {
    caches,
    console,
    URL,
    location: { origin: ORIGIN },
    skipWaiting: () => {},
    registration: {},
    clients: {
      claim: async () => {},
      matchAll: async () => [
        {
          navigate: async (url) => {
            clientNavigations.push(url);
          },
        },
      ],
    },
    addEventListener: (type, handler) => listeners.set(type, handler),
    fetch: async (input) => {
      if (offline) throw new Error('offline');
      const url = input.url ?? String(input);
      fetched.push(url);
      return new FakeResponse(url.includes('index.html') ? shell : `body:${url}`);
    },
  };
  sandbox.self = sandbox;

  vm.createContext(sandbox);
  vm.runInContext(SW_SOURCE, sandbox);

  return {
    listeners,
    stores,
    fetched,
    clientNavigations,
    shellStore: () => stores.get(CACHE_NAME),
    setOffline: (value) => {
      offline = value;
    },
  };
}

function dispatch(worker, type, event = {}) {
  const pending = [];
  const respondWithCalls = [];
  const handler = worker.listeners.get(type);

  handler({
    ...event,
    waitUntil: (promise) => pending.push(promise),
    respondWith: (response) => respondWithCalls.push(response),
  });

  // waitUntil can be called after an await inside the handler, so collect the
  // pending promises on the next macrotask instead of synchronously.
  const done = new Promise((resolve, reject) => {
    setTimeout(() => Promise.all(pending).then(resolve, reject), 0);
  });

  return { respondWithCalls, done };
}

describe('service worker', () => {
  it('precaches the shell and its referenced build assets on install', async () => {
    const worker = createWorker();
    await dispatch(worker, 'install').done;

    const store = worker.shellStore();
    expect(store.has('./index.html')).toBe(true);
    expect(store.has('./assets/index.js')).toBe(true);
    expect(store.has('./assets/index.css')).toBe(true);
  });

  it('does not download lazy chunks during install', async () => {
    const worker = createWorker();
    await dispatch(worker, 'install').done;

    expect(worker.fetched.some((url) => url.includes('precache-manifest.json'))).toBe(false);
    expect(worker.fetched.every((url) => !url.includes('lazy'))).toBe(true);
  });

  it('caches page assets sent by the client after the first render', async () => {
    const worker = createWorker();
    const pending = [];
    worker.listeners.get('message')({
      data: {
        type: 'CACHE_URLS',
        urls: [
          `${ORIGIN}/assets/LightCard-abc.js`,
          'https://evil.example/assets/other.js',
          'not a url',
        ],
      },
      waitUntil: (promise) => pending.push(promise),
    });
    await Promise.all(pending);

    expect(worker.shellStore().has(`${ORIGIN}/assets/LightCard-abc.js`)).toBe(true);
    expect(worker.fetched).toContain(`${ORIGIN}/assets/LightCard-abc.js`);
    expect(worker.fetched).not.toContain('https://evil.example/assets/other.js');
  });

  it('activates without forcing open windows to reload', async () => {
    const worker = createWorker();
    await dispatch(worker, 'activate').done;

    expect(worker.clientNavigations).toEqual([]);
  });

  it('serves the cached shell immediately and refreshes it in the background', async () => {
    const worker = createWorker();
    await dispatch(worker, 'install').done;

    const { respondWithCalls, done } = dispatch(worker, 'fetch', {
      request: { method: 'GET', url: `${ORIGIN}/page/home`, mode: 'navigate' },
    });

    // The response resolves without waiting for the network round trip.
    expect(await (await respondWithCalls[0]).text()).toBe(SHELL_HTML);
    await done;

    expect(worker.fetched).toContain(`${ORIGIN}/page/home`);
    expect(await worker.shellStore().get('./index.html').text()).toBe(
      `body:${ORIGIN}/page/home`
    );
  });

  it('falls back to the cached shell when navigation is offline', async () => {
    const worker = createWorker();
    await dispatch(worker, 'install').done;
    worker.setOffline(true);

    const { respondWithCalls } = dispatch(worker, 'fetch', {
      request: { method: 'GET', url: `${ORIGIN}/page/home`, mode: 'navigate' },
    });

    expect(await (await respondWithCalls[0]).text()).toBe(SHELL_HTML);
  });

  it('caches assets on first request and serves them cache-first', async () => {
    const worker = createWorker();
    const request = { method: 'GET', url: `${ORIGIN}/assets/lazy.js`, mode: 'cors' };

    const first = dispatch(worker, 'fetch', { request });
    expect(await (await first.respondWithCalls[0]).text()).toBe(`body:${request.url}`);
    expect(worker.shellStore().has(request.url)).toBe(true);

    const fetchesAfterFirst = worker.fetched.length;
    const second = dispatch(worker, 'fetch', { request });
    expect(await (await second.respondWithCalls[0]).text()).toBe(`body:${request.url}`);
    expect(worker.fetched.length).toBe(fetchesAfterFirst);
  });

  it('ignores non-GET and cross-origin requests', async () => {
    const worker = createWorker();

    const post = dispatch(worker, 'fetch', {
      request: { method: 'POST', url: `${ORIGIN}/assets/index.js`, mode: 'cors' },
    });
    const crossOrigin = dispatch(worker, 'fetch', {
      request: { method: 'GET', url: 'https://fonts.googleapis.com/css', mode: 'navigate' },
    });

    expect(post.respondWithCalls).toHaveLength(0);
    expect(crossOrigin.respondWithCalls).toHaveLength(0);
  });
});
