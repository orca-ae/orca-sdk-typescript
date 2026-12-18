// Copyright The Orca Authors
// SPDX-License-Identifier: Apache-2.0

const { createInterface } = require('node:readline');

const required = new Set(
  ['hybrid-only', 'mixed', 'server-defaults', 'classical-only', 'untrusted', 'wrong-host'].map(
    (name) => 'TestTLSHandshake/' + name,
  ),
);
required.add('TestTLSHandshake');

const events = createInterface({ input: process.stdin });
events.on('line', (line) => {
  const { Action, Test, Output } = JSON.parse(line);
  if (Output) process.stdout.write(Output);
  if (Action === 'pass') required.delete(Test);
  if (Action === 'fail' || Action === 'skip') process.exitCode = 1;
});
events.on('close', () => {
  if (required.size) {
    console.error('Missing passing TLS tests:', [...required].join(', '));
    process.exitCode = 1;
  }
});
