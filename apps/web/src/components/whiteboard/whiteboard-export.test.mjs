import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMarkdownReport, buildStix21Bundle, buildPrintableHtmlReport } from './whiteboard-export.ts';

const inv = {
  id: 'inv-1',
  title: 'Operation Cobalt <Test>',
  description: 'Public OSINT trace',
  status: 'OPEN',
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-02T00:00:00Z',
};

const graph = {
  nodes: [
    { id: 'n1', kind: 'DOMAIN', label: 'example.com', riskScore: 2, findings: [] },
    { id: 'n2', kind: 'IP', label: '93.184.216.34', riskScore: 4, findings: [] },
    { id: 'n3', kind: 'EMAIL', label: 'ops@example.com', riskScore: 0, findings: [] },
  ],
  edges: [{ id: 'e1', source: 'n1', target: 'n2', relation: 'resolves_to' }],
};

test('buildMarkdownReport formats IOC table, edges, clusters, and notes', () => {
  const md = buildMarkdownReport(
    inv,
    graph,
    [{ id: 'note1', title: 'Summary', body: 'Key observation', x: 0, y: 0 }],
    [{ id: 'c1', name: 'Infra', color: '#6c8cd5', cardIds: ['n1', 'n2'] }],
    [],
    { n1: 100 },
  );
  assert.ok(md.includes('# 0xDash OSINT Отчёт: Operation Cobalt <Test>'));
  assert.ok(md.includes('`example.com`'));
  assert.ok(md.includes('100%'));
  assert.ok(md.includes('Infra'));
  assert.ok(md.includes('Key observation'));
});

test('buildStix21Bundle produces valid STIX 2.1 objects and relationships', () => {
  const bundle = buildStix21Bundle(inv, graph, []);
  assert.equal(bundle.type, 'bundle');
  assert.equal(bundle.spec_version, '2.1');
  assert.ok(bundle.objects.some((o) => o.type === 'domain-name' && o.value === 'example.com'));
  assert.ok(bundle.objects.some((o) => o.type === 'ipv4-addr' && o.value === '93.184.216.34'));
  assert.ok(bundle.objects.some((o) => o.type === 'email-addr' && o.value === 'ops@example.com'));
  assert.ok(bundle.objects.some((o) => o.type === 'relationship' && o.relationship_type === 'resolves-to'));
});

test('buildPrintableHtmlReport escapes HTML special chars to prevent XSS', () => {
  const html = buildPrintableHtmlReport(inv, graph, [{ id: 'n', title: '<script>alert(1)</script>', body: 'ok', x: 0, y: 0 }], [], [], {});
  assert.ok(!html.includes('<script>alert(1)</script>'));
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
});
