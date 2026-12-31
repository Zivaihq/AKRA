// renderer/modules/cloud-pool-model.js
// Pure logic for the Cloud Pool Finder UI: sorting, filtering, grouping,
// timeline and memory buckets. No DOM, no I/O, so tests can call it directly.

export const POOL_KINDS = Object.freeze({
  image: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'heic', 'heif', 'tiff', 'bmp', 'svg'],
  video: ['mp4', 'mov', 'mkv', 'avi', 'webm', 'm4v'],
  audio: ['mp3', 'wav', 'm4a', 'flac', 'aac', 'ogg'],
  pdf: ['pdf'],
  doc: ['doc', 'docx', 'txt', 'md', 'rtf', 'pages', 'xls', 'xlsx', 'numbers', 'ppt', 'pptx', 'key', 'csv', 'json'],
  archive: ['zip', 'rar', '7z', 'dmg', 'tar', 'gz', 'tgz'],
});

export function extensionOf(name) {
  const value = String(name || '');
  const index = value.lastIndexOf('.');
  return index > 0 ? value.slice(index + 1).toLowerCase() : '';
}

export function kindOf(name) {
  const ext = extensionOf(name);
  for (const [kind, exts] of Object.entries(POOL_KINDS)) {
    if (exts.includes(ext)) return kind;
  }
  return 'other';
}

export function isImageName(name) {
  return kindOf(name) === 'image';
}

export function formatBytes(bytes) {
  const value = Number(bytes) || 0;
  if (value >= 1024 * 1024 * 1024) return (value / (1024 * 1024 * 1024)).toFixed(1) + ' GB';
  if (value >= 1024 * 1024) return (value / (1024 * 1024)).toFixed(1) + ' MB';
  if (value >= 1024) return Math.round(value / 1024) + ' KB';
  return value + ' B';
}

