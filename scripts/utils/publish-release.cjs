// Copyright The Orca Authors
// SPDX-License-Identifier: Apache-2.0

const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const REGISTRY = 'https://registry.npmjs.org/';
const PACKAGE = '@runorca/orca-sdk';
const REPOSITORY = 'https://github.com/orca-ae/orca-sdk-typescript.git';
const STABLE_VERSION = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/;

function isStable(version) {
  return typeof version === 'string' && version.trim() === version && STABLE_VERSION.test(version);
}

const ROOT = path.resolve(__dirname, '../..');

function releasePackage(root, tag, checkBuild) {
  const read = (file) => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
  const pkg = read('package.json');
  const dist = checkBuild ? read('dist/package.json') : undefined;
  if (!isStable(pkg.version) || tag !== 'v' + pkg.version) {
    throw new Error('Release tag must match the stable package.json version');
  }
  if (
    (checkBuild && dist.version !== pkg.version) ||
    read('.release-please-manifest.json')['.'] !== pkg.version
  ) {
    throw new Error('Release version differs between package.json, dist and the release manifest');
  }
  for (const metadata of checkBuild ? [pkg, dist] : [pkg]) {
    if (
      metadata.name !== PACKAGE ||
      metadata.private ||
      metadata.repository?.url !== REPOSITORY ||
      metadata.publishConfig?.registry !== REGISTRY ||
      metadata.publishConfig?.access !== 'public' ||
      Object.keys(metadata.publishConfig).some((key) => key.endsWith(':registry'))
    ) {
      throw new Error('Unsafe package metadata: expected public npmjs.org package and canonical repository');
    }
  }

  return pkg;
}

function integrityOf(bytes) {
  return 'sha512-' + createHash('sha512').update(bytes).digest('base64');
}

// This step runs in a clean build job without access to publishing credentials.
function qualifyRelease({ root = ROOT, tag = process.env.RELEASE_TAG, tarball, run = execFileSync } = {}) {
  if (
    process.env.NODE_AUTH_TOKEN ||
    process.env.NPM_TOKEN ||
    process.env.ACTIONS_ID_TOKEN_REQUEST_URL ||
    process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN
  ) {
    throw new Error('TLS qualification requires a job without npm or OIDC credentials');
  }
  releasePackage(root, tag, true);
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'orca-qualify-'));
  try {
    const [packed] = JSON.parse(
      run('npm', ['pack', '--json', '--ignore-scripts', '--pack-destination', temp], {
        cwd: path.join(root, 'dist'),
        encoding: 'utf8',
      }),
    );
    if (!packed?.integrity || !packed.filename || path.basename(packed.filename) !== packed.filename) {
      throw new Error('Invalid npm pack output');
    }

    const file = path.join(temp, packed.filename);
    // Reserve stdout for the trusted job output. Forward test logs to stderr.
    run('./scripts/test-packed-tls', [file], { cwd: root, stdio: ['ignore', 2, 2] });
    const bytes = fs.readFileSync(file);
    if (integrityOf(bytes) !== packed.integrity) {
      throw new Error('Tarball integrity changed during TLS qualification');
    }
    fs.writeFileSync(tarball, bytes, { flag: 'wx' });
    return tag + ':' + packed.integrity;
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

// A separate publisher receives the expected tag and digest from the trusted
// qualification job output, independently of the downloaded archive.
async function publishRelease({
  root = ROOT,
  tag = process.env.RELEASE_TAG,
  tarball: artifact,
  qualification = process.env.QUALIFIED_RELEASE,
  fetchMetadata = globalThis.fetch,
  run = execFileSync,
  log = console.log,
} = {}) {
  const pkg = releasePackage(root, tag, false);
  const bytes = fs.readFileSync(artifact);
  const integrity = integrityOf(bytes);
  if (qualification !== tag + ':' + integrity) {
    throw new Error('Missing or mismatched TLS qualification for release tag and tarball integrity');
  }

  async function getVersion(version) {
    const response = await fetchMetadata(REGISTRY + PACKAGE.replace('/', '%2F') + '/' + version, {
      signal: AbortSignal.timeout(30_000),
    });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error('npm registry lookup failed: HTTP ' + response.status);
    const metadata = await response.json();
    if (!isStable(metadata.version)) throw new Error('Invalid registry version for ' + version);
    return metadata;
  }

  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'orca-publish-'));
  try {
    const existing = await getVersion(pkg.version);
    if (existing) {
      if (existing.version !== pkg.version || existing.dist?.integrity !== integrity) {
        throw new Error('Published version integrity differs; do not overwrite it. Release a new version.');
      }
      log(PACKAGE + '@' + pkg.version + ' already published with matching integrity; skipping.');
      return 'already-published';
    }

    const latest = await getVersion('latest');
    if (latest) {
      const currentParts = pkg.version.split('.').map(BigInt);
      const latestParts = latest.version.split('.').map(BigInt);
      const different = currentParts.findIndex((part, index) => part !== latestParts[index]);
      if (different >= 0 && currentParts[different] < latestParts[different]) {
        throw new Error('Refusing to move npm latest backwards from ' + latest.version);
      }
    }

    // Use only the verified snapshot, even if the download changes during registry lookups.
    const tarball = path.join(temp, 'sdk.tgz');
    fs.writeFileSync(tarball, bytes, { flag: 'wx' });
    run(
      'npm',
      [
        'publish',
        tarball,
        '--access',
        'public',
        '--provenance',
        '--ignore-scripts',
        '--tag',
        'latest',
        '--registry',
        REGISTRY,
      ],
      { cwd: temp, stdio: 'inherit' },
    );
    return 'published';
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

module.exports = { qualifyRelease, publishRelease };

async function main() {
  const [phase, tarball] = process.argv.slice(2);
  if (process.argv.length !== 4 || !tarball.endsWith('.tgz')) {
    throw new Error('Usage: publish-release.cjs <qualify|publish> <file.tgz>');
  }
  if (phase === 'qualify') console.log(qualifyRelease({ tarball }));
  else if (phase === 'publish') await publishRelease({ tarball });
  else throw new Error('Expected qualify or publish');
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
