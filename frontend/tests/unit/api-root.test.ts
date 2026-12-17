import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import nextConfig from '../../next.config';

test('Next proxy allows 51 MiB request bodies and a 125-second upstream timeout', () => {
  assert.equal(nextConfig.experimental?.proxyClientMaxBodySize, 51 * 1024 * 1024);
  assert.equal(nextConfig.experimental?.proxyTimeout, 125_000);
});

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

test('direct artifact requests and Next rewrites use the configured API root', async t => {
  for (const { name, base, root } of cases) {
    await t.test(name, () => {
      const env = { ...process.env };
      if (base === undefined) delete env.NEXT_PUBLIC_API_BASE_URL;
      else env.NEXT_PUBLIC_API_BASE_URL = base;

      // The client reads its default API root at import time.
      const output = execFileSync(process.execPath, ['--require', 'tsx/cjs', '--eval', `
        const nextConfig = require('./next.config.ts').default;
        const { ApiClient } = require('./src/api-client/client.ts');

        async function run() {
          const requests = [];
          globalThis.fetch = async (url, options) => {
            requests.push({ url, method: options.method });
            return Response.json({ id: 'notes' });
          };
          const artifact = await new ApiClient().get(process.argv[1]);
          const rewrites = await nextConfig.rewrites();
          console.log(JSON.stringify({ requests, artifact, rewrites }));
        }

        run().catch(error => {
          console.error(error);
          process.exitCode = 1;
        });
      `, '/projects/project-1/artifacts/notes'], { env, encoding: 'utf8' });

      assert.deepEqual(JSON.parse(output), {
        requests: [{ url: `${root}/projects/project-1/artifacts/notes`, method: 'GET' }],
        artifact: { id: 'notes' },
        rewrites: [{ source: '/api/:path*', destination: `${root}/:path*` }],
      });
    });
  }
});
