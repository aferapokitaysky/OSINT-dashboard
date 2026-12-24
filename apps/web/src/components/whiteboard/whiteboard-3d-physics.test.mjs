import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeFitCameraDistance,
  getConnectedClusterIds,
  initSimNodes3D,
  projectPoint3D,
  screenDeltaToWorld3D,
  step3DPhysics,
} from './whiteboard-3d-physics.ts';

test('initSimNodes3D and step3DPhysics produce finite, separated 3D coordinates', () => {
  const nodes = initSimNodes3D(
    [
      { id: 'a', label: 'example.com', kind: 'DOMAIN' },
      { id: 'b', label: '1.1.1.1', kind: 'IP' },
      { id: 'c', label: 'GeoIP', kind: 'RESULT' },
      { id: 'd', label: 'Amsterdam', kind: 'MAP' },
    ],
    [
      { source: 'a', target: 'b' },
      { source: 'b', target: 'c' },
      { source: 'c', target: 'd' },
    ],
  );
  assert.equal(nodes.length, 4);
  assert.equal(nodes[1].degree, 2);

  for (let i = 0; i < 40; i++) {
    step3DPhysics(nodes, [
      { source: 'a', target: 'b' },
      { source: 'b', target: 'c' },
      { source: 'c', target: 'd' },
    ], 0.9);
  }

  for (const n of nodes) {
    assert.ok(Number.isFinite(n.x) && Number.isFinite(n.y) && Number.isFinite(n.z));
  }
  // Connected nodes should not collapse onto each other
  const dAB = Math.hypot(nodes[0].x - nodes[1].x, nodes[0].y - nodes[1].y, nodes[0].z - nodes[1].z);
  assert.ok(dAB > 40 && dAB < 320, `Expected spring distance between 40 and 320, got ${dAB}`);
});

test('screenDeltaToWorld3D inverts camera projection accurately for 1:1 3D node dragging', () => {
  const cam = { rx: 0.4, ry: -0.65, dist: 560, panX: 0, panY: 0 };
  const p0 = { x: 40, y: -20, z: 35 };
  const proj0 = projectPoint3D(p0, cam, 1200, 800);
  const delta = screenDeltaToWorld3D(50, -30, proj0.scale, cam);
  const proj1 = projectPoint3D(
    { x: p0.x + delta.dx, y: p0.y + delta.dy, z: p0.z + delta.dz },
    cam,
    1200,
    800,
  );
  assert.ok(Math.abs((proj1.sx - proj0.sx) - 50) < 1.5, `Expected sx delta ~50, got ${proj1.sx - proj0.sx}`);
  assert.ok(Math.abs((proj1.sy - proj0.sy) - (-30)) < 1.5, `Expected sy delta ~-30, got ${proj1.sy - proj0.sy}`);
});

test('getConnectedClusterIds returns exact connected component for Ctrl+Drag', () => {
  const edges = [
    { source: 'a', target: 'b' },
    { source: 'b', target: 'c' },
    { source: 'x', target: 'y' },
  ];
  const cluster = getConnectedClusterIds('a', edges).sort();
  assert.deepEqual(cluster, ['a', 'b', 'c']);
  const other = getConnectedClusterIds('x', edges).sort();
  assert.deepEqual(other, ['x', 'y']);
});

test('computeFitCameraDistance returns bounded distance', () => {
  const nodes = initSimNodes3D(
    [
      { id: '1', label: 'A', kind: 'DOMAIN' },
      { id: '2', label: 'B', kind: 'IP' },
    ],
    [{ source: '1', target: '2' }],
  );
  const dist = computeFitCameraDistance(nodes, 1280, 720);
  assert.ok(dist >= 320 && dist <= 1300);
});
