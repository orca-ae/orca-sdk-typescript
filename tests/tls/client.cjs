// Copyright The Orca Authors
// SPDX-License-Identifier: Apache-2.0

'use strict';

const assert = require('node:assert/strict');
const { Orca } = require('../../dist');

async function exercise(baseURL, mode) {
  console.log(process.version, 'OpenSSL', process.versions.openssl);
  assert.ok(Number(process.versions.node.split('.')[0]) >= 24, 'TLS qualification requires Node 24+');
  const client = new Orca({ baseURL, apiKey: 'test-key', maxRetries: 0 });
  if (mode === 'untrusted' || mode === 'wrong-host') {
    const isCertificateError = (error) => {
      const code = error.cause?.cause?.code;
      return mode === 'wrong-host'
        ? code === 'ERR_TLS_CERT_ALTNAME_INVALID'
        : ['UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY'].includes(code);
    };
    await assert.rejects(async () => client.agents.retrieve('agent-1'), isCertificateError);
    await assert.rejects(async () => client.sessions.events.stream('session-1'), isCertificateError);
    return;
  }

  assert.equal((await client.agents.retrieve('agent-1')).id, 'agent-1');
  const ids = [];
  for await (const event of await client.sessions.events.stream('session-1')) ids.push(event.id);
  assert.deepEqual(ids, ['evt-1']);
}

exercise(process.argv[2], process.argv[3]).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
