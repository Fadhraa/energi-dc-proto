import assert from "node:assert/strict";
import test from "node:test";
import { mapBackendHistoryToSeries } from "../src/lib/api";

test("mapBackendHistoryToSeries returns empty array when all buckets have no real data", () => {
  const result = mapBackendHistoryToSeries(
    {
      range: "7d",
      timezone: "Asia/Jakarta",
      energy_kwh: null,
      points: [
        {
          channel: 1,
          bucket_start: "2026-12-14T17:00:00+00:00",
          bucket_end: "2026-12-15T17:00:00+00:00",
          energy_kwh: null,
          average_power_w: null,
          covered_seconds: 0,
        },
        {
          channel: 2,
          bucket_start: "2026-12-14T17:00:00+00:00",
          bucket_end: "2026-12-15T17:00:00+00:00",
          energy_kwh: null,
          average_power_w: null,
          covered_seconds: 0,
        },
      ],
    },
    "7d",
  );
  assert.deepEqual(result, []);
});

test("mapBackendHistoryToSeries aggregates real per-channel averages by bucket in chronological order", () => {
  const result = mapBackendHistoryToSeries(
    {
      range: "7d",
      timezone: "Asia/Jakarta",
      energy_kwh: 0.05,
      points: [
        // Day 2 (later bucket placed first to verify sorting)
        {
          channel: 1,
          bucket_start: "2026-12-14T17:00:00+00:00",
          bucket_end: "2026-12-15T17:00:00+00:00",
          energy_kwh: 0.015,
          average_power_w: 0.64,
          covered_seconds: 120,
        },
        {
          channel: 3,
          bucket_start: "2026-12-14T17:00:00+00:00",
          bucket_end: "2026-12-15T17:00:00+00:00",
          energy_kwh: 0.01,
          average_power_w: 1.2,
          covered_seconds: 120,
        },
        // Day 1 (no readings on day 1)
        {
          channel: 1,
          bucket_start: "2026-12-13T17:00:00+00:00",
          bucket_end: "2026-12-14T17:00:00+00:00",
          energy_kwh: null,
          average_power_w: null,
          covered_seconds: 0,
        },
      ],
    },
    "7d",
  );

  assert.equal(result.length, 2);
  // Day 1 comes first with 0 W
  assert.equal(result[0].timestamp, "2026-12-13T17:00:00+00:00");
  assert.equal(result[0].totalW, 0);
  assert.equal(result[0].ch1W, 0);
  // Day 2 has real aggregated channel & total power
  assert.equal(result[1].timestamp, "2026-12-14T17:00:00+00:00");
  assert.equal(result[1].ch1W, 0.64);
  assert.equal(result[1].ch2W, 0);
  assert.equal(result[1].ch3W, 1.2);
  assert.equal(result[1].ch4W, 0);
  assert.equal(result[1].totalW, 1.84);
  assert.equal(result[1].energyKwh, 0.025);
});
