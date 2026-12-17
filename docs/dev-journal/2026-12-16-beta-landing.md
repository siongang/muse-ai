# Independent beta landing (MUS-95)

Deploy a static piano preview, a write-only Worker and an isolated D1 request list. This keeps the private Studio, audio files, API credentials and inference services off the signup host. The Worker validates same-origin JSON and performs one parameterized insert with duplicate suppression. No application session or access is granted.

Both provider routes and collection default to disabled. The first hosted test requires an authenticated account, a separate D1 binding and a restricted tester route. No custom domain is required. See [the local and remote checks](../../landing/README.md).

The approved tester route uses a separate password-protected Worker for every asset and API request. Video range handling preserves playback on browsers that probe the media before playing. The original unbound Worker remains offline. Public signup requires a separate decision.
