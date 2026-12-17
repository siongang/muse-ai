# Private piano landing

This package deploys independently. Only public/ supplies assets. The app backend, cloud rendering, project data and original test addresses are absent. D1 stores a normalized email and the first request time. A request creates no account and sends no mail.

## Local verification

Use Node 22. Run from landing/.

```sh
npm ci
npm test
npx wrangler d1 migrations apply DB --local
npm run check
npm run dev -- --var BETA_REQUESTS:1
```

Check a test address twice. The result should be one row.

```sh
npx wrangler d1 execute DB --local --command='SELECT count(*) FROM beta_requests'
```

## Restricted cloud setup

Confirm the intended free Cloudflare account and create an empty D1 database named piano-beta-requests. Copy wrangler.jsonc to the ignored wrangler.cloud.jsonc and replace the all-zero local ID with the new database ID. Keep both workers_dev and preview_urls false. Apply migrations using the cloud config before deployment.

```sh
npx wrangler d1 migrations apply DB --remote --config wrangler.cloud.jsonc
npx wrangler deploy --config wrangler.cloud.jsonc
```

The initial upload has no route. Require Cloudflare Access for the tester before enabling a provider address. Verify anonymous requests cannot read the page, fetch the recording or submit requests. Enable BETA_REQUESTS in the cloud config only after verifying that boundary. Check duplicate submissions with a synthetic address. Do not copy the local test database or expose a read endpoint. Before public signup, agree on contact and deletion details, retention and abuse controls.

## Media

The 32-bar excerpt uses [Frank Lévy’s public domain performance of Chopin’s Ballade No. 1](https://commons.wikimedia.org/wiki/File:Chopin_-_Ballade_No._1_in_G_minor,_Op._23_(Frank_Levy).flac). The roll and keyboard share a single packed video. The title strips omit product branding. The poster uses the frame at eight seconds.

## Password-protected tester address

The separate beta Worker uses private.mjs and runs before **all** static and API requests. It redirects HTTP to HTTPS before sending an authentication challenge. The only plain HTTP exception is local testing on 127.0.0.1. Unknown credentials return 401. Missing TESTER_PASSWORD returns 503. Use a high-entropy ASCII password for the tester account. Never reuse the disposable test credential below.

After the local D1 migration, run the following in separate terminals.

```sh
npx wrangler dev --local --ip 127.0.0.1 --port 33198 -c wrangler.private.jsonc --var TESTER_PASSWORD:local-test-only
node test-private.mjs
```

For a hosted deployment, copy wrangler.private.jsonc to ignored wrangler.private-cloud.jsonc. Bind the existing D1 database by ID. Keep run_worker_first true and preview_urls false. Supply TESTER_PASSWORD through a protected JSON secrets file outside the checkout. Upload with workers_dev false first. Verify the deployment has the secret and database bindings before switching workers_dev on for the approved tester address.

```sh
npx wrangler deploy -c wrangler.private-cloud.jsonc --secrets-file "$PRIVATE_SECRETS_FILE"
```

Check the HTTPS certificate, unauthenticated denial for the page, media and POST, authenticated video playback, and duplicate handling. To suspend the tester link, redeploy this same private configuration with workers_dev false. Do not point the static-only configuration at the tester Worker.

## Public signup on the beta address

The approved public landing uses wrangler.public.jsonc with PUBLIC_LANDING set to 1. This bypasses the tester check only on the standalone landing Worker. The signup endpoint remains write-only. The rate limiter allows ten submission attempts per minute per client IP at each Cloudflare location. Keep run_worker_first enabled and additional preview URLs disabled.

To release, use the ignored wrangler.public-cloud.jsonc copy with the existing D1 ID and workers_dev enabled. Run npm test and then npx wrangler deploy -c wrangler.public-cloud.jsonc. Verify unauthenticated playback, duplicate signup and denial of Study and project requests. Redeploy the private configuration to restore tester-only access.

## Automatic production releases

In Cloudflare Workers Builds, connect the existing `beta` Worker to `siongang/muse-ai` after this directory lands on `main`. Configure the build as follows.

| Setting | Value |
| --- | --- |
| Production branch | `main` |
| Root directory | `landing` |
| Included paths | `landing/**` |
| Preview branches | Disabled |
| Build variables | `NODE_VERSION=22` and `LANDING_D1_DATABASE_ID` set to the existing `piano-beta-requests` database ID |
| Build command | `npm ci && npm test && npm run prepare:deploy` |
| Deploy command | `npx wrangler deploy -c wrangler.build.jsonc` |

The build generates the ignored production config with the existing D1 binding and the public Worker address enabled. The deployed files come from `landing/public/`. If the shared Study icons change and their new artwork should ship with the landing, run `npm run build:controls` and commit the updated landing HTML.

After a release, check that the Worker deployment points to the expected `main` commit. On the public landing address, check that `/` returns 200, a byte-range request to `/ballade.mp4` returns 206, and anonymous `/study` returns 404. These checks leave the invite database untouched.

To restore tester-only access, first pause automatic production releases in Workers Builds, then use the private deploy command above.

## Playback icons

Run `npm run build:controls` before uploading after an icon change. The script renders the existing Study Icon component into the landing HTML. The landing ships the resulting SVG markup with its existing static assets.
