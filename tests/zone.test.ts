import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hourOf } from '../src/lib/time.ts';
const { dayOf, myMidnight } = await import('../server/bots.ts');

test('an hour of the day is the one on the clock of the device, wherever it is', () => {
  const now = Date.UTC(2027, 0, 5, 3, 0); const was = process.env.TZ;
  try {
    for (const [zone, tonight, tomorrow] of [['Asia/Singapore', '2027-01-05T13:00Z', '2027-01-06T01:00Z'], ['America/New_York', '2027-01-05T02:00Z', '2027-01-05T14:00Z'], ['Europe/London', '2027-01-05T21:00Z', '2027-01-06T09:00Z']]) {
      process.env.TZ = zone; assert.deepEqual([hourOf(21, 0, now), hourOf(9, 1, now)], [Date.parse(tonight), Date.parse(tomorrow)], zone);
    }
    // The clocks go back on this day in New York, so it is 25 hours long and both ends still count as one day.
    process.env.TZ = 'America/New_York'; const start = myMidnight(Date.parse('2027-11-07T18:00Z'));
    assert.equal(dayOf(start), dayOf(start + 24.5 * 3_600_000)); assert.equal(dayOf(start + 25 * 3_600_000), dayOf(start) + 1);
  } finally { process.env.TZ = was; }
});
