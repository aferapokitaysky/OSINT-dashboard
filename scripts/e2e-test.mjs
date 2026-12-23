import assert from 'node:assert/strict';

const API = process.env.API_URL || 'http://localhost:4000/api/v1';
const WEB = process.env.WEB_URL || 'http://localhost:8081';

async function jsonFetch(url, init = {}) {
  const res = await fetch(url, init);
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: res.status, data };
}

async function run() {
  console.log('1. Checking API health...');
  const health = await jsonFetch(`${API}/health`);
  assert.equal(health.status, 200, `Health failed: ${JSON.stringify(health)}`);

  console.log('2. Authenticating as admin@osint.local...');
  const login = await jsonFetch(`${API}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'admin@osint.local', password: 'Admin123!osint' }),
  });
  assert.equal(login.status, 200, `Login failed: ${JSON.stringify(login)}`);
  assert.ok(login.data?.accessToken, 'Missing accessToken');
  const auth = { Authorization: `Bearer ${login.data.accessToken}`, 'Content-Type': 'application/json' };

  console.log('3. Creating investigation board...');
  const inv = await jsonFetch(`${API}/investigations`, {
    method: 'POST',
    headers: auth,
    body: JSON.stringify({ title: 'AutoTest Whiteboard', description: 'Automated E2E verification' }),
  });
  assert.equal(inv.status, 201, `Create investigation failed: ${JSON.stringify(inv)}`);
  const invId = inv.data.id;
  assert.ok(invId);

  console.log('4. Attaching two entities & listing case entities...');
  const e1 = await jsonFetch(`${API}/investigations/${invId}/entities`, {
    method: 'POST',
    headers: auth,
    body: JSON.stringify({ kind: 'DOMAIN', value: 'example.com' }),
  });
  assert.equal(e1.status, 201, `Attach e1 failed: ${JSON.stringify(e1)}`);
  const e2 = await jsonFetch(`${API}/investigations/${invId}/entities`, {
    method: 'POST',
    headers: auth,
    body: JSON.stringify({ kind: 'IP', value: '93.184.216.34' }),
  });
  assert.equal(e2.status, 201, `Attach e2 failed: ${JSON.stringify(e2)}`);

  const list = await jsonFetch(`${API}/investigations/${invId}/entities`, { headers: auth });
  assert.equal(list.status, 200);
  assert.ok(Array.isArray(list.data) && list.data.length >= 2);

  console.log('5. Triggering enrichment...');
  const enrich = await jsonFetch(`${API}/entities/${e1.data.entity.id}/enrichments`, {
    method: 'POST',
    headers: auth,
    body: JSON.stringify({}),
  });
  assert.ok([200, 201, 202].includes(enrich.status), `Enrichment failed: ${JSON.stringify(enrich)}`);

  console.log('6. Saving & reloading full whiteboard state (positions, notes, manualEdges, colors, strokes)...');
  const boardPayload = {
    positions: { [e1.data.entity.id]: { x: 120, y: 150 }, [e2.data.entity.id]: { x: 520, y: 180 } },
    notes: [{ id: 'note-1', title: 'Test Note', body: 'Verified', x: 300, y: 400 }],
    manualEdges: [{ id: 'm-1', source: e1.data.entity.id, target: e2.data.entity.id, relation: 'linked' }],
    cardColors: { [e1.data.entity.id]: 'blue' },
    strokes: [{ id: 's-1', color: '#6c8cd5', width: 2.5, points: [[10, 10], [50, 50]] }],
    zoom: 0.95,
    pan: { x: 100, y: 80 },
  };
  const save = await jsonFetch(`${API}/investigations/${invId}/graph`, {
    method: 'POST',
    headers: auth,
    body: JSON.stringify(boardPayload),
  });
  assert.ok([200, 201].includes(save.status), `Save graph failed: ${JSON.stringify(save)}`);

  const loaded = await jsonFetch(`${API}/investigations/${invId}/graph`, { headers: auth });
  assert.equal(loaded.status, 200);
  assert.ok(Array.isArray(loaded.data.nodes) && loaded.data.nodes.length >= 2);
  assert.ok(Array.isArray(loaded.data.edges));
  assert.equal(loaded.data.manualEdges?.length, 1);
  assert.equal(loaded.data.notes?.length, 1);
  assert.equal(loaded.data.cardColors?.[e1.data.entity.id], 'blue');
  assert.equal(loaded.data.strokes?.length, 1);

  console.log('7. Checking evidence, timeline, activity, providers endpoints...');
  const [ev, tl, act, prov] = await Promise.all([
    jsonFetch(`${API}/investigations/${invId}/evidence`, { headers: auth }),
    jsonFetch(`${API}/investigations/${invId}/timeline`, { headers: auth }),
    jsonFetch(`${API}/activity`, { headers: auth }),
    jsonFetch(`${API}/providers`, { headers: auth }),
  ]);
  assert.equal(ev.status, 200, `Evidence failed: ${JSON.stringify(ev)}`);
  assert.equal(tl.status, 200, `Timeline failed: ${JSON.stringify(tl)}`);
  assert.ok(tl.data.total >= 2, 'Timeline should include attached entities');
  assert.equal(act.status, 200, `Activity failed: ${JSON.stringify(act)}`);
  assert.ok(act.data.total >= 1, 'Activity log should have entries');
  assert.equal(prov.status, 200, `Providers failed: ${JSON.stringify(prov)}`);

  console.log('8. Checking PATCH folder/favorite tags on investigation...');
  const patched = await jsonFetch(`${API}/investigations/${invId}`, {
    method: 'PATCH',
    headers: auth,
    body: JSON.stringify({ tags: ['folder:TestFolder', 'fav'] }),
  });
  assert.equal(patched.status, 200, `PATCH investigation failed: ${JSON.stringify(patched)}`);
  assert.deepEqual(patched.data.tags, ['folder:TestFolder', 'fav']);

  console.log('9. Checking Web SSR routes through nginx...');
  for (const route of ['/', '/login', '/investigations', `/investigations/${invId}`, '/import', '/entities', '/intelligence', '/logs', '/settings']) {
    const res = await fetch(`${WEB}${route}`);
    assert.equal(res.status, 200, `Web route ${route} returned ${res.status}`);
  }

  console.log('10. Checking profile, sessions, and seed-phrase endpoints...');
  const [me, sess, seed] = await Promise.all([
    jsonFetch(`${API}/auth/me`, { headers: auth }),
    jsonFetch(`${API}/auth/sessions`, { headers: auth }),
    jsonFetch(`${API}/auth/seed-phrase`, { method: 'POST', headers: auth }),
  ]);
  assert.equal(me.status, 200, `/auth/me failed: ${JSON.stringify(me)}`);
  assert.equal(me.data.email, 'admin@osint.local');
  assert.equal(sess.status, 200, `/auth/sessions failed: ${JSON.stringify(sess)}`);
  assert.ok(Array.isArray(sess.data.items));
  assert.equal(seed.status, 200, `/auth/seed-phrase failed: ${JSON.stringify(seed)}`);
  assert.equal(seed.data.phrase.length, 12);

  console.log('11. Cleaning up test investigation via DELETE...');
  const del = await jsonFetch(`${API}/investigations/${invId}`, { method: 'DELETE', headers: auth });
  assert.equal(del.status, 200, `DELETE investigation failed: ${JSON.stringify(del)}`);

  console.log('\nALL E2E AUTOMATED TESTS PASSED!');
}

run().catch((err) => {
  console.error('E2E TEST FAILED:', err);
  process.exit(1);
});
