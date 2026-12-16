# Releasing

Maintainers coordinate publication of `@runorca/orca-sdk` to npm separately.
CI checks the package without registry credentials. Reproduce the checks locally
with `yarn install --frozen-lockfile`, `yarn lint`, `yarn test` and `yarn build`.

Before publishing, verify the protected tag points to the reviewed commit on `main`.
Check the package name, version and contents of the tarball built from `dist/`.
Use the approved trusted publisher and verify provenance. Never overwrite a published
version or store an npm token in this repository.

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
