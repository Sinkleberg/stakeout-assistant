import assert from 'node:assert/strict';
import test from 'node:test';
import { fitPlan, planPosition } from '../src/plan-view.mjs';

test('Equal east and north distances occupy equal space in a correctly oriented plan', () => {
    const southwest = { e: 900, n: 2000 };
    const northeast = { e: 940, n: 2030 };
    const frame = fitPlan([southwest, northeast]);
    const a = planPosition(southwest, frame), b = planPosition(northeast, frame);
    assert.ok(b.x > a.x);
    assert.ok(b.y < a.y);
    assert.equal((b.x - a.x) / 40, (a.y - b.y) / 30);
    assert.ok(a.x >= 48 && b.x <= 672);
    assert.ok(b.y >= 48 && a.y <= 312);
});

test('Absent and degenerate extents produce a blank or finite, centered plan', () => {
    const point = { e: 900, n: 2000 };
    assert.equal(fitPlan([]), null);
    assert.deepEqual(planPosition(point, fitPlan([point, point])), { x: 360, y: 180 });
    for (const points of [[point, { e: 900, n: 2010 }], [point, { e: 940, n: 2000 }],
        [{ e: -Number.MAX_VALUE, n: 0 }, { e: Number.MAX_VALUE, n: 0 }]]) {
        const frame = fitPlan(points);
        for (const at of points.map(p => planPosition(p, frame))) {
            assert.ok(Number.isFinite(at.x) && Number.isFinite(at.y));
            assert.ok(at.x >= 47.999 && at.x <= 672.001 && at.y >= 47.999 && at.y <= 312.001);
        }
    }
});
