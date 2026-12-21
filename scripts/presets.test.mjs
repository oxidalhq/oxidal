// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

import Ajv2020 from 'ajv/dist/2020.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (name) =>
  JSON.parse(
    readFileSync(new URL(`../docs/presets/${name}`, import.meta.url), 'utf8'),
  );
const schema = read('manifest.schema.json');
const ajv = new Ajv2020({ strict: true, allErrors: true });
const validate = ajv.compile(schema);
const pure = () => read('examples/pure-edited.json');
const mixed = () => read('examples/mixed-delay.json');

function rejects(change, fixture = pure()) {
  change(fixture);
  assert.equal(validate(fixture), false, 'Invalid manifest shape was accepted');
}

test('preset schema is a valid strict draft 2020-12 schema', () => {
  assert.equal(ajv.validateSchema(schema), true);
});

test('documentation manifests satisfy shape validation only', () => {
  for (const name of [
    'pure-edited',
    'mixed-delay',
    'compatible-copy',
    'lv2-only',
  ]) {
    assert.equal(
      validate(read(`examples/${name}.json`)),
      true,
      JSON.stringify(validate.errors),
    );
  }
});

test('manifest cannot assert eligibility or change its version/namespace', () => {
  rejects((value) => (value.tone3000Compatible = true));
  rejects((value) => (value.formatVersion = 2));
  rejects((value) => (value.format = 'tone3000'));
  rejects((value) => (value.tone3000.instances[0].params = { pitch: 3 }));
});

test('resource metadata rejects unsafe paths and malformed integrity fields', () => {
  for (const path of ['../tone', '/tone', 'C:\\tone', 'a/../tone', 'a//tone'])
    rejects((value) => (value.resources[0].path = path));
  rejects((value) => (value.resources[0].sha256 = 'not-a-hash'));
  rejects((value) => (value.resources[0].bytes = 0));
  rejects((value) => (value.resources[0].bytes = 268435457));
});

test('host shape rejects ambiguous nodes, bad ports and nonnumeric controls', () => {
  rejects(
    (value) => (value.oxidal.graph.nodes[1].kind = 'unregistered'),
    mixed(),
  );
  rejects((value) => (value.oxidal.graph.edges[0].to.port = -1), mixed());
  rejects((value) => (value.oxidal.lv2[0].controls.mix = '25%'), mixed());
  rejects((value) => (value.oxidal.recall.tails = 'best-effort'), mixed());
});

test('extension keys are namespaced and required capability IDs are unique', () => {
  rejects((value) => (value.extensions.unscoped = {}));
  rejects(
    (value) =>
      (value.requiredExtensions = ['urn:example:future', 'urn:example:future']),
  );
});

test('format admits resource-budgeted native instances and explicit processing roles', () => {
  const fixture = mixed();
  fixture.tone3000.instances = Array.from({ length: 32 }, (_, i) => ({
    ...fixture.tone3000.instances[0],
    id: `native${i}`,
    processingRole: i % 2 ? 'amp' : 'cab',
  }));
  // Shape only: references/role semantics and DSP admission still need validation.
  assert.equal(validate(fixture), true, JSON.stringify(validate.errors));
  fixture.tone3000.instances[0].processingRole = 'unknown';
  assert.equal(validate(fixture), false);
});

test('empty mono and stereo working rigs need no invented native payload', () => {
  for (const channels of [1, 2]) {
    const fixture = read('examples/lv2-only.json');
    fixture.oxidal.lv2 = [];
    fixture.oxidal.graph.nodes = [
      { id: 'input', kind: 'input', audioInputs: 0, audioOutputs: channels },
      { id: 'output', kind: 'output', audioInputs: channels, audioOutputs: 0 },
    ];
    fixture.oxidal.graph.edges = Array.from(
      { length: channels },
      (_, port) => ({
        from: { node: 'input', port },
        to: { node: 'output', port },
      }),
    );
    assert.equal(validate(fixture), true, JSON.stringify(validate.errors));
  }
});

test('Rust and JSON Schema share manifest conformance vectors', () => {
  for (const entry of read('conformance.json')) {
    const value = read(`examples/${entry.base}.json`);
    for (const change of entry.changes) {
      const parts = change.path.slice(1).split('/');
      const key = parts.pop();
      const parent = parts.reduce((v, part) => v[part], value);
      if (change.op === 'remove') {
        if (Array.isArray(parent)) parent.splice(Number(key), 1);
        else delete parent[key];
      } else parent[key] = change.value;
    }
    assert.equal(
      validate(value),
      entry.shape,
      `${entry.name}: ${JSON.stringify(validate.errors)}`,
    );
  }
});

test('partition EQ is versioned and bounds every band', () => {
  const fixture = mixed();
  const partition = {
    version: 2,
    pair: 'pair',
    amp: 'amp',
    cab: 'cab',
    input: 'left',
    controls: {},
    eq: [
      {
        block_id: 'amp',
        eq: {
          enabled: true,
          pre: false,
          bands: Array.from({ length: 6 }, (_, i) => ({
            type: i === 0 ? 'lowcut' : i === 5 ? 'highcut' : 'bell',
            freqHz: 1000,
            gainDb: 0.1,
            q: 0.7,
          })),
        },
      },
    ],
  };
  fixture.tone3000.instances[0].partition = partition;
  assert.equal(validate(fixture), true, JSON.stringify(validate.errors));
  partition.version = 1;
  assert.equal(validate(fixture), false);
  partition.version = 2;
  partition.eq[0].eq.bands[1].freqHz = 99999;
  assert.equal(validate(fixture), false);
  delete partition.eq;
  assert.equal(validate(fixture), false);
  partition.version = 1;
  assert.equal(validate(fixture), true);
});
