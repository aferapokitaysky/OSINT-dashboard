import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCaseBriefing } from './whiteboard-briefing.ts';

test('buildCaseBriefing aggregates stats, hubs, severity-sorted findings, and smart next steps', () => {
  const briefing = buildCaseBriefing({
    investigation: { id: 'inv-1', title: 'Phishing Infra', status: 'OPEN' },
    graph: {
      nodes: [
        {
          id: 'n1',
          kind: 'DOMAIN',
          label: 'evil.example',
          results: [{ id: 'r1', provider: 'dns', status: 'OK', durationMs: 12, fetchedAt: '' }],
          findings: [
            { id: 'f1', source: 'dns', severity: 'INFO', title: 'Info', description: 'DNS OK', score: 1 },
            { id: 'f2', source: 'threat-intel', severity: 'HIGH', title: 'Malware', description: 'URLhaus hit', score: 8 },
          ],
        },
        { id: 'n2', kind: 'IP', label: '1.2.3.4', results: [], findings: [] },
      ],
      edges: [{ id: 'e1', source: 'n1', target: 'n2', relation: 'resolves_to' }],
    },
    maps: [{ id: 'm1', label: 'Berlin, Germany', lat: 52.52, lon: 13.405, x: 0, y: 0 }],
    clusters: [],
    correlations: { n2: [{ id: 'inv-2', title: 'Case 2' }] },
    degrees: { n1: 3, n2: 1 },
  });

  assert.equal(briefing.stats.entities, 2);
  assert.equal(briefing.stats.crossCaseHits, 1);
  assert.equal(briefing.topHubs[0].label, 'evil.example');
  assert.equal(briefing.topFindings[0].severity, 'HIGH');
  assert.ok(briefing.nextSteps.some((s) => s.includes('кросс-кейс')));
  assert.ok(briefing.nextSteps.some((s) => s.includes('1.2.3.4')));
  assert.ok(briefing.markdown.includes('# Сводка 0xDash: Phishing Infra'));
});
