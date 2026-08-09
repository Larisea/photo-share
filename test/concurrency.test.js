import test from 'node:test';
import assert from 'node:assert/strict';
import { mapLimit } from '../src/utils/concurrency.js';

test('mapLimit runs all items and preserves order', async () => {
  const out = await mapLimit([1, 2, 3, 4, 5], 2, async (x) => x * 10);
  assert.deepEqual(out, [10, 20, 30, 40, 50]);
});

test('mapLimit respects the concurrency limit', async () => {
  let active = 0;
  let peak = 0;
  await mapLimit([1, 2, 3, 4, 5, 6, 7, 8], 3, async () => {
    active++;
    peak = Math.max(peak, active);
    await new Promise((r) => setTimeout(r, 5));
    active--;
  });
  assert.equal(peak, 3, '同时运行的任务数不得超过 limit');
});

test('mapLimit handles empty input', async () => {
  assert.deepEqual(await mapLimit([], 2, async (x) => x), []);
});

test('mapLimit propagates item errors', async () => {
  await assert.rejects(
    mapLimit([1, 2], 2, async (x) => {
      if (x === 2) throw new Error('boom');
      return x;
    }),
    /boom/
  );
});
