# Vendored files

Third-party files served from our own site, so no CDN can run script on the page that holds the sign-in and the books,
and so charts and fonts work when a CDN is down. Copied byte for byte from the npm packages; never edit them.

The login library (supabase-js) is the one exception: `hub/shell.js` loads it from jsDelivr with an exact version and a
SHA-384 hash, so the browser refuses it if one byte changes. It is not copied here because its source contains the
literal key prefix that `tests/test_club_privacy.py` bans from published files.

| File | npm package | Path in the package | License |
|---|---|---|---|
| `lightweight-charts-4.2.0.js` | `lightweight-charts@4.2.0` | `dist/lightweight-charts.standalone.production.js` | Apache-2.0 |
| `fonts/inter-latin.woff2` | `@fontsource-variable/inter@5.3.2` | `files/inter-latin-wght-normal.woff2` | OFL-1.1 |
| `fonts/jetbrains-mono-latin.woff2` | `@fontsource-variable/jetbrains-mono@5.3.1` | `files/jetbrains-mono-latin-wght-normal.woff2` | OFL-1.1 |

`tests/test_vendor.py` pins each file's SHA-256. To upgrade: download the new version from the npm registry, check its
`dist.integrity`, add it under a new file name, then update the loader, `sw.js`, `scripts/publish_site.sh`, this table
and the hashes in the test.
