import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

function cli(...args) {
  const result = spawnSync(process.execPath, ['--import', './test/offline.mjs', 'dist/cli.js', ...args], { encoding: 'utf8' });
  assert.ifError(result.error);
  return result;
}

test('documented fixture transcripts match stdout byte for byte', () => {
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  const demos = [...readme.matchAll(/```sh\nnpx order-rounding-helper ([^\n]*--fixture[^\n]*)\n```\n\n```(?:json|text)\n([\s\S]*?)```/g)];
  assert.equal(demos.length, 2);
  for (const [, args, expected] of demos) {
    const { stdout, status, stderr } = cli(...args.split(' '));
    assert.equal(status, 0, stderr);
    assert.equal(stdout, expected);
  }
});

test('round comparison preserves venue failures and returns exit 1', () => {
  const result = cli('round', 'BTC/USDT', '--market', 'perp', '--exchanges', 'gate,coinbase',
    '--side', 'sell', '--contracts', '2.1', '--qty-mode', 'ceil', '--price', '60000.17', '--price-mode', 'aggressive', '--format', 'json', '--fixture');
  assert.equal(result.status, 1, result.stderr);
  const [success, failure] = JSON.parse(result.stdout);
  assert.deepEqual([success.contracts, success.price, success.valid], ['3', '60000.1', true]);
  assert.match(failure.error, /coinbase/);
});

test('notional, validation and usage exit codes', () => {
  const args = ['round', 'BTC/USDT', '--exchange', 'gate', '--side', 'buy', '--format', 'json', '--fixture'];
  const invalid = cli(...args, '--notional', '0.1', '--price', '60000');
  assert.equal(invalid.status, 1);
  assert.ok(JSON.parse(invalid.stdout)[0].violations.some(v => v.code === 'BELOW_MIN_NOTIONAL'));
  assert.equal(cli(...args, '--qty', '1', '--notional', '10').status, 2);
  assert.equal(cli(...args, '--qty', 'abc').status, 2);
  assert.equal(cli(...args, '--contracts', '1').status, 2);
  assert.equal(cli('rules', 'BTC/USDT', '--api-key', 'placeholder').status, 2);
  assert.equal(cli('--help').status, 0);
});
