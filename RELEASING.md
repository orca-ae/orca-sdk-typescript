# Releasing

Releases are built, signed and published by StreamNative's release pipeline,
[streamnative/oss-release](https://github.com/streamnative/oss-release) (SNIP-198). This
repository holds no registry credentials and runs no release workflow. npm accepts
`@runorca/orca-sdk` only from that pipeline, through Trusted Publishing.

## Cutting a release

1. Pick the next version from the Conventional Commits merged since the last release. Use
   `vX.Y.Z` for a release, which becomes npm's `latest`, or `vX.Y.Z-rc.N` for a release
   candidate, which goes to dist-tag `next`.
2. Push an annotated tag on a reviewed commit on `main`. Don't bump `package.json` first: the
   pipeline sets the released version from the tag, and `scripts/build` regenerates
   `src/version.ts` from it. Nothing else changes.
3. Start the `release orca-ae/orca-sdk-typescript` workflow in oss-release with the tag.

The pipeline builds the package from the tagged commit with `yarn install --frozen-lockfile`,
`yarn build` and `npm pack` in `dist/`, with no credentials. It checks that the tarball's
`package.json` and copied files are that commit's, then scans the runtime dependencies locked
in `yarn.lock`. It signs the checksums file with SLSA provenance and publishes the GitHub
Release. Last, it publishes the same tarball to npm. [Verify open source releases][verify]
explains how to check a release's signature. npm shows no provenance badge, because the
pipeline repository is private; the signature and provenance on the GitHub Release replace it.

A version is published once. npm never takes a version twice, so a broken release is fixed by
the next version.

Reproduce the checks locally with `yarn install --frozen-lockfile`, `yarn lint`, `yarn test`
and `yarn build`.

## Verify the release tarball

The release tarball must pass the TLS suite before it's published. `./scripts/test-packed-tls`
unpacks a tarball outside the checkout and requires a passing result for every handshake case;
an empty, skipped or partial suite fails. It needs Node.js 24 with OpenSSL 3.5+ and Go 1.25+,
and no network or credentials.

- CI runs it on the tarball packed from every pull request and `main` build.
- The release pipeline runs it on the final tarball, in its credential-free build, after
  `npm pack` and before anything is signed. The GitHub Release and npm get those same bytes;
  nothing is rebuilt or repacked.

To check a published release, run it on the tarball from the GitHub Release:
`./scripts/test-packed-tls runorca-orca-sdk-X.Y.Z.tgz`.

## Version source of truth

`package.json` owns the package version. `src/version.ts` is generated from it by
`scripts/utils/sync-version.cjs`; don't edit it by hand. Both CommonJS and ESM exports and
request headers must agree with `dist/package.json`.

[verify]: https://docs.streamnative.io/cloud/security/verify-open-source-releases

## Installing the package

```sh
npm install @runorca/orca-sdk
# or
yarn add @runorca/orca-sdk
```

No token or special registry configuration is needed. Replace old `@orca-ae/orca-sdk` dependencies
and imports with `@runorca/orca-sdk`, and refresh affected lockfile resolutions. If a project/user
`.npmrc` overrides `@runorca:registry`, remove it or change it to `https://registry.npmjs.org/`.
