import { describe, it, expect } from 'vitest';
import {
  kindOf, isImageName, formatBytes, filterItems, sortItems, buildTimeline,
  buildMemories, buildThings, buildPlaces, clusterDetections,
} from '../../renderer/modules/cloud-pool-model.js';

const at = (iso) => new Date(iso).getTime();

describe('Cloud Pool item model', () => {
  it('detects kinds from file names', () => {
    expect(kindOf('photo.HEIC')).toBe('image');
    expect(isImageName('a.png')).toBe(true);
    expect(kindOf('clip.mov')).toBe('video');
    expect(kindOf('notes.pdf')).toBe('pdf');
    expect(kindOf('archive.zip')).toBe('archive');
    expect(kindOf('README')).toBe('other');
    expect(formatBytes(1536)).toBe('2 KB');
  });

  it('filters by name, tag, place and Vision labels as you type', () => {
    const items = [
      { name: 'IMG_100.jpg', path: '/p/a', kind: 'image', tags: ['beach'], placeLabel: 'Lisbon, Portugal', vision: { labels: [{ name: 'ocean' }] } },
      { name: 'tax-2025.pdf', path: '/p/b', kind: 'pdf', tags: ['money'] },
    ];
    expect(filterItems(items, 'img 100')).toHaveLength(1);
    expect(filterItems(items, 'beach')[0].path).toBe('/p/a');
    expect(filterItems(items, 'portugal')[0].path).toBe('/p/a');
    expect(filterItems(items, 'ocean')[0].path).toBe('/p/a');
    expect(filterItems(items, 'money')[0].path).toBe('/p/b');
    expect(filterItems(items, '')).toHaveLength(2);
  });

  it('sorts folders first and supports columns and direction', () => {
    const items = [
      { name: 'b.txt', path: '/p/b', size: 20, modified: 300, kind: 'doc' },
      { name: 'Folder', path: '/p/f', isDir: true, size: 0, modified: 100, kind: 'folder' },
      { name: 'a.txt', path: '/p/a', size: 10, modified: 200, kind: 'doc' },
    ];
    expect(sortItems(items, 'name', 'asc').map((i) => i.name)).toEqual(['Folder', 'a.txt', 'b.txt']);
    expect(sortItems(items, 'name', 'desc').map((i) => i.name)).toEqual(['Folder', 'b.txt', 'a.txt']);
    expect(sortItems(items, 'size', 'desc').map((i) => i.name)).toEqual(['Folder', 'b.txt', 'a.txt']);
    expect(sortItems(items, 'modified', 'asc').map((i) => i.name)).toEqual(['Folder', 'a.txt', 'b.txt']);
  });

  it('builds a month and day timeline from dates', () => {
    const now = Date.now();
    const items = [
      { name: 'old.jpg', path: '/p/old', modified: at('2025-03-02T12:00:00Z') },
      { name: 'new.jpg', path: '/p/new', modified: at('2025-03-09T12:00:00Z') },
      { name: 'same-day.jpg', path: '/p/same', modified: at('2025-03-09T15:00:00Z') },
    ];
    const timeline = buildTimeline(items);
    expect(timeline).toHaveLength(1);
    expect(timeline[0].label).toContain('2025');
    expect(timeline[0].days).toHaveLength(2);
    expect(timeline[0].days[0].items.map((i) => i.name)).toEqual(['same-day.jpg', 'new.jpg']);
    expect(timeline[0].days[0].items).toBeTruthy();
    expect(now).toBeGreaterThan(0);
  });

  it('creates This week and Last year memories from real dates', () => {
    const now = new Date('2026-12-31T12:00:00Z').getTime();
    const items = [
      { name: 'week.jpg', path: '/p/w', modified: at('2026-12-29T12:00:00Z') },
      { name: 'year.jpg', path: '/p/y', modified: at('2025-12-30T12:00:00Z') },
      { name: 'older.jpg', path: '/p/o', modified: at('2024-06-01T12:00:00Z') },
    ];
    const memories = buildMemories(items, now);
    expect(memories.map((m) => m.id)).toContain('this-week');
    expect(memories.find((m) => m.id === 'this-week').items.map((i) => i.name)).toEqual(['week.jpg']);
    expect(memories.find((m) => m.id === 'last-year').items.map((i) => i.name)).toEqual(['year.jpg']);
    expect(memories.find((m) => m.id === 'year-2024').items.map((i) => i.name)).toEqual(['older.jpg']);
  });

  it('groups things, scenes and places from local Vision records', () => {
    const items = [
      { name: 'a.jpg', path: '/p/a' },
      { name: 'b.jpg', path: '/p/b' },
      { name: 'c.jpg', path: '/p/c' },
    ];
    const records = {
      '/p/a': { labels: [{ name: 'beach', confidence: 0.9 }, { name: 'ocean', confidence: 0.7 }], gps: { lat: 38.72, lon: -9.14 } },
      '/p/b': { labels: [{ name: 'beach', confidence: 0.8 }], place: { city: 'Lisbon', country: 'Portugal' } },
      '/p/c': { labels: [{ name: 'food', confidence: 0.9 }], gps: { lat: 38.72, lon: -9.14 } },
    };
    const things = buildThings(items, records);
    expect(things[0].name).toBe('beach');
    expect(things[0].items.map((i) => i.name)).toEqual(['a.jpg', 'b.jpg']);
    const places = buildPlaces(items, records);
    expect(places.map((p) => p.name).sort()).toEqual(['38.72° N, 9.14° W', 'Lisbon, Portugal']);
  });

  it('clusters local face and pet descriptors into named groups', () => {
    const vec = (v) => {
      const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0));
      return v.map((x) => x / norm);
    };
    const a = vec([1, 0, 0, 0]);
    const a2 = vec([0.98, 0.05, 0.02, 0]);
    const b = vec([0, 1, 0, 0]);
    const items = [
      { name: 'one.jpg', path: '/p/1' },
      { name: 'two.jpg', path: '/p/2' },
      { name: 'three.jpg', path: '/p/3' },
    ];
    const records = {
      '/p/1': { faces: [{ descriptor: a }], animals: [] },
      '/p/2': { faces: [{ descriptor: a2 }], animals: [] },
      '/p/3': { faces: [{ descriptor: b }], animals: [{ label: 'Dog', descriptor: a }] },
    };
    const groups = clusterDetections(items, records, []);
    const people = groups.filter((g) => g.kind === 'person');
    const pets = groups.filter((g) => g.kind === 'pet');
    expect(people).toHaveLength(2);
    expect(people.find((g) => g.items.length === 2).items.map((i) => i.name)).toEqual(['one.jpg', 'two.jpg']);
    expect(pets).toHaveLength(1);
    expect(pets[0].label).toBe('Dog');
    expect(pets[0].items[0].name).toBe('three.jpg');
    expect(people[0].displayName).toContain('Unnamed');
  });
});
