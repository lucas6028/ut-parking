import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRoute, poseAt, sAtTime, timeAt, ROUTE_STEPS, GATE } from '../src/visitor/route.js';
import { aisleStalls } from '../src/parking.js';

const r = buildRoute();
const S = r.samples;

test('route is continuous and drivable', () => {
  for (let i = 1; i < S.length; i++) {
    const d = Math.hypot(S[i].x - S[i - 1].x, S[i].n - S[i - 1].n);
    assert.ok(d <= 0.51, `gap ${d} at s=${S[i].s}`);
    if (d > 0.05) {
      let dy = S[i].yaw - S[i - 1].yaw;
      dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      assert.ok(Math.abs(dy) / d <= 1 / 4.4, `radius below 4.4 m at s=${S[i].s}`);
    }
  }
});

test('keeps to the right-hand lane of 207巷 and the entry lane at the gate', () => {
  for (const p of S.filter((q) => q.x > -130 && q.x < -30)) assert.ok(p.n > 170.5 && p.n < 172.6, `207巷 n=${p.n}`);
  for (const p of S.filter((q) => q.n > GATE.islandN[0] && q.n < GATE.islandN[1] && q.x > -25)) {
    assert.ok(Math.abs(p.x - GATE.entryLaneX) < 0.4, `gate lane x=${p.x}`);
    assert.ok(p.x < GATE.islandX - GATE.islandW / 2 - 0.9, 'car body clear of the island');
  }
});

test('stops before the entry arm and ends in the target stall', () => {
  const g = poseAt(r, r.sGate);
  assert.ok(g.n - 2.3 > GATE.entryArmN + 0.5, 'front bumper short of the arm');
  assert.ok(g.n + 2.3 < GATE.crossingN, 'rear clear of the footway crossing');
  assert.equal(S[S.findIndex((p) => p.s >= r.sGate)].v, 0);
  const end = S[S.length - 1];
  assert.ok(Math.hypot(end.x - r.target.c[0], end.n - r.target.c[1]) < 0.05);
});

test('target stall is one of the stalls the scene generator lays out', () => {
  const lot = [[-20.14, 91.42], [26.94, 91.87], [26.27, 162.43], [-20.81, 161.99]];
  const loop = [[-17.55, 151.22], [-17.29, 101.56], [0.3, 101.65], [17.78, 101.74], [17.52, 151.4], [0.05, 151.31], [-17.55, 151.22]];
  const mid = [[0.3, 101.65], [0.05, 151.31]];
  const drive = { pts: [[-17.55, 151.22], [-17.64, 162.09], [-17.74, 164.98], [-17.94, 173.02]], width: GATE.roadWidth };
  const stalls = aisleStalls(lot, [loop, mid], { bands: [drive] });
  assert.ok(stalls.some((q) => Math.hypot(q.c[0] - r.target.c[0], q.c[1] - r.target.c[1]) < 0.01));
});

test('time and distance mappings invert each other', () => {
  for (const s of [0, 50, 170, r.sGate - 1, r.length - 1]) assert.ok(Math.abs(sAtTime(r, timeAt(r, s)) - s) < 0.05, `s=${s}`);
});

test('five steps in route order with rounded distances', () => {
  assert.deepEqual(ROUTE_STEPS.map((s) => s.id), ['approach', 'turn207', 'lane207', 'gate', 'park']);
  assert.deepEqual(r.steps.map((s) => s.id), ROUTE_STEPS.map((s) => s.id));
  for (let i = 1; i < r.steps.length; i++) assert.ok(r.steps[i].s0 > r.steps[i - 1].s0);
  assert.equal(ROUTE_STEPS[0].distM % 10, 0);
  assert.equal(ROUTE_STEPS[2].distM % 10, 0);
});
