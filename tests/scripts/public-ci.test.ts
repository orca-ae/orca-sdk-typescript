// Copyright The Orca Authors
// SPDX-License-Identifier: Apache-2.0

import * as fs from 'node:fs';
import * as path from 'node:path';

const directory = path.resolve(__dirname, '../../.github/workflows');
const ci = fs.readFileSync(path.join(directory, 'ci.yml'), 'utf8');

describe('public CI', () => {
  it('keeps read-only checks on hosted runners', () => {
    expect(fs.readdirSync(directory)).toEqual(['ci.yml']);
    expect(ci).toContain('\npermissions:\n  contents: read\n\n');
    expect(ci.match(/permissions:/g)).toHaveLength(1);
    expect(ci).not.toMatch(/\b(secrets|vars)\b|environment:|pull_request_target:|workflow_run:/i);
    expect(ci).toContain('pull_request:');
    for (const check of ['yarn lint', 'yarn test', 'yarn build']) expect(ci).toContain(check);
  });

  it('requires the Node 24 handshake and tarball checks before build can pass', () => {
    const tls = ci.split('  tls:\n')[1]?.split('\n  build:')[0];
    expect(tls).toContain("node-version: '24'");
    expect(tls).toContain('go test -count=1 -v tests/tls/handshake_test.go');
    expect(tls).toContain('./scripts/test-packed-tls');
    expect(ci).toContain('    needs: tls\n    if: ${{ !cancelled() }}');
    expect(ci).toContain("if: needs.tls.result != 'success'\n        run: exit 1");
  });

  it('pins actions and discards checkout credentials in every job', () => {
    for (const line of ci.split('\n')) {
      if (line.includes('uses:')) expect(line).toMatch(/@[a-f0-9]{40} # v\d+\.\d+\.\d+$/);
    }
    const jobs = ci.split(/^  \w+:\n/m).slice(1).filter((block) => block.includes('runs-on:'));
    expect(jobs).toHaveLength(4);
    for (const job of jobs) {
      expect(job).toContain('runs-on: ubuntu-latest');
      expect(job).toContain('timeout-minutes:');
      expect(job).toMatch(/actions\/checkout@.*\n\s+with:\n\s+persist-credentials: false/);
    }
  });
});
