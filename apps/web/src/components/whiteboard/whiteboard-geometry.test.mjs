import test from 'node:test';
import assert from 'node:assert/strict';

// Pure JS re-check of geometry contracts (compiled or imported via tsx/node)
// We test the exact functions by loading compiled TS or testing via node --experimental-strip-types
import {
  CARD_DIMS,
  addUniqueEdge,
  bestAnchors,
  bezierPath,
  buildOsintQueries,
  computeAutoLayout,
  computeClusterLayout,
  computeDegreeCentrality,
  computeRadialLayout,
  computeTidyLayout,
  draftBezierFromHandle,
  edgeExists,
  estimateTravelTimes,
  extractCoords,
  extractIocsFromText,
  findFreeSpot,
  findShortestPath,
  flattenEntries,
  handlePosition,
  haversineKm,
  hitTestCard,
  resolvePositionsWithoutOverlap,
  rectsIntersect,
  strokeToSvgPath,
} from './whiteboard-geometry.ts';

test('handlePosition returns exact border midpoints for all 4 sides', () => {
  const g = { id: 'a', x: 100, y: 200, w: 244, h: 64 };
  assert.deepEqual(handlePosition(g, 'top'), { x: 222, y: 200 });
  assert.deepEqual(handlePosition(g, 'bottom'), { x: 222, y: 264 });
  assert.deepEqual(handlePosition(g, 'left'), { x: 100, y: 232 });
  assert.deepEqual(handlePosition(g, 'right'), { x: 344, y: 232 });
});

test('bestAnchors picks horizontal anchors for side-by-side cards and vertical for stacked cards', () => {
  const left = { id: 'a', x: 0, y: 100, w: 200, h: 60 };
  const right = { id: 'b', x: 400, y: 110, w: 200, h: 60 };
  const horiz = bestAnchors(left, right, 3);
  assert.equal(horiz.axis, 'horizontal');
  assert.equal(horiz.x1, 203);
  assert.equal(horiz.x2, 397);

  const top = { id: 'c', x: 100, y: 0, w: 200, h: 60 };
  const bottom = { id: 'd', x: 110, y: 300, w: 200, h: 60 };
  const vert = bestAnchors(top, bottom, 3);
  assert.equal(vert.axis, 'vertical');
  assert.equal(vert.y1, 63);
  assert.equal(vert.y2, 297);
});

test('bezierPath generates valid cubic Bezier commands for both axes', () => {
  const h = bezierPath(100, 50, 400, 150, 'horizontal');
  assert.match(h, /^M 100 50 C \d+(\.\d+)? 50, \d+(\.\d+)? 150, 400 150$/);

  const v = bezierPath(100, 50, 120, 350, 'vertical');
  assert.match(v, /^M 100 50 C 100 \d+(\.\d+)?, 120 \d+(\.\d+)?, 120 350$/);
});

test('draftBezierFromHandle starts exactly at the dragged handle', () => {
  const g = { id: 'a', x: 10, y: 20, w: 200, h: 60 };
  const path = draftBezierFromHandle(g, 'right', 500, 100);
  assert.ok(path.startsWith('M 210 50 C '));
  assert.ok(path.endsWith(', 500 100'));
});

test('rectsIntersect and hitTestCard work accurately for marquee and drop-to-connect', () => {
  assert.equal(rectsIntersect(0, 0, 100, 100, 50, 50, 150, 150), true);
  assert.equal(rectsIntersect(0, 0, 100, 100, 200, 200, 300, 300), false);

  const geoms = {
    a: { id: 'a', x: 10, y: 10, w: 200, h: 60 },
    b: { id: 'b', x: 300, y: 100, w: 200, h: 60 },
  };
  assert.equal(hitTestCard(geoms, 350, 120, 'a'), 'b');
  assert.equal(hitTestCard(geoms, 50, 30, 'a'), null); // excluded source
  assert.equal(hitTestCard(geoms, 999, 999, 'a'), null);
});

test('addUniqueEdge prevents self-loops and duplicate edges', () => {
  let edges = [];
  edges = addUniqueEdge(edges, 'a', 'a', 'linked');
  assert.equal(edges.length, 0);

  edges = addUniqueEdge(edges, 'a', 'b', 'linked');
  assert.equal(edges.length, 1);
  assert.equal(edgeExists(edges, 'a', 'b'), true);

  edges = addUniqueEdge(edges, 'a', 'b', 'linked');
  assert.equal(edges.length, 1);
});

