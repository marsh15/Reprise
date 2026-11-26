import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { createSourceRegistry, sourceIndex } from '../../src/server/agent/sourceRegistry';
const observation = (url: string, excerpt: string) => ({ sourceId: randomUUID(), searchId: randomUUID(), rank: 1, url, title: null, excerpt, publishedAt: null, retrievedAt: '2026-11-11T08:30:00Z', fixture: false });
it('assigns observation numbers while retaining each immutable observation and source reference', () => {
  const registry = createSourceRegistry();
  const first = registry.register(observation('https://EXAMPLE.com/pricing?utm_campaign=x#part', 'Old $90'));
  const second = registry.register(observation('https://example.com/pricing', 'New $95'));
  expect(first.n).toBe(1); expect(second.n).toBe(2); expect(second.sourceId).not.toBe(first.sourceId);
  expect(registry.sources.map(s => s.excerpt)).toEqual(['Old $90', 'New $95']);
  expect(registry.entries.get(1)).toMatchObject({ sourceId: first.sourceId, text: 'Old $90' });
  expect(registry.entries.get(2)).toMatchObject({ sourceId: second.sourceId, text: 'New $95' });
});
it('assigns carried sources first, normalizes URLs and rejects unsafe addresses', () => {
  const carried = { ...observation('https://example.com/old', '$90'), n: 7 };
  const registry = createSourceRegistry([carried]);
  expect(registry.sources[0].n).toBe(1);
  expect(registry.register(observation('https://example.com/new', '$95')).n).toBe(2);
  expect(carried.n).toBe(7);
  expect(() => registry.register(observation('javascript:x', 'bad'))).toThrow('Unsafe');
});
it('deduplicates the same immutable observation recalled and carried in one turn', () => {
  const source = { ...observation('https://example.com/old', '$90'), n: 8 };
  const registry = createSourceRegistry([source, source]);
  expect(registry.sources).toHaveLength(1); expect(registry.entries.get(1)?.text).toBe('$90');
});
it('labels synthetic fresh evidence without applying the label to live results', () => {
  const registry = createSourceRegistry();
  const demo = registry.register({ ...observation('https://example.com/demo', 'Demo $90'), fixture: true });
  const live = registry.register(observation('https://example.com/live', 'Live $95'));
  const note = 'The new results are synthetic examples';
  expect(sourceIndex([demo], new Set())).toContain(note);
  expect(sourceIndex([demo], new Set([demo.sourceId]))).not.toContain(note);
  expect(sourceIndex([demo, live], new Set())).not.toContain(note);
});
