// native-widget-host's real ES module loader must rewrite lazy dynamic
// imports and tolerate circular chunks. Vite puts lazy chunks in
// `() => import("./App-hash.js")`, and built apps have hundreds of cycles
// between shared chunks. The loader collects the whole graph first, rewrites
// every specifier to a bare import-map id, then lets the browser run the
// graph with real cycle and live-binding semantics.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const source = readFileSync(resolve(process.cwd(), 'renderer/board-react/native-widget-host.js'), 'utf8');
const ombUiSource = readFileSync(resolve(process.cwd(), 'services/omb-ui.js'), 'utf8');

describe('native widget ES module loader', () => {
  it('collects dynamic import specifiers as well as static ones', () => {
    const pattern = source.match(/const DYNAMIC_IMPORT_SPECIFIER_RE = (\/.*\/g);/)[1];
    const re = new RegExp(pattern.slice(1, -2), 'g');
    const code = 'const le=()=>U(()=>import("./App-3cl5bWFB.js").then(e=>e.A));const x=import(\'./other.js\');const y=obj.import("./no.js");const z=important("./no.js")';
    const specs = [...code.matchAll(re)].map((match) => match[2]);
    expect(specs).toEqual(['./App-3cl5bWFB.js', './other.js']);
  });

  it('uses the dynamic pattern while collecting the module graph', () => {
    expect(source).toContain('code.replace(DYNAMIC_IMPORT_SPECIFIER_RE');
  });

  it('collects the whole graph before registering blobs in an import map', () => {
    const start = source.indexOf('async function loadRealModuleGraph');
    const end = source.indexOf('async function runModuleScript', start);
    const loader = source.slice(start, end);
    expect(loader).toContain('await collect(entryUrl)');
    expect(loader.indexOf('await collect(entryUrl)')).toBeLessThan(loader.indexOf('type = \'importmap\''));
    expect(loader).toContain('await import(/* webpackIgnore: true */ ids.get(entryUrl))');
    // A cycle returns to the module already on the stack without throwing.
    expect(loader).toContain('if (modules.has(url) || visiting.has(url)) return;');
  });

  it('scopes EventSource to the widget base URL through the window proxy', () => {
    expect(source).toContain("if (prop === 'EventSource') return state.EventSource || realWin.EventSource;");
    expect(source).toContain('class ScopedEventSource extends realWin.EventSource');
  });

  it('keeps document.body and document.head as real DOM nodes for observers', () => {
    expect(source).toContain("define('appendChild', (node) => appendToContainer(state, el, node, kind));");
    expect(source).toContain('const bodyProxy = bodyEl;');
    expect(source).toContain('const headProxy = headEl;');
    expect(source).toContain('NATIVE_APPEND_CHILD.call(target, node)');
  });

  it('keeps wheel scrolling inside the widget instead of panning the board', () => {
    expect(source).toContain("const guard = (event) => { event.stopPropagation(); };");
    expect(source).toContain("shadow.addEventListener('wheel', guard, { passive: true });");
    expect(source).toContain('if (!frameEl.__akraWheelGuard)');
  });

  it('injects the desktop-owner capability only in the local API proxy', () => {
    expect(ombUiSource).toContain("if (ownerToken) out['x-openmausbot-desktop-owner'] = ownerToken;");
    expect(ombUiSource).toContain("lower === 'x-openmausbot-desktop-owner'");
    expect(ombUiSource).toContain("if (ownerToken) lines.push('X-OpenMausBot-Desktop-Owner: ' + ownerToken);");
    expect(ombUiSource).toContain('forwardHeaders(req.headers, ownerToken, apiPort)');
  });
});