export function formatDate(ms) {
  if (!ms) return '—';
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

export function searchTextOf(item) {
  const parts = [
    item && item.name,
    item && item.kind,
    item && item.category,
    item && item.placeLabel,
    item && item.tags ? item.tags.join(' ') : '',
    item && item.vision && item.vision.labels
      ? item.vision.labels.map((label) => label.name || label).join(' ')
      : '',
  ];
  return parts.filter(Boolean).join(' ').toLowerCase();
}

export function filterItems(items, query) {
  const needle = String(query || '').trim().toLowerCase();
  if (!needle) return items.slice();
  const terms = needle.split(/\s+/).filter(Boolean);
  return items.filter((item) => {
    const haystack = searchTextOf(item);
    return terms.every((term) => haystack.includes(term));
  });
}

const SORT_KEYS = new Set(['name', 'modified', 'size', 'kind']);

export function sortItems(items, key = 'name', dir = 'asc') {
  const column = SORT_KEYS.has(key) ? key : 'name';
  const sign = dir === 'desc' ? -1 : 1;
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  return items.slice().sort((a, b) => {
    if (Boolean(a.isDir) !== Boolean(b.isDir)) return a.isDir ? -1 : 1;
    let result = 0;
    if (column === 'name') result = collator.compare(String(a.name || ''), String(b.name || ''));
    else if (column === 'modified') result = (Number(a.modified) || 0) - (Number(b.modified) || 0);
    else if (column === 'size') {
      if (a.isDir && !b.isDir) return -1;
      if (!a.isDir && b.isDir) return 1;
      result = (Number(a.size) || 0) - (Number(b.size) || 0);
    } else if (column === 'kind') {
      result = collator.compare(String(a.kind || ''), String(b.kind || ''));
    }
    if (result === 0) result = collator.compare(String(a.name || ''), String(b.name || ''));
    return result * sign;
  });
}

function startOfDay(date) {
  const copy = new Date(date.getTime());
  copy.setHours(0, 0, 0, 0);
  return copy;
}

function dayKey(ms) {
  const date = new Date(ms);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return date.getFullYear() + '-' + month + '-' + day;
}

function monthKey(ms) {
  const date = new Date(ms);
  return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0');
}

function monthLabel(ms) {
  return new Date(ms).toLocaleDateString(undefined, { year: 'numeric', month: 'long' });
}

function dayLabel(ms) {
  const date = startOfDay(new Date(ms));
  const today = startOfDay(new Date());
  const diff = Math.round((today - date) / 86400000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  return date.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
}

// Timeline: months (newest first), each with days (newest first) and items.
export function buildTimeline(items, dateOf = (item) => Number(item.modified) || 0) {
  const sorted = items
    .map((item) => ({ item, at: Number(dateOf(item)) || 0 }))
    .sort((a, b) => b.at - a.at);
  const months = [];
  const monthMap = new Map();
  for (const entry of sorted) {
    if (!entry.at) continue;
    const mk = monthKey(entry.at);
    let month = monthMap.get(mk);
    if (!month) {
      month = { key: mk, label: monthLabel(entry.at), at: entry.at, days: [], dayMap: new Map() };
      monthMap.set(mk, month);
      months.push(month);
    }
    const dk = dayKey(entry.at);
    let day = month.dayMap.get(dk);
    if (!day) {
      day = { key: dk, label: dayLabel(entry.at), at: entry.at, items: [] };
      month.dayMap.set(dk, day);
      month.days.push(day);
    }
    day.items.push(entry.item);
  }
  for (const month of months) {
    delete month.dayMap;
    for (const day of month.days) delete day.dayMap;
  }
  return months;
}

// Google Photos style memories from dates already in the data.
export function buildMemories(items, now = Date.now(), dateOf = (item) => Number(item.modified) || 0) {
  const today = startOfDay(new Date(now));
  const weekAgo = today.getTime() - 6 * 86400000;
  const yearAgoStart = new Date(today.getTime());
  yearAgoStart.setFullYear(yearAgoStart.getFullYear() - 1);
  yearAgoStart.setDate(yearAgoStart.getDate() - 3);
  const yearAgoEnd = new Date(yearAgoStart.getTime());
  yearAgoEnd.setDate(yearAgoEnd.getDate() + 7);

  const thisWeek = [];
  const lastYear = [];
  const older = [];
  for (const item of items) {
    const at = Number(dateOf(item)) || 0;
    if (!at) continue;
    if (at >= weekAgo) thisWeek.push(item);
    else if (at >= yearAgoStart.getTime() && at <= yearAgoEnd.getTime()) lastYear.push(item);
    else if (at < yearAgoStart.getTime()) older.push(item);
  }
  const memories = [];
  if (thisWeek.length) memories.push({ id: 'this-week', title: 'This week', subtitle: 'Added in the last 7 days', items: thisWeek });
  if (lastYear.length) memories.push({ id: 'last-year', title: 'Last year', subtitle: 'Around this time last year', items: lastYear });
  if (older.length) {
    const byYear = new Map();
    for (const item of older) {
      const year = new Date(Number(dateOf(item))).getFullYear();
      if (!byYear.has(year)) byYear.set(year, []);
      byYear.get(year).push(item);
    }
    const years = Array.from(byYear.keys()).sort((a, b) => b - a).slice(0, 3);
    for (const year of years) {
      memories.push({ id: 'year-' + year, title: String(year), subtitle: 'From your pool', items: byYear.get(year) });
    }
  }
  return memories;
}

function placeLabelOf(vision) {
  if (!vision) return '';
  const place = vision.place || {};
  const named = [place.city, place.region, place.country].filter(Boolean);
  if (named.length) return named.join(', ');
  const gps = vision.gps;
  if (gps && Number.isFinite(gps.lat) && Number.isFinite(gps.lon)) {
    const ns = gps.lat >= 0 ? 'N' : 'S';
    const ew = gps.lon >= 0 ? 'E' : 'W';
    return Math.abs(gps.lat).toFixed(2) + '° ' + ns + ', ' + Math.abs(gps.lon).toFixed(2) + '° ' + ew;
  }
  return '';
}

// Things and scenes: Vision labels, highest confidence first, grouped by label.
export function buildThings(items, visionByPath = {}) {
  const groups = new Map();
  for (const item of items) {
    const vision = visionByPath[item.path] || item.vision;
    if (!vision || !Array.isArray(vision.labels)) continue;
    for (const label of vision.labels.slice(0, 4)) {
      if (!label || !label.name) continue;
      const name = String(label.name).replace(/_/g, ' ');
      if (!groups.has(name)) groups.set(name, []);
      groups.get(name).push(item);
    }
  }
  return Array.from(groups.entries())
    .map(([name, groupItems]) => ({ id: 'thing:' + name, name, items: groupItems }))
    .sort((a, b) => b.items.length - a.items.length || a.name.localeCompare(b.name));
}

// Places: named IPTC/XMP place first, else GPS coordinates.
export function buildPlaces(items, visionByPath = {}) {
  const groups = new Map();
  for (const item of items) {
    const vision = visionByPath[item.path] || item.vision;
    const label = placeLabelOf(vision);
    if (!label) continue;
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push(item);
  }
  return Array.from(groups.entries())
    .map(([name, groupItems]) => ({ id: 'place:' + name, name, items: groupItems }))
    .sort((a, b) => b.items.length - a.items.length || a.name.localeCompare(b.name));
}

function cosineDistance(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length || !a.length) return 1;
  let dot = 0;
  for (let i = 0; i < a.length; i += 1) dot += a[i] * b[i];
  return 1 - dot;
}

const FACE_THRESHOLD = 0.16;
const PET_THRESHOLD = 0.12;

// Cluster local face/pet descriptors into stable groups. Names are stored by
// the caller; the model keeps existing ids so a name survives rescans.
export function clusterDetections(items, visionByPath = {}, existingGroups = []) {
  const groups = existingGroups.map((group) => ({ ...group, items: [] }));
  const byId = new Map(groups.map((group) => [group.id, group]));
  let nextId = groups.reduce((max, group) => {
    const match = /^(\d+)$/.exec(String(group.id));
    return match ? Math.max(max, Number(match[1]) + 1) : max;
  }, 1);

  function assign(kind, item, detection, threshold, labelHint) {
    let best = null;
    let bestDistance = Infinity;
    for (const group of groups) {
      if (group.kind !== kind) continue;
      if (labelHint && group.label && group.label !== labelHint) continue;
      const distance = cosineDistance(detection.descriptor, group.centroid);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = group;
      }
    }
    let group = best && bestDistance <= threshold ? best : null;
    if (!group) {
      group = {
        id: String(nextId++),
        kind,
        label: labelHint || (kind === 'pet' ? 'Pet' : 'Person'),
        name: '',
        centroid: detection.descriptor.slice(),
        samples: 1,
        items: [],
      };
      groups.push(group);
      byId.set(group.id, group);
    } else {
      // Running average keeps the centroid stable as more photos join.
      const n = group.samples || 1;
      group.centroid = group.centroid.map((value, index) => (value * n + detection.descriptor[index]) / (n + 1));
      group.samples = n + 1;
    }
    if (!group.items.includes(item)) group.items.push(item);
  }

  for (const item of items) {
    const vision = visionByPath[item.path] || item.vision;
    if (!vision) continue;
    for (const face of vision.faces || []) {
      if (face && Array.isArray(face.descriptor)) assign('person', item, face, FACE_THRESHOLD, '');
    }
    for (const animal of vision.animals || []) {
      if (animal && Array.isArray(animal.descriptor)) {
        const label = String(animal.label || 'Pet').toLowerCase().includes('dog')
          ? 'Dog'
          : String(animal.label || 'Pet').toLowerCase().includes('cat') ? 'Cat' : 'Pet';
        assign('pet', item, animal, PET_THRESHOLD, label);
      }
    }
  }
  return groups
    .filter((group) => group.items.length > 0)
    .map((group) => ({
      id: group.id,
      kind: group.kind,
      label: group.label,
      name: group.name || '',
      displayName: group.name || (group.kind === 'pet' ? 'Unnamed ' + group.label.toLowerCase() : 'Unnamed person'),
      count: group.items.length,
      items: group.items,
      centroid: undefined,
      samples: undefined,
    }));
}
