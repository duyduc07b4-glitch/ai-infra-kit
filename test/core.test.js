import { test } from 'node:test';
import assert from 'node:assert/strict';
import { retry, RateLimiter, estimateTokens, renderTemplate } from '../src/core.js';

const noSleep = async () => {};

test('retry returns the first success and stops', async () => {
  let calls = 0;
  const out = await retry(async () => {
    calls++;
    if (calls < 3) throw new Error('flaky');
    return 'ok';
  }, { retries: 5, sleep: noSleep });
  assert.equal(out, 'ok');
  assert.equal(calls, 3);
});

test('retry rethrows the last error after exhausting attempts', async () => {
  let calls = 0;
  await assert.rejects(
    retry(async () => { calls++; throw new Error(`fail ${calls}`); }, { retries: 2, sleep: noSleep }),
    /fail 3/,
  );
  assert.equal(calls, 3); // 1 initial + 2 retries
});

test('retry honours shouldRetry=false for fatal errors', async () => {
  let calls = 0;
  await assert.rejects(
    retry(async () => { calls++; throw new Error('fatal'); }, {
      retries: 5,
      sleep: noSleep,
      shouldRetry: (e) => e.message !== 'fatal',
    }),
    /fatal/,
  );
  assert.equal(calls, 1);
});

test('backoff delays double and are capped, with full jitter applied', async () => {
  const delays = [];
  await assert.rejects(retry(async () => { throw new Error('x'); }, {
    retries: 3,
    baseDelayMs: 100,
    maxDelayMs: 250,
    jitter: 'full',
    random: () => 0.5,
    sleep: async (ms) => { delays.push(ms); },
  }));
  assert.deepEqual(delays, [50, 100, 125]); // 100*.5, 200*.5, capped 250*.5
});

test('onRetry observes each failure with its delay', async () => {
  const seen = [];
  const out = await retry(async (attempt) => {
    if (attempt < 2) throw new Error('again');
    return 'done';
  }, { retries: 3, sleep: noSleep, random: () => 0, onRetry: (e, a) => seen.push(a) });
  assert.equal(out, 'done');
  assert.deepEqual(seen, [0, 1]);
});

test('RateLimiter spends its burst capacity then refuses', () => {
  const rl = new RateLimiter({ capacity: 2, refillPerSec: 0.001 });
  assert.equal(rl.tryAcquire(), true);
  assert.equal(rl.tryAcquire(), true);
  assert.equal(rl.tryAcquire(), false);
  assert.ok(rl.timeUntilAvailable() > 0);
});

test('RateLimiter supports multi-token acquires atomically', () => {
  const rl = new RateLimiter({ capacity: 5, refillPerSec: 0.001 });
  assert.equal(rl.tryAcquire(3), true);
  assert.equal(rl.tryAcquire(3), false); // only 2 left — no partial spend
  assert.equal(rl.tryAcquire(2), true);
});

test('RateLimiter rejects nonsense configuration', () => {
  assert.throws(() => new RateLimiter({ capacity: 0, refillPerSec: 1 }), /positive/);
});

test('estimateTokens: empty is 0, English is roughly chars/4', () => {
  assert.equal(estimateTokens(''), 0);
  const est = estimateTokens('The quick brown fox jumps over the lazy dog. '.repeat(10));
  assert.ok(est >= 100 && est <= 130, `expected ~113, got ${est}`);
});

test('estimateTokens counts CJK text much heavier than Latin text', () => {
  const jp = estimateTokens('これはテストです。これはテストです。');
  const en = estimateTokens('this is a test. this is a test. ');
  assert.ok(jp > en, `CJK estimate ${jp} should exceed Latin estimate ${en} for similar length`);
});

test('renderTemplate fills variables and reports missing ones', () => {
  assert.equal(renderTemplate('Hello {{name}}!', { name: 'Đức' }), 'Hello Đức!');
  assert.throws(() => renderTemplate('{{a}} {{b}}', { a: 1 }), /Missing variable\(s\): b/);
});
