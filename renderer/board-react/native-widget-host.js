/* ============================================================
   NATIVE WIDGET HOST
   Runs a first-party widget's complete HTML/CSS/JS inside a Shadow DOM
   card on the board instead of an iframe. The widget keeps its own DOM,
   window, document, timers, script/module loading and bridge messaging.
   ============================================================ */
(function () {
  'use strict';

  const HOSTS = new WeakMap();
  const SOURCE_CACHE = new Map();
  const HEAD_TAGS = { SCRIPT: 1, LINK: 1, STYLE: 1 };
  const INLINE_EVENT_RE = /^on[a-z]+$/i;
  const NATIVE_APPEND_CHILD = Node.prototype.appendChild;
  const NATIVE_INSERT_BEFORE = Node.prototype.insertBefore;

  // Each widget that is loaded as a real ES module graph gets its own slot in
  // this registry. Every module of that widget starts with a prologue that
  // reads its own document, window and timers from the slot.
  const ESM_SCOPES = (window.__NF_ESM_SCOPES__ = window.__NF_ESM_SCOPES__ || Object.create(null));
  let esmSeq = 0;

  const MODULE_SPECIFIER_RE = /(^|[;}\n])\s*(?:import|export)(?:\s*[^;()]*?\bfrom)?\s*(['"])([^'"\n]+)\2/g;
  // Dynamic import("./chunk.js") is often written inside an arrow or paren, not
  // at a statement boundary, so it needs its own pattern. Without it the
  // specifier stays relative to the generated blob URL and the browser fails
  // with "Failed to resolve module specifier './chunk.js'".
  const DYNAMIC_IMPORT_SPECIFIER_RE = /(?<![.\w$])import\s*\(\s*(['"])([^'"\n]+)\1\s*\)/g;

  function esmPrelude(key) {
    const names = ['document', 'window', 'self', 'globalThis', 'location', 'history', 'localStorage', 'sessionStorage',
      'fetch', 'XMLHttpRequest', 'setTimeout', 'setInterval', 'clearTimeout', 'clearInterval',
      'requestAnimationFrame', 'cancelAnimationFrame', 'addEventListener', 'removeEventListener',
      'dispatchEvent', 'postMessage', 'matchMedia', 'EventSource'];
    const decl = names.map((n) => `const ${n}=__s.${n};`).join(' ');
    // The shadow names include globalThis, so the lookup cannot use it
    // directly: that would hit the new binding before it is initialized.
    return `const __s=new Function('return globalThis')().__NF_ESM_SCOPES__[${JSON.stringify(key)}];` + decl + '\n';
  }

  function realFetch(url, init) {
    return window.fetch.call(window, url, init);
  }

  async function fetchText(url, cache) {
    if (cache !== false && SOURCE_CACHE.has(url)) return SOURCE_CACHE.get(url);
    const res = await realFetch(url, { cache: 'no-cache' });
    if (!res.ok) throw new Error('HTTP ' + res.status + ' for ' + url);
    const text = await res.text();
    if (cache !== false) SOURCE_CACHE.set(url, text);
    return text;
  }

  function dispatchCustom(target, type, detail) {
    try { target.dispatchEvent(new CustomEvent(type, { detail })); } catch (_) {}
  }

  /* ---------- CSS rewriting ---------- */
  function splitCssTokens(css) {
    // Mask comments and strings so selector/unit rewriting never touches them.
    let out = '';
    let i = 0;
    while (i < css.length) {
      const c = css[i];
      const n = css[i + 1];
      if (c === '/' && n === '*') {
        const end = css.indexOf('*/', i + 2);
        const stop = end < 0 ? css.length : end + 2;
        out += ' '.repeat(stop - i);
        i = stop;
        continue;
      }
      if (c === '"' || c === "'") {
        let j = i + 1;
        while (j < css.length) {
          if (css[j] === '\\') { j += 2; continue; }
          if (css[j] === c) { j += 1; break; }
          j += 1;
        }
        out += ' '.repeat(j - i);
        i = j;
        continue;
      }
      out += c;
      i += 1;
    }
    return out;
  }

  function rewriteSelector(selector) {
    return selector
      .replace(/(^|[\s>+~,(])(?:html|:root)(?=$|[\s>+~,.#:[\]()])/g, '$1.w-root')
      .replace(/(^|[\s>+~,(])body(?=$|[\s>+~,.#:[\]()])/g, '$1.w-body');
  }

  function convertUnits(css, cssUrl, baseUrl) {
    // Convert viewport-relative units to percentages of the card.
    let out = '';
    let i = 0;
    const isStringStart = (c) => c === '"' || c === "'";
    while (i < css.length) {
      const c = css[i];
      const n = css[i + 1];
      if (c === '/' && n === '*') {
        const end = css.indexOf('*/', i + 2);
        const stop = end < 0 ? css.length : end + 2;
        out += css.slice(i, stop);
        i = stop;
        continue;
      }
      if (isStringStart(c)) {
        let j = i + 1;
        while (j < css.length) {
          if (css[j] === '\\') { j += 2; continue; }
          if (css[j] === c) { j += 1; break; }
          j += 1;
        }
        out += css.slice(i, j);
        i = j;
        continue;
      }
      if ((c === 'u' || c === 'U') && css.slice(i, i + 4).toLowerCase() === 'url(') {
        const end = css.indexOf(')', i + 4);
        if (end > 0) {
          const raw = css.slice(i, end + 1);
          const inner = css.slice(i + 4, end).trim().replace(/^['"]|['"]$/g, '');
          if (inner && !/^(data:|https?:|#|\/\/|\/)/i.test(inner) && /\.(png|jpe?g|gif|svg|webp|woff2?|ttf|otf|eot|mp3|wav|ogg|mp4|webm)(\?|#|$)/i.test(inner)) {
            try {
              const abs = new URL(inner, cssUrl || baseUrl).href;
              out += 'url("' + abs + '")';
            } catch (_) { out += raw; }
          } else {
            out += raw;
          }
          i = end + 1;
          continue;
        }
      }
      const rest = css.slice(i);
      const m = rest.match(/^(\d*\.?\d+)(dvh|svh|lvh|vh|dvw|svw|lvw|vw)(?![\w-])/i);
      if (m && (i === 0 || !/[\w-]/.test(css[i - 1]))) {
        out += m[1] + '%';
        i += m[0].length;
        continue;
      }
      out += c;
      i += 1;
    }
    return out;
  }

  function rewriteCssBlock(css, cssUrl, baseUrl, mode) {
    let out = '';
    let i = 0;
    let preludeStart = 0;
    let depth = 0;
    let state = 'prelude';
    const n = css.length;

    function findBlockEnd(start) {
      let d = 0;
      let j = start;
      while (j < n) {
        if (css[j] === '/' && css[j + 1] === '*') {
          const e = css.indexOf('*/', j + 2);
          j = e < 0 ? n : e + 2;
          continue;
        }
        const ch = css[j];
        if (ch === '"' || ch === "'") {
          let k = j + 1;
          while (k < n) {
            if (css[k] === '\\') { k += 2; continue; }
            if (css[k] === ch) { k += 1; break; }
            k += 1;
          }
          j = k;
          continue;
        }
        if (ch === '{') d += 1;
        else if (ch === '}') {
          d -= 1;
          if (d === 0) return j + 1;
        }
        j += 1;
      }
      return n;
    }

    while (i < n) {
      const c = css[i];
      const c2 = css[i + 1];
      if (c === '/' && c2 === '*') {
        const e = css.indexOf('*/', i + 2);
        const stop = e < 0 ? n : e + 2;
        out += css.slice(i, stop);
        i = stop;
        preludeStart = i;
        continue;
      }
      if (state === 'prelude') {
        if (c === '"' || c === "'") {
          let j = i + 1;
          while (j < n) {
            if (css[j] === '\\') { j += 2; continue; }
            if (css[j] === c) { j += 1; break; }
            j += 1;
          }
          out += css.slice(i, j);
          i = j;
          continue;
        }
        if (c === '{') {
          const prelude = out.slice(preludeStart);
          const trimmed = prelude.trim();
          const lower = trimmed.toLowerCase();
          if (lower.startsWith('@') && !/^@(media|supports|container|layer|document|scope|starting-style)\b/.test(lower)) {
            // Keyframes, font-face, page, property: keep body as-is (units in
            // keyframes still need conversion below, so use the regular path).
            out += '{';
            i += 1;
            const end = findBlockEnd(i - 1);
            const body = css.slice(i, end - 1);
            out += convertUnits(body, cssUrl, baseUrl) + '}';
            i = end;
            preludeStart = out.length;
            continue;
          }
          if (lower.startsWith('@')) {
            out = out.slice(0, preludeStart) + prelude + '{';
            i += 1;
            preludeStart = out.length;
            depth += 1;
            continue;
          }
          // Selector rule: rewrite only the prelude, then convert its body.
          out = out.slice(0, preludeStart) + rewriteSelector(prelude) + '{';
          i += 1;
          const end = findBlockEnd(i - 1);
          // Handle nested at-rules inside this declaration block conservatively:
          // no nesting exists in widget CSS, so process units directly.
          const body = css.slice(i, end - 1);
          out += convertUnits(body, cssUrl, baseUrl) + '}';
          i = end;
          preludeStart = out.length;
          continue;
        }
        if (c === '}') {
          out += c;
          i += 1;
          if (depth > 0) depth -= 1;
          preludeStart = out.length;
          continue;
        }
        out += c;
        i += 1;
        continue;
      }
      out += c;
      i += 1;
    }
    return out;
  }

  function rewriteCss(css, cssUrl, baseUrl) {
    css = convertUnits(css, cssUrl, baseUrl);
    return rewriteCssBlock(css, cssUrl, baseUrl);
  }

  /* ---------- top-level declaration collection ---------- */
  function findTopLevelNames(code) {
    const names = [];
    const seen = new Set();
    let i = 0;
    let depth = 0;
    let lastSig = '';
    const n = code.length;
    const isIdStart = (c) => /[A-Za-z_$]/.test(c);
    const isId = (c) => /[A-Za-z0-9_$]/.test(c);
    function add(name) { if (name && !seen.has(name)) { seen.add(name); names.push(name); } }
    function regexAllowed() {
      if (!lastSig) return true;
      if (/[)\]}]/.test(lastSig)) return false;
      if (/^[A-Za-z_$][\w$]*$/.test(lastSig)) {
        return /^(return|case|typeof|instanceof|in|of|new|delete|void|throw|do|else|yield|await)$/.test(lastSig);
      }
      return true;
    }
    function skipTemplate(pos) {
      // pos points right after the opening backtick.
      let j = pos;
      while (j < n) {
        const ch = code[j];
        if (ch === '\\') { j += 2; continue; }
        if (ch === '`') return j + 1;
        if (ch === '$' && code[j + 1] === '{') {
          j += 2;
          let brace = 1;
          while (j < n && brace > 0) {
            const c2 = code[j];
            if (c2 === '\\') { j += 2; continue; }
            if (c2 === '"' || c2 === "'") {
              const q = c2; j += 1;
              while (j < n) { if (code[j] === '\\') { j += 2; continue; } if (code[j] === q) { j += 1; break; } j += 1; }
              continue;
            }
            if (c2 === '`') { j = skipTemplate(j + 1); continue; }
            if (c2 === '{') brace += 1;
            else if (c2 === '}') brace -= 1;
            j += 1;
          }
          continue;
        }
        j += 1;
      }
      return n;
    }
    function skipRegex(pos) {
      let j = pos + 1;
      let inClass = false;
      while (j < n) {
        const ch = code[j];
        if (ch === '\\') { j += 2; continue; }
        if (ch === '\n') return j;
        if (ch === '[') inClass = true;
        else if (ch === ']') inClass = false;
        else if (ch === '/' && !inClass) { j += 1; while (j < n && /[a-z]/i.test(code[j])) j += 1; return j; }
        j += 1;
      }
      return j;
    }
    while (i < n) {
      const c = code[i];
      const c2 = code[i + 1];
      if (c === ' ' || c === '\t' || c === '\r' || c === '\n') { i += 1; continue; }
      if (c === '/' && c2 === '/') { const e = code.indexOf('\n', i + 2); i = e < 0 ? n : e; continue; }
      if (c === '/' && c2 === '*') { const e = code.indexOf('*/', i + 2); i = e < 0 ? n : e + 2; continue; }
      if (c === '"' || c === "'") {
        let j = i + 1;
        while (j < n) {
          if (code[j] === '\\') { j += 2; continue; }
          if (code[j] === c) { j += 1; break; }
          j += 1;
        }
        i = j; lastSig = '"'; continue;
      }
      if (c === '`') { i = skipTemplate(i + 1); lastSig = '"'; continue; }
      if (c === '/' && regexAllowed()) { i = skipRegex(i); lastSig = '"'; continue; }
      if (c === '{' || c === '(' || c === '[') { depth += 1; lastSig = c; i += 1; continue; }
      if (c === '}' || c === ')' || c === ']') { depth = Math.max(0, depth - 1); lastSig = c; i += 1; continue; }
      if (isIdStart(c) && (i === 0 || !isId(code[i - 1]))) {
        if (depth === 0) {
          const tail = code.slice(i);
          let m = tail.match(/^(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)/);
          if (m) { add(m[1]); i += m[0].length; lastSig = 'function'; continue; }
          m = tail.match(/^class\s+([A-Za-z_$][\w$]*)/);
          if (m) { add(m[1]); i += m[0].length; lastSig = 'class'; continue; }
          m = tail.match(/^(?:var|let|const)\s+([A-Za-z_$][\w$]*)/);
          if (m) {
            add(m[1]);
            let j = i + m[0].length;
            // Walk additional comma declarations at top level.
            let d = 0;
            while (j < n) {
              const ch = code[j];
              if (ch === '"' || ch === "'" || ch === '`') {
                j += 1;
                while (j < n) {
                  if (code[j] === '\\') { j += 2; continue; }
                  if (code[j] === ch) { j += 1; break; }
                  j += 1;
                }
                continue;
              }
              if (ch === '/' && code[j + 1] === '/') { const e = code.indexOf('\n', j + 2); j = e < 0 ? n : e + 1; continue; }
              if (ch === '/' && code[j + 1] === '*') { const e = code.indexOf('*/', j + 2); j = e < 0 ? n : e + 2; continue; }
              if (ch === '(' || ch === '[' || ch === '{') { d += 1; j += 1; continue; }
              if (ch === ')' || ch === ']' || ch === '}') { if (d === 0) break; d -= 1; j += 1; continue; }
              if (d === 0 && ch === ';') { j += 1; break; }
              if (d === 0 && ch === ',') {
                const mm = code.slice(j + 1).match(/^\s*([A-Za-z_$][\w$]*)/);
                if (mm) add(mm[1]);
                j += 1; continue;
              }
              if (d === 0 && ch === '\n') {
                // A newline without a continuation ends a simple declaration.
                const before = code[j - 1];
                if (before !== ',' && before !== '=' && before !== '(' && before !== '[' && before !== '{' && before !== '+' && before !== '-' && before !== '&' && before !== '|') { j += 1; break; }
              }
              j += 1;
            }
            i = j; lastSig = 'value'; continue;
          }
        }
        const wm = code.slice(i).match(/^[A-Za-z_$][\w$]*/);
        const word = wm ? wm[0] : c;
        lastSig = word;
        i += word.length;
        continue;
      }
      lastSig = c;
      i += 1;
    }
    return names;
  }

  /* ---------- module transform ---------- */
  function parseSpecList(list) {
    return list.split(',').map((part) => part.trim()).filter(Boolean).map((part) => {
      const m = part.match(/^([A-Za-z_$][\w$]*|\*|"[^"]+"|'[^']+')(?:\s+as\s+([A-Za-z_$][\w$]*))?$/);
      if (!m) return null;
      return { local: m[1].replace(/^['"]|['"]$/g, ''), exported: (m[2] || m[1]).replace(/^['"]|['"]$/g, '') };
    }).filter(Boolean);
  }

  // Character ranges of real code (not strings, template literals or
  // comments). Minified bundles carry text like `import x from "y"` inside
  // docs strings; those words must never be rewritten as module syntax.
  function codeRanges(code) {
    const ranges = [];
    const n = code.length;
    let i = 0;
    let start = 0;
    let lastSig = '';
    let prevWord = '';
    const push = (a, b) => { if (b > a) ranges.push([a, b]); };
    const skipQuoted = (j, q) => {
      j += 1;
      while (j < n) {
        const c = code[j];
        if (c === '\\') { j += 2; continue; }
        if (c === q) return j + 1;
        j += 1;
      }
      return n;
    };
    const skipTemplate = (j) => {
      while (j < n) {
        const c = code[j];
        if (c === '\\') { j += 2; continue; }
        if (c === '`') return j + 1;
        if (c === '$' && code[j + 1] === '{') {
          j += 2;
          let depth = 1;
          while (j < n && depth > 0) {
            const ch = code[j];
            if (ch === '\\') { j += 2; continue; }
            if (ch === '"' || ch === "'") { j = skipQuoted(j, ch); continue; }
            if (ch === '`') { j = skipTemplate(j + 1); continue; }
            if (ch === '/' && code[j + 1] === '/') { while (j < n && code[j] !== '\n') j += 1; continue; }
            if (ch === '/' && code[j + 1] === '*') { const e = code.indexOf('*/', j + 2); j = e < 0 ? n : e + 2; continue; }
            if (ch === '{') depth += 1;
            else if (ch === '}') depth -= 1;
            j += 1;
          }
          continue;
        }
        j += 1;
      }
      return n;
    };
    const regexWords = ['return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'throw', 'case', 'do', 'else', 'yield', 'await'];
    while (i < n) {
      const c = code[i];
      if (c === '"' || c === "'") { push(start, i); i = skipQuoted(i, c); start = i; lastSig = 'v'; prevWord = ''; continue; }
      if (c === '`') { push(start, i); i = skipTemplate(i + 1); start = i; lastSig = 'v'; prevWord = ''; continue; }
      if (c === '/' && code[i + 1] === '/') { push(start, i); i += 2; while (i < n && code[i] !== '\n') i += 1; start = i; continue; }
      if (c === '/' && code[i + 1] === '*') { push(start, i); const e = code.indexOf('*/', i + 2); i = e < 0 ? n : e + 2; start = i; continue; }
      if (c === '/') {
        const isRegex = !lastSig || '([{=,:;!&|?+-*%^~<>'.includes(lastSig) || regexWords.includes(prevWord);
        if (isRegex) {
          push(start, i);
          let j = i + 1;
          let inClass = false;
          while (j < n) {
            const ch = code[j];
            if (ch === '\\') { j += 2; continue; }
            if (ch === '[') inClass = true;
            else if (ch === ']') inClass = false;
            else if (ch === '/' && !inClass) { j += 1; break; }
            else if (ch === '\n') break;
            j += 1;
          }
          while (j < n && /[a-z]/i.test(code[j])) j += 1;
          i = j; start = i; lastSig = 'v'; prevWord = '';
          continue;
        }
      }
      if (/[A-Za-z_$]/.test(c)) {
        let j = i + 1;
        while (j < n && /[\w$]/.test(code[j])) j += 1;
        prevWord = code.slice(i, j);
        lastSig = 'w';
        i = j;
        continue;
      }
      if (c === ' ' || c === '\t' || c === '\n' || c === '\r') { i += 1; continue; }
      lastSig = c;
      prevWord = '';
      i += 1;
    }
    push(start, n);
    return ranges;
  }

  function replaceInCode(text, re, replacer) {
    if (!re.global) throw new Error('replaceInCode needs a global regex');
    const ranges = codeRanges(text);
    let idx = 0;
    const inCode = (offset) => {
      while (idx < ranges.length && ranges[idx][1] <= offset) idx += 1;
      return idx < ranges.length && ranges[idx][0] <= offset && offset < ranges[idx][1];
    };
    return text.replace(re, (...args) => {
      const offset = args[args.length - 2];
      if (typeof offset !== 'number' || !inCode(offset)) return args[0];
      return replacer(...args);
    });
  }

  function transformModule(code, baseUrl) {
    let out = code;
    const exportedNames = [];
    const seenExports = new Set();
    function addExport(name) { if (name && !seenExports.has(name)) { seenExports.add(name); exportedNames.push(name); } }
    const imp = '__nf_import__';
    let re;

    // Dynamic import() calls resolve through the same module loader so lazy
    // chunks load from the widget's base URL, not the board page.
    out = replaceInCode(out, /(?<![.\w$])import\s*\(/g, () => imp + '(');

    // export { ... } from "..." (including minified no-space forms)
    re = /(?<![\w$])export\s*\{([^}]*)\}\s*from\s*(['"])([^'"]+)\2\s*;?/g;
    out = replaceInCode(out, re, (_m, list, _q, spec) => {
      const items = parseSpecList(list);
      const tmp = '__nf_re_' + Math.random().toString(36).slice(2);
      return 'const ' + tmp + ' = await ' + imp + '(' + JSON.stringify(spec) + ');\n' +
        items.map((it) => '__exports[' + JSON.stringify(it.exported) + '] = ' + tmp + '[' + JSON.stringify(it.local) + '];').join('\n');
    });

    // export * from "..."
    re = /(?<![\w$])export\s*\*\s*from\s*(['"])([^'"]+)\1\s*;?/g;
    out = replaceInCode(out, re, (_m, _q, spec) => 'Object.assign(__exports, await ' + imp + '(' + JSON.stringify(spec) + '));');

    // import ... from "..." (also minified `import{a}from"..."`)
    // `(?!\w)` keeps words like "imported from '...'" inside strings safe.
    re = /(?<![\w$])import(?![\w$])\s*([^;'"`]+?)\s*from\s*(['"])([^'"]+)\2\s*;?/g;
    out = replaceInCode(out, re, (_m, clause, _q, spec) => {
      const modExpr = '(await ' + imp + '(' + JSON.stringify(spec) + '))';
      const c = clause.trim();
      let result = '';
      if (c.startsWith('{') && c.endsWith('}')) {
        const items = parseSpecList(c.slice(1, -1));
        // A module with no exports still loads; reading from {} keeps the
        // widget alive instead of throwing "Cannot destructure".
        result += 'const {' + items.map((it) => it.local === it.exported ? it.exported : (it.local + ': ' + it.exported)).join(', ') + '} = ' + modExpr + ' || {};';
      } else if (c.startsWith('*')) {
        const nm = c.match(/^\*\s+as\s+([A-Za-z_$][\w$]*)$/);
        if (nm) result += 'const ' + nm[1] + ' = ' + modExpr + ';';
      } else {
        // default import, possibly followed by named imports
        const comma = c.indexOf(',');
        const defName = (comma < 0 ? c : c.slice(0, comma)).trim();
        // Modules without a default export fall back to their namespace, so a
        // side-effect-only widget never fails on a missing default.
        result += 'const ' + defName + ' = (((__nf_m) => __nf_m && __nf_m.default !== undefined ? __nf_m.default : (__nf_m || {}))(' + modExpr + '));';
        if (comma >= 0) {
          const rest = c.slice(comma + 1).trim();
          if (rest.startsWith('{') && rest.endsWith('}')) {
            const items = parseSpecList(rest.slice(1, -1));
            result += '\nconst {' + items.map((it) => it.local === it.exported ? it.exported : (it.local + ': ' + it.exported)).join(', ') + '} = ' + modExpr + ';';
          }
        }
      }
      return result;
    });

    // bare import "..."
    re = /(?<![\w$])import(?![\w$])\s*(['"])([^'"]+)\1\s*;?/g;
    out = replaceInCode(out, re, (_m, _q, spec) => 'await ' + imp + '(' + JSON.stringify(spec) + ');');

    // Names of exported functions are hoisted, so a circular importer can use
    // them even while this module is still running. Publish them first.
    const hoisted = [];
    re = /(?<![\w$.])export\s+(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)/g;
    out.replace(re, (m, name) => { if (name) hoisted.push(name); return m; });
    if (hoisted.length) {
      out = hoisted.map((name) => '__exports[' + JSON.stringify(name) + '] = ' + name + ';').join('\n') + '\n' + out;
    }

    // export declarations
    re = /(?<![\w$])export\s+(default\s+)?(const|let|var|function\s*\*?|async\s+function\s*\*?|class)\s+([A-Za-z_$][\w$]*)/g;
    out = replaceInCode(out, re, (m, def, kw, name) => {
      if (def) return 'const ' + name + ' = ';
      addExport(name);
      return kw.replace(/\s+/g, ' ') + ' ' + name;
    });

    // export default <expression>
    re = /(?<![\w$])export\s+default\s+/g;
    out = replaceInCode(out, re, () => '__exports["default"] = ');

    // export { a, b as c }
    re = /(?<![\w$])export\s*\{([^}]*)\}\s*;?/g;
    out = replaceInCode(out, re, (_m, list) => {
      const items = parseSpecList(list);
      return items.map((it) => '__exports[' + JSON.stringify(it.exported) + '] = ' + it.local + ';').join('\n');
    });

    // Second pass for export lists the scanner skipped. Minified bundles put
    // regex and quote characters on the same line, which can make the code
    // scanner think the rest of the file is a string, so an export list at the
    // end of a chunk would never be rewritten and the chunk would expose no
    // names. This pattern only accepts identifier lists, which cannot be valid
    // JavaScript inside a string used as a module export.
    out = out.replace(/(?<![\w$.])export\s*\{([\w$\s,:]+)\}\s*;?/g, (_m, list) => {
      const items = parseSpecList(list);
      return items.map((it) => '__exports[' + JSON.stringify(it.exported) + '] = ' + it.local + ';').join('\n');
    });

    // Same idea for the remaining declaration exports.
    out = out.replace(/(?<![\w$.])export\s+default\s+/g, () => '__exports["default"] = ');
    out = out.replace(/(?<![\w$.])export\s+(const|let|var|function\s*\*?|async\s+function\s*\*?|class)\s+([A-Za-z_$][\w$]*)/g,
      (m, kw, name) => { addExport(name); return kw.replace(/\s+/g, ' ') + ' ' + name; });

    // export const a = 1, b = 2; -- additional comma names need exporting too
    // (already exported first name; scan unminified declarations for extras)
    re = /(?:^|\n)\s*(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=[^;\n]*?(?:,\s*([A-Za-z_$][\w$]*)\s*=)/g;
    // Not needed for first-party modules; keep transformer conservative.

    if (exportedNames.length) {
      out += '\n' + exportedNames.map((name) => '__exports[' + JSON.stringify(name) + '] = ' + name + ';').join('\n');
    }
    // Modules run inside a Function, where import.meta is a syntax error.
    // Give them the widget's own module URL instead.
    const meta = JSON.stringify(baseUrl);
    // `hot` is a no-op stub: Vite dev modules call import.meta.hot.accept()
    // and prune(); the app runs without HMR inside the widget host.
    const hot = '{data:{},accept(){},acceptExports(){},dispose(){},prune(){},decline(){},invalidate(){},on(){},off(){},send(){}}';
    // Not limited to code ranges: Vite writes `import.meta.env = {...}` and
    // `import.meta.hot = ...` assignments, and the scanner can misjudge a
    // slash after a complex expression. A textual swap is safe here.
    return out.replace(/(?<![\w$])import\.meta(?![\w$])/g,
      () => '({url:' + meta + ',env:{MODE:"development",DEV:true,PROD:false,SSR:false,BASE_URL:"/"},hot:' + hot + ',resolve:(s)=>new URL(String(s),' + meta + ').href})');
  }

  /* ---------- host state ---------- */
  function createState(frameEl, opts) {
    const widgetId = String(opts.widgetId || '');
    const params = Object.assign({}, opts.params && typeof opts.params === 'object' ? opts.params : {});
    if (opts.botId) params.botId = String(opts.botId);
    // A caller-supplied base URL must exist before the window proxy is made,
    // because the proxy's location is derived from it.
    let baseUrl = new URL('widgets/' + encodeURIComponent(widgetId) + '/index.html', window.location.href).href;
    if (opts.baseUrl) {
      try { baseUrl = new URL(String(opts.baseUrl), window.location.href).href; } catch (_) {}
    }
    const origin = new URL(baseUrl).origin;
    const state = {
      frame: frameEl,
      widgetId,
      widgetName: opts.widgetName || widgetId,
      botId: String(params.botId || ''),
      params,
      baseUrl,
      origin,
      title: opts.widgetName || widgetId,
      readyState: 'loading',
      destroyed: false,
      paused: false,
      replay: new Set(),
      recentRaf: null,
      timers: new Set(),
      intervals: new Set(),
      rafs: new Set(),
      realListeners: [],
      docListeners: new Map(),
      windowMessageListeners: [],
      customDocListeners: new Map(),
      overlay: Object.create(null),
      moduleCache: new Map(),
      importMap: Object.create(null),
      dynamicNodes: [],
      currentScript: null,
      inlineMap: new WeakMap(),
      inlineBound: new WeakMap(),
      errors: [],
      headEl: null,
      bodyEl: null,
      rootEl: null,
      shadow: null,
      onReload: opts.onReload || null,
      options: opts || {},
      windowTarget: typeof EventTarget !== 'undefined' ? new EventTarget() : null,
    };
    // Per-widget launch parameters (for example the botId of a bot chat card)
    // are visible to the widget's scripts through the virtual window, without
    // leaking onto the real board window.
    state.overlay.__AKRA_WIDGET_PARAMS__ = Object.assign({}, params);
    return state;
  }

  function cleanupState(state) {
    if (!state || state.destroyed) return;
    state.destroyed = true;
    state.timers.forEach((id) => { try { clearTimeout(id); } catch (_) {} });
    state.intervals.forEach((id) => { try { clearInterval(id); } catch (_) {} });
    state.rafs.forEach((id) => { try { cancelAnimationFrame(id); } catch (_) {} });
    state.realListeners.forEach(({ target, type, fn, opts }) => {
      try { target.removeEventListener(type, fn, opts); } catch (_) {}
    });
    state.timers.clear();
    state.intervals.clear();
    state.rafs.clear();
    state.realListeners.length = 0;
    state.windowMessageListeners.length = 0;
    try { state.docListeners && state.docListeners.clear(); } catch (_) {}
    try { state.customDocListeners && state.customDocListeners.clear(); } catch (_) {}
    try { state.dynamicNodes && state.dynamicNodes.forEach((n) => { try { n.remove(); } catch (_) {} }); } catch (_) {}
    try { state.observer && state.observer.disconnect(); } catch (_) {}
  }

  function stateOf(frameEl) {
    return HOSTS.get(frameEl) || null;
  }

  function makeProxies(state) {
    const realWin = window;
    const realDoc = document;
    const frameEl = state.frame;
    const rootEl = state.rootEl;
    const bodyEl = state.bodyEl;
    const headEl = state.headEl;
    const shadow = state.shadow;

    function reportError(err, extra) {
      const message = err && err.message ? err.message : String(err || 'Script error');
      try { state.errors.push({ message, stack: err && err.stack ? String(err.stack) : '' }); if (state.errors.length > 40) state.errors.shift(); } catch (_) {}
      try { console.error('[native widget ' + state.widgetId + ']', message, err); } catch (_) {}
      sendToBoard(state, { type: 'argon-widget:error', message, line: err && err.lineNumber, column: err && err.columnNumber, ...(extra || {}) });
    }
    state.reportError = reportError;

    /* ----- virtual location ----- */
    const locUrl = new URL(state.baseUrl);
    function setVirtualUrl(next) {
      let u;
      try { u = new URL(String(next), locUrl.href); } catch (_) { return; }
      state.virtualUrl = u.href;
      Object.assign(locationProxy, {
        href: u.href, origin: u.origin, protocol: u.protocol, host: u.host, hostname: u.hostname,
        port: u.port, pathname: u.pathname, search: u.search, hash: u.hash,
      });
    }
    const locationProxy = {
      href: locUrl.href,
      origin: locUrl.origin,
      protocol: locUrl.protocol,
      host: locUrl.host,
      hostname: locUrl.hostname,
      port: locUrl.port,
      pathname: locUrl.pathname,
      search: locUrl.search,
      hash: locUrl.hash,
      toString() { return this.href; },
      reload() {
        // A widget page must never reload the board. Run this page again
        // inside its own frame instead.
        if (typeof state.onReload === 'function') { try { state.onReload(); return; } catch (_) {} }
        if (state.options) {
          try { mount(state.frame, state.options); return; } catch (_) {}
        }
        state.frame.dispatchEvent(new CustomEvent('akra:native-reload', { detail: state.widgetId }));
      },
      assign(url) {
        // Same-site navigation stays inside the widget (its router shows the
        // page). A foreign link opens in the browser as before.
        try {
          const u = new URL(String(url), locUrl.href);
          if (u.origin === locUrl.origin) { setVirtualUrl(u.href); return; }
          if (realWin.electronAPI && realWin.electronAPI.invoke) realWin.electronAPI.invoke('orbit:open-external', u.href);
        } catch (_) {}
      },
      replace(url) { this.assign(url); },
    };
    state.locationProxy = locationProxy;
    state.virtualUrl = locUrl.href;

    // Relative XHR URLs must use the widget's base URL. The real document is
    // the board, so an unpatched XHR would hit the board's own server.
    class ScopedXMLHttpRequest extends realWin.XMLHttpRequest {
      open(method, url, async, user, password) {
        let next = url;
        try { next = new URL(String(url), state.baseUrl).href; } catch (_) {}
        return super.open(method, next, async === undefined ? true : async, user, password);
      }
    }
    state.XMLHttpRequest = ScopedXMLHttpRequest;

    class ScopedEventSource extends realWin.EventSource {
      constructor(url, options) {
        let next = url;
        try { next = new URL(String(url), state.baseUrl).href; } catch (_) {}
        super(next, options);
      }
    }
    state.EventSource = ScopedEventSource;

    /* ----- virtual history ----- */
    // Single-page apps push routes with window.history. The real board shares
    // that object, so without this the wallet changed the board's own URL to
    // /login and the board page was replaced.
    const historyProxy = {
      get length() { return 1; },
      get state() { return state.historyState == null ? null : state.historyState; },
      scrollRestoration: 'auto',
      pushState(data, _title, url) {
        state.historyState = data;
        if (url != null) setVirtualUrl(url);
        // React Router and other clients listen for popstate on the window.
        try { if (state.windowTarget) state.windowTarget.dispatchEvent(new Event('popstate')); } catch (_) {}
      },
      replaceState(data, _title, url) {
        state.historyState = data;
        if (url != null) setVirtualUrl(url);
      },
      back() {}, forward() {}, go() {},
    };
    state.historyProxy = historyProxy;

    /* ----- parent/top proxy ----- */
    const parentProxy = new Proxy({}, {
      get(_t, prop) {
        if (prop === 'postMessage') return (msg, _origin) => sendToBoard(state, msg);
        if (prop === 'window' || prop === 'self' || prop === 'globalThis') return parentProxy;
        if (prop === 'top' || prop === 'parent') return parentProxy;
        if (prop === 'electronAPI') return realWin.electronAPI;
        if (prop === 'location') return realWin.location;
        if (prop === 'document') return realDoc;
        if (prop === 'addEventListener' || prop === 'removeEventListener') return () => {};
        if (prop === Symbol.toStringTag) return 'Window';
        try { const v = realWin[prop]; return typeof v === 'function' ? v.bind(realWin) : v; } catch (_) { return undefined; }
      },
      set(_t, prop, value) { if (prop === 'electronAPI') { try { realWin.electronAPI = value; } catch (_) {} } return true; },
      has() { return true; },
    });
    state.parentProxy = parentProxy;

    function scopedPrompt(message, defaultValue) {
      try {
        const api = realWin.electronAPI;
        if (api && api.dialog && typeof api.dialog.promptSync === 'function') {
          const value = api.dialog.promptSync(
            message == null ? '' : String(message),
            defaultValue == null ? '' : String(defaultValue)
          );
          return value == null ? null : String(value);
        }
      } catch (_) {}
      try { return realWin.prompt(message, defaultValue); } catch (_) { return null; }
    }

    /* ----- virtual window ----- */
    const windowProxy = new Proxy({}, {
      get(_t, prop) {
        if (prop === Symbol.toStringTag) return 'Window';
        if (prop === 'window' || prop === 'self' || prop === 'globalThis' || prop === 'frames') return windowProxy;
        if (prop === 'parent' || prop === 'top' || prop === 'opener') return prop === 'opener' ? null : parentProxy;
        if (prop === 'document') return documentProxy;
        if (prop === 'location') return locationProxy;
        if (prop === 'history') return historyProxy;
        if (prop === 'frameElement') return frameEl;
        if (prop === 'innerWidth' || prop === 'outerWidth') return frameEl.clientWidth || 320;
        if (prop === 'innerHeight' || prop === 'outerHeight') return frameEl.clientHeight || 240;
        if (prop === 'name') return state.overlay.__windowName || '';
        if (prop === 'onload' || prop === 'onerror' || prop === 'onunhandledrejection') return state.overlay[prop];
        if (prop === 'localStorage') return realWin.localStorage;
        if (prop === 'sessionStorage') return realWin.sessionStorage;
        if (prop === 'fetch') return scopedFetch;
        if (prop === 'XMLHttpRequest') return state.XMLHttpRequest || realWin.XMLHttpRequest;
        if (prop === 'EventSource') return state.EventSource || realWin.EventSource;
        if (prop === 'setTimeout') return trackedSetTimeout;
        if (prop === 'setInterval') return trackedSetInterval;
        if (prop === 'clearTimeout') return trackedClearTimeout;
        if (prop === 'clearInterval') return trackedClearInterval;
        if (prop === 'requestAnimationFrame') return trackedRaf;
        if (prop === 'cancelAnimationFrame') return trackedCancelRaf;
        if (prop === 'addEventListener') return addWindowListener;
        if (prop === 'removeEventListener') return removeWindowListener;
        if (prop === 'dispatchEvent') return dispatchWindowEvent;
        if (prop === 'postMessage') return (msg) => deliverWindowMessage(msg, parentProxy, origin);
        if (prop === 'prompt') return scopedPrompt;
        if (prop === 'error' && state.overlay.error) return state.overlay.error;
        if (prop in state.overlay) return state.overlay[prop];
        try {
          const v = realWin[prop];
          if (typeof v === 'function') {
            const bound = WINDOW_BOUND_METHODS.has(prop) ? v.bind(realWin) : v;
            return bound;
          }
          return v;
        } catch (_) { return undefined; }
      },
      set(_t, prop, value) {
        if (prop === 'location') { try { locationProxy.assign(value); } catch (_) {} return true; }
        if (prop === 'onload' || prop === 'onerror' || prop === 'onunhandledrejection') { state.overlay[prop] = value; return true; }
        if (prop === 'name') { state.overlay.__windowName = String(value); return true; }
        state.overlay[prop] = value;
        return true;
      },
      has(_t, prop) {
        if (prop === Symbol.unscopables) return false;
        return true;
      },
      deleteProperty(_t, prop) { delete state.overlay[prop]; return true; },
      ownKeys() { return Reflect.ownKeys(state.overlay); },
      getOwnPropertyDescriptor(_t, prop) {
        if (prop in state.overlay) return { configurable: true, enumerable: true, writable: true, value: state.overlay[prop] };
        return undefined;
      },
    });
    state.windowProxy = windowProxy;

    // OpenMausBot is a first-party app inside AKRA, not a web page. Give its
    // widget a desktop bridge backed by AKRA's own electronAPI so it uses the
    // app capabilities and never falls back to browser wording or browser APIs.
    if (state.widgetId === 'argon') {
      const electronApi = realWin.electronAPI || {};
      const invoke = (channel, ...args) => {
        if (typeof electronApi.invoke === 'function') return electronApi.invoke(channel, ...args);
        return Promise.reject(new Error('AKRA bridge is not available'));
      };
      const capabilities = {
        host: { platform: 'darwin', label: 'macOS', session: 'unknown', packaged: true },
        windowChrome: 'mac-inset',
        screenPreview: { available: true, interaction: 'direct' },
        dictation: { available: true, engine: 'apple-speech', onDevice: true },
        localComputer: { available: false, support: 'unsupported', enabled: false, status: 'unavailable' },
      };
      const nativeNotify = (note) => {
        try {
          if (typeof realWin.Notification !== 'function') return Promise.resolve(false);
          const banner = new realWin.Notification(String(note && note.title || ''), {
            body: String(note && note.body || ''), silent: Boolean(note && note.silent),
          });
          banner.onclick = () => { try { realWin.focus(); } catch (_) {} };
          return Promise.resolve(true);
        } catch (_) { return Promise.resolve(false); }
      };
      state.overlay.ogb = {
        platform: 'darwin',
        app: { version: String(electronApi.appVersion || '1.2.30'), ownPage: true, ownHomePage: true },
        getCapabilities: async () => capabilities,
        onCapabilitiesChanged: () => () => {},
        localControl: {
          status: async () => ({ enabled: false, status: 'unavailable' }),
          enable: async () => ({ enabled: false, status: 'unavailable' }),
          disable: async () => ({ enabled: false, status: 'unavailable' }),
          retry: async () => ({ enabled: false, status: 'unavailable' }),
        },
        beginScreenPreviewIntent: () => false,
        screenFrame: async () => null,
        confirm: (message) => Promise.resolve(Boolean(realWin.confirm(String(message == null ? '' : message)))),
        openExternal: async (url) => {
          try { const res = await invoke('orbit:open-external', String(url)); return !(res && res.ok === false); } catch (_) { return false; }
        },
        copyText: async (text) => {
          try { await realWin.navigator.clipboard.writeText(String(text == null ? '' : text)); return true; } catch (_) { return false; }
        },
        getPathForFile: (file) => { try { return (electronApi.getPathForFile && electronApi.getPathForFile(file)) || (file && file.path) || ''; } catch (_) { return ''; } },
        pickFolder: async (current) => {
          try { const res = await invoke('omb:pick-folder', current ? String(current) : ''); return typeof res === 'string' ? res : (res && res.path) || null; } catch (_) { return null; }
        },
        revealInFolder: async (filePath) => {
          try { const res = await invoke('omb:reveal', String(filePath || '')); return res && res.result ? res.result : 'invalid'; } catch (_) { return 'invalid'; }
        },
        exportDiagnostics: async () => {
          try { const res = await invoke('omb:export-diagnostics'); return res && res.path ? res.path : null; } catch (_) { return null; }
        },
        openInstallTerminal: async (command) => {
          try { const res = await invoke('omb:open-install-terminal', String(command || '')); return Boolean(res && res.ok); } catch (_) { return false; }
        },
        workspaces: {
          state: async () => ({ local: true, name: 'AKRA' }),
          menu: async () => {},
          line: async () => null,
          settingsPlaces: async () => 1,
        },
        desktopNotifications: {
          status: async () => ({ state: 'on', settings: false }),
          show: (note) => nativeNotify(note),
          test: async (note) => {
            const shown = await nativeNotify(note);
            return { state: 'on', settings: false, tested: shown ? 'shown' : 'failed' };
          },
          openSettings: async () => false,
          onOpen: () => () => {},
        },
      };
    }

    const WINDOW_BOUND_METHODS = new Set([
      'alert', 'confirm', 'prompt', 'open', 'getComputedStyle', 'matchMedia', 'scrollTo', 'scrollBy',
      'focus', 'blur', 'atob', 'btoa', 'queueMicrotask', 'structuredClone', 'reportError', 'getSelection',
      'requestIdleCallback', 'cancelIdleCallback', 'postMessage',
    ]);

    /* ----- timers ----- */
    function trackedSetTimeout(fn, ms, ...args) {
      const id = realWin.setTimeout(() => {
        state.timers.delete(id);
        if (state.destroyed) return;
        if (state.paused) { state.replay.add(() => trackedSetTimeout(fn, ms, ...args)); return; }
        try {
          if (typeof fn === 'function') fn.apply(windowProxy, args);
          else (0, eval)(String(fn));
        } catch (err) { reportError(err); }
      }, ms);
      state.timers.add(id);
      return id;
    }
    function trackedClearTimeout(id) { state.timers.delete(id); return realWin.clearTimeout(id); }
    function trackedSetInterval(fn, ms, ...args) {
      const id = realWin.setInterval(() => {
        if (state.destroyed) return;
        if (state.paused) return;
        try {
          if (typeof fn === 'function') fn.apply(windowProxy, args);
          else (0, eval)(String(fn));
        } catch (err) { reportError(err); }
      }, ms);
      state.intervals.add(id);
      return id;
    }
    function trackedClearInterval(id) { state.intervals.delete(id); return realWin.clearInterval(id); }
    function trackedRaf(fn) {
      const id = realWin.requestAnimationFrame((ts) => {
        state.rafs.delete(id);
        if (state.destroyed) return;
        if (state.paused) { state.recentRaf = fn; return; }
        try { fn.call(windowProxy, ts); } catch (err) { reportError(err); }
      });
      state.rafs.add(id);
      return id;
    }
    function trackedCancelRaf(id) { state.rafs.delete(id); return realWin.cancelAnimationFrame(id); }

    /* ----- event listeners ----- */
    // Each widget gets a private window event target so custom events never
    // leak between cards. Only real browser-global events are relayed in.
    const GLOBAL_WINDOW_EVENTS = ['resize', 'orientationchange', 'online', 'offline', 'focus', 'blur', 'beforeunload', 'pagehide', 'pageshow', 'storage', 'popstate', 'hashchange'];
    if (state.windowTarget) {
      GLOBAL_WINDOW_EVENTS.forEach((type) => {
        const relay = function () {
          if (state.destroyed) return;
          try { state.windowTarget.dispatchEvent(new Event(type)); } catch (_) {}
        };
        state.realListeners.push({ target: realWin, type, fn: relay, opts: undefined });
        try { realWin.addEventListener(type, relay); } catch (_) {}
      });
    }

    function addWindowListener(type, fn, opts) {
      if (!fn) return;
      if (type === 'message') {
        state.windowMessageListeners.push({ fn, opts });
        return;
      }
      const target = state.windowTarget || realWin;
      const wrapped = function (event) {
        if (state.destroyed) return;
        try {
          if (typeof fn === 'function') fn.call(windowProxy, event);
          else if (fn && typeof fn.handleEvent === 'function') fn.handleEvent(event);
        } catch (err) { reportError(err); }
      };
      wrapped._orig = fn;
      state.realListeners.push({ target, type, fn: wrapped, opts });
      try { target.addEventListener(type, wrapped, opts); } catch (_) {}
    }
    function removeWindowListener(type, fn, opts) {
      if (type === 'message') {
        state.windowMessageListeners = state.windowMessageListeners.filter((l) => l.fn !== fn);
        return;
      }
      for (let i = state.realListeners.length - 1; i >= 0; i -= 1) {
        const l = state.realListeners[i];
        if (l.fn && l.fn._orig === fn && l.type === type) {
          try { l.target.removeEventListener(type, l.fn, l.opts); } catch (_) {}
          state.realListeners.splice(i, 1);
        }
      }
    }

    function dispatchWindowEvent(event) {
      if (event && event.type === 'message') {
        deliverWindowMessage(event.data, event.source || parentProxy, event.origin || origin, event);
        return true;
      }
      const target = state.windowTarget || realWin;
      try { return target.dispatchEvent(event); } catch (_) { return false; }
    }

    function deliverWindowMessage(data, source, msgOrigin, originalEvent) {
      if (state.destroyed) return;
      // MessageEvent requires a real EventTarget as source. The widget's
      // parent proxy is not one, so replies go through a small target that
      // forwards to the board.
      // The browser allows only a Window or a MessagePort here.
      const replySource = (source && (source === realWin || typeof source.postMessage === 'function' && source.constructor && source.constructor.name === 'MessagePort')) ? source : realWin;
      const evt = originalEvent || new MessageEvent('message', {
        data,
        origin: msgOrigin || origin,
        source: replySource,
        ports: [],
      });
      const list = state.windowMessageListeners.slice();
      list.forEach(({ fn }) => {
        realWin.setTimeout(() => {
          if (state.destroyed) return;
          try {
            if (typeof fn === 'function') fn.call(windowProxy, evt);
            else if (fn && typeof fn.handleEvent === 'function') fn.handleEvent(evt);
          } catch (err) { reportError(err); }
        }, 0);
      });
    }
    state.deliverWindowMessage = deliverWindowMessage;

    /* ----- fetch ----- */
    const scopedFetch = (input, init) => {
      try {
        if (typeof input === 'string' || input instanceof URL) {
          const resolved = new URL(String(input), state.baseUrl).href;
          return realFetch(resolved, init);
        }
        if (input && typeof input === 'object' && typeof input.url === 'string') {
          const resolved = new URL(input.url, state.baseUrl).href;
          try {
            const req = new Request(resolved, input);
            return realFetch(req, init);
          } catch (_) { return realFetch(resolved, init); }
        }
      } catch (_) {}
      return realFetch(input, init);
    };

    /* ----- document proxy ----- */
    function wrapDocListener(type, fn, opts) {
      const wrapped = function (event) {
        if (state.destroyed) return;
        try {
          if (typeof fn === 'function') fn.call(documentProxy, event);
          else if (fn && typeof fn.handleEvent === 'function') fn.handleEvent(event);
        } catch (err) { reportError(err); }
      };
      wrapped._orig = fn;
      return wrapped;
    }

    function addDocListener(type, fn, opts) {
      if (!fn) return;
      if (type === 'DOMContentLoaded' || type === 'readystatechange') {
        const arr = state.customDocListeners.get(type) || [];
        arr.push({ fn, opts });
        state.customDocListeners.set(type, arr);
        return;
      }
      const target = (type === 'visibilitychange' || type === 'selectionchange' || type === 'fullscreenchange') ? realDoc : rootEl;
      const wrapped = wrapDocListener(type, fn, opts);
      const arr = state.docListeners.get(type) || [];
      arr.push({ fn, wrapped, opts, target });
      state.docListeners.set(type, arr);
      try { target.addEventListener(type, wrapped, opts); } catch (_) {}
    }
    function removeDocListener(type, fn, opts) {
      const arr = state.docListeners.get(type);
      if (!arr) return;
      for (let i = arr.length - 1; i >= 0; i -= 1) {
        if (arr[i].fn === fn) {
          try { arr[i].target.removeEventListener(type, arr[i].wrapped, arr[i].opts); } catch (_) {}
          arr.splice(i, 1);
        }
      }
    }
    function dispatchSyntheticDoc(type) {
      const list = (state.customDocListeners.get(type) || []).slice();
      if (!list.length && type === 'DOMContentLoaded') return;
      const evt = new Event(type);
      list.forEach(({ fn }) => {
        try {
          if (typeof fn === 'function') fn.call(documentProxy, evt);
          else if (fn && typeof fn.handleEvent === 'function') fn.handleEvent(evt);
        } catch (err) { reportError(err); }
      });
    }
    state.dispatchSyntheticDoc = dispatchSyntheticDoc;

    const documentProxy = new Proxy({}, {
      get(_t, prop) {
        if (prop === Symbol.toStringTag) return 'HTMLDocument';
        if (prop === 'documentElement') return rootEl;
        if (prop === 'body') return bodyProxy;
        if (prop === 'head') return headProxy;
        if (prop === 'title') return state.title;
        if (prop === 'readyState') return state.readyState;
        if (prop === 'currentScript') return state.currentScript;
        if (prop === 'defaultView') return windowProxy;
        if (prop === 'location') return locationProxy;
        if (prop === 'URL' || prop === 'documentURI' || prop === 'baseURI') return state.baseUrl;
        if (prop === 'referrer') return '';
        if (prop === 'activeElement') {
          try {
            if (realDoc.activeElement === frameEl) {
              return state.shadow.activeElement || bodyEl;
            }
            return realDoc.activeElement;
          } catch (_) { return bodyEl; }
        }
        if (prop === 'hidden') return realDoc.hidden;
        if (prop === 'visibilityState') return realDoc.visibilityState;
        if (prop === 'hasFocus') return () => realDoc.hasFocus() && (realDoc.activeElement === frameEl || frameEl.contains(realDoc.activeElement));
        if (prop === 'addEventListener') return addDocListener;
        if (prop === 'removeEventListener') return removeDocListener;
        if (prop === 'dispatchEvent') return (evt) => dispatchSyntheticDoc(evt && evt.type);
        if (prop === 'querySelector') return (sel) => {
          try { return shadow.querySelector(rewriteSelector(String(sel))); } catch (_) { return null; }
        };
        if (prop === 'querySelectorAll') return (sel) => {
          try { return shadow.querySelectorAll(rewriteSelector(String(sel))); } catch (_) { return []; }
        };
        if (prop === 'getElementById') return (id) => {
          try { return shadow.getElementById(String(id)); } catch (_) { return null; }
        };
        if (prop === 'getElementsByTagName') return (tag) => {
          const lower = String(tag || '').toLowerCase();
          if (lower === 'head') return [headProxy];
          if (lower === 'body') return [bodyProxy];
          if (lower === 'html') return [rootEl];
          try { return shadow.getElementsByTagName(tag); } catch (_) { return []; }
        };
        if (prop === 'getElementsByClassName') return (cls) => { try { return shadow.getElementsByClassName(cls); } catch (_) { return []; } };
        if (prop === 'getElementsByName') return (name) => { try { return shadow.querySelectorAll('[name="' + String(name).replace(/"/g, '\\"') + '"]'); } catch (_) { return []; } };
        if (prop === 'createElement') return (tag, options) => realDoc.createElement(tag, options);
        if (prop === 'createElementNS') return (ns, tag, options) => realDoc.createElementNS(ns, tag, options);
        if (prop === 'createTextNode') return (text) => realDoc.createTextNode(text);
        if (prop === 'createComment') return (text) => realDoc.createComment(text);
        if (prop === 'createDocumentFragment') return () => realDoc.createDocumentFragment();
        if (prop === 'createEvent') return (type) => realDoc.createEvent(type);
        if (prop === 'createRange') return () => realDoc.createRange();
        if (prop === 'createTreeWalker') return (...args) => realDoc.createTreeWalker(...args);
        if (prop === 'importNode') return (node, deep) => realDoc.importNode(node, deep);
        if (prop === 'adoptNode') return (node) => realDoc.adoptNode(node);
        if (prop === 'write' || prop === 'writeln') return () => {};
        if (prop === 'close' || prop === 'open') return () => {};
        try {
          const v = realDoc[prop];
          if (typeof v === 'function') return v.bind(realDoc);
          return v;
        } catch (_) { return undefined; }
      },
      set(_t, prop, value) {
        if (prop === 'title') {
          state.title = String(value);
          try { state.frame.dispatchEvent(new CustomEvent('akra:native-title', { detail: { title: state.title, widgetId: state.widgetId } })); } catch (_) {}
          return true;
        }
        if (prop === 'cookie') { try { realDoc.cookie = value; } catch (_) {} return true; }
        try { realDoc[prop] = value; } catch (_) {}
        return true;
      },
      has() { return true; },
    });
    state.documentProxy = documentProxy;

    /* ----- head/body dynamic script/link interception ----- */
    // Keep the real shadow-root elements as document.body and document.head.
    // A Proxy around a DOM Node fails WebIDL brand checks such as
    // MutationObserver.observe(document.body), which React apps use. Own
    // methods on these two elements intercept insertions without changing
    // their identity.
    function installContainerMethods(el, kind) {
      const define = (name, value) => {
        try { Object.defineProperty(el, name, { configurable: true, writable: true, value }); } catch (_) {}
      };
      define('appendChild', (node) => appendToContainer(state, el, node, kind));
      define('append', (...nodes) => { nodes.forEach((n) => appendToContainer(state, el, n, kind)); });
      define('prepend', (...nodes) => { nodes.forEach((n) => appendToContainer(state, el, n, kind, true)); });
      define('insertBefore', (node, ref) => appendToContainer(state, el, node, kind, false, ref));
      define('insertAdjacentHTML', (pos, html) => {
        const result = Element.prototype.insertAdjacentHTML.call(el, pos, html);
        stripInlineInTree(el, state);
        return result;
      });
    }
    installContainerMethods(bodyEl, 'body');
    installContainerMethods(headEl, 'head');
    const bodyProxy = bodyEl;
    const headProxy = headEl;
    state.bodyProxy = bodyProxy;
    state.headProxy = headProxy;

    /* ----- element creation for scoped script element src resolution ----- */
    state.scopedWindow = windowProxy;
    state.renderRoot = rootEl;
    state.appendToContainer = appendToContainer;

    function deliverBoardMessage(data) {
      deliverWindowMessage(data, parentProxy, origin);
    }
    state.deliverBoardMessage = deliverBoardMessage;
    state.deliverWindowMessage = deliverWindowMessage;

    return windowProxy;
  }

  const WINDOW_BOUND_METHODS = new Set([
    'alert', 'confirm', 'prompt', 'open', 'getComputedStyle', 'matchMedia', 'scrollTo', 'scrollBy',
    'focus', 'blur', 'atob', 'btoa', 'queueMicrotask', 'structuredClone', 'reportError', 'getSelection',
    'requestIdleCallback', 'cancelIdleCallback', 'postMessage',
  ]);

  /* ---------- board messaging ---------- */
  function sendToBoard(state, message) {
    if (state.destroyed) return;
    let cloned = message;
    try { cloned = structuredClone(message); } catch (_) {}
    const detail = { data: cloned, source: state.windowProxy, widgetId: state.widgetId, state };
    queueMicrotask(() => {
      try { window.dispatchEvent(new CustomEvent('akra:native-widget-message', { detail })); } catch (_) {}
    });
  }

  /* ---------- head/body dynamic loading ---------- */
  function stripInlineAttrs(el, state) {
    if (!el || el.nodeType !== 1) return;
    const attrs = Array.from(el.attributes || []);
    let handlers = state.inlineMap.get(el);
    for (const attr of attrs) {
      if (!INLINE_EVENT_RE.test(attr.name)) continue;
      if (!handlers) { handlers = Object.create(null); state.inlineMap.set(el, handlers); }
      handlers[attr.name.slice(2).toLowerCase()] = attr.value;
      el.removeAttribute(attr.name);
    }
    if (handlers) bindInlineElement(el, state);
  }

  function stripInlineInTree(root, state) {
    if (!root) return;
    if (root.nodeType === 1) stripInlineAttrs(root, state);
    if (!root.querySelectorAll) return;
    root.querySelectorAll('*').forEach((el) => stripInlineAttrs(el, state));
  }

  function bindInlineElement(el, state) {
    const handlers = state.inlineMap.get(el);
    if (!handlers) return;
    let bound = state.inlineBound.get(el);
    if (!bound) { bound = Object.create(null); state.inlineBound.set(el, bound); }
    Object.keys(handlers).forEach((type) => {
      const code = handlers[type];
      if (bound[type] === code) return;
      bound[type] = code;
      if (!el.__nfInline) el.__nfInline = Object.create(null);
      const prev = el.__nfInline[type];
      if (prev) el.removeEventListener(type, prev);
      const handler = function (event) {
        try {
          // Compile against the widget's scope with this = element.
          const fn = new Function('__scope', 'event', 'with(__scope){ return (function(event){\n' + code + '\n}).call(this, event); }');
          fn.call(el, state.scopeProxy, event);
        } catch (err) {
          state.reportError && state.reportError(err);
        }
      };
      el.__nfInline[type] = handler;
      el.addEventListener(type, handler);
    });
  }

  function bindAllInline(root, state) {
    if (!root) return;
    if (root.nodeType === 1) bindInlineElement(root, state);
    if (root.querySelectorAll) root.querySelectorAll('*').forEach((el) => bindInlineElement(el, state));
  }

  function rewriteSrcSet(el, baseUrl) {
    try {
      if (el.tagName === 'IMG' && el.getAttribute('src')) {
        const src = el.getAttribute('src');
        if (!src || /^(data:|https?:|blob:|\/\/|#)/i.test(src)) return;
        let base = baseUrl;
        // Root-relative paths belong to the widget's own server (for example
        // the wallet on 127.0.0.1:3100), not to the board's origin.
        if (src.startsWith('/')) {
          const own = new URL(baseUrl);
          if (own.origin === window.location.origin) return;
          base = own.origin + '/';
        }
        const next = new URL(src, base).href;
        if (next !== src) el.setAttribute('src', next);
      }
    } catch (_) {}
  }

  // Replace hardcoded dark colours inside a widget with the white AKRA skin.
  // Neutral dark surfaces become white; light text on those surfaces becomes
  // ink. Saturated accent colours (blue buttons, status dots) stay as they are.
  function applyLightTheme(rootEl) {
    if (!rootEl || !rootEl.isConnected) return;
    const INK = 'rgb(29, 29, 31)';
    const LINE = '#e5e5e7';
    const parse = (s) => {
      const m = /rgba?\((\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,\s/]+([\d.]+))?\)/.exec(s || '');
      if (!m) return null;
      return { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] };
    };
    const lum = (c) => (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b) / 255;
    const sat = (c) => {
      const max = Math.max(c.r, c.g, c.b);
      const min = Math.min(c.r, c.g, c.b);
      return max === 0 ? 0 : (max - min) / max;
    };
    const rect = rootEl.getBoundingClientRect();
    const vw = rect.width || window.innerWidth || 900;
    const vh = rect.height || window.innerHeight || 600;
    const els = [rootEl, ...rootEl.querySelectorAll('*')];
    for (const el of els) {
      const tag = el.tagName;
      if (['SCRIPT', 'STYLE', 'LINK', 'META', 'IMG', 'CANVAS', 'VIDEO', 'AUDIO', 'SVG', 'PATH', 'IFRAME'].includes(tag)) continue;
      if (el.closest && el.closest('.metal-fx-root')) continue;
      const cs = getComputedStyle(el);
      const bg = parse(cs.backgroundColor);
      if (bg && bg.a > 0.35 && lum(bg) < 0.32 && sat(bg) < 0.25) {
        const r = el.getBoundingClientRect();
        const isBackdrop = bg.a < 0.85 && (cs.position === 'fixed' || cs.position === 'absolute')
          && r.width >= vw * 0.65 && r.height >= vh * 0.65;
        if (!isBackdrop) {
          el.style.setProperty('background-color', '#ffffff', 'important');
          if (cs.backgroundImage && cs.backgroundImage !== 'none') {
            el.style.setProperty('background-image', 'none', 'important');
          }
        }
      }
      // Effective background from the nearest ancestor with a solid fill.
      let eff = { r: 255, g: 255, b: 255, a: 1 };
      let anchor = el;
      while (anchor && anchor !== rootEl.parentElement) {
        const c = parse(getComputedStyle(anchor).backgroundColor);
        if (c && c.a > 0.5) { eff = c; break; }
        anchor = anchor.parentElement;
      }
      const fg = parse(cs.color);
      if (fg && lum(eff) > 0.6 && lum(fg) > 0.58 && fg.a > 0.3) {
        el.style.setProperty('color', INK, 'important');
      }
      for (const side of ['Top', 'Right', 'Bottom', 'Left']) {
        const bc = parse(cs['border' + side + 'Color']);
        const bw = parseFloat(cs['border' + side + 'Width']) || 0;
        if (bc && bw > 0 && bc.a > 0.2 && lum(bc) > 0.75) {
          el.style.setProperty('border-' + side.toLowerCase() + '-color', LINE, 'important');
        }
      }
    }
  }

  function prepareTree(root, state) {
    if (!root || !root.querySelectorAll) return;
    root.querySelectorAll('*').forEach((el) => {
      stripInlineAttrs(el, state);
      rewriteSrcSet(el, state.baseUrl);
    });
  }

  function loadDynamicScript(scriptEl, state) {
    const srcAttr = scriptEl.getAttribute('src');
    const src = srcAttr ? new URL(srcAttr, state.baseUrl).href : '';
    const type = String(scriptEl.getAttribute('type') || '').trim().toLowerCase();
    const isModule = type === 'module';
    const finish = (ok, err) => {
      if (state.destroyed) return;
      if (ok) {
        try { scriptEl.dispatchEvent(new Event('load')); } catch (_) {}
      } else {
        try { scriptEl.dispatchEvent(new Event('error')); } catch (_) {}
        state.reportError && state.reportError(err || new Error('Failed to load script ' + src));
      }
    };
    const runCode = async (code, url, inline) => {
      state.currentScript = makeCurrentScriptStub(url);
      try {
        if (isModule) await runModuleScript(code, url, state, inline);
        else runClassicCode(code, url, state);
      } finally { state.currentScript = null; }
    };
    if (src) {
      fetchText(src, false).then((code) => {
        // Fetch succeeded: any failure below is an execution error in the script.
        Promise.resolve().then(() => runCode(code, src, false)).then(() => finish(true)).catch((err) => {
          finish(false, err);
        });
      }, (fetchErr) => {
        // Cross-origin script without CORS headers (e.g. Whop checkout loader):
        // let the browser load it for real, then report load/error to the widget.
        let crossOrigin = false;
        try { crossOrigin = new URL(src, window.location.href).origin !== window.location.origin; } catch (_) {}
        if (crossOrigin) {
          try {
            state.dynamicNodes.push(scriptEl);
            scriptEl.addEventListener('error', () => {
              state.reportError && state.reportError(new Error('Failed to load script ' + src));
            });
            document.head.appendChild(scriptEl);
          } catch (injectErr) { finish(false, injectErr); }
          return;
        }
        finish(false, fetchErr);
      });
    } else {
      const code = scriptEl.textContent || '';
      Promise.resolve().then(() => runCode(code, state.baseUrl, true)).then(() => finish(true)).catch((err) => finish(false, err));
    }
    return scriptEl;
  }

  function loadDynamicLink(linkEl, state) {
    const hrefAttr = linkEl.getAttribute('href') || '';
    const href = new URL(hrefAttr, state.baseUrl).href;
    fetchText(href, false).then((css) => {
      if (state.destroyed) return;
      const style = document.createElement('style');
      style.setAttribute('data-nf-href', href);
      style.textContent = rewriteCss(css, href, state.baseUrl);
      state.shadow.appendChild(style);
      try { linkEl.dispatchEvent(new Event('load')); } catch (_) {}
    }).catch((err) => {
      try { linkEl.dispatchEvent(new Event('error')); } catch (_) {}
      state.reportError && state.reportError(err);
    });
    return linkEl;
  }

  function appendToContainer(state, target, node, kind, prepend, ref) {
    if (!node) return node;
    if (node.nodeType === 11) {
      const kids = Array.from(node.childNodes);
      kids.forEach((k) => appendToContainer(state, target, k, kind, prepend, ref));
      return node;
    }
    if (node.nodeType === 1) {
      const tag = node.tagName;
      if (tag === 'SCRIPT') {
        stripInlineAttrs(node, state);
        state.dynamicNodes.push(node);
        loadDynamicScript(node, state);
        return node;
      }
      if (tag === 'LINK') {
        const rel = String(node.getAttribute('rel') || '').toLowerCase();
        if (rel.split(/\s+/).includes('stylesheet')) {
          state.dynamicNodes.push(node);
          loadDynamicLink(node, state);
          return node;
        }
        state.dynamicNodes.push(node);
        return node;
      }
      if (tag === 'STYLE') {
        rewriteStyleElement(node, state);
        state.shadow.appendChild(node);
        return node;
      }
      prepareTree(node, state);
    }
    try {
      if (prepend) NATIVE_INSERT_BEFORE.call(target, node, target.firstChild);
      else if (ref) NATIVE_INSERT_BEFORE.call(target, node, ref);
      else NATIVE_APPEND_CHILD.call(target, node);
    } catch (err) { state.reportError && state.reportError(err); }
    return node;
  }

  function rewriteStyleElement(styleEl, state) {
    const css = styleEl.textContent || '';
    styleEl.textContent = rewriteCss(css, null, state.baseUrl);
  }

  /* ---------- script execution ---------- */
  function makeCurrentScriptStub(url, type) {
    const attrs = { src: url };
    if (type) attrs.type = type;
    return {
      src: url,
      tagName: 'SCRIPT',
      nodeName: 'SCRIPT',
      dataset: {},
      getAttribute(name) { return Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null; },
      hasAttribute(name) { return Object.prototype.hasOwnProperty.call(attrs, name); },
      getAttributeNames() { return Object.keys(attrs); },
    };
  }

  function makeImportFunction(state, importerUrl) {
    const importFn = async (spec) => {
      let specStr = String(spec);
      // First-party widgets live one folder deeper than the SDK file they import.
      let url;
      if (state.importMap && Object.prototype.hasOwnProperty.call(state.importMap, specStr)) {
        url = new URL(state.importMap[specStr], state.baseUrl).href;
      } else {
        // Relative specifiers resolve against the importing module, not the HTML page.
        const base = /^\.{1,2}\//.test(specStr) && importerUrl ? importerUrl : state.baseUrl;
        url = new URL(specStr, base).href;
        if (/\/sdk\/index\.js(?:[?#].*)?$/.test(url) && !/\/renderer\/widgets\/sdk\//.test(url)) {
          url = new URL('/renderer/widgets/sdk/index.js', window.location.origin).href;
        }
      }
      // Vite's dev client is a browser HMR runtime (sockets, overlays). The
      // modules only need its tiny helper API, so serve a local stub instead
      // of executing the client itself inside the widget.
      let pathname = '';
      try { pathname = new URL(url).pathname; } catch (_) {}
      if (pathname === '/@vite/client') {
        const hot = { data: {}, accept() {}, acceptExports() {}, dispose() {}, prune() {}, decline() {}, invalidate() {}, on() {}, off() {}, send() {} };
        return { ErrorOverlay: function () {}, createHotContext: () => hot, injectQuery: (u) => u, removeStyle() {}, updateStyle() {} };
      }
      // React Fast Refresh runtime. A Vite dev page imports it before the app
      // boot, so a missing module blocks the whole page. HMR does not apply to
      // a mounted widget, so a no-op runtime is enough.
      if (pathname === '/@react-refresh') {
        // Every hook the React plugin asks for, as a no-op. Vite's dev modules
        // call these at load time, so each one must exist.
        const noop = function () {};
        const runtime = {
          injectIntoGlobalHook: noop, register: noop, createSignatureFunctionForTransform: () => noop,
          setSignature: noop, getFamilyByType: () => '', refresh: noop,
          validateRefreshBoundaryAndEnqueueUpdate: noop, performReactRefresh: noop, scheduleRefresh: noop,
          setRefreshHandler: noop, getRefreshHandler: () => null,
          getRefreshReg: () => noop, getRefreshSig: () => noop, setRefreshReg: noop, setRefreshSig: noop,
        };
        return Object.assign({ default: runtime }, runtime);
      }
      if (state.moduleCache.has(url)) return state.moduleCache.get(url);
      const code = await fetchText(url, true);
      return runModuleCode(code, url, state);
    };
    return importFn;
  }

  // Load a built widget as a real ES module graph. Every file becomes a blob
  // module with its own prelude that binds the widget's document, window and
  // timers. Built apps have circular imports between page chunks, so the whole
  // graph is collected first and every specifier is rewritten to a bare id
  // registered in a document import map. The browser then resolves and
  // executes the graph with real cycles and live bindings instead of failing
  // on a relative specifier that cannot resolve against a blob URL.
  async function loadRealModuleGraph(entryUrl, state, fallbackCode, fallbackUrl) {
    const key = state.esmKey || (state.esmKey = 'nfw' + (++esmSeq));
    if (!state.esmUrls) state.esmUrls = new Set();
    const wp = state.windowProxy;
    ESM_SCOPES[key] = {
      document: state.documentProxy, window: wp, self: wp, globalThis: wp,
      location: state.locationProxy, history: state.historyProxy,
      localStorage: window.localStorage, sessionStorage: window.sessionStorage,
      fetch: wp.fetch, XMLHttpRequest: state.XMLHttpRequest || window.XMLHttpRequest,
      setTimeout: wp.setTimeout, setInterval: wp.setInterval,
      clearTimeout: wp.clearTimeout, clearInterval: wp.clearInterval,
      requestAnimationFrame: wp.requestAnimationFrame, cancelAnimationFrame: wp.cancelAnimationFrame,
      addEventListener: wp.addEventListener, removeEventListener: wp.removeEventListener,
      dispatchEvent: wp.dispatchEvent, postMessage: wp.postMessage, matchMedia: wp.matchMedia,
      EventSource: state.EventSource || window.EventSource,
    };

    const resolveSpecifier = (spec, fromUrl) => {
      if (/^(data:|blob:)/.test(spec)) return null;
      if (/^\.{0,2}\//.test(spec)) return new URL(spec, fromUrl).href;
      if (/^https?:/.test(spec)) return spec;
      if (state.importMap && Object.prototype.hasOwnProperty.call(state.importMap, spec)) {
        return new URL(state.importMap[spec], state.baseUrl).href;
      }
      return null;
    };

    // Collect every module first. A dependency already on the stack is a
    // cycle, not an error: its id is assigned once the whole graph is known.
    const modules = new Map();
    const visiting = new Set();
    async function collect(url) {
      if (modules.has(url) || visiting.has(url)) return;
      visiting.add(url);
      // An inline module has no file of its own; its URL is the page itself, so
      // use the script text passed by the caller instead of re-fetching HTML.
      const code = (url === entryUrl && fallbackCode != null) ? fallbackCode : await fetchText(url);
      const rawSpecs = [];
      code.replace(MODULE_SPECIFIER_RE, (m, head, quote, spec) => { rawSpecs.push(spec); return m; });
      code.replace(DYNAMIC_IMPORT_SPECIFIER_RE, (m, quote, spec) => { rawSpecs.push(spec); return m; });
      const specs = [];
      for (const spec of Array.from(new Set(rawSpecs))) {
        const target = resolveSpecifier(spec, url);
        if (target) specs.push({ spec, target });
      }
      modules.set(url, { code, specs });
      for (const { target } of specs) {
        if (visiting.has(target) || modules.has(target)) continue;
        try { await collect(target); } catch (_) {}
      }
      visiting.delete(url);
    }
    await collect(entryUrl);
    if (!modules.has(entryUrl)) throw new Error('could not load ' + entryUrl);

    const ids = new Map();
    let seq = 0;
    for (const url of modules.keys()) ids.set(url, '__nf_' + key + '_' + (seq++));
    const importsMap = {};
    for (const [url, mod] of modules) {
      let code = mod.code;
      for (const { spec, target } of mod.specs) {
        const id = ids.get(target);
        if (!id) continue;
        const esc = spec.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        code = code.replace(new RegExp('(["\'])' + esc + '\\1', 'g'), (_m, q) => q + id + q);
      }
      const sourceUrl = url.split('\n')[0].replace(/\s+/g, '%20');
      const blobUrl = URL.createObjectURL(new Blob([
        esmPrelude(key) + code + '\n//# sourceURL=' + sourceUrl,
      ], { type: 'text/javascript' }));
      state.esmUrls.add(blobUrl);
      importsMap[ids.get(url)] = blobUrl;
    }

    try {
      const importMap = document.createElement('script');
      importMap.type = 'importmap';
      importMap.textContent = JSON.stringify({ imports: importsMap });
      (document.head || document.documentElement).appendChild(importMap);
      await import(/* webpackIgnore: true */ ids.get(entryUrl));
      return true;
    } catch (error) {
      try { state.reportError(error); } catch (_) {}
      if (fallbackCode != null) {
        try { runClassicCode(fallbackCode, fallbackUrl, state); return true; } catch (_) {}
      }
      return false;
    }
  }

  // Try real ES module loading first; only use the older text transform when
  // the browser cannot run the graph (for example a circular import graph).
  async function runModuleScript(code, url, state, inline) {
    let ok = false;
    try { ok = await loadRealModuleGraph(url, state, inline ? code : null, url); } catch (_) { ok = false; }
    if (ok) return;
    if (code == null) { try { code = await fetchText(url); } catch (_) { code = ''; } }
    return runModuleCode(code, url, state);
  }

  async function runModuleCode(code, url, state) {
    if (state.moduleCache.has(url)) return state.moduleCache.get(url);
    const exportsObj = {};
    state.moduleCache.set(url, exportsObj);
    // A sourceURL keeps stack traces pointing at the widget's own module, so a
    // failure names the file instead of "eval at runModuleCode".
    const sourceUrl = String(url || '').split('\n')[0].replace(/\s+/g, '%20');
    // A production bundle is one self-contained file with no import statements
    // and a single export list at the end. Rewriting it with the module
    // transform damaged minified code, so run it as a classic script.
    const tail = code.slice(-4000);
    const isBundle = !/(^|[;}\n])\s*import\s*[\w*{'"$]/.test(code)
      && !/\bexport\s+default\b/.test(tail)
      && /\bexport\s*\{/.test(tail);
    if (isBundle) {
      const clean = code.replace(/\bexport\s*\{[^}]*\}\s*;?\s*$/, '');
      runClassicCode(clean + '\n//# sourceURL=' + sourceUrl, url, state);
      return exportsObj;
    }
    const transformed = transformModule(code, url) + '\n//# sourceURL=' + sourceUrl;
    const factory = new Function('__scope', '__nf_import__', '__exports',
      'with(__scope){ return (async function(){\n' + transformed + '\nreturn __exports;\n}).call(__scope.window); }');
    try {
      await factory(state.scopeProxy, makeImportFunction(state, url), exportsObj);
    } catch (error) {
      const err = new Error(String((error && error.message) || error) + ' [' + url + ']');
      err.cause = error;
      throw err;
    }
    return exportsObj;
  }

  function runClassicCode(code, url, state, extraSetup) {
    const names = findTopLevelNames(code);
    const exportsCode = names.length
      ? '\n;' + names.map((n) => 'try{__scope[' + JSON.stringify(n) + ']=' + n + '}catch(__e){}').join('') + '\n'
      : '';
    state.currentScript = makeCurrentScriptStub(url);
    // UMD bundles (e.g. xterm) check `define.amd` and register with an
    // already-loaded AMD loader (Monaco) instead of exposing their globals.
    // Temporarily hide the AMD flag while a classic script evaluates so UMD
    // libraries attach to the widget window as the widget expects.
    let amdHost = null;
    let hiddenAmd = null;
    const isMonacoScript = /monaco-editor/i.test(url || '');
    try {
      const d = state.overlay && state.overlay.define;
      if (!isMonacoScript && d && typeof d === 'function' && d.amd) { amdHost = d; hiddenAmd = d.amd; d.amd = undefined; }
    } catch (_) {}
    try {
      const factory = new Function('__scope',
        'with(__scope){ return (function(){\n' + code + exportsCode + '\n}).call(__scope.window); }');
      const result = factory(state.scopeProxy);
      if (result && typeof result.then === 'function') {
        result.catch((err) => { state.reportError && state.reportError(err); });
      }
      return result;
    } finally {
      state.currentScript = null;
      if (amdHost && hiddenAmd) { try { amdHost.amd = hiddenAmd; } catch (_) {} }
    }
  }

  function makeScopeProxy(state, windowProxy) {
    return new Proxy({}, {
      get(_t, prop) {
        if (prop === Symbol.unscopables) return undefined;
        if (prop === 'window' || prop === 'self' || prop === 'globalThis') return windowProxy;
        return windowProxy[prop];
      },
      set(_t, prop, value) { windowProxy[prop] = value; return true; },
      has(_t, prop) {
        // Internal wrapper names must resolve to the real function scope, not
        // to properties on the virtual window.
        return !(prop === '__scope' || prop === '__nf_import__' || prop === '__exports' || prop === '__e');
      },
      deleteProperty(_t, prop) { delete state.overlay[prop]; return true; },
    });
  }

  /* ---------- mount ---------- */
  async function mount(frameEl, opts) {
    unmount(frameEl);
    const state = createState(frameEl, opts || {});
    HOSTS.set(frameEl, state);

    let shadow = frameEl.shadowRoot;
    if (!shadow) shadow = frameEl.attachShadow({ mode: 'open' });
    shadow.innerHTML = '';
    state.shadow = shadow;
    // The board's window-level wheel handler pans/zooms the canvas for every
    // wheel event that reaches it. Wheel events are composed, so scrolling a
    // widget (settings lists, model pickers, chats) would otherwise leave the
    // widget in place and move the board instead. Keep them inside the shadow
    // tree so the browser's normal scroll runs.
    if (!frameEl.__akraWheelGuard) {
      const guard = (event) => { event.stopPropagation(); };
      frameEl.__akraWheelGuard = guard;
      shadow.addEventListener('wheel', guard, { passive: true });
    }

    const baseStyle = document.createElement('style');
    baseStyle.setAttribute('data-nf-base', '1');
    baseStyle.textContent = [
      ':host{all:initial;display:block;position:relative;width:100%;height:100%;overflow:hidden;contain:layout paint;}',
      '.w-root{position:relative;width:100%;height:100%;overflow:hidden;contain:layout paint;}',
      '.w-body{width:100%;min-height:100%;margin:0;}',
      '.w-root.nf-fill > .w-body{height:100%;min-height:0;}',
      '.w-head{display:none;}',
    ].join('\n');
    shadow.appendChild(baseStyle);

    const rootEl = document.createElement('div');
    rootEl.className = 'w-root';
    const bodyEl = document.createElement('div');
    bodyEl.className = 'w-body';
    const headEl = document.createElement('div');
    headEl.className = 'w-head';
    rootEl.appendChild(headEl);
    rootEl.appendChild(bodyEl);
    shadow.appendChild(rootEl);
    state.rootEl = rootEl;
    state.bodyEl = bodyEl;
    state.headEl = headEl;

    const windowProxy = makeProxies(state);
    state.scopeProxy = makeScopeProxy(state, windowProxy);

    // The board reuses frame.contentWindow === source to identify messages.
    try {
      Object.defineProperty(frameEl, 'contentWindow', {
        configurable: true,
        get() { return state.windowProxy; },
      });
    } catch (_) {}
    try {
      frameEl.contentWindow = windowProxy;
    } catch (_) {}

    let htmlText = '';
    if (opts && typeof opts.html === 'string') {
      htmlText = opts.html;
      if (opts.baseUrl) {
        try { state.baseUrl = new URL(opts.baseUrl, window.location.href).href; } catch (_) {}
      }
    } else {
      try {
        htmlText = await fetchText(state.baseUrl, false);
      } catch (err) {
        if (!state.destroyed) {
          state.reportError(err);
          throw err;
        }
        return;
      }
    }
    if (state.destroyed) return;

    const parsed = new DOMParser().parseFromString(htmlText, 'text/html');
    if (parsed.title) state.title = parsed.title;
    // Apply html/body attributes from the widget document.
    const htmlEl = parsed.documentElement;
    const bodySource = parsed.body;
    if (htmlEl) {
      Array.from(htmlEl.attributes || []).forEach((a) => {
        if (a.name === 'class') {
          a.value.split(/\s+/).filter(Boolean).forEach((c) => rootEl.classList.add(c));
        } else if (a.name === 'style') {
          rootEl.style.cssText += a.value;
        } else if (a.name.startsWith('data-')) {
          rootEl.setAttribute(a.name, a.value);
        }
      });
    }
    if (bodySource) {
      Array.from(bodySource.attributes || []).forEach((a) => {
        if (a.name === 'class') {
          a.value.split(/\s+/).filter(Boolean).forEach((c) => bodyEl.classList.add(c));
        } else if (a.name === 'style') {
          bodyEl.style.cssText += a.value;
        } else if (a.name.startsWith('data-')) {
          bodyEl.setAttribute(a.name, a.value);
        }
      });
    }

    // Import map for widgets that declare one.
    parsed.querySelectorAll('script[type="importmap"]').forEach((im) => {
      try {
        const json = JSON.parse(im.textContent || '{}');
        if (json && json.imports) Object.assign(state.importMap, json.imports);
      } catch (_) {}
    });

    // Initial stylesheets in document order.
    const styleNodes = Array.from(parsed.querySelectorAll('style, link[rel~="stylesheet"]'));
    for (const node of styleNodes) {
      if (state.destroyed) return;
      if (node.tagName === 'STYLE') {
        const style = document.createElement('style');
        if (node.getAttribute('media')) style.setAttribute('media', node.getAttribute('media'));
        style.textContent = rewriteCss(node.textContent || '', null, state.baseUrl);
        shadow.appendChild(style);
      } else if (node.tagName === 'LINK') {
        const hrefAttr = node.getAttribute('href') || '';
        if (!hrefAttr) continue;
        const href = new URL(hrefAttr, state.baseUrl).href;
        try {
          const css = await fetchText(href, false);
          if (state.destroyed) return;
          const style = document.createElement('style');
          style.setAttribute('data-nf-href', href);
          style.textContent = rewriteCss(css, href, state.baseUrl);
          shadow.appendChild(style);
        } catch (err) {
          state.reportError(err);
        }
      }
    }

    // One universal AKRA theme and square corners for AKRA's own widgets.
    // OpenMausBot keeps its own repo theme, radius, colours and header.
    if (state.widgetId !== 'argon') {
    const akraTheme = document.createElement('style');
    akraTheme.setAttribute('data-akra-theme', '1');
    akraTheme.textContent = [
      ':host{--akra-canvas:#ffffff;--akra-surface:#ffffff;--akra-surface-2:#fafafa;--akra-surface-3:#f2f2f3;',
      '--akra-ink:#1d1d1f;--akra-ink-soft:#515154;--akra-muted:#86868b;--akra-line:rgba(0,0,0,0.10);',
      '--akra-line-soft:rgba(0,0,0,0.06);--akra-line-strong:rgba(0,0,0,0.18);--akra-accent:#007aff;',
      '--akra-accent-ink:#ffffff;--akra-accent-soft:#eaf3ff;--akra-focus:#007aff;--akra-danger:#d70015;--akra-warn:#b25000;--akra-ok:#248a3d;',
      '--akra-radius:0px;--akra-radius-pill:0px;--akra-font:-apple-system,BlinkMacSystemFont,"SF Pro Text","Helvetica Neue",Helvetica,Arial,sans-serif;',
      '--akra-mono:ui-monospace,"SF Mono",SFMono-Regular,Menlo,monospace;',
      '--bg:#ffffff;--bg-soft:#fafafa;--win:#ffffff;--paper:#ffffff;--paper-2:#fafafa;--panel:#ffffff;--card:#ffffff;',
      '--surface:#ffffff;--surface-2:#fafafa;--ink:#1d1d1f;--ink-2:#515154;--ink-soft:#515154;--muted:#86868b;',
      '--text:#1d1d1f;--text-soft:#515154;--line:#e5e5e7;--line-soft:#f0f0f2;--line-strong:#d2d2d7;--border:#e5e5e7;',
      '--accent:#007aff;--accent-deep:#0062cc;--accent-soft:#eaf3ff;--lime:#007aff;--radius:0px;--bg-elev:#ffffff;--glass:#ffffff;color-scheme:light;}',
      'html{--akra-canvas:#ffffff;--akra-surface:#ffffff;--akra-surface-2:#fafafa;--akra-surface-3:#f2f2f3;--akra-ink:#1d1d1f;--akra-ink-soft:#515154;--akra-muted:#86868b;--akra-line:rgba(0,0,0,0.10);--akra-line-soft:rgba(0,0,0,0.06);--akra-line-strong:rgba(0,0,0,0.18);--akra-accent:#007aff;--akra-accent-ink:#ffffff;--akra-focus:#007aff;--text:#1d1d1f;--bg:#ffffff;--line:#e5e5e7;--muted:#86868b;--accent:#007aff;color-scheme:light !important;}',
      ':host,:host *:not(#akra#akra#akra):not(.metal-fx-root):not(.metal-fx-canvas):not(.metal-fx-inner),',
      ':host *:not(#akra#akra#akra):not(.metal-fx-root):not(.metal-fx-canvas):not(.metal-fx-inner)::before,',
      ':host *:not(#akra#akra#akra):not(.metal-fx-root):not(.metal-fx-canvas):not(.metal-fx-inner)::after{border-radius:0 !important;}',
      'html,body,.w-root,.w-body{font-family:var(--akra-font);-webkit-font-smoothing:antialiased;background:#ffffff !important;color:#1d1d1f !important;}',
      'button{font-family:inherit;}',
      'input,textarea,select{background-color:#ffffff;color:#1d1d1f;border-color:#d2d2d7;}',
      '::selection{background:#eaf3ff;color:#1d1d1f;}',
    ].join('\n');
    shadow.appendChild(akraTheme);
    }

    // Mount body content without script tags.
    const fragment = document.createDocumentFragment();
    Array.from(bodySource.childNodes).forEach((child) => {
      if (child.nodeType === 1 && (child.tagName === 'SCRIPT')) return;
      fragment.appendChild(document.importNode(child, true));
    });
    rootEl.classList.add('nf-root');
    if (opts && opts.fill) rootEl.classList.add('nf-fill');
    bodyEl.appendChild(fragment);
    // Remove any script elements nested inside body content just in case.
    bodyEl.querySelectorAll('script').forEach((s) => s.remove());
    prepareTree(bodyEl, state);
    prepareTree(rootEl, state);

    // Execute initial scripts in document order.
    const scripts = Array.from(parsed.querySelectorAll('script'));
    for (const script of scripts) {
      if (state.destroyed) return;
      const type = String(script.getAttribute('type') || '').trim().toLowerCase();
      if (type === 'importmap') continue;
      if (type && !['text/javascript', 'application/javascript', 'module', 'text/ecmascript', 'application/ecmascript'].includes(type)) continue;
      const srcAttr = script.getAttribute('src');
      const src = srcAttr ? new URL(srcAttr, state.baseUrl).href : state.baseUrl;
      try {
        let code = script.textContent || '';
        if (srcAttr) code = await fetchText(src, true);
        if (state.destroyed) return;
        state.currentScript = makeCurrentScriptStub(src, type);
        try {
          if (type === 'module') {
            await runModuleScript(code, src, state, !srcAttr);
          } else {
            runClassicCode(code, src, state);
          }
        } finally {
          state.currentScript = null;
        }
      } catch (err) {
        state.reportError(err);
      }
    }
    if (state.destroyed) return;

    // Bind inline handlers now that top-level functions exist.
    bindAllInline(rootEl, state);

    // Universal light skin: turn any hardcoded dark colours inside the widget
    // into the white AKRA palette, now and when the widget renders new nodes.
    const lighten = () => { if (!state.destroyed) applyLightTheme(rootEl); };
    lighten();
    try {
      let lightTimer = 0;
      const lightObserver = new MutationObserver(() => {
        clearTimeout(lightTimer);
        lightTimer = setTimeout(lighten, 180);
      });
      lightObserver.observe(rootEl, { childList: true, subtree: true });
    } catch (_) {}

    // Observe dynamically inserted inline handlers.
    try {
      state.observer = new MutationObserver((mutations) => {
        for (const m of mutations) {
          if (m.type === 'attributes' && m.attributeName && INLINE_EVENT_RE.test(m.attributeName)) {
            stripInlineAttrs(m.target, state);
          } else if (m.type === 'attributes' && m.attributeName === 'src') {
            rewriteSrcSet(m.target, state.baseUrl);
          } else if (m.type === 'childList') {
            m.addedNodes.forEach((node) => {
              if (node.nodeType === 1) {
                stripInlineAttrs(node, state);
                rewriteSrcSet(node, state.baseUrl);
                if (node.querySelectorAll) node.querySelectorAll('*').forEach((el) => { stripInlineAttrs(el, state); rewriteSrcSet(el, state.baseUrl); });
              }
            });
          }
        }
      });
      state.observer.observe(rootEl, { childList: true, subtree: true, attributes: true, attributeFilter: ['src', 'onclick', 'onerror', 'onload', 'oninput', 'onchange', 'onsubmit', 'onkeydown', 'onkeyup', 'onmousedown', 'onmouseup', 'onmouseover', 'onmouseout', 'onfocus', 'onblur', 'onpointerdown', 'onpointerup', 'onpointermove', 'onwheel', 'onscroll', 'ondragstart', 'ondragover', 'ondrop', 'ondragleave', 'ondragend'] });
    } catch (_) {}

    // Complete the document lifecycle.
    state.readyState = 'interactive';
    state.dispatchSyntheticDoc('readystatechange');
    state.readyState = 'complete';
    state.dispatchSyntheticDoc('DOMContentLoaded');
    state.dispatchSyntheticDoc('readystatechange');
    state.dispatchSyntheticDoc('load');
    // Window onload handlers, if any.
    if (typeof state.overlay.onload === 'function') {
      try { state.overlay.onload.call(windowProxy, new Event('load')); } catch (err) { state.reportError(err); }
    }
    // Let the board's account sync reach this widget.
    try { window.__argonAuth && typeof window.__argonAuth.syncWidgets === 'function' && window.__argonAuth.syncWidgets(true); } catch (_) {}
    if (opts && typeof opts.onReady === 'function') {
      try { opts.onReady(frameEl, state); } catch (_) {}
    }
    try { frameEl.dispatchEvent(new CustomEvent('akra:native-ready', { detail: { widgetId: state.widgetId } })); } catch (_) {}
    return state;
  }

  // Stop the timers, animation frames and CSS animations of a mounted UI.
  // The page stays in place, so a resume loses nothing.
  function pause(state) {
    if (!state || state.paused) return;
    state.paused = true;
    try {
      const style = realDoc.createElement('style');
      style.setAttribute('data-akra-pause', '1');
      style.textContent = '*,*::before,*::after{animation-play-state:paused !important;transition:none !important}';
      if (state.rootEl) state.rootEl.appendChild(style);
    } catch (_) {}
  }

  function resume(state) {
    if (!state || !state.paused) return;
    state.paused = false;
    try {
      if (state.rootEl) state.rootEl.querySelectorAll('style[data-akra-pause]').forEach((n) => n.remove());
    } catch (_) {}
    const queued = state.replay;
    state.replay = new Set();
    queued.forEach((fn) => { try { fn(); } catch (_) {} });
    if (state.recentRaf) {
      const fn = state.recentRaf;
      state.recentRaf = null;
      trackedRaf(fn);
    }
  }

  function pauseAll() { HOSTS.forEach((state) => pause(state)); }
  function resumeAll() { HOSTS.forEach((state) => resume(state)); }

  function unmount(frameEl) {
    const state = HOSTS.get(frameEl);
    if (!state) return;
    cleanupState(state);
    HOSTS.delete(frameEl);
    try { delete frameEl.contentWindow; } catch (_) { try { frameEl.contentWindow = undefined; } catch (__) {} }
    try { if (frameEl.shadowRoot) frameEl.shadowRoot.innerHTML = ''; } catch (_) {}
  }

  function get(frameEl) { return HOSTS.get(frameEl) || null; }

  // Mark inline attributes before the browser compiles them when possible.
  window.NF = window.NF || {};
  function mountHtml(frameEl, html, opts) {
    return mount(frameEl, Object.assign({}, opts || {}, { html: String(html == null ? '' : html) }));
  }
  window.NF.NativeWidgetHost = { mount, mountHtml, unmount, get, stateOf, pause, resume, pauseAll, resumeAll };
})();
