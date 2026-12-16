import assert from 'node:assert/strict';
import { test } from 'node:test';
import nextConfig from '../../next.config';
import { normalizeApiRoot } from '../../src/api-client/api-root';
import { ApiClient } from '../../src/api-client/client';

const cases = [
  { name: 'unset', base: undefined, root: 'http://localhost:8000/api' },
  { name: 'empty', base: '', root: 'http://localhost:8000/api' },
  { name: 'blank', base: '  ', root: 'http://localhost:8000/api' },
  { name: 'host', base: 'http://backend.test:9000', root: 'http://backend.test:9000/api' },
  { name: 'host with trailing slashes', base: 'http://backend.test:9000///', root: 'http://backend.test:9000/api' },
  { name: 'explicit API path', base: 'https://backend.test/api', root: 'https://backend.test/api' },
  { name: 'deployment prefix', base: 'https://backend.test/music/staging/', root: 'https://backend.test/music/staging/api' },
  { name: 'prefixed API path with trailing slashes', base: 'https://backend.test/music/api///', root: 'https://backend.test/music/api' },
];

test('browser API roots and Next rewrite destinations agree for backend URL variants', async () => {
  const originalBase = process.env.NEXT_PUBLIC_API_BASE_URL;
  try {
    for (const { name, base, root } of cases) {
      if (base === undefined) delete process.env.NEXT_PUBLIC_API_BASE_URL;
      else process.env.NEXT_PUBLIC_API_BASE_URL = base;

      assert.equal(normalizeApiRoot(base), root, name);
      assert.deepEqual(await nextConfig.rewrites?.(), [
        { source: '/api/:path*', destination: `${root}/:path*` },
      ], name);
    }
  } finally {
    if (originalBase === undefined) delete process.env.NEXT_PUBLIC_API_BASE_URL;
    else process.env.NEXT_PUBLIC_API_BASE_URL = originalBase;
  }
});

test('configured direct client sends an artifact request to the normalized API root', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ id: 'notes' }));
  const artifactPath = '/projects/project-1/artifacts/notes';
  const client = new ApiClient();

  assert.deepEqual(await client.get(artifactPath), { id: 'notes' });
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(fetch.mock.calls[0].arguments[0], `${normalizeApiRoot(process.env.NEXT_PUBLIC_API_BASE_URL)}${artifactPath}`);
});