test('extractCoords detects valid coordinates and rejects 0,0 or invalid data', () => {
  const c = extractCoords({ latitude: 52.52, longitude: 5.71, city: 'Dronten', country: 'Netherlands' });
  assert.deepEqual(c, { lat: 52.52, lon: 5.71, label: 'Dronten, Netherlands' });
  assert.equal(extractCoords({ lat: 0, lon: 0 }), null);
  assert.equal(extractCoords(null), null);
});

test('flattenEntries formats nested provider payloads without crashing', () => {
  const rows = flattenEntries({ ip: '1.1.1.1', ports: [80, 443], nested: { asn: 'AS13335' }, empty: null });
  assert.deepEqual(rows, [
    ['ip', '1.1.1.1'],
    ['ports', '80, 443'],
    ['nested.asn', 'AS13335'],
  ]);
});

test('computeAutoLayout spreads primary entities, results, and related nodes without stacking at 0,0', () => {
  const pos = computeAutoLayout({
    nodes: [
      { id: 'e1', label: 'example.com', kind: 'DOMAIN', results: [{ id: 'r1', provider: 'dns', status: 'OK', durationMs: 10, fetchedAt: '' }] },
      { id: 'e2', label: '93.184.216.34', kind: 'IP' },
    ],
    edges: [{ source: 'e1', target: 'e2', relation: 'resolves_to' }],
    resultCards: [{ id: 'res-r1', entityId: 'e1', result: { id: 'r1', provider: 'dns', status: 'OK', durationMs: 10, fetchedAt: '' } }],
    allMaps: [],
    notes: [{ id: 'n1', title: 'Note', body: 'hi', x: 0, y: 0 }],
    hiddenIds: [],
  });

  assert.ok(pos.e1.x < pos['res-r1'].x);
  assert.ok(pos['res-r1'].x < pos.e2.x);
  assert.notDeepEqual(pos.e1, pos.e2);
  assert.ok(pos.n1.y > pos.e1.y);
});

test('strokeToSvgPath converts freehand points to smooth SVG path', () => {
  assert.equal(strokeToSvgPath([]), '');
  assert.ok(strokeToSvgPath([[0, 0], [10, 10], [20, 0]]).startsWith('M 0 0 Q 10 10'));
});

test('buildOsintQueries returns tailored public research links for DOMAIN, IP, and CRYPTO_WALLET', () => {
  const dom = buildOsintQueries('DOMAIN', 'example.com');
  assert.ok(dom.some((q) => q.url.includes('crt.sh')));
  assert.ok(dom.some((q) => q.url.includes('web.archive.org')));

  const ip = buildOsintQueries('IP', '1.1.1.1');
  assert.ok(ip.some((q) => q.url.includes('shodan.io/host/1.1.1.1')));

  const eth = buildOsintQueries('CRYPTO_WALLET', '0xde0B295669a9FD93d5F28D9Ec85E40f4cb697BAe');
  assert.ok(eth.some((q) => q.url.includes('etherscan.io')));
});

test('extractIocsFromText extracts IPs, emails, URLs, domains, hashes, and crypto wallets without duplicates', () => {
  const sample = `
    Incident log: host 92.119.112.22 contacted https://example.com/report and admin@test.org.
    Also saw 92.119.112.22 again, wallet 0xde0B295669a9FD93d5F28D9Ec85E40f4cb697BAe
    and md5 d41d8cd98f00b204e9800998ecf8427e.
  `;
  const iocs = extractIocsFromText(sample);
  assert.ok(iocs.some((i) => i.kind === 'IP' && i.value === '92.119.112.22'));
  assert.ok(iocs.some((i) => i.kind === 'EMAIL' && i.value === 'admin@test.org'));
  assert.ok(iocs.some((i) => i.kind === 'URL' && i.value === 'https://example.com/report'));
  assert.ok(iocs.some((i) => i.kind === 'CRYPTO_WALLET' && i.value === '0xde0B295669a9FD93d5F28D9Ec85E40f4cb697BAe'));
  assert.ok(iocs.some((i) => i.kind === 'HASH' && i.value === 'd41d8cd98f00b204e9800998ecf8427e'));
  // Deduplicated IP
  assert.equal(iocs.filter((i) => i.kind === 'IP').length, 1);
});

test('findShortestPath finds minimal undirected path and returns null when disconnected', () => {
  const edges = [
    { id: 'e1', source: 'a', target: 'b' },
    { id: 'e2', source: 'b', target: 'c' },
    { id: 'e3', source: 'c', target: 'd' },
    { id: 'e4', source: 'a', target: 'd' },
  ];
  const direct = findShortestPath(edges, 'a', 'd');
  assert.deepEqual(direct, { nodeIds: ['a', 'd'], edgeIds: ['e4'] });

  const twoHop = findShortestPath(edges, 'b', 'd');
  assert.equal(twoHop?.edgeIds.length, 2);
  assert.equal(twoHop?.nodeIds[0], 'b');
  assert.equal(twoHop?.nodeIds[2], 'd');

  const none = findShortestPath(edges, 'a', 'z');
  assert.equal(none, null);
});

test('computeDegreeCentrality identifies top hubs', () => {
  const res = computeDegreeCentrality(
    ['hub', 'n1', 'n2', 'n3', 'leaf'],
    [
      { source: 'hub', target: 'n1' },
      { source: 'hub', target: 'n2' },
      { source: 'hub', target: 'n3' },
      { source: 'n1', target: 'leaf' },
    ],
  );
  assert.equal(res.degrees.hub, 3);
  assert.equal(res.maxDegree, 3);
  assert.equal(res.hubs[0], 'hub');
});

test('computeRadialLayout and computeClusterLayout produce finite non-overlapping coordinates', () => {
  const radial = computeRadialLayout(
    ['a', 'b', 'c', 'd'],
    [
      { source: 'a', target: 'b' },
      { source: 'a', target: 'c' },
      { source: 'c', target: 'd' },
    ],
    'a',
  );
  assert.equal(Object.keys(radial).length, 4);
  assert.notDeepEqual(radial.a, radial.b);
  assert.notDeepEqual(radial.b, radial.c);

  const clustered = computeClusterLayout(['a', 'b', 'c'], [{ id: 'cl1', cardIds: ['a', 'b'] }]);
  assert.equal(clustered.a.x, clustered.b.x);
  assert.notEqual(clustered.a.y, clustered.b.y);
  assert.notEqual(clustered.a.x, clustered.c.x);
});

test('haversineKm and estimateTravelTimes calculate Berlin-London distance accurately', () => {
  const km = haversineKm(52.52, 13.405, 51.5074, -0.1278);
  assert.ok(km > 900 && km < 960, `Expected ~932km, got ${km}`);
  const times = estimateTravelTimes(km);
  assert.ok(times.flightHours > 1.2 && times.flightHours < 2.0);
  assert.ok(times.driveHours > 10 && times.driveHours < 13);
});

