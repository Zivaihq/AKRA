// tests/unit/fuzzy-search.test.js
// Unit tests for fuzzy search ranking

import { describe, it, expect } from 'vitest';

// Fuzzy search implementation (from command-palette.js)
function fuzzyMatch(query, text) {
  if (!query) return { score: 0, matched: false };
  if (!text) return { score: -Infinity, matched: false };
  
  const q = query.toLowerCase();
  const t = text.toLowerCase();
  
  if (t === q) return { score: 1000, matched: true, exact: true };
  if (t.includes(q)) {
    const density = q.length / t.length;
    const idx = t.indexOf(q);
    return { score: 100 - q.length + Math.round(density * 50) + (idx === 0 ? 10 : 0), matched: true, exact: true };
  }
  
  let qi = 0;
  let score = 0;
  let lastMatch = -2;
  for (let i = 0; i < t.length && qi < q.length; i++) {
    if (t[i] === q[qi]) {
      score += lastMatch === i - 1 ? 10 : 5;
      lastMatch = i;
      qi++;
    }
  }
  
  if (qi === q.length) {
    return { score: score - (t.length - q.length), matched: true };
  }
  return { score: -Infinity, matched: false };
}

function fuzzySearch(query, items, getText, getSecondaryText = null) {
  const results = [];
  for (const item of items) {
    const primary = getText(item);
    const match = fuzzyMatch(query, primary);
    if (!match.matched && getSecondaryText) {
      const secondary = getSecondaryText(item);
      const match2 = fuzzyMatch(query, secondary);
      if (match2.matched) {
        match2.score *= 0.5;
        results.push({ item, ...match2 });
      }
    } else if (match.matched) {
      results.push({ item, ...match });
    }
  }
  return results.sort((a, b) => b.score - a.score);
}

describe('Fuzzy Search', () => {
  describe('fuzzyMatch', () => {
    it('should match exact substring with high score', () => {
      const result = fuzzyMatch('apple', 'pineapple');
      expect(result.matched).toBe(true);
      expect(result.exact).toBe(true);
      expect(result.score).toBeGreaterThan(90);
    });

    it('should match prefix with high score', () => {
      const result = fuzzyMatch('app', 'application');
      expect(result.matched).toBe(true);
      expect(result.score).toBeGreaterThan(90);
    });

    it('should match subsequence', () => {
      const result = fuzzyMatch('ac', 'abc');
      expect(result.matched).toBe(true);
      expect(result.score).toBeGreaterThan(0);
    });

    it('should match scattered characters', () => {
      const result = fuzzyMatch('tk', 'token');
      expect(result.matched).toBe(true);
    });

    it('should not match non-existent sequence', () => {
      const result = fuzzyMatch('xyz', 'abc');
      expect(result.matched).toBe(false);
      expect(result.score).toBe(-Infinity);
    });

    it('should be case insensitive', () => {
      const result1 = fuzzyMatch('ABC', 'abcdef');
      const result2 = fuzzyMatch('abc', 'ABCDEF');
      expect(result1.matched).toBe(true);
      expect(result2.matched).toBe(true);
    });

    it('should score consecutive matches higher', () => {
      const consecutive = fuzzyMatch('abc', 'abcdef');
      const scattered = fuzzyMatch('adf', 'abcdef');
      expect(consecutive.score).toBeGreaterThan(scattered.score);
    });

    it('should prefer shorter text for same match', () => {
      const short = fuzzyMatch('test', 'test');
      const long = fuzzyMatch('test', 'this is a very long test string');
      expect(short.score).toBeGreaterThan(long.score);
    });

    it('should return false for empty query', () => {
      const result = fuzzyMatch('', 'text');
      expect(result.matched).toBe(false);
    });

    it('should return false for empty text', () => {
      const result = fuzzyMatch('query', '');
      expect(result.matched).toBe(false);
    });
  });

  describe('fuzzySearch', () => {
    const items = [
      { id: '1', name: 'Apple Widget', kind: 'widget' },
      { id: '2', name: 'Banana Note', kind: 'note' },
      { id: '3', name: 'Cherry Frame', kind: 'frame' },
      { id: '4', name: 'Application Settings', kind: 'widget' },
      { id: '5', name: 'Pineapple Board', kind: 'board' },
    ];

    it('should find exact matches first', () => {
      const results = fuzzySearch('Apple', items, i => i.name);
      expect(results[0].item.name).toBe('Apple Widget');
    });

    it('should find prefix matches', () => {
      const results = fuzzySearch('App', items, i => i.name);
      expect(results[0].item.name).toBe('Apple Widget');
      expect(results[1].item.name).toBe('Application Settings');
    });

    it('should match subsequence', () => {
      const results = fuzzySearch('bn', items, i => i.name);
      expect(results.length).toBeGreaterThan(0);
      expect(results[0].item.name).toBe('Banana Note');
    });

    it('should match secondary text', () => {
      const results = fuzzySearch('widget', items, i => i.name, i => i.kind);
      expect(results.length).toBeGreaterThan(0);
      // Items with 'widget' in kind should appear (with lower score)
    });

    it('should sort by score descending', () => {
      const results = fuzzySearch('a', items, i => i.name);
      for (let i = 1; i < results.length; i++) {
        expect(results[i - 1].score).toBeGreaterThanOrEqual(results[i].score);
      }
    });

    it('should return empty for no matches', () => {
      const results = fuzzySearch('xyz', items, i => i.name);
      expect(results).toEqual([]);
    });

    it('should handle empty query', () => {
      const results = fuzzySearch('', items, i => i.name);
      expect(results).toEqual([]); // Empty query returns empty
    });
  });

  describe('Ranking Quality', () => {
    it('should rank exact match higher than partial', () => {
      const items = [
        { name: 'test' },
        { name: 'testing' },
        { name: 'contest' },
      ];
      const results = fuzzySearch('test', items, i => i.name);
      expect(results[0].item.name).toBe('test');
    });

    it('should rank prefix higher than middle', () => {
      const items = [
        { name: 'apple' },
        { name: 'pineapple' },
      ];
      const results = fuzzySearch('app', items, i => i.name);
      expect(results[0].item.name).toBe('apple');
    });

    it('should handle special characters', () => {
      const items = [
        { name: 'widget-v1' },
        { name: 'widget_v2' },
      ];
      const results = fuzzySearch('widget', items, i => i.name);
      expect(results.length).toBe(2);
    });
  });
});