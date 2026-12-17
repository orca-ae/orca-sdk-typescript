// Copyright The Orca Authors
// SPDX-License-Identifier: Apache-2.0

import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

const { qualifyRelease, publishRelease } = require('../../scripts/utils/publish-release.cjs');
const REGISTRY = 'https://registry.npmjs.org/';

describe('publishing a release', () => {
  let root: string;
  let fetchMetadata: jest.Mock;
  let run: jest.Mock;
  let upload: jest.Mock;
  let artifact: string;
  let log: jest.Mock;
  const integrity = 'sha512-' + createHash('sha512').update('packed bytes').digest('base64');

  function pack(_command: string, args: string[]) {
    fs.writeFileSync(path.join(args[4]!, 'sdk.tgz'), 'packed bytes');
    return JSON.stringify([{ filename: 'sdk.tgz', integrity }]);
  }
  const pkg = {
    name: '@runorca/orca-sdk',
    version: '0.2.2',
    repository: { url: 'https://github.com/orca-ae/orca-sdk-typescript.git' },
    publishConfig: { registry: REGISTRY, access: 'public' },
  };

  function write(file: string, value: unknown) {
    fs.writeFileSync(path.join(root, file), JSON.stringify(value));
  }

  function qualify(tag = 'v0.2.2'): string {
    return qualifyRelease({ root, tag, tarball: artifact, run });
  }

  function publishArtifact(qualification: string, tag = 'v0.2.2') {
    return publishRelease({ root, tag, tarball: artifact, qualification, fetchMetadata, run: upload, log });
  }

  async function publish(tag = 'v0.2.2') {
    return publishArtifact(qualify(tag), tag);
  }

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'orca-publish-test-'));
    fs.mkdirSync(path.join(root, 'dist'));
    write('package.json', pkg);
    write('dist/package.json', pkg);
    write('.release-please-manifest.json', { '.': pkg.version });
    fetchMetadata = jest.fn().mockResolvedValue(new Response(null, { status: 404 }));
    run = jest.fn().mockImplementationOnce(pack);
    upload = jest.fn();
    artifact = path.join(root, 'qualified.tgz');
    jest.replaceProperty(process, 'env', {});
    log = jest.fn();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('packs dist and publishes the checked tarball publicly with provenance', async () => {
    upload.mockImplementationOnce((_cmd, args) => {
      expect(fs.readFileSync(args[1], 'utf8')).toBe('packed bytes');
    });
    const qualification = qualify();
    expect(qualification).toBe('v0.2.2:' + integrity);
    expect(fs.readFileSync(artifact, 'utf8')).toBe('packed bytes');
    fs.rmSync(path.join(root, 'dist'), { recursive: true });
    await expect(publishArtifact(qualification)).resolves.toBe('published');
    expect(run.mock.calls[0][1]).toEqual([
      'pack',
      '--json',
      '--ignore-scripts',
      '--pack-destination',
      expect.any(String),
    ]);
    expect(run.mock.calls[0][2].cwd).toBe(path.join(root, 'dist'));
    const tarball = path.join(run.mock.calls[0][1][4], 'sdk.tgz');
    expect(run).toHaveBeenCalledTimes(2);
    expect(run).toHaveBeenNthCalledWith(2, './scripts/test-packed-tls', [tarball], {
      cwd: root,
      stdio: ['ignore', 2, 2],
    });
    expect(upload).toHaveBeenCalledTimes(1);
    expect(upload.mock.calls[0][0]).toBe('npm');
    expect(upload.mock.calls[0][1]).toEqual([
      'publish',
      path.join(upload.mock.calls[0][2].cwd, 'sdk.tgz'),
      '--access',
      'public',
      '--provenance',
      '--ignore-scripts',
      '--tag',
      'latest',
      '--registry',
      REGISTRY,
    ]);
    expect(fetchMetadata.mock.calls.map(([url]) => url)).toEqual([
      `${REGISTRY}@runorca%2Forca-sdk/0.2.2`,
      `${REGISTRY}@runorca%2Forca-sdk/latest`,
    ]);
    expect(fs.existsSync(run.mock.calls[0][1][4])).toBe(false);
  });

  it('stops before publication and cleans up when TLS qualification fails', async () => {
    run.mockImplementationOnce(() => {
      throw new Error('TLS failed');
    });
    await expect(publish()).rejects.toThrow('TLS failed');
    expect(run.mock.calls[1][0]).toBe('./scripts/test-packed-tls');
    expect(fs.existsSync(artifact)).toBe(false);
    expect(upload).not.toHaveBeenCalled();
    expect(run).toHaveBeenCalledTimes(2);
    expect(fs.existsSync(run.mock.calls[0][1][4])).toBe(false);
  });

  it('refuses to upload a tarball replaced during qualification', async () => {
    run.mockImplementationOnce((_command, [tarball]) => fs.writeFileSync(tarball, 'changed'));
    await expect(publish()).rejects.toThrow(/integrity/);
    expect(run).toHaveBeenCalledTimes(2);
    expect(fs.existsSync(artifact)).toBe(false);
    expect(upload).not.toHaveBeenCalled();
  });

  it.each(['NODE_AUTH_TOKEN', 'NPM_TOKEN', 'ACTIONS_ID_TOKEN_REQUEST_TOKEN', 'ACTIONS_ID_TOKEN_REQUEST_URL'])(
    'refuses to run qualification with %s available',
    (key) => {
      process.env[key] = 'present';
      expect(() => qualify()).toThrow(/credentials/);
      expect(run).not.toHaveBeenCalled();
      expect(fs.existsSync(artifact)).toBe(false);
    },
  );

  it.each(['', 'v0.2.1:' + integrity, 'v0.2.2:sha512-other'])(
    'refuses missing or invalid job output %j before contacting npm',
    async (value) => {
      qualify();
      await expect(publishArtifact(value)).rejects.toThrow(/qualification/);
      expect(fetchMetadata).not.toHaveBeenCalled();
      expect(upload).not.toHaveBeenCalled();
    },
  );

  it('rejects tampering between jobs', async () => {
    const qualification = qualify();
    fs.appendFileSync(artifact, 'replacement');
    await expect(publishArtifact(qualification)).rejects.toThrow(/integrity/);
    expect(fetchMetadata).not.toHaveBeenCalled();
    expect(upload).not.toHaveBeenCalled();
  });

  it('uses the verified bytes even when the download changes during registry lookup', async () => {
    fetchMetadata.mockImplementationOnce(async () => {
      fs.writeFileSync(artifact, 'replacement');
      return new Response(null, { status: 404 });
    });
    upload.mockImplementationOnce((_cmd, args) => {
      expect(fs.readFileSync(args[1], 'utf8')).toBe('packed bytes');
    });
    await expect(publish()).resolves.toBe('published');
    expect(upload).toHaveBeenCalledTimes(1);
  });

  it('skips an identical published version without changing latest', async () => {
    fetchMetadata.mockResolvedValueOnce(Response.json({ version: pkg.version, dist: { integrity } }));
    await expect(publish()).resolves.toBe('already-published');
    expect(upload).not.toHaveBeenCalled();
    expect(fetchMetadata).toHaveBeenCalledTimes(1);
  });

  it('refuses an existing version with different contents', async () => {
    fetchMetadata.mockResolvedValueOnce(
      Response.json({ version: pkg.version, dist: { integrity: 'sha512-other' } }),
    );
    await expect(publish()).rejects.toThrow(/integrity/);
    expect(upload).not.toHaveBeenCalled();
  });

  it.each([401, 403, 429, 500])('does not treat HTTP %s as unpublished', async (status) => {
    fetchMetadata.mockResolvedValueOnce(new Response(null, { status }));
    await expect(publish()).rejects.toThrow(String(status));
    expect(upload).not.toHaveBeenCalled();
  });

  it('fails closed on network errors', async () => {
    fetchMetadata.mockRejectedValueOnce(new Error('network failure'));
    await expect(publish()).rejects.toThrow('network failure');
    expect(upload).not.toHaveBeenCalled();
  });

  it('refuses to move latest backwards when retrying an old release', async () => {
    fetchMetadata
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(Response.json({ version: '0.3.0' }));
    await expect(publish()).rejects.toThrow(/latest/);
    expect(upload).not.toHaveBeenCalled();
  });

  it('compares versions numerically before advancing latest', async () => {
    write('package.json', { ...pkg, version: '0.10.0' });
    write('dist/package.json', { ...pkg, version: '0.10.0' });
    write('.release-please-manifest.json', { '.': '0.10.0' });
    fetchMetadata
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(Response.json({ version: '0.9.0' }));
    await expect(publish('v0.10.0')).resolves.toBe('published');
  });

  it('fails closed if latest is not a stable version', async () => {
    fetchMetadata
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(Response.json({ version: '0.3.0-rc1' }));
    await expect(publish()).rejects.toThrow(/latest/);
    expect(upload).not.toHaveBeenCalled();
  });

  it.each(['main', 'v0.2.2-rc1', 'v00.2.2', 'v0.2.3', '', 'v0.2.2' + String.fromCharCode(10)])(
    'rejects invalid or mismatched tag %j',
    async (tag) => {
      await expect(publish(tag)).rejects.toThrow(/tag/);
      expect(run).not.toHaveBeenCalled();
      expect(fetchMetadata).not.toHaveBeenCalled();
    },
  );

  it.each(['package.json', 'dist/package.json', '.release-please-manifest.json'])(
    'rejects version drift in %s',
    async (file) => {
      write(file, file.startsWith('.') ? { '.': '0.2.1' } : { ...pkg, version: '0.2.1' });
      await expect(publish()).rejects.toThrow(/version|tag/);
      expect(run).not.toHaveBeenCalled();
    },
  );

  it.each([
    { publishConfig: { registry: 'https://npm.pkg.github.com/', access: 'public' } },
    { publishConfig: { registry: REGISTRY, access: 'restricted' } },
    {
      publishConfig: {
        registry: REGISTRY,
        access: 'public',
        '@orca-ae:registry': 'https://npm.pkg.github.com/',
      },
    },
    {
      publishConfig: {
        registry: REGISTRY,
        access: 'public',
        '@runorca:registry': 'https://npm.pkg.github.com/',
      },
    },
    { name: '@orca-ae/orca-sdk' },
    { repository: { url: 'https://github.com/runorca/orca-sdk-typescript.git' } },
    { repository: { url: 'https://github.com/other/repo.git' } },
    { name: '@other/package' },
    { private: true },
  ])('rejects unsafe package metadata %j', async (override) => {
    write('dist/package.json', { ...pkg, ...override });
    await expect(publish()).rejects.toThrow(/metadata/);
    expect(run).not.toHaveBeenCalled();
  });

  it('propagates publish failure and removes the temporary tarball directory', async () => {
    upload.mockImplementationOnce(() => {
      throw new Error('publish denied');
    });
    await expect(publish()).rejects.toThrow('publish denied');
    expect(upload.mock.calls[0][1][0]).toBe('publish');
    expect(fs.existsSync(upload.mock.calls[0][2].cwd)).toBe(false);
    expect(fs.existsSync(run.mock.calls[0][1][4])).toBe(false);
  });
});