test('computeTidyLayout aligns roots, results, maps, and notes sequentially with zero overlaps', () => {
  const nodes = [
    { id: 'd1', kind: 'DOMAIN' },
    { id: 'ip1', kind: 'IP' },
    { id: 'ip2', kind: 'IP' },
  ];
  const resultCards = [
    { id: 'r1', entityId: 'd1' },
    { id: 'r2', entityId: 'd1' },
    { id: 'r3', entityId: 'd1' },
    { id: 'r4', entityId: 'd1' },
    { id: 'r5', entityId: 'd1' },
    { id: 'r6', entityId: 'd1' },
    { id: 'r7', entityId: 'ip1' },
    { id: 'r8', entityId: 'ip1' },
  ];
  const allMaps = [
    { id: 'm1', sourceNodeId: 'r1' },
    { id: 'm2', sourceNodeId: 'r7' },
  ];
  const notes = [{ id: 'n1' }, { id: 'n2' }];
  const pos = computeTidyLayout({
    nodes,
    edges: [
      { source: 'd1', target: 'ip1' },
      { source: 'd1', target: 'ip2' },
    ],
    resultCards,
    allMaps,
    notes,
    hiddenIds: [],
  });
  assert.ok(pos.d1.x < pos.r1.x);
  assert.ok(pos.r1.x < pos.m1.x);
  assert.ok(pos.r2.y >= pos.r1.y + CARD_DIMS.result.h + 36, 'vertical gap between stacked result cards must be >= 36px');
  assert.ok(pos.ip1.x > pos.m1.x, 'child IP placed cleanly to the right of parent results & maps');
  assert.ok(pos.r7.x > pos.ip1.x, 'child IP results placed cleanly to the right of child IP');
  assert.ok(pos.n1.y > pos.r3.y);

  // Strict pairwise zero-overlap check across EVERY card using exact CARD_DIMS
  const boxes = [
    ...nodes.map((n) => ({ id: n.id, ...pos[n.id], ...CARD_DIMS.entity })),
    ...resultCards.map((r) => ({ id: r.id, ...pos[r.id], ...CARD_DIMS.result })),
    ...allMaps.map((m) => ({ id: m.id, ...pos[m.id], ...CARD_DIMS.map })),
    ...notes.map((n) => ({ id: n.id, ...pos[n.id], ...CARD_DIMS.note })),
  ];
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i];
      const b = boxes[j];
      const overlaps = !(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y);
      assert.equal(overlaps, false, `Overlap detected between ${a.id} (${JSON.stringify(a)}) and ${b.id} (${JSON.stringify(b)})`);
    }
  }
});

test('findFreeSpot and resolvePositionsWithoutOverlap stack newly generated results vertically with zero overlaps', () => {
  const occupied = [
    { x: 80, y: 200, ...CARD_DIMS.entity },
    { x: 440, y: 90, ...CARD_DIMS.result },
  ];
  const free = findFreeSpot({ x: 440, y: 90 }, CARD_DIMS.result.w, CARD_DIMS.result.h, occupied, 40, 4, 'vertical');
  assert.equal(free.x, 440, '2nd result stacks directly in the same vertical column');
  assert.ok(free.y >= 90 + CARD_DIMS.result.h + 40, `Expected vertical spacing >= 40px, got ${JSON.stringify(free)}`);

  const resultCards = [
    { id: 'r1', entityId: 'd1' },
    { id: 'r2', entityId: 'd1' },
    { id: 'r3', entityId: 'd1' },
    { id: 'r4', entityId: 'd1' },
    { id: 'r5', entityId: 'd1' },
    { id: 'r6', entityId: 'd1' },
  ];
  const resolved = resolvePositionsWithoutOverlap({
    savedPositions: { d1: { x: 80, y: 200 }, r1: { x: 440, y: 90 } },
    nodes: [{ id: 'd1', kind: 'IP' }],
    edges: [],
    resultCards,
    allMaps: [{ id: 'm1', sourceNodeId: 'r1' }],
    notes: [],
    hiddenIds: [],
  });
  assert.deepEqual(resolved.d1, { x: 80, y: 200 });
  assert.deepEqual(resolved.r1, { x: 440, y: 90 });
  // r1..r4 stacked cleanly vertically ("друг над другом")
  assert.equal(resolved.r2.x, resolved.r1.x);
  assert.ok(resolved.r2.y >= resolved.r1.y + CARD_DIMS.result.h + 36);
  assert.equal(resolved.r3.x, resolved.r1.x);
  assert.ok(resolved.r3.y >= resolved.r2.y + CARD_DIMS.result.h + 36);
  // r5 wraps cleanly to column 2 with zero overlap
  assert.ok(resolved.r5.x >= resolved.r1.x + CARD_DIMS.result.w + 40);

  // Pairwise zero-overlap verification across all cards
  const allBoxes = [
    { id: 'd1', ...resolved.d1, ...CARD_DIMS.entity },
    ...resultCards.map((r) => ({ id: r.id, ...resolved[r.id], ...CARD_DIMS.result })),
    { id: 'm1', ...resolved.m1, ...CARD_DIMS.map },
  ];
  for (let i = 0; i < allBoxes.length; i++) {
    for (let j = i + 1; j < allBoxes.length; j++) {
      const a = allBoxes[i];
      const b = allBoxes[j];
      const overlaps = !(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y);
      assert.equal(overlaps, false, `Overlap detected between ${a.id} and ${b.id}`);
    }
  }
});
