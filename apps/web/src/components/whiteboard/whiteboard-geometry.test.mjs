import test from 'node:test';
import assert from 'node:assert/strict';

// Pure JS re-check of geometry contracts (compiled or imported via tsx/node)
// We test the exact functions by loading compiled TS or testing via node --experimental-strip-types
import {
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
  const pos = computeTidyLayout({
    nodes: [
      { id: 'd1', kind: 'DOMAIN' },
      { id: 'ip1', kind: 'IP' },
    ],
    edges: [{ source: 'd1', target: 'ip1' }],
    resultCards: [{ id: 'r1', entityId: 'd1' }, { id: 'r2', entityId: 'd1' }],
    allMaps: [{ id: 'm1', sourceNodeId: 'r1' }],
    notes: [{ id: 'n1' }],
    hiddenIds: [],
  });
  assert.ok(pos.d1.x < pos.r1.x);
  assert.ok(pos.r1.x < pos.m1.x);
  assert.ok(pos.r2.y > pos.r1.y);
  assert.ok(pos.ip1.y > pos.m1.y);
  assert.ok(pos.n1.y > pos.r2.y);
});

test('findFreeSpot and resolvePositionsWithoutOverlap prevent newly added cards from stacking', () => {
  const occupied = [
    { x: 80, y: 80, w: 244, h: 64 },
    { x: 370, y: 80, w: 320, h: 214 },
  ];
  const free = findFreeSpot({ x: 370, y: 80 }, 320, 214, occupied, 22, 3);
  assert.ok(free.x >= 370 + 320 + 22, `Expected new card to shift right horizontally, got ${JSON.stringify(free)}`);
  assert.equal(free.y, 80);

  const resolved = resolvePositionsWithoutOverlap({
    savedPositions: { d1: { x: 80, y: 80 }, r1: { x: 370, y: 80 } },
    nodes: [{ id: 'd1', kind: 'DOMAIN' }],
    edges: [],
    resultCards: [
      { id: 'r1', entityId: 'd1' },
      { id: 'r2', entityId: 'd1' },
      { id: 'r3', entityId: 'd1' },
    ],
    allMaps: [],
    notes: [],
    hiddenIds: [],
  });
  assert.deepEqual(resolved.d1, { x: 80, y: 80 });
  assert.deepEqual(resolved.r1, { x: 370, y: 80 });
  assert.notDeepEqual(resolved.r2, resolved.r1);
  assert.notDeepEqual(resolved.r3, resolved.r2);
});
