# Releasing

Maintainers coordinate publication of `@runorca/orca-sdk` to npm separately.
CI checks the package without registry credentials. Reproduce the checks locally
with `yarn install --frozen-lockfile`, `yarn lint`, `yarn test` and `yarn build`.

Before publishing, verify the protected tag points to the reviewed commit on `main`.
Check the package name, version and contents of the tarball built from `dist/`.
Use the approved trusted publisher and verify provenance. Never overwrite a published
version or store an npm token in this repository.

## Verify the release tarball

Use Node.js 24 with OpenSSL 3.5+ and Go 1.25+ for release qualification.
CI checks its own build. Each publisher must run `./scripts/test-packed-tls "$tarball"`
on the final archive before upload. Stop on failure and publish the same file without
rebuilding or repacking. Run the check without publishing credentials.

For trusted publishing, `scripts/utils/publish-release.cjs` checks the release tag
and manifest, packs once, runs the suite and rechecks the SHA-512 integrity before
publishing with provenance. A retry skips an existing version with matching integrity
and refuses different contents. A separate publisher must perform the same checks
on its own artifact and verify the digest at handoff.

## First publication with interactive authentication

Only use this procedure if npm requires an initial publication before trusted publishing
can be configured. From the reviewed tag, complete the checks and build above, then run
the entire block from the repository root. This one-time upload has no CI provenance.

```sh
(
  set -eu
  tmp=$(mktemp -d)
  trap 'rm -rf "$tmp"' EXIT
  name=$(cd dist && npm pack --ignore-scripts --silent --pack-destination "$tmp")
  tarball="$tmp/$name"
  shasum -a 512 "$tarball" > "$tmp/checksum"
  ./scripts/test-packed-tls "$tarball"
  npm login --registry=https://registry.npmjs.org/
  shasum -a 512 -c "$tmp/checksum"
  npm publish "$tarball" --ignore-scripts --access public --registry=https://registry.npmjs.org/
)
```

Configure trusted publishing after this upload. Retry the release with the same tag
to check the published integrity.

## Version source of truth

`package.json` owns the package version; the old, redundant `VERSION` file is removed.
`src/version.ts` is generated from it by `scripts/utils/sync-version.cjs`, and carries a
`x-release-please-version` annotation so the release PR commits the matching SDK version too.
Do not hand-edit either version. Both CommonJS and ESM exports and request headers must agree with
`dist/package.json`. The publish script additionally checks the release tag and manifest.

The manifest starts at `0.0.0`, Release Please's sentinel for no previous release.
`initial-version: 0.2.2` selects the first release without pretending an earlier tag exists.
After that, Release Please updates the manifest and computes versions from new commits;
`initial-version` does not pin subsequent releases. Confirm the proposed package version is unused
on npmjs.org before merging each release PR. Existing GitHub Packages versions do not reserve
npmjs.org versions.

The existing `v0.2.2` tag targets the old npm scope. Do not retry that tag or move it to apply the
scope correction. Merge the correction and use the next release tag containing
`package.json` name `@runorca/orca-sdk` (for example `v0.2.3` for a patch-only release).

## Installing the package

```sh
npm install @runorca/orca-sdk
# or
yarn add @runorca/orca-sdk
```

No token or special registry configuration is needed. Replace old `@orca-ae/orca-sdk` dependencies
and imports with `@runorca/orca-sdk`, and refresh affected lockfile resolutions. If a project/user
`.npmrc` overrides `@runorca:registry`, remove it or change it to `https://registry.npmjs.org/`.
