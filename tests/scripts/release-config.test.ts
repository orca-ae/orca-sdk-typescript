// Copyright The Orca Authors
// SPDX-License-Identifier: Apache-2.0

import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

const ROOT = path.resolve(__dirname, '../..');
const read = (file: string) => fs.readFileSync(path.join(ROOT, file), 'utf8');

it('regenerates src/version.ts across a version bump', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'orca-release-version-'));
  try {
    fs.mkdirSync(path.join(root, 'src'));
    fs.mkdirSync(path.join(root, 'scripts/utils'), { recursive: true });
    fs.copyFileSync(
      path.join(ROOT, 'scripts/utils/sync-version.cjs'),
      path.join(root, 'scripts/utils/sync-version.cjs'),
    );
    fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ version: '0.3.0' }));
    fs.writeFileSync(path.join(root, 'src/version.ts'), read('src/version.ts'));
    execFileSync(process.execPath, ['scripts/utils/sync-version.cjs'], { cwd: root });
    expect(fs.readFileSync(path.join(root, 'src/version.ts'), 'utf8')).toContain(
      'export const VERSION = "0.3.0"; // x-release-please-version',
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
