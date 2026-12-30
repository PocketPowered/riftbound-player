import { test } from 'node:test';
import assert from 'node:assert/strict';
import { releaseVersion } from './release-version.mjs';

test('unchanged package does not create a release', () => {
  assert.equal(releaseVersion('1.1.0', '1.1.0'), '');
});

test('patch, minor and major versions compare numerically', () => {
  for (const version of ['1.9.11', '1.10.0', '2.0.0']) {
    assert.equal(releaseVersion('1.9.10', version), version);
  }
});

test('rejects version rollback and invalid outputs', () => {
  for (const version of ['1.1.0', '0.2.0', '2.01.1', 'v2.0.0', '2.1.0\noutput=yes', undefined]) {
    assert.throws(() => releaseVersion('1.1.1', version));
  }
});
