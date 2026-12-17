// Copyright The Orca Authors
// SPDX-License-Identifier: Apache-2.0

import { execFileSync, spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

describe('packed TLS test selection', () => {
  const root = path.resolve(__dirname, '../..');
  const parent = 'TestTLSHandshake';
  const cases = ['hybrid-only', 'mixed', 'server-defaults', 'classical-only', 'untrusted', 'wrong-host'];
  const passes = [parent, ...cases.map((name) => parent + '/' + name)].map((Test) => ({
    Action: 'pass',
    Test,
  }));
  let dir: string;

  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'orca-packed-test-'));
    fs.mkdirSync(path.join(dir, 'package'));
    execFileSync('tar', ['-czf', 'fixture.tgz', 'package'], { cwd: dir });
    fs.writeFileSync(
      path.join(dir, 'go'),
      `#!/bin/sh
set -eu
test "$GOENV" = off
test -z "$GOFLAGS"
printf '%s\\n' "$EVENTS"
exit "$RESULT"
`,
      { mode: 0o755 },
    );
  });

  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  function check(events: typeof passes, result = 0) {
    return spawnSync('./scripts/test-packed-tls', [path.join(dir, 'fixture.tgz')], {
      cwd: root,
      encoding: 'utf8',
      env: {
        PATH: dir + path.delimiter + process.env['PATH'],
        GOFLAGS: '-run=NoSuchTest',
        GOENV: 'ambient',
        EVENTS: events.map((event) => JSON.stringify(event)).join('\n'),
        RESULT: String(result),
      },
    });
  }

  it('clears ambient filters and accepts a full pass', () => {
    expect(check(passes).status).toBe(0);
  });

  it('rejects a successful Go exit with no tests or a missing case', () => {
    expect(check([{ Action: 'pass', Test: '' }]).stderr).toContain('Missing passing TLS tests');
    const partial = check(passes.slice(0, -1));
    expect(partial.status).toBe(1);
    expect(partial.stderr).toContain(parent + '/wrong-host');
  });

  it('rejects skipped cases and propagates Go process failures', () => {
    expect(check([...passes.slice(0, -1), { Action: 'skip', Test: parent + '/wrong-host' }]).status).toBe(1);
    expect(check(passes, 42).status).toBe(42);
  });
});
