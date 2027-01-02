"use strict";
(() => {
  // renderer/board-react/native-widget-host.js
  (function() {
    "use strict";
    const HOSTS = /* @__PURE__ */ new WeakMap();
    const SOURCE_CACHE = /* @__PURE__ */ new Map();
    const HEAD_TAGS = { SCRIPT: 1, LINK: 1, STYLE: 1 };
    const INLINE_EVENT_RE = /^on[a-z]+$/i;
    const NATIVE_APPEND_CHILD = Node.prototype.appendChild;
    const NATIVE_INSERT_BEFORE = Node.prototype.insertBefore;
    const ESM_SCOPES = window.__NF_ESM_SCOPES__ = window.__NF_ESM_SCOPES__ || /* @__PURE__ */ Object.create(null);
    let esmSeq = 0;
    const MODULE_SPECIFIER_RE = /(^|[;}\n])\s*(?:import|export)(?:\s*[^;()]*?\bfrom)?\s*(['"])([^'"\n]+)\2/g;
    const DYNAMIC_IMPORT_SPECIFIER_RE = /(?<![.\w$])import\s*\(\s*(['"])([^'"\n]+)\1\s*\)/g;
    function esmPrelude(key) {
      const names = [
        "document",
        "window",
        "self",
        "globalThis",
        "location",
        "history",
        "localStorage",
        "sessionStorage",
        "fetch",
        "XMLHttpRequest",
        "setTimeout",
        "setInterval",
        "clearTimeout",
        "clearInterval",
        "requestAnimationFrame",
        "cancelAnimationFrame",
        "addEventListener",
        "removeEventListener",
        "dispatchEvent",
        "postMessage",
        "matchMedia",
        "EventSource"
      ];
      const decl = names.map((n) => `const ${n}=__s.${n};`).join(" ");
      return `const __s=new Function('return globalThis')().__NF_ESM_SCOPES__[${JSON.stringify(key)}];` + decl + "\n";
    }
    function realFetch(url, init) {
      return window.fetch.call(window, url, init);
    }
    async function fetchText(url, cache) {
      if (cache !== false && SOURCE_CACHE.has(url)) return SOURCE_CACHE.get(url);
      const res = await realFetch(url, { cache: "no-cache" });
      if (!res.ok) throw new Error("HTTP " + res.status + " for " + url);
      const text = await res.text();
      if (cache !== false) SOURCE_CACHE.set(url, text);
      return text;
    }
    function dispatchCustom(target, type, detail) {
      try {
        target.dispatchEvent(new CustomEvent(type, { detail }));
      } catch (_) {
      }
    }
    function splitCssTokens(css) {
      let out = "";
      let i = 0;
      while (i < css.length) {
        const c = css[i];
        const n = css[i + 1];
        if (c === "/" && n === "*") {
          const end = css.indexOf("*/", i + 2);
          const stop = end < 0 ? css.length : end + 2;
          out += " ".repeat(stop - i);
          i = stop;
          continue;
        }
        if (c === '"' || c === "'") {
          let j = i + 1;
          while (j < css.length) {
            if (css[j] === "\\") {
              j += 2;
              continue;
            }
            if (css[j] === c) {
              j += 1;
              break;
            }
            j += 1;
          }
          out += " ".repeat(j - i);
          i = j;
          continue;
        }
        out += c;
        i += 1;
      }
      return out;
    }
    function rewriteSelector(selector) {
      return selector.replace(/(^|[\s>+~,(])(?:html|:root)(?=$|[\s>+~,.#:[\]()])/g, "$1.w-root").replace(/(^|[\s>+~,(])body(?=$|[\s>+~,.#:[\]()])/g, "$1.w-body");
    }
    function convertUnits(css, cssUrl, baseUrl) {
      let out = "";
      let i = 0;
      const isStringStart = (c) => c === '"' || c === "'";
      while (i < css.length) {
        const c = css[i];
        const n = css[i + 1];
        if (c === "/" && n === "*") {
          const end = css.indexOf("*/", i + 2);
          const stop = end < 0 ? css.length : end + 2;
          out += css.slice(i, stop);
          i = stop;
          continue;
        }
        if (isStringStart(c)) {
          let j = i + 1;
          while (j < css.length) {
            if (css[j] === "\\") {
              j += 2;
              continue;
            }
            if (css[j] === c) {
              j += 1;
              break;
            }
            j += 1;
          }
          out += css.slice(i, j);
          i = j;
          continue;
        }
        if ((c === "u" || c === "U") && css.slice(i, i + 4).toLowerCase() === "url(") {
          const end = css.indexOf(")", i + 4);
          if (end > 0) {
            const raw = css.slice(i, end + 1);
            const inner = css.slice(i + 4, end).trim().replace(/^['"]|['"]$/g, "");
            if (inner && !/^(data:|https?:|#|\/\/|\/)/i.test(inner) && /\.(png|jpe?g|gif|svg|webp|woff2?|ttf|otf|eot|mp3|wav|ogg|mp4|webm)(\?|#|$)/i.test(inner)) {
              try {
                const abs = new URL(inner, cssUrl || baseUrl).href;
                out += 'url("' + abs + '")';
              } catch (_) {
                out += raw;
              }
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
          out += m[1] + "%";
          i += m[0].length;
          continue;
        }
        out += c;
        i += 1;
      }
      return out;
    }
    function rewriteCssBlock(css, cssUrl, baseUrl, mode) {
      let out = "";
      let i = 0;
      let preludeStart = 0;
      let depth = 0;
      let state = "prelude";
      const n = css.length;
      function findBlockEnd(start) {
        let d = 0;
        let j = start;
        while (j < n) {
          if (css[j] === "/" && css[j + 1] === "*") {
            const e = css.indexOf("*/", j + 2);
            j = e < 0 ? n : e + 2;
            continue;
          }
          const ch = css[j];
          if (ch === '"' || ch === "'") {
            let k = j + 1;
            while (k < n) {
              if (css[k] === "\\") {
                k += 2;
                continue;
              }
              if (css[k] === ch) {
                k += 1;
                break;
              }
              k += 1;
            }
            j = k;
            continue;
          }
          if (ch === "{") d += 1;
          else if (ch === "}") {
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
        if (c === "/" && c2 === "*") {
          const e = css.indexOf("*/", i + 2);
          const stop = e < 0 ? n : e + 2;
          out += css.slice(i, stop);
          i = stop;
          preludeStart = i;
          continue;
        }
        if (state === "prelude") {
          if (c === '"' || c === "'") {
            let j = i + 1;
            while (j < n) {
              if (css[j] === "\\") {
                j += 2;
                continue;
              }
              if (css[j] === c) {
                j += 1;
                break;
              }
              j += 1;
            }
            out += css.slice(i, j);
            i = j;
            continue;
          }
          if (c === "{") {
            const prelude = out.slice(preludeStart);
            const trimmed = prelude.trim();
            const lower = trimmed.toLowerCase();
            if (lower.startsWith("@") && !/^@(media|supports|container|layer|document|scope|starting-style)\b/.test(lower)) {
              out += "{";
              i += 1;
              const end2 = findBlockEnd(i - 1);
              const body2 = css.slice(i, end2 - 1);
              out += convertUnits(body2, cssUrl, baseUrl) + "}";
              i = end2;
              preludeStart = out.length;
              continue;
            }
            if (lower.startsWith("@")) {
              out = out.slice(0, preludeStart) + prelude + "{";
              i += 1;
              preludeStart = out.length;
              depth += 1;
              continue;
            }
            out = out.slice(0, preludeStart) + rewriteSelector(prelude) + "{";
            i += 1;
            const end = findBlockEnd(i - 1);
            const body = css.slice(i, end - 1);
            out += convertUnits(body, cssUrl, baseUrl) + "}";
            i = end;
            preludeStart = out.length;
            continue;
          }
          if (c === "}") {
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
    function findTopLevelNames(code) {
      const names = [];
      const seen = /* @__PURE__ */ new Set();
      let i = 0;
      let depth = 0;
      let lastSig = "";
      const n = code.length;
      const isIdStart = (c) => /[A-Za-z_$]/.test(c);
      const isId = (c) => /[A-Za-z0-9_$]/.test(c);
      function add(name) {
        if (name && !seen.has(name)) {
          seen.add(name);
          names.push(name);
        }
      }
      function regexAllowed() {
        if (!lastSig) return true;
        if (/[)\]}]/.test(lastSig)) return false;
        if (/^[A-Za-z_$][\w$]*$/.test(lastSig)) {
          return /^(return|case|typeof|instanceof|in|of|new|delete|void|throw|do|else|yield|await)$/.test(lastSig);
        }
        return true;
      }
      function skipTemplate(pos) {
        let j = pos;
        while (j < n) {
          const ch = code[j];
          if (ch === "\\") {
            j += 2;
            continue;
          }
          if (ch === "`") return j + 1;
          if (ch === "$" && code[j + 1] === "{") {
            j += 2;
            let brace = 1;
            while (j < n && brace > 0) {
              const c2 = code[j];
              if (c2 === "\\") {
                j += 2;
                continue;
              }
              if (c2 === '"' || c2 === "'") {
                const q = c2;
                j += 1;
                while (j < n) {
                  if (code[j] === "\\") {
                    j += 2;
                    continue;
                  }
                  if (code[j] === q) {
                    j += 1;
                    break;
                  }
                  j += 1;
                }
                continue;
              }
              if (c2 === "`") {
                j = skipTemplate(j + 1);
                continue;
              }
              if (c2 === "{") brace += 1;
              else if (c2 === "}") brace -= 1;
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
          if (ch === "\\") {
            j += 2;
            continue;
          }
          if (ch === "\n") return j;
          if (ch === "[") inClass = true;
          else if (ch === "]") inClass = false;
          else if (ch === "/" && !inClass) {
            j += 1;
            while (j < n && /[a-z]/i.test(code[j])) j += 1;
            return j;
          }
          j += 1;
        }
        return j;
      }
      while (i < n) {
        const c = code[i];
        const c2 = code[i + 1];
        if (c === " " || c === "	" || c === "\r" || c === "\n") {
          i += 1;
          continue;
        }
        if (c === "/" && c2 === "/") {
          const e = code.indexOf("\n", i + 2);
          i = e < 0 ? n : e;
          continue;
        }
        if (c === "/" && c2 === "*") {
          const e = code.indexOf("*/", i + 2);
          i = e < 0 ? n : e + 2;
          continue;
        }
        if (c === '"' || c === "'") {
          let j = i + 1;
          while (j < n) {
            if (code[j] === "\\") {
              j += 2;
              continue;
            }
            if (code[j] === c) {
              j += 1;
              break;
            }
            j += 1;
          }
          i = j;
          lastSig = '"';
          continue;
        }
        if (c === "`") {
          i = skipTemplate(i + 1);
          lastSig = '"';
          continue;
        }
        if (c === "/" && regexAllowed()) {
          i = skipRegex(i);
          lastSig = '"';
          continue;
        }
        if (c === "{" || c === "(" || c === "[") {
          depth += 1;
          lastSig = c;
          i += 1;
          continue;
        }
        if (c === "}" || c === ")" || c === "]") {
          depth = Math.max(0, depth - 1);
          lastSig = c;
          i += 1;
          continue;
        }
        if (isIdStart(c) && (i === 0 || !isId(code[i - 1]))) {
          if (depth === 0) {
            const tail = code.slice(i);
            let m = tail.match(/^(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)/);
            if (m) {
              add(m[1]);
              i += m[0].length;
              lastSig = "function";
              continue;
            }
            m = tail.match(/^class\s+([A-Za-z_$][\w$]*)/);
            if (m) {
              add(m[1]);
              i += m[0].length;
              lastSig = "class";
              continue;
            }
            m = tail.match(/^(?:var|let|const)\s+([A-Za-z_$][\w$]*)/);
            if (m) {
              add(m[1]);
              let j = i + m[0].length;
              let d = 0;
              while (j < n) {
                const ch = code[j];
                if (ch === '"' || ch === "'" || ch === "`") {
                  j += 1;
                  while (j < n) {
                    if (code[j] === "\\") {
                      j += 2;
                      continue;
                    }
                    if (code[j] === ch) {
                      j += 1;
                      break;
                    }
                    j += 1;
                  }
                  continue;
                }
                if (ch === "/" && code[j + 1] === "/") {
                  const e = code.indexOf("\n", j + 2);
                  j = e < 0 ? n : e + 1;
                  continue;
                }
                if (ch === "/" && code[j + 1] === "*") {
                  const e = code.indexOf("*/", j + 2);
                  j = e < 0 ? n : e + 2;
                  continue;
                }
                if (ch === "(" || ch === "[" || ch === "{") {
                  d += 1;
                  j += 1;
                  continue;
                }
                if (ch === ")" || ch === "]" || ch === "}") {
                  if (d === 0) break;
                  d -= 1;
                  j += 1;
                  continue;
                }
                if (d === 0 && ch === ";") {
                  j += 1;
                  break;
                }
                if (d === 0 && ch === ",") {
                  const mm = code.slice(j + 1).match(/^\s*([A-Za-z_$][\w$]*)/);
                  if (mm) add(mm[1]);
                  j += 1;
                  continue;
                }
                if (d === 0 && ch === "\n") {
                  const before = code[j - 1];
                  if (before !== "," && before !== "=" && before !== "(" && before !== "[" && before !== "{" && before !== "+" && before !== "-" && before !== "&" && before !== "|") {
                    j += 1;
                    break;
                  }
                }
                j += 1;
              }
              i = j;
              lastSig = "value";
              continue;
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
    function parseSpecList(list) {
      return list.split(",").map((part) => part.trim()).filter(Boolean).map((part) => {
        const m = part.match(/^([A-Za-z_$][\w$]*|\*|"[^"]+"|'[^']+')(?:\s+as\s+([A-Za-z_$][\w$]*))?$/);
        if (!m) return null;
        return { local: m[1].replace(/^['"]|['"]$/g, ""), exported: (m[2] || m[1]).replace(/^['"]|['"]$/g, "") };
      }).filter(Boolean);
    }
    function codeRanges(code) {
      const ranges = [];
      const n = code.length;
      let i = 0;
      let start = 0;
      let lastSig = "";
      let prevWord = "";
      const push = (a, b) => {
        if (b > a) ranges.push([a, b]);
      };
      const skipQuoted = (j, q) => {
        j += 1;
        while (j < n) {
          const c = code[j];
          if (c === "\\") {
            j += 2;
            continue;
          }
          if (c === q) return j + 1;
          j += 1;
        }
        return n;
      };
      const skipTemplate = (j) => {
        while (j < n) {
          const c = code[j];
          if (c === "\\") {
            j += 2;
            continue;
          }
          if (c === "`") return j + 1;
          if (c === "$" && code[j + 1] === "{") {
            j += 2;
            let depth = 1;
            while (j < n && depth > 0) {
              const ch = code[j];
              if (ch === "\\") {
                j += 2;
                continue;
              }
              if (ch === '"' || ch === "'") {
                j = skipQuoted(j, ch);
                continue;
              }
              if (ch === "`") {
                j = skipTemplate(j + 1);
                continue;
              }
              if (ch === "/" && code[j + 1] === "/") {
                while (j < n && code[j] !== "\n") j += 1;
                continue;
              }
              if (ch === "/" && code[j + 1] === "*") {
                const e = code.indexOf("*/", j + 2);
                j = e < 0 ? n : e + 2;
                continue;
              }
              if (ch === "{") depth += 1;
              else if (ch === "}") depth -= 1;
              j += 1;
            }
            continue;
          }
          j += 1;
        }
        return n;
      };
      const regexWords = ["return", "typeof", "instanceof", "in", "of", "new", "delete", "void", "throw", "case", "do", "else", "yield", "await"];
      while (i < n) {
        const c = code[i];
        if (c === '"' || c === "'") {
          push(start, i);
          i = skipQuoted(i, c);
          start = i;
          lastSig = "v";
          prevWord = "";
          continue;
        }
        if (c === "`") {
          push(start, i);
          i = skipTemplate(i + 1);
          start = i;
          lastSig = "v";
          prevWord = "";
          continue;
        }
        if (c === "/" && code[i + 1] === "/") {
          push(start, i);
          i += 2;
          while (i < n && code[i] !== "\n") i += 1;
          start = i;
          continue;
        }
        if (c === "/" && code[i + 1] === "*") {
          push(start, i);
          const e = code.indexOf("*/", i + 2);
          i = e < 0 ? n : e + 2;
          start = i;
          continue;
        }
        if (c === "/") {
          const isRegex = !lastSig || "([{=,:;!&|?+-*%^~<>".includes(lastSig) || regexWords.includes(prevWord);
          if (isRegex) {
            push(start, i);
            let j = i + 1;
            let inClass = false;
            while (j < n) {
              const ch = code[j];
              if (ch === "\\") {
                j += 2;
                continue;
              }
              if (ch === "[") inClass = true;
              else if (ch === "]") inClass = false;
              else if (ch === "/" && !inClass) {
                j += 1;
                break;
              } else if (ch === "\n") break;
              j += 1;
            }
            while (j < n && /[a-z]/i.test(code[j])) j += 1;
            i = j;
            start = i;
            lastSig = "v";
            prevWord = "";
            continue;
          }
        }
        if (/[A-Za-z_$]/.test(c)) {
          let j = i + 1;
          while (j < n && /[\w$]/.test(code[j])) j += 1;
          prevWord = code.slice(i, j);
          lastSig = "w";
          i = j;
          continue;
        }
        if (c === " " || c === "	" || c === "\n" || c === "\r") {
          i += 1;
          continue;
        }
        lastSig = c;
        prevWord = "";
        i += 1;
      }
      push(start, n);
      return ranges;
    }
    function replaceInCode(text, re, replacer) {
      if (!re.global) throw new Error("replaceInCode needs a global regex");
      const ranges = codeRanges(text);
      let idx = 0;
      const inCode = (offset) => {
        while (idx < ranges.length && ranges[idx][1] <= offset) idx += 1;
        return idx < ranges.length && ranges[idx][0] <= offset && offset < ranges[idx][1];
      };
      return text.replace(re, (...args) => {
        const offset = args[args.length - 2];
        if (typeof offset !== "number" || !inCode(offset)) return args[0];
        return replacer(...args);
      });
    }
    function transformModule(code, baseUrl) {
      let out = code;
      const exportedNames = [];
      const seenExports = /* @__PURE__ */ new Set();
      function addExport(name) {
        if (name && !seenExports.has(name)) {
          seenExports.add(name);
          exportedNames.push(name);
        }
      }
      const imp = "__nf_import__";
      let re;
      out = replaceInCode(out, /(?<![.\w$])import\s*\(/g, () => imp + "(");
      re = /(?<![\w$])export\s*\{([^}]*)\}\s*from\s*(['"])([^'"]+)\2\s*;?/g;
      out = replaceInCode(out, re, (_m, list, _q, spec) => {
        const items = parseSpecList(list);
        const tmp = "__nf_re_" + Math.random().toString(36).slice(2);
        return "const " + tmp + " = await " + imp + "(" + JSON.stringify(spec) + ");\n" + items.map((it) => "__exports[" + JSON.stringify(it.exported) + "] = " + tmp + "[" + JSON.stringify(it.local) + "];").join("\n");
      });
      re = /(?<![\w$])export\s*\*\s*from\s*(['"])([^'"]+)\1\s*;?/g;
      out = replaceInCode(out, re, (_m, _q, spec) => "Object.assign(__exports, await " + imp + "(" + JSON.stringify(spec) + "));");
      re = /(?<![\w$])import(?![\w$])\s*([^;'"`]+?)\s*from\s*(['"])([^'"]+)\2\s*;?/g;
      out = replaceInCode(out, re, (_m, clause, _q, spec) => {
        const modExpr = "(await " + imp + "(" + JSON.stringify(spec) + "))";
        const c = clause.trim();
        let result = "";
        if (c.startsWith("{") && c.endsWith("}")) {
          const items = parseSpecList(c.slice(1, -1));
          result += "const {" + items.map((it) => it.local === it.exported ? it.exported : it.local + ": " + it.exported).join(", ") + "} = " + modExpr + " || {};";
        } else if (c.startsWith("*")) {
          const nm = c.match(/^\*\s+as\s+([A-Za-z_$][\w$]*)$/);
          if (nm) result += "const " + nm[1] + " = " + modExpr + ";";
        } else {
          const comma = c.indexOf(",");
          const defName = (comma < 0 ? c : c.slice(0, comma)).trim();
          result += "const " + defName + " = (((__nf_m) => __nf_m && __nf_m.default !== undefined ? __nf_m.default : (__nf_m || {}))(" + modExpr + "));";
          if (comma >= 0) {
            const rest = c.slice(comma + 1).trim();
            if (rest.startsWith("{") && rest.endsWith("}")) {
              const items = parseSpecList(rest.slice(1, -1));
              result += "\nconst {" + items.map((it) => it.local === it.exported ? it.exported : it.local + ": " + it.exported).join(", ") + "} = " + modExpr + ";";
            }
          }
        }
        return result;
      });
      re = /(?<![\w$])import(?![\w$])\s*(['"])([^'"]+)\1\s*;?/g;
      out = replaceInCode(out, re, (_m, _q, spec) => "await " + imp + "(" + JSON.stringify(spec) + ");");
      const hoisted = [];
      re = /(?<![\w$.])export\s+(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)/g;
      out.replace(re, (m, name) => {
        if (name) hoisted.push(name);
        return m;
      });
      if (hoisted.length) {
        out = hoisted.map((name) => "__exports[" + JSON.stringify(name) + "] = " + name + ";").join("\n") + "\n" + out;
      }
      re = /(?<![\w$])export\s+(default\s+)?(const|let|var|function\s*\*?|async\s+function\s*\*?|class)\s+([A-Za-z_$][\w$]*)/g;
      out = replaceInCode(out, re, (m, def, kw, name) => {
        if (def) return "const " + name + " = ";
        addExport(name);
        return kw.replace(/\s+/g, " ") + " " + name;
      });
      re = /(?<![\w$])export\s+default\s+/g;
      out = replaceInCode(out, re, () => '__exports["default"] = ');
      re = /(?<![\w$])export\s*\{([^}]*)\}\s*;?/g;
      out = replaceInCode(out, re, (_m, list) => {
        const items = parseSpecList(list);
        return items.map((it) => "__exports[" + JSON.stringify(it.exported) + "] = " + it.local + ";").join("\n");
      });
      out = out.replace(/(?<![\w$.])export\s*\{([\w$\s,:]+)\}\s*;?/g, (_m, list) => {
        const items = parseSpecList(list);
        return items.map((it) => "__exports[" + JSON.stringify(it.exported) + "] = " + it.local + ";").join("\n");
      });
      out = out.replace(/(?<![\w$.])export\s+default\s+/g, () => '__exports["default"] = ');
      out = out.replace(
        /(?<![\w$.])export\s+(const|let|var|function\s*\*?|async\s+function\s*\*?|class)\s+([A-Za-z_$][\w$]*)/g,
        (m, kw, name) => {
          addExport(name);
          return kw.replace(/\s+/g, " ") + " " + name;
        }
      );
      re = /(?:^|\n)\s*(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=[^;\n]*?(?:,\s*([A-Za-z_$][\w$]*)\s*=)/g;
      if (exportedNames.length) {
        out += "\n" + exportedNames.map((name) => "__exports[" + JSON.stringify(name) + "] = " + name + ";").join("\n");
      }
      const meta = JSON.stringify(baseUrl);
      const hot = "{data:{},accept(){},acceptExports(){},dispose(){},prune(){},decline(){},invalidate(){},on(){},off(){},send(){}}";
      return out.replace(
        /(?<![\w$])import\.meta(?![\w$])/g,
        () => "({url:" + meta + ',env:{MODE:"development",DEV:true,PROD:false,SSR:false,BASE_URL:"/"},hot:' + hot + ",resolve:(s)=>new URL(String(s)," + meta + ").href})"
      );
    }
    function createState(frameEl, opts) {
      const widgetId2 = String(opts.widgetId || "");
      const params2 = Object.assign({}, opts.params && typeof opts.params === "object" ? opts.params : {});
      if (opts.botId) params2.botId = String(opts.botId);
      let baseUrl = new URL("widgets/" + encodeURIComponent(widgetId2) + "/index.html", window.location.href).href;
      if (opts.baseUrl) {
        try {
          baseUrl = new URL(String(opts.baseUrl), window.location.href).href;
        } catch (_) {
        }
      }
      const origin2 = new URL(baseUrl).origin;
      const state = {
        frame: frameEl,
        widgetId: widgetId2,
        widgetName: opts.widgetName || widgetId2,
        botId: String(params2.botId || ""),
        params: params2,
        baseUrl,
        origin: origin2,
        title: opts.widgetName || widgetId2,
        readyState: "loading",
        destroyed: false,
        paused: false,
        replay: /* @__PURE__ */ new Set(),
        recentRaf: null,
        timers: /* @__PURE__ */ new Set(),
        intervals: /* @__PURE__ */ new Set(),
        rafs: /* @__PURE__ */ new Set(),
        realListeners: [],
        docListeners: /* @__PURE__ */ new Map(),
        windowMessageListeners: [],
        customDocListeners: /* @__PURE__ */ new Map(),
        overlay: /* @__PURE__ */ Object.create(null),
        moduleCache: /* @__PURE__ */ new Map(),
        importMap: /* @__PURE__ */ Object.create(null),
        dynamicNodes: [],
        currentScript: null,
        inlineMap: /* @__PURE__ */ new WeakMap(),
        inlineBound: /* @__PURE__ */ new WeakMap(),
        errors: [],
        headEl: null,
        bodyEl: null,
        rootEl: null,
        shadow: null,
        onReload: opts.onReload || null,
        options: opts || {},
        windowTarget: typeof EventTarget !== "undefined" ? new EventTarget() : null
      };
      state.overlay.__AKRA_WIDGET_PARAMS__ = Object.assign({}, params2);
      return state;
    }
    function cleanupState(state) {
      if (!state || state.destroyed) return;
      state.destroyed = true;
      state.timers.forEach((id) => {
        try {
          clearTimeout(id);
        } catch (_) {
        }
      });
      state.intervals.forEach((id) => {
        try {
          clearInterval(id);
        } catch (_) {
        }
      });
      state.rafs.forEach((id) => {
        try {
          cancelAnimationFrame(id);
        } catch (_) {
        }
      });
      state.realListeners.forEach(({ target, type, fn, opts }) => {
        try {
          target.removeEventListener(type, fn, opts);
        } catch (_) {
        }
      });
      state.timers.clear();
      state.intervals.clear();
      state.rafs.clear();
      state.realListeners.length = 0;
      state.windowMessageListeners.length = 0;
      try {
        state.docListeners && state.docListeners.clear();
      } catch (_) {
      }
      try {
        state.customDocListeners && state.customDocListeners.clear();
      } catch (_) {
      }
      try {
        state.dynamicNodes && state.dynamicNodes.forEach((n) => {
          try {
            n.remove();
          } catch (_) {
          }
        });
      } catch (_) {
      }
      try {
        state.observer && state.observer.disconnect();
      } catch (_) {
      }
    }
    function stateOf(frameEl) {
      return HOSTS.get(frameEl) || null;
    }
    function makeProxies(state) {
      const realWin = window;
      const realDoc2 = document;
      const frameEl = state.frame;
      const rootEl = state.rootEl;
      const bodyEl = state.bodyEl;
      const headEl = state.headEl;
      const shadow = state.shadow;
      function reportError(err, extra) {
        const message = err && err.message ? err.message : String(err || "Script error");
        try {
          state.errors.push({ message, stack: err && err.stack ? String(err.stack) : "" });
          if (state.errors.length > 40) state.errors.shift();
        } catch (_) {
        }
        try {
          console.error("[native widget " + state.widgetId + "]", message, err);
        } catch (_) {
        }
        sendToBoard(state, { type: "argon-widget:error", message, line: err && err.lineNumber, column: err && err.columnNumber, ...extra || {} });
      }
      state.reportError = reportError;
      const locUrl = new URL(state.baseUrl);
      function setVirtualUrl(next) {
        let u;
        try {
          u = new URL(String(next), locUrl.href);
        } catch (_) {
          return;
        }
        state.virtualUrl = u.href;
        Object.assign(locationProxy, {
          href: u.href,
          origin: u.origin,
          protocol: u.protocol,
          host: u.host,
          hostname: u.hostname,
          port: u.port,
          pathname: u.pathname,
          search: u.search,
          hash: u.hash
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
        toString() {
          return this.href;
        },
        reload() {
          if (typeof state.onReload === "function") {
            try {
              state.onReload();
              return;
            } catch (_) {
            }
          }
          if (state.options) {
            try {
              mount(state.frame, state.options);
              return;
            } catch (_) {
            }
          }
          state.frame.dispatchEvent(new CustomEvent("akra:native-reload", { detail: state.widgetId }));
        },
        assign(url) {
          try {
            const u = new URL(String(url), locUrl.href);
            if (u.origin === locUrl.origin) {
              setVirtualUrl(u.href);
              return;
            }
            if (realWin.electronAPI && realWin.electronAPI.invoke) realWin.electronAPI.invoke("orbit:open-external", u.href);
          } catch (_) {
          }
        },
        replace(url) {
          this.assign(url);
        }
      };
      state.locationProxy = locationProxy;
      state.virtualUrl = locUrl.href;
      class ScopedXMLHttpRequest extends realWin.XMLHttpRequest {
        open(method, url, async, user, password) {
          let next = url;
          try {
            next = new URL(String(url), state.baseUrl).href;
          } catch (_) {
          }
          return super.open(method, next, async === void 0 ? true : async, user, password);
        }
      }
      state.XMLHttpRequest = ScopedXMLHttpRequest;
      class ScopedEventSource extends realWin.EventSource {
        constructor(url, options) {
          let next = url;
          try {
            next = new URL(String(url), state.baseUrl).href;
          } catch (_) {
          }
          super(next, options);
        }
      }
      state.EventSource = ScopedEventSource;
      const historyProxy = {
        get length() {
          return 1;
        },
        get state() {
          return state.historyState == null ? null : state.historyState;
        },
        scrollRestoration: "auto",
        pushState(data, _title, url) {
          state.historyState = data;
          if (url != null) setVirtualUrl(url);
          try {
            if (state.windowTarget) state.windowTarget.dispatchEvent(new Event("popstate"));
          } catch (_) {
          }
        },
        replaceState(data, _title, url) {
          state.historyState = data;
          if (url != null) setVirtualUrl(url);
        },
        back() {
        },
        forward() {
        },
        go() {
        }
      };
      state.historyProxy = historyProxy;
      const parentProxy = new Proxy({}, {
        get(_t, prop) {
          if (prop === "postMessage") return (msg, _origin) => sendToBoard(state, msg);
          if (prop === "window" || prop === "self" || prop === "globalThis") return parentProxy;
          if (prop === "top" || prop === "parent") return parentProxy;
          if (prop === "electronAPI") return realWin.electronAPI;
          if (prop === "location") return realWin.location;
          if (prop === "document") return realDoc2;
          if (prop === "addEventListener" || prop === "removeEventListener") return () => {
          };
          if (prop === Symbol.toStringTag) return "Window";
          try {
            const v = realWin[prop];
            return typeof v === "function" ? v.bind(realWin) : v;
          } catch (_) {
            return void 0;
          }
        },
        set(_t, prop, value) {
          if (prop === "electronAPI") {
            try {
              realWin.electronAPI = value;
            } catch (_) {
            }
          }
          return true;
        },
        has() {
          return true;
        }
      });
      state.parentProxy = parentProxy;
      function scopedPrompt(message, defaultValue) {
        try {
          const api = realWin.electronAPI;
          if (api && api.dialog && typeof api.dialog.promptSync === "function") {
            const value = api.dialog.promptSync(
              message == null ? "" : String(message),
              defaultValue == null ? "" : String(defaultValue)
            );
            return value == null ? null : String(value);
          }
        } catch (_) {
        }
        try {
          return realWin.prompt(message, defaultValue);
        } catch (_) {
          return null;
        }
      }
      const windowProxy = new Proxy({}, {
        get(_t, prop) {
          if (prop === Symbol.toStringTag) return "Window";
          if (prop === "window" || prop === "self" || prop === "globalThis" || prop === "frames") return windowProxy;
          if (prop === "parent" || prop === "top" || prop === "opener") return prop === "opener" ? null : parentProxy;
          if (prop === "document") return documentProxy;
          if (prop === "location") return locationProxy;
          if (prop === "history") return historyProxy;
          if (prop === "frameElement") return frameEl;
          if (prop === "innerWidth" || prop === "outerWidth") return frameEl.clientWidth || 320;
          if (prop === "innerHeight" || prop === "outerHeight") return frameEl.clientHeight || 240;
          if (prop === "name") return state.overlay.__windowName || "";
          if (prop === "onload" || prop === "onerror" || prop === "onunhandledrejection") return state.overlay[prop];
          if (prop === "localStorage") return realWin.localStorage;
          if (prop === "sessionStorage") return realWin.sessionStorage;
          if (prop === "fetch") return scopedFetch;
          if (prop === "XMLHttpRequest") return state.XMLHttpRequest || realWin.XMLHttpRequest;
          if (prop === "EventSource") return state.EventSource || realWin.EventSource;
          if (prop === "setTimeout") return trackedSetTimeout;
          if (prop === "setInterval") return trackedSetInterval;
          if (prop === "clearTimeout") return trackedClearTimeout;
          if (prop === "clearInterval") return trackedClearInterval;
          if (prop === "requestAnimationFrame") return trackedRaf2;
          if (prop === "cancelAnimationFrame") return trackedCancelRaf;
          if (prop === "addEventListener") return addWindowListener;
          if (prop === "removeEventListener") return removeWindowListener;
          if (prop === "dispatchEvent") return dispatchWindowEvent;
          if (prop === "postMessage") return (msg) => deliverWindowMessage(msg, parentProxy, origin);
          if (prop === "prompt") return scopedPrompt;
          if (prop === "error" && state.overlay.error) return state.overlay.error;
          if (prop in state.overlay) return state.overlay[prop];
          try {
            const v = realWin[prop];
            if (typeof v === "function") {
              const bound = WINDOW_BOUND_METHODS2.has(prop) ? v.bind(realWin) : v;
              return bound;
            }
            return v;
          } catch (_) {
            return void 0;
          }
        },
        set(_t, prop, value) {
          if (prop === "location") {
            try {
              locationProxy.assign(value);
            } catch (_) {
            }
            return true;
          }
          if (prop === "onload" || prop === "onerror" || prop === "onunhandledrejection") {
            state.overlay[prop] = value;
            return true;
          }
          if (prop === "name") {
            state.overlay.__windowName = String(value);
            return true;
          }
          state.overlay[prop] = value;
          return true;
        },
        has(_t, prop) {
          if (prop === Symbol.unscopables) return false;
          return true;
        },
        deleteProperty(_t, prop) {
          delete state.overlay[prop];
          return true;
        },
        ownKeys() {
          return Reflect.ownKeys(state.overlay);
        },
        getOwnPropertyDescriptor(_t, prop) {
          if (prop in state.overlay) return { configurable: true, enumerable: true, writable: true, value: state.overlay[prop] };
          return void 0;
        }
      });
      state.windowProxy = windowProxy;
      if (state.widgetId === "argon") {
        const electronApi = realWin.electronAPI || {};
        const invoke = (channel, ...args) => {
          if (typeof electronApi.invoke === "function") return electronApi.invoke(channel, ...args);
          return Promise.reject(new Error("AKRA bridge is not available"));
        };
        const capabilities = {
          host: { platform: "darwin", label: "macOS", session: "unknown", packaged: true },
          windowChrome: "mac-inset",
          screenPreview: { available: true, interaction: "direct" },
          dictation: { available: true, engine: "apple-speech", onDevice: true },
          localComputer: { available: false, support: "unsupported", enabled: false, status: "unavailable" }
        };
        const nativeNotify = (note) => {
          try {
            if (typeof realWin.Notification !== "function") return Promise.resolve(false);
            const banner = new realWin.Notification(String(note && note.title || ""), {
              body: String(note && note.body || ""),
              silent: Boolean(note && note.silent)
            });
            banner.onclick = () => {
              try {
                realWin.focus();
              } catch (_) {
              }
            };
            return Promise.resolve(true);
          } catch (_) {
            return Promise.resolve(false);
          }
        };
        state.overlay.ogb = {
          platform: "darwin",
          app: { version: String(electronApi.appVersion || "1.2.30"), ownPage: true, ownHomePage: true },
          getCapabilities: async () => capabilities,
          onCapabilitiesChanged: () => () => {
          },
          localControl: {
            status: async () => ({ enabled: false, status: "unavailable" }),
            enable: async () => ({ enabled: false, status: "unavailable" }),
            disable: async () => ({ enabled: false, status: "unavailable" }),
            retry: async () => ({ enabled: false, status: "unavailable" })
          },
          beginScreenPreviewIntent: () => false,
          screenFrame: async () => null,
          confirm: (message) => Promise.resolve(Boolean(realWin.confirm(String(message == null ? "" : message)))),
          openExternal: async (url) => {
            try {
              const res = await invoke("orbit:open-external", String(url));
              return !(res && res.ok === false);
            } catch (_) {
              return false;
            }
          },
          copyText: async (text) => {
            try {
              await realWin.navigator.clipboard.writeText(String(text == null ? "" : text));
              return true;
            } catch (_) {
              return false;
            }
          },
          getPathForFile: (file) => {
            try {
              return electronApi.getPathForFile && electronApi.getPathForFile(file) || file && file.path || "";
            } catch (_) {
              return "";
            }
          },
          pickFolder: async (current) => {
            try {
              const res = await invoke("omb:pick-folder", current ? String(current) : "");
              return typeof res === "string" ? res : res && res.path || null;
            } catch (_) {
              return null;
            }
          },
          revealInFolder: async (filePath) => {
            try {
              const res = await invoke("omb:reveal", String(filePath || ""));
              return res && res.result ? res.result : "invalid";
            } catch (_) {
              return "invalid";
            }
          },
          exportDiagnostics: async () => {
            try {
              const res = await invoke("omb:export-diagnostics");
              return res && res.path ? res.path : null;
            } catch (_) {
              return null;
            }
          },
          openInstallTerminal: async (command) => {
            try {
              const res = await invoke("omb:open-install-terminal", String(command || ""));
              return Boolean(res && res.ok);
            } catch (_) {
              return false;
            }
          },
          workspaces: {
            state: async () => ({ local: true, name: "AKRA" }),
            menu: async () => {
            },
            line: async () => null,
            settingsPlaces: async () => 1
          },
          desktopNotifications: {
            status: async () => ({ state: "on", settings: false }),
            show: (note) => nativeNotify(note),
            test: async (note) => {
              const shown = await nativeNotify(note);
              return { state: "on", settings: false, tested: shown ? "shown" : "failed" };
            },
            openSettings: async () => false,
            onOpen: () => () => {
            }
          }
        };
      }
      const WINDOW_BOUND_METHODS2 = /* @__PURE__ */ new Set([
        "alert",
        "confirm",
        "prompt",
        "open",
        "getComputedStyle",
        "matchMedia",
        "scrollTo",
        "scrollBy",
        "focus",
        "blur",
        "atob",
        "btoa",
        "queueMicrotask",
        "structuredClone",
        "reportError",
        "getSelection",
        "requestIdleCallback",
        "cancelIdleCallback",
        "postMessage"
      ]);
      function trackedSetTimeout(fn, ms, ...args) {
        const id = realWin.setTimeout(() => {
          state.timers.delete(id);
          if (state.destroyed) return;
          if (state.paused) {
            state.replay.add(() => trackedSetTimeout(fn, ms, ...args));
            return;
          }
          try {
            if (typeof fn === "function") fn.apply(windowProxy, args);
            else (0, eval)(String(fn));
          } catch (err) {
            reportError(err);
          }
        }, ms);
        state.timers.add(id);
        return id;
      }
      function trackedClearTimeout(id) {
        state.timers.delete(id);
        return realWin.clearTimeout(id);
      }
      function trackedSetInterval(fn, ms, ...args) {
        const id = realWin.setInterval(() => {
          if (state.destroyed) return;
          if (state.paused) return;
          try {
            if (typeof fn === "function") fn.apply(windowProxy, args);
            else (0, eval)(String(fn));
          } catch (err) {
            reportError(err);
          }
        }, ms);
        state.intervals.add(id);
        return id;
      }
      function trackedClearInterval(id) {
        state.intervals.delete(id);
        return realWin.clearInterval(id);
      }
      function trackedRaf2(fn) {
        const id = realWin.requestAnimationFrame((ts) => {
          state.rafs.delete(id);
          if (state.destroyed) return;
          if (state.paused) {
            state.recentRaf = fn;
            return;
          }
          try {
            fn.call(windowProxy, ts);
          } catch (err) {
            reportError(err);
          }
        });
        state.rafs.add(id);
        return id;
      }
      function trackedCancelRaf(id) {
        state.rafs.delete(id);
        return realWin.cancelAnimationFrame(id);
      }
      const GLOBAL_WINDOW_EVENTS = ["resize", "orientationchange", "online", "offline", "focus", "blur", "beforeunload", "pagehide", "pageshow", "storage", "popstate", "hashchange"];
      if (state.windowTarget) {
        GLOBAL_WINDOW_EVENTS.forEach((type) => {
          const relay = function() {
            if (state.destroyed) return;
            try {
              state.windowTarget.dispatchEvent(new Event(type));
            } catch (_) {
            }
          };
          state.realListeners.push({ target: realWin, type, fn: relay, opts: void 0 });
          try {
            realWin.addEventListener(type, relay);
          } catch (_) {
          }
        });
      }
      function addWindowListener(type, fn, opts) {
        if (!fn) return;
        if (type === "message") {
          state.windowMessageListeners.push({ fn, opts });
          return;
        }
        const target = state.windowTarget || realWin;
        const wrapped = function(event) {
          if (state.destroyed) return;
          try {
            if (typeof fn === "function") fn.call(windowProxy, event);
            else if (fn && typeof fn.handleEvent === "function") fn.handleEvent(event);
          } catch (err) {
            reportError(err);
          }
        };
        wrapped._orig = fn;
        state.realListeners.push({ target, type, fn: wrapped, opts });
        try {
          target.addEventListener(type, wrapped, opts);
        } catch (_) {
        }
      }
      function removeWindowListener(type, fn, opts) {
        if (type === "message") {
          state.windowMessageListeners = state.windowMessageListeners.filter((l) => l.fn !== fn);
          return;
        }
        for (let i = state.realListeners.length - 1; i >= 0; i -= 1) {
          const l = state.realListeners[i];
          if (l.fn && l.fn._orig === fn && l.type === type) {
            try {
              l.target.removeEventListener(type, l.fn, l.opts);
            } catch (_) {
            }
            state.realListeners.splice(i, 1);
          }
        }
      }
      function dispatchWindowEvent(event) {
        if (event && event.type === "message") {
          deliverWindowMessage(event.data, event.source || parentProxy, event.origin || origin, event);
          return true;
        }
        const target = state.windowTarget || realWin;
        try {
          return target.dispatchEvent(event);
        } catch (_) {
          return false;
        }
      }
      function deliverWindowMessage(data, source, msgOrigin, originalEvent) {
        if (state.destroyed) return;
        const replySource = source && (source === realWin || typeof source.postMessage === "function" && source.constructor && source.constructor.name === "MessagePort") ? source : realWin;
        const evt = originalEvent || new MessageEvent("message", {
          data,
          origin: msgOrigin || origin,
          source: replySource,
          ports: []
        });
        const list = state.windowMessageListeners.slice();
        list.forEach(({ fn }) => {
          realWin.setTimeout(() => {
            if (state.destroyed) return;
            try {
              if (typeof fn === "function") fn.call(windowProxy, evt);
              else if (fn && typeof fn.handleEvent === "function") fn.handleEvent(evt);
            } catch (err) {
              reportError(err);
            }
          }, 0);
        });
      }
      state.deliverWindowMessage = deliverWindowMessage;
      const scopedFetch = (input, init) => {
        try {
          if (typeof input === "string" || input instanceof URL) {
            const resolved = new URL(String(input), state.baseUrl).href;
            return realFetch(resolved, init);
          }
          if (input && typeof input === "object" && typeof input.url === "string") {
            const resolved = new URL(input.url, state.baseUrl).href;
            try {
              const req = new Request(resolved, input);
              return realFetch(req, init);
            } catch (_) {
              return realFetch(resolved, init);
            }
          }
        } catch (_) {
        }
        return realFetch(input, init);
      };
      function wrapDocListener(type, fn, opts) {
        const wrapped = function(event) {
          if (state.destroyed) return;
          try {
            if (typeof fn === "function") fn.call(documentProxy, event);
            else if (fn && typeof fn.handleEvent === "function") fn.handleEvent(event);
          } catch (err) {
            reportError(err);
          }
        };
        wrapped._orig = fn;
        return wrapped;
      }
      function addDocListener(type, fn, opts) {
        if (!fn) return;
        if (type === "DOMContentLoaded" || type === "readystatechange") {
          const arr2 = state.customDocListeners.get(type) || [];
          arr2.push({ fn, opts });
          state.customDocListeners.set(type, arr2);
          return;
        }
        const target = type === "visibilitychange" || type === "selectionchange" || type === "fullscreenchange" ? realDoc2 : rootEl;
        const wrapped = wrapDocListener(type, fn, opts);
        const arr = state.docListeners.get(type) || [];
        arr.push({ fn, wrapped, opts, target });
        state.docListeners.set(type, arr);
        try {
          target.addEventListener(type, wrapped, opts);
        } catch (_) {
        }
      }
      function removeDocListener(type, fn, opts) {
        const arr = state.docListeners.get(type);
        if (!arr) return;
        for (let i = arr.length - 1; i >= 0; i -= 1) {
          if (arr[i].fn === fn) {
            try {
              arr[i].target.removeEventListener(type, arr[i].wrapped, arr[i].opts);
            } catch (_) {
            }
            arr.splice(i, 1);
          }
        }
      }
      function dispatchSyntheticDoc(type) {
        const list = (state.customDocListeners.get(type) || []).slice();
        if (!list.length && type === "DOMContentLoaded") return;
        const evt = new Event(type);
        list.forEach(({ fn }) => {
          try {
            if (typeof fn === "function") fn.call(documentProxy, evt);
            else if (fn && typeof fn.handleEvent === "function") fn.handleEvent(evt);
          } catch (err) {
            reportError(err);
          }
        });
      }
      state.dispatchSyntheticDoc = dispatchSyntheticDoc;
      const documentProxy = new Proxy({}, {
        get(_t, prop) {
          if (prop === Symbol.toStringTag) return "HTMLDocument";
          if (prop === "documentElement") return rootEl;
          if (prop === "body") return bodyProxy;
          if (prop === "head") return headProxy;
          if (prop === "title") return state.title;
          if (prop === "readyState") return state.readyState;
          if (prop === "currentScript") return state.currentScript;
          if (prop === "defaultView") return windowProxy;
          if (prop === "location") return locationProxy;
          if (prop === "URL" || prop === "documentURI" || prop === "baseURI") return state.baseUrl;
          if (prop === "referrer") return "";
          if (prop === "activeElement") {
            try {
              if (realDoc2.activeElement === frameEl) {
                return state.shadow.activeElement || bodyEl;
              }
              return realDoc2.activeElement;
            } catch (_) {
              return bodyEl;
            }
          }
          if (prop === "hidden") return realDoc2.hidden;
          if (prop === "visibilityState") return realDoc2.visibilityState;
          if (prop === "hasFocus") return () => realDoc2.hasFocus() && (realDoc2.activeElement === frameEl || frameEl.contains(realDoc2.activeElement));
          if (prop === "addEventListener") return addDocListener;
          if (prop === "removeEventListener") return removeDocListener;
          if (prop === "dispatchEvent") return (evt) => dispatchSyntheticDoc(evt && evt.type);
          if (prop === "querySelector") return (sel) => {
            try {
              return shadow.querySelector(rewriteSelector(String(sel)));
            } catch (_) {
              return null;
            }
          };
          if (prop === "querySelectorAll") return (sel) => {
            try {
              return shadow.querySelectorAll(rewriteSelector(String(sel)));
            } catch (_) {
              return [];
            }
          };
          if (prop === "getElementById") return (id) => {
            try {
              return shadow.getElementById(String(id));
            } catch (_) {
              return null;
            }
          };
          if (prop === "getElementsByTagName") return (tag) => {
            const lower = String(tag || "").toLowerCase();
            if (lower === "head") return [headProxy];
            if (lower === "body") return [bodyProxy];
            if (lower === "html") return [rootEl];
            try {
              return shadow.getElementsByTagName(tag);
            } catch (_) {
              return [];
            }
          };
          if (prop === "getElementsByClassName") return (cls) => {
            try {
              return shadow.getElementsByClassName(cls);
            } catch (_) {
              return [];
            }
          };
          if (prop === "getElementsByName") return (name) => {
            try {
              return shadow.querySelectorAll('[name="' + String(name).replace(/"/g, '\\"') + '"]');
            } catch (_) {
              return [];
            }
          };
          if (prop === "createElement") return (tag, options) => realDoc2.createElement(tag, options);
          if (prop === "createElementNS") return (ns, tag, options) => realDoc2.createElementNS(ns, tag, options);
          if (prop === "createTextNode") return (text) => realDoc2.createTextNode(text);
          if (prop === "createComment") return (text) => realDoc2.createComment(text);
          if (prop === "createDocumentFragment") return () => realDoc2.createDocumentFragment();
          if (prop === "createEvent") return (type) => realDoc2.createEvent(type);
          if (prop === "createRange") return () => realDoc2.createRange();
          if (prop === "createTreeWalker") return (...args) => realDoc2.createTreeWalker(...args);
          if (prop === "importNode") return (node, deep) => realDoc2.importNode(node, deep);
          if (prop === "adoptNode") return (node) => realDoc2.adoptNode(node);
          if (prop === "write" || prop === "writeln") return () => {
          };
          if (prop === "close" || prop === "open") return () => {
          };
          try {
            const v = realDoc2[prop];
            if (typeof v === "function") return v.bind(realDoc2);
            return v;
          } catch (_) {
            return void 0;
          }
        },
        set(_t, prop, value) {
          if (prop === "title") {
            state.title = String(value);
            try {
              state.frame.dispatchEvent(new CustomEvent("akra:native-title", { detail: { title: state.title, widgetId: state.widgetId } }));
            } catch (_) {
            }
            return true;
          }
          if (prop === "cookie") {
            try {
              realDoc2.cookie = value;
            } catch (_) {
            }
            return true;
          }
          try {
            realDoc2[prop] = value;
          } catch (_) {
          }
          return true;
        },
        has() {
          return true;
        }
      });
      state.documentProxy = documentProxy;
      function installContainerMethods(el, kind) {
        const define = (name, value) => {
          try {
            Object.defineProperty(el, name, { configurable: true, writable: true, value });
          } catch (_) {
          }
        };
        define("appendChild", (node) => appendToContainer(state, el, node, kind));
        define("append", (...nodes) => {
          nodes.forEach((n) => appendToContainer(state, el, n, kind));
        });
        define("prepend", (...nodes) => {
          nodes.forEach((n) => appendToContainer(state, el, n, kind, true));
        });
        define("insertBefore", (node, ref) => appendToContainer(state, el, node, kind, false, ref));
        define("insertAdjacentHTML", (pos, html) => {
          const result = Element.prototype.insertAdjacentHTML.call(el, pos, html);
          stripInlineInTree(el, state);
          return result;
        });
      }
      installContainerMethods(bodyEl, "body");
      installContainerMethods(headEl, "head");
      const bodyProxy = bodyEl;
      const headProxy = headEl;
      state.bodyProxy = bodyProxy;
      state.headProxy = headProxy;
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
    const WINDOW_BOUND_METHODS = /* @__PURE__ */ new Set([
      "alert",
      "confirm",
      "prompt",
      "open",
      "getComputedStyle",
      "matchMedia",
      "scrollTo",
      "scrollBy",
      "focus",
      "blur",
      "atob",
      "btoa",
      "queueMicrotask",
      "structuredClone",
      "reportError",
      "getSelection",
      "requestIdleCallback",
      "cancelIdleCallback",
      "postMessage"
    ]);
    function sendToBoard(state, message) {
      if (state.destroyed) return;
      let cloned = message;
      try {
        cloned = structuredClone(message);
      } catch (_) {
      }
      const detail = { data: cloned, source: state.windowProxy, widgetId: state.widgetId, state };
      queueMicrotask(() => {
        try {
          window.dispatchEvent(new CustomEvent("akra:native-widget-message", { detail }));
        } catch (_) {
        }
      });
    }
    function stripInlineAttrs(el, state) {
      if (!el || el.nodeType !== 1) return;
      const attrs = Array.from(el.attributes || []);
      let handlers = state.inlineMap.get(el);
      for (const attr of attrs) {
        if (!INLINE_EVENT_RE.test(attr.name)) continue;
        if (!handlers) {
          handlers = /* @__PURE__ */ Object.create(null);
          state.inlineMap.set(el, handlers);
        }
        handlers[attr.name.slice(2).toLowerCase()] = attr.value;
        el.removeAttribute(attr.name);
      }
      if (handlers) bindInlineElement(el, state);
    }
    function stripInlineInTree(root2, state) {
      if (!root2) return;
      if (root2.nodeType === 1) stripInlineAttrs(root2, state);
      if (!root2.querySelectorAll) return;
      root2.querySelectorAll("*").forEach((el) => stripInlineAttrs(el, state));
    }
    function bindInlineElement(el, state) {
      const handlers = state.inlineMap.get(el);
      if (!handlers) return;
      let bound = state.inlineBound.get(el);
      if (!bound) {
        bound = /* @__PURE__ */ Object.create(null);
        state.inlineBound.set(el, bound);
      }
      Object.keys(handlers).forEach((type) => {
        const code = handlers[type];
        if (bound[type] === code) return;
        bound[type] = code;
        if (!el.__nfInline) el.__nfInline = /* @__PURE__ */ Object.create(null);
        const prev = el.__nfInline[type];
        if (prev) el.removeEventListener(type, prev);
        const handler = function(event) {
          try {
            const fn = new Function("__scope", "event", "with(__scope){ return (function(event){\n" + code + "\n}).call(this, event); }");
            fn.call(el, state.scopeProxy, event);
          } catch (err) {
            state.reportError && state.reportError(err);
          }
        };
        el.__nfInline[type] = handler;
        el.addEventListener(type, handler);
      });
    }
    function bindAllInline(root2, state) {
      if (!root2) return;
      if (root2.nodeType === 1) bindInlineElement(root2, state);
      if (root2.querySelectorAll) root2.querySelectorAll("*").forEach((el) => bindInlineElement(el, state));
    }
    function rewriteSrcSet(el, baseUrl) {
      try {
        if (el.tagName === "IMG" && el.getAttribute("src")) {
          const src = el.getAttribute("src");
          if (!src || /^(data:|https?:|blob:|\/\/|#)/i.test(src)) return;
          let base = baseUrl;
          if (src.startsWith("/")) {
            const own = new URL(baseUrl);
            if (own.origin === window.location.origin) return;
            base = own.origin + "/";
          }
          const next = new URL(src, base).href;
          if (next !== src) el.setAttribute("src", next);
        }
      } catch (_) {
      }
    }
    function applyLightTheme(rootEl) {
      if (!rootEl || !rootEl.isConnected) return;
      const INK = "rgb(29, 29, 31)";
      const LINE = "#e5e5e7";
      const parse = (s) => {
        const m = /rgba?\((\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,\s/]+([\d.]+))?\)/.exec(s || "");
        if (!m) return null;
        return { r: +m[1], g: +m[2], b: +m[3], a: m[4] === void 0 ? 1 : +m[4] };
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
      const els = [rootEl, ...rootEl.querySelectorAll("*")];
      for (const el of els) {
        const tag = el.tagName;
        if (["SCRIPT", "STYLE", "LINK", "META", "IMG", "CANVAS", "VIDEO", "AUDIO", "SVG", "PATH", "IFRAME"].includes(tag)) continue;
        if (el.closest && el.closest(".metal-fx-root")) continue;
        const cs = getComputedStyle(el);
        const bg = parse(cs.backgroundColor);
        if (bg && bg.a > 0.35 && lum(bg) < 0.32 && sat(bg) < 0.25) {
          const r = el.getBoundingClientRect();
          const isBackdrop = bg.a < 0.85 && (cs.position === "fixed" || cs.position === "absolute") && r.width >= vw * 0.65 && r.height >= vh * 0.65;
          if (!isBackdrop) {
            el.style.setProperty("background-color", "#ffffff", "important");
            if (cs.backgroundImage && cs.backgroundImage !== "none") {
              el.style.setProperty("background-image", "none", "important");
            }
          }
        }
        let eff = { r: 255, g: 255, b: 255, a: 1 };
        let anchor = el;
        while (anchor && anchor !== rootEl.parentElement) {
          const c = parse(getComputedStyle(anchor).backgroundColor);
          if (c && c.a > 0.5) {
            eff = c;
            break;
          }
          anchor = anchor.parentElement;
        }
        const fg = parse(cs.color);
        if (fg && lum(eff) > 0.6 && lum(fg) > 0.58 && fg.a > 0.3) {
          el.style.setProperty("color", INK, "important");
        }
        for (const side of ["Top", "Right", "Bottom", "Left"]) {
          const bc = parse(cs["border" + side + "Color"]);
          const bw = parseFloat(cs["border" + side + "Width"]) || 0;
          if (bc && bw > 0 && bc.a > 0.2 && lum(bc) > 0.75) {
            el.style.setProperty("border-" + side.toLowerCase() + "-color", LINE, "important");
          }
        }
      }
    }
    function prepareTree(root2, state) {
      if (!root2 || !root2.querySelectorAll) return;
      root2.querySelectorAll("*").forEach((el) => {
        stripInlineAttrs(el, state);
        rewriteSrcSet(el, state.baseUrl);
      });
    }
    function loadDynamicScript(scriptEl, state) {
      const srcAttr = scriptEl.getAttribute("src");
      const src = srcAttr ? new URL(srcAttr, state.baseUrl).href : "";
      const type = String(scriptEl.getAttribute("type") || "").trim().toLowerCase();
      const isModule = type === "module";
      const finish = (ok, err) => {
        if (state.destroyed) return;
        if (ok) {
          try {
            scriptEl.dispatchEvent(new Event("load"));
          } catch (_) {
          }
        } else {
          try {
            scriptEl.dispatchEvent(new Event("error"));
          } catch (_) {
          }
          state.reportError && state.reportError(err || new Error("Failed to load script " + src));
        }
      };
      const runCode = async (code, url, inline) => {
        state.currentScript = makeCurrentScriptStub(url);
        try {
          if (isModule) await runModuleScript(code, url, state, inline);
          else runClassicCode(code, url, state);
        } finally {
          state.currentScript = null;
        }
      };
      if (src) {
        fetchText(src, false).then((code) => {
          Promise.resolve().then(() => runCode(code, src, false)).then(() => finish(true)).catch((err) => {
            finish(false, err);
          });
        }, (fetchErr) => {
          let crossOrigin = false;
          try {
            crossOrigin = new URL(src, window.location.href).origin !== window.location.origin;
          } catch (_) {
          }
          if (crossOrigin) {
            try {
              state.dynamicNodes.push(scriptEl);
              scriptEl.addEventListener("error", () => {
                state.reportError && state.reportError(new Error("Failed to load script " + src));
              });
              document.head.appendChild(scriptEl);
            } catch (injectErr) {
              finish(false, injectErr);
            }
            return;
          }
          finish(false, fetchErr);
        });
      } else {
        const code = scriptEl.textContent || "";
        Promise.resolve().then(() => runCode(code, state.baseUrl, true)).then(() => finish(true)).catch((err) => finish(false, err));
      }
      return scriptEl;
    }
    function loadDynamicLink(linkEl, state) {
      const hrefAttr = linkEl.getAttribute("href") || "";
      const href = new URL(hrefAttr, state.baseUrl).href;
      fetchText(href, false).then((css) => {
        if (state.destroyed) return;
        const style = document.createElement("style");
        style.setAttribute("data-nf-href", href);
        style.textContent = rewriteCss(css, href, state.baseUrl);
        state.shadow.appendChild(style);
        try {
          linkEl.dispatchEvent(new Event("load"));
        } catch (_) {
        }
      }).catch((err) => {
        try {
          linkEl.dispatchEvent(new Event("error"));
        } catch (_) {
        }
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
        if (tag === "SCRIPT") {
          stripInlineAttrs(node, state);
          state.dynamicNodes.push(node);
          loadDynamicScript(node, state);
          return node;
        }
        if (tag === "LINK") {
          const rel = String(node.getAttribute("rel") || "").toLowerCase();
          if (rel.split(/\s+/).includes("stylesheet")) {
            state.dynamicNodes.push(node);
            loadDynamicLink(node, state);
            return node;
          }
          state.dynamicNodes.push(node);
          return node;
        }
        if (tag === "STYLE") {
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
      } catch (err) {
        state.reportError && state.reportError(err);
      }
      return node;
    }
    function rewriteStyleElement(styleEl, state) {
      const css = styleEl.textContent || "";
      styleEl.textContent = rewriteCss(css, null, state.baseUrl);
    }
    function makeCurrentScriptStub(url, type) {
      const attrs = { src: url };
      if (type) attrs.type = type;
      return {
        src: url,
        tagName: "SCRIPT",
        nodeName: "SCRIPT",
        dataset: {},
        getAttribute(name) {
          return Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null;
        },
        hasAttribute(name) {
          return Object.prototype.hasOwnProperty.call(attrs, name);
        },
        getAttributeNames() {
          return Object.keys(attrs);
        }
      };
    }
    function makeImportFunction(state, importerUrl) {
      const importFn = async (spec) => {
        let specStr = String(spec);
        let url;
        if (state.importMap && Object.prototype.hasOwnProperty.call(state.importMap, specStr)) {
          url = new URL(state.importMap[specStr], state.baseUrl).href;
        } else {
          const base = /^\.{1,2}\//.test(specStr) && importerUrl ? importerUrl : state.baseUrl;
          url = new URL(specStr, base).href;
          if (/\/sdk\/index\.js(?:[?#].*)?$/.test(url) && !/\/renderer\/widgets\/sdk\//.test(url)) {
            url = new URL("/renderer/widgets/sdk/index.js", window.location.origin).href;
          }
        }
        let pathname = "";
        try {
          pathname = new URL(url).pathname;
        } catch (_) {
        }
        if (pathname === "/@vite/client") {
          const hot = { data: {}, accept() {
          }, acceptExports() {
          }, dispose() {
          }, prune() {
          }, decline() {
          }, invalidate() {
          }, on() {
          }, off() {
          }, send() {
          } };
          return { ErrorOverlay: function() {
          }, createHotContext: () => hot, injectQuery: (u) => u, removeStyle() {
          }, updateStyle() {
          } };
        }
        if (pathname === "/@react-refresh") {
          const noop = function() {
          };
          const runtime = {
            injectIntoGlobalHook: noop,
            register: noop,
            createSignatureFunctionForTransform: () => noop,
            setSignature: noop,
            getFamilyByType: () => "",
            refresh: noop,
            validateRefreshBoundaryAndEnqueueUpdate: noop,
            performReactRefresh: noop,
            scheduleRefresh: noop,
            setRefreshHandler: noop,
            getRefreshHandler: () => null,
            getRefreshReg: () => noop,
            getRefreshSig: () => noop,
            setRefreshReg: noop,
            setRefreshSig: noop
          };
          return Object.assign({ default: runtime }, runtime);
        }
        if (state.moduleCache.has(url)) return state.moduleCache.get(url);
        const code = await fetchText(url, true);
        return runModuleCode(code, url, state);
      };
      return importFn;
    }
    async function loadRealModuleGraph(entryUrl, state, fallbackCode, fallbackUrl) {
      const key = state.esmKey || (state.esmKey = "nfw" + ++esmSeq);
      if (!state.esmUrls) state.esmUrls = /* @__PURE__ */ new Set();
      const wp = state.windowProxy;
      ESM_SCOPES[key] = {
        document: state.documentProxy,
        window: wp,
        self: wp,
        globalThis: wp,
        location: state.locationProxy,
        history: state.historyProxy,
        localStorage: window.localStorage,
        sessionStorage: window.sessionStorage,
        fetch: wp.fetch,
        XMLHttpRequest: state.XMLHttpRequest || window.XMLHttpRequest,
        setTimeout: wp.setTimeout,
        setInterval: wp.setInterval,
        clearTimeout: wp.clearTimeout,
        clearInterval: wp.clearInterval,
        requestAnimationFrame: wp.requestAnimationFrame,
        cancelAnimationFrame: wp.cancelAnimationFrame,
        addEventListener: wp.addEventListener,
        removeEventListener: wp.removeEventListener,
        dispatchEvent: wp.dispatchEvent,
        postMessage: wp.postMessage,
        matchMedia: wp.matchMedia,
        EventSource: state.EventSource || window.EventSource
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
      const modules = /* @__PURE__ */ new Map();
      const visiting = /* @__PURE__ */ new Set();
      async function collect(url) {
        if (modules.has(url) || visiting.has(url)) return;
        visiting.add(url);
        const code = url === entryUrl && fallbackCode != null ? fallbackCode : await fetchText(url);
        const rawSpecs = [];
        code.replace(MODULE_SPECIFIER_RE, (m, head, quote, spec) => {
          rawSpecs.push(spec);
          return m;
        });
        code.replace(DYNAMIC_IMPORT_SPECIFIER_RE, (m, quote, spec) => {
          rawSpecs.push(spec);
          return m;
        });
        const specs = [];
        for (const spec of Array.from(new Set(rawSpecs))) {
          const target = resolveSpecifier(spec, url);
          if (target) specs.push({ spec, target });
        }
        modules.set(url, { code, specs });
        for (const { target } of specs) {
          if (visiting.has(target) || modules.has(target)) continue;
          try {
            await collect(target);
          } catch (_) {
          }
        }
        visiting.delete(url);
      }
      await collect(entryUrl);
      if (!modules.has(entryUrl)) throw new Error("could not load " + entryUrl);
      const ids = /* @__PURE__ */ new Map();
      let seq = 0;
      for (const url of modules.keys()) ids.set(url, "__nf_" + key + "_" + seq++);
      const importsMap = {};
      for (const [url, mod] of modules) {
        let code = mod.code;
        for (const { spec, target } of mod.specs) {
          const id = ids.get(target);
          if (!id) continue;
          const esc = spec.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          code = code.replace(new RegExp(`(["'])` + esc + "\\1", "g"), (_m, q) => q + id + q);
        }
        const sourceUrl = url.split("\n")[0].replace(/\s+/g, "%20");
        const blobUrl = URL.createObjectURL(new Blob([
          esmPrelude(key) + code + "\n//# sourceURL=" + sourceUrl
        ], { type: "text/javascript" }));
        state.esmUrls.add(blobUrl);
        importsMap[ids.get(url)] = blobUrl;
      }
      try {
        const importMap = document.createElement("script");
        importMap.type = "importmap";
        importMap.textContent = JSON.stringify({ imports: importsMap });
        (document.head || document.documentElement).appendChild(importMap);
        await import(
          /* webpackIgnore: true */
          ids.get(entryUrl)
        );
        return true;
      } catch (error) {
        try {
          state.reportError(error);
        } catch (_) {
        }
        if (fallbackCode != null) {
          try {
            runClassicCode(fallbackCode, fallbackUrl, state);
            return true;
          } catch (_) {
          }
        }
        return false;
      }
    }
    async function runModuleScript(code, url, state, inline) {
      let ok = false;
      try {
        ok = await loadRealModuleGraph(url, state, inline ? code : null, url);
      } catch (_) {
        ok = false;
      }
      if (ok) return;
      if (code == null) {
        try {
          code = await fetchText(url);
        } catch (_) {
          code = "";
        }
      }
      return runModuleCode(code, url, state);
    }
    async function runModuleCode(code, url, state) {
      if (state.moduleCache.has(url)) return state.moduleCache.get(url);
      const exportsObj = {};
      state.moduleCache.set(url, exportsObj);
      const sourceUrl = String(url || "").split("\n")[0].replace(/\s+/g, "%20");
      const tail = code.slice(-4e3);
      const isBundle = !/(^|[;}\n])\s*import\s*[\w*{'"$]/.test(code) && !/\bexport\s+default\b/.test(tail) && /\bexport\s*\{/.test(tail);
      if (isBundle) {
        const clean = code.replace(/\bexport\s*\{[^}]*\}\s*;?\s*$/, "");
        runClassicCode(clean + "\n//# sourceURL=" + sourceUrl, url, state);
        return exportsObj;
      }
      const transformed = transformModule(code, url) + "\n//# sourceURL=" + sourceUrl;
      const factory = new Function(
        "__scope",
        "__nf_import__",
        "__exports",
        "with(__scope){ return (async function(){\n" + transformed + "\nreturn __exports;\n}).call(__scope.window); }"
      );
      try {
        await factory(state.scopeProxy, makeImportFunction(state, url), exportsObj);
      } catch (error) {
        const err = new Error(String(error && error.message || error) + " [" + url + "]");
        err.cause = error;
        throw err;
      }
      return exportsObj;
    }
    function runClassicCode(code, url, state, extraSetup) {
      const names = findTopLevelNames(code);
      const exportsCode = names.length ? "\n;" + names.map((n) => "try{__scope[" + JSON.stringify(n) + "]=" + n + "}catch(__e){}").join("") + "\n" : "";
      state.currentScript = makeCurrentScriptStub(url);
      let amdHost = null;
      let hiddenAmd = null;
      const isMonacoScript = /monaco-editor/i.test(url || "");
      try {
        const d = state.overlay && state.overlay.define;
        if (!isMonacoScript && d && typeof d === "function" && d.amd) {
          amdHost = d;
          hiddenAmd = d.amd;
          d.amd = void 0;
        }
      } catch (_) {
      }
      try {
        const factory = new Function(
          "__scope",
          "with(__scope){ return (function(){\n" + code + exportsCode + "\n}).call(__scope.window); }"
        );
        const result = factory(state.scopeProxy);
        if (result && typeof result.then === "function") {
          result.catch((err) => {
            state.reportError && state.reportError(err);
          });
        }
        return result;
      } finally {
        state.currentScript = null;
        if (amdHost && hiddenAmd) {
          try {
            amdHost.amd = hiddenAmd;
          } catch (_) {
          }
        }
      }
    }
    function makeScopeProxy(state, windowProxy) {
      return new Proxy({}, {
        get(_t, prop) {
          if (prop === Symbol.unscopables) return void 0;
          if (prop === "window" || prop === "self" || prop === "globalThis") return windowProxy;
          return windowProxy[prop];
        },
        set(_t, prop, value) {
          windowProxy[prop] = value;
          return true;
        },
        has(_t, prop) {
          return !(prop === "__scope" || prop === "__nf_import__" || prop === "__exports" || prop === "__e");
        },
        deleteProperty(_t, prop) {
          delete state.overlay[prop];
          return true;
        }
      });
    }
    async function mount(frameEl, opts) {
      unmount(frameEl);
      const state = createState(frameEl, opts || {});
      HOSTS.set(frameEl, state);
      let shadow = frameEl.shadowRoot;
      if (!shadow) shadow = frameEl.attachShadow({ mode: "open" });
      shadow.innerHTML = "";
      state.shadow = shadow;
      if (!frameEl.__akraWheelGuard) {
        const guard = (event) => {
          event.stopPropagation();
        };
        frameEl.__akraWheelGuard = guard;
        shadow.addEventListener("wheel", guard, { passive: true });
      }
      const baseStyle = document.createElement("style");
      baseStyle.setAttribute("data-nf-base", "1");
      baseStyle.textContent = [
        ":host{all:initial;display:block;position:relative;width:100%;height:100%;overflow:hidden;contain:layout paint;}",
        ".w-root{position:relative;width:100%;height:100%;overflow:hidden;contain:layout paint;}",
        ".w-body{width:100%;min-height:100%;margin:0;}",
        ".w-root.nf-fill > .w-body{height:100%;min-height:0;}",
        ".w-head{display:none;}"
      ].join("\n");
      shadow.appendChild(baseStyle);
      const rootEl = document.createElement("div");
      rootEl.className = "w-root";
      const bodyEl = document.createElement("div");
      bodyEl.className = "w-body";
      const headEl = document.createElement("div");
      headEl.className = "w-head";
      rootEl.appendChild(headEl);
      rootEl.appendChild(bodyEl);
      shadow.appendChild(rootEl);
      state.rootEl = rootEl;
      state.bodyEl = bodyEl;
      state.headEl = headEl;
      const windowProxy = makeProxies(state);
      state.scopeProxy = makeScopeProxy(state, windowProxy);
      try {
        Object.defineProperty(frameEl, "contentWindow", {
          configurable: true,
          get() {
            return state.windowProxy;
          }
        });
      } catch (_) {
      }
      try {
        frameEl.contentWindow = windowProxy;
      } catch (_) {
      }
      let htmlText = "";
      if (opts && typeof opts.html === "string") {
        htmlText = opts.html;
        if (opts.baseUrl) {
          try {
            state.baseUrl = new URL(opts.baseUrl, window.location.href).href;
          } catch (_) {
          }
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
      const parsed = new DOMParser().parseFromString(htmlText, "text/html");
      if (parsed.title) state.title = parsed.title;
      const htmlEl = parsed.documentElement;
      const bodySource = parsed.body;
      if (htmlEl) {
        Array.from(htmlEl.attributes || []).forEach((a) => {
          if (a.name === "class") {
            a.value.split(/\s+/).filter(Boolean).forEach((c) => rootEl.classList.add(c));
          } else if (a.name === "style") {
            rootEl.style.cssText += a.value;
          } else if (a.name.startsWith("data-")) {
            rootEl.setAttribute(a.name, a.value);
          }
        });
      }
      if (bodySource) {
        Array.from(bodySource.attributes || []).forEach((a) => {
          if (a.name === "class") {
            a.value.split(/\s+/).filter(Boolean).forEach((c) => bodyEl.classList.add(c));
          } else if (a.name === "style") {
            bodyEl.style.cssText += a.value;
          } else if (a.name.startsWith("data-")) {
            bodyEl.setAttribute(a.name, a.value);
          }
        });
      }
      parsed.querySelectorAll('script[type="importmap"]').forEach((im) => {
        try {
          const json = JSON.parse(im.textContent || "{}");
          if (json && json.imports) Object.assign(state.importMap, json.imports);
        } catch (_) {
        }
      });
      const styleNodes = Array.from(parsed.querySelectorAll('style, link[rel~="stylesheet"]'));
      for (const node of styleNodes) {
        if (state.destroyed) return;
        if (node.tagName === "STYLE") {
          const style = document.createElement("style");
          if (node.getAttribute("media")) style.setAttribute("media", node.getAttribute("media"));
          style.textContent = rewriteCss(node.textContent || "", null, state.baseUrl);
          shadow.appendChild(style);
        } else if (node.tagName === "LINK") {
          const hrefAttr = node.getAttribute("href") || "";
          if (!hrefAttr) continue;
          const href = new URL(hrefAttr, state.baseUrl).href;
          try {
            const css = await fetchText(href, false);
            if (state.destroyed) return;
            const style = document.createElement("style");
            style.setAttribute("data-nf-href", href);
            style.textContent = rewriteCss(css, href, state.baseUrl);
            shadow.appendChild(style);
          } catch (err) {
            state.reportError(err);
          }
        }
      }
      if (state.widgetId !== "argon") {
        const akraTheme = document.createElement("style");
        akraTheme.setAttribute("data-akra-theme", "1");
        akraTheme.textContent = [
          ":host{--akra-canvas:#ffffff;--akra-surface:#ffffff;--akra-surface-2:#fafafa;--akra-surface-3:#f2f2f3;",
          "--akra-ink:#1d1d1f;--akra-ink-soft:#515154;--akra-muted:#86868b;--akra-line:rgba(0,0,0,0.10);",
          "--akra-line-soft:rgba(0,0,0,0.06);--akra-line-strong:rgba(0,0,0,0.18);--akra-accent:#007aff;",
          "--akra-accent-ink:#ffffff;--akra-accent-soft:#eaf3ff;--akra-focus:#007aff;--akra-danger:#d70015;--akra-warn:#b25000;--akra-ok:#248a3d;",
          '--akra-radius:0px;--akra-radius-pill:0px;--akra-font:-apple-system,BlinkMacSystemFont,"SF Pro Text","Helvetica Neue",Helvetica,Arial,sans-serif;',
          '--akra-mono:ui-monospace,"SF Mono",SFMono-Regular,Menlo,monospace;',
          "--bg:#ffffff;--bg-soft:#fafafa;--win:#ffffff;--paper:#ffffff;--paper-2:#fafafa;--panel:#ffffff;--card:#ffffff;",
          "--surface:#ffffff;--surface-2:#fafafa;--ink:#1d1d1f;--ink-2:#515154;--ink-soft:#515154;--muted:#86868b;",
          "--text:#1d1d1f;--text-soft:#515154;--line:#e5e5e7;--line-soft:#f0f0f2;--line-strong:#d2d2d7;--border:#e5e5e7;",
          "--accent:#007aff;--accent-deep:#0062cc;--accent-soft:#eaf3ff;--lime:#007aff;--radius:0px;--bg-elev:#ffffff;--glass:#ffffff;color-scheme:light;}",
          "html{--akra-canvas:#ffffff;--akra-surface:#ffffff;--akra-surface-2:#fafafa;--akra-surface-3:#f2f2f3;--akra-ink:#1d1d1f;--akra-ink-soft:#515154;--akra-muted:#86868b;--akra-line:rgba(0,0,0,0.10);--akra-line-soft:rgba(0,0,0,0.06);--akra-line-strong:rgba(0,0,0,0.18);--akra-accent:#007aff;--akra-accent-ink:#ffffff;--akra-focus:#007aff;--text:#1d1d1f;--bg:#ffffff;--line:#e5e5e7;--muted:#86868b;--accent:#007aff;color-scheme:light !important;}",
          ":host,:host *:not(#akra#akra#akra):not(.metal-fx-root):not(.metal-fx-canvas):not(.metal-fx-inner),",
          ":host *:not(#akra#akra#akra):not(.metal-fx-root):not(.metal-fx-canvas):not(.metal-fx-inner)::before,",
          ":host *:not(#akra#akra#akra):not(.metal-fx-root):not(.metal-fx-canvas):not(.metal-fx-inner)::after{border-radius:0 !important;}",
          "html,body,.w-root,.w-body{font-family:var(--akra-font);-webkit-font-smoothing:antialiased;background:#ffffff !important;color:#1d1d1f !important;}",
          "button{font-family:inherit;}",
          "input,textarea,select{background-color:#ffffff;color:#1d1d1f;border-color:#d2d2d7;}",
          "::selection{background:#eaf3ff;color:#1d1d1f;}"
        ].join("\n");
        shadow.appendChild(akraTheme);
      }
      const fragment = document.createDocumentFragment();
      Array.from(bodySource.childNodes).forEach((child) => {
        if (child.nodeType === 1 && child.tagName === "SCRIPT") return;
        fragment.appendChild(document.importNode(child, true));
      });
      rootEl.classList.add("nf-root");
      if (opts && opts.fill) rootEl.classList.add("nf-fill");
      bodyEl.appendChild(fragment);
      bodyEl.querySelectorAll("script").forEach((s) => s.remove());
      prepareTree(bodyEl, state);
      prepareTree(rootEl, state);
      const scripts = Array.from(parsed.querySelectorAll("script"));
      for (const script of scripts) {
        if (state.destroyed) return;
        const type = String(script.getAttribute("type") || "").trim().toLowerCase();
        if (type === "importmap") continue;
        if (type && !["text/javascript", "application/javascript", "module", "text/ecmascript", "application/ecmascript"].includes(type)) continue;
        const srcAttr = script.getAttribute("src");
        const src = srcAttr ? new URL(srcAttr, state.baseUrl).href : state.baseUrl;
        try {
          let code = script.textContent || "";
          if (srcAttr) code = await fetchText(src, true);
          if (state.destroyed) return;
          state.currentScript = makeCurrentScriptStub(src, type);
          try {
            if (type === "module") {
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
      bindAllInline(rootEl, state);
      const lighten = () => {
        if (!state.destroyed) applyLightTheme(rootEl);
      };
      lighten();
      try {
        let lightTimer = 0;
        const lightObserver = new MutationObserver(() => {
          clearTimeout(lightTimer);
          lightTimer = setTimeout(lighten, 180);
        });
        lightObserver.observe(rootEl, { childList: true, subtree: true });
      } catch (_) {
      }
      try {
        state.observer = new MutationObserver((mutations) => {
          for (const m of mutations) {
            if (m.type === "attributes" && m.attributeName && INLINE_EVENT_RE.test(m.attributeName)) {
              stripInlineAttrs(m.target, state);
            } else if (m.type === "attributes" && m.attributeName === "src") {
              rewriteSrcSet(m.target, state.baseUrl);
            } else if (m.type === "childList") {
              m.addedNodes.forEach((node) => {
                if (node.nodeType === 1) {
                  stripInlineAttrs(node, state);
                  rewriteSrcSet(node, state.baseUrl);
                  if (node.querySelectorAll) node.querySelectorAll("*").forEach((el) => {
                    stripInlineAttrs(el, state);
                    rewriteSrcSet(el, state.baseUrl);
                  });
                }
              });
            }
          }
        });
        state.observer.observe(rootEl, { childList: true, subtree: true, attributes: true, attributeFilter: ["src", "onclick", "onerror", "onload", "oninput", "onchange", "onsubmit", "onkeydown", "onkeyup", "onmousedown", "onmouseup", "onmouseover", "onmouseout", "onfocus", "onblur", "onpointerdown", "onpointerup", "onpointermove", "onwheel", "onscroll", "ondragstart", "ondragover", "ondrop", "ondragleave", "ondragend"] });
      } catch (_) {
      }
      state.readyState = "interactive";
      state.dispatchSyntheticDoc("readystatechange");
      state.readyState = "complete";
      state.dispatchSyntheticDoc("DOMContentLoaded");
      state.dispatchSyntheticDoc("readystatechange");
      state.dispatchSyntheticDoc("load");
      if (typeof state.overlay.onload === "function") {
        try {
          state.overlay.onload.call(windowProxy, new Event("load"));
        } catch (err) {
          state.reportError(err);
        }
      }
      try {
        window.__argonAuth && typeof window.__argonAuth.syncWidgets === "function" && window.__argonAuth.syncWidgets(true);
      } catch (_) {
      }
      if (opts && typeof opts.onReady === "function") {
        try {
          opts.onReady(frameEl, state);
        } catch (_) {
        }
      }
      try {
        frameEl.dispatchEvent(new CustomEvent("akra:native-ready", { detail: { widgetId: state.widgetId } }));
      } catch (_) {
      }
      return state;
    }
    function pause(state) {
      if (!state || state.paused) return;
      state.paused = true;
      try {
        const style = realDoc.createElement("style");
        style.setAttribute("data-akra-pause", "1");
        style.textContent = "*,*::before,*::after{animation-play-state:paused !important;transition:none !important}";
        if (state.rootEl) state.rootEl.appendChild(style);
      } catch (_) {
      }
    }
    function resume(state) {
      if (!state || !state.paused) return;
      state.paused = false;
      try {
        if (state.rootEl) state.rootEl.querySelectorAll("style[data-akra-pause]").forEach((n) => n.remove());
      } catch (_) {
      }
      const queued = state.replay;
      state.replay = /* @__PURE__ */ new Set();
      queued.forEach((fn) => {
        try {
          fn();
        } catch (_) {
        }
      });
      if (state.recentRaf) {
        const fn = state.recentRaf;
        state.recentRaf = null;
        trackedRaf(fn);
      }
    }
    function pauseAll() {
      HOSTS.forEach((state) => pause(state));
    }
    function resumeAll() {
      HOSTS.forEach((state) => resume(state));
    }
    function unmount(frameEl) {
      const state = HOSTS.get(frameEl);
      if (!state) return;
      cleanupState(state);
      HOSTS.delete(frameEl);
      try {
        delete frameEl.contentWindow;
      } catch (_) {
        try {
          frameEl.contentWindow = void 0;
        } catch (__) {
        }
      }
      try {
        if (frameEl.shadowRoot) frameEl.shadowRoot.innerHTML = "";
      } catch (_) {
      }
    }
    function get(frameEl) {
      return HOSTS.get(frameEl) || null;
    }
    window.NF = window.NF || {};
    function mountHtml(frameEl, html, opts) {
      return mount(frameEl, Object.assign({}, opts || {}, { html: String(html == null ? "" : html) }));
    }
    window.NF.NativeWidgetHost = { mount, mountHtml, unmount, get, stateOf, pause, resume, pauseAll, resumeAll };
  })();

  // renderer/modules/widget-bridge.js
  var WIDGET_CHANNELS = Object.freeze([
    // Mac cleaner
    "cleaner:targets",
    "cleaner:scan",
    "cleaner:clean",
    // AI providers
    "ai:providers",
    "ai:configure",
    "ai:chat",
    "ai:test",
    "ai:image",
    "ai:image-providers",
    "ai:image-configure",
    // Embedded FreeLLMAPI engine status / retry
    "freellmapi:status",
    "freellmapi:restart",
    // Unified feed
    "feed:list",
    "feed:add",
    "feed:remove",
    "feed:refresh",
    "feed:items",
    // Unified inbox
    "inbox:accounts",
    "inbox:add-account",
    "inbox:remove-account",
    "inbox:sync",
    "inbox:messages",
    "inbox:mark-read",
    "inbox:send",
    // Unified inbox database (email + social)
    "unified:list",
    "unified:stats",
    "unified:get",
    "unified:mark-read",
    "unified:mark-all-read",
    // Social DMs, comments and mentions
    "social:platforms",
    "social:accounts",
    "social:add-account",
    "social:remove-account",
    "social:sync",
    "social:sync-all",
    "social:reply",
    // PureMac card
    "puremac:overview",
    "puremac:scan",
    "puremac:open",
    // Cloud Pool card
    "cloudpool:overview",
    "cloudpool:add-files",
    "cloudpool:add-paths",
    "cloudpool:drop-begin",
    "cloudpool:drop-chunk",
    "cloudpool:drop-finish",
    "cloudpool:drop-cancel",
    "cloudpool:sync-one",
    "cloudpool:usage",
    "cloudpool:link",
    "cloudpool:rclone-config",
    "cloudpool:install",
    "cloudpool:one-click",
    "cloudpool:open",
    "cloudpool:open-docs",
    "cloudpool:open-site",
    "cloudpool:open-window",
    "cloudpool:list",
    "cloudpool:search",
    "cloudpool:mkdir",
    "cloudpool:rename",
    "cloudpool:duplicate",
    "cloudpool:trash",
    "cloudpool:restore",
    "cloudpool:empty-trash",
    "cloudpool:move",
    "cloudpool:favorite",
    "cloudpool:tags",
    "cloudpool:preview",
    "cloudpool:vision-scan",
    "cloudpool:environment",
    "cloudpool:setup-bot",
    "cloudpool:setup-status",
    "cloudpool:open-setup-chat",
    "cloudpool:delete",
    "cloudpool:open-path",
    // Access & Billing card (owner controls)
    "access:list",
    "access:me",
    "access:add",
    "access:update",
    "access:remove",
    "access:policy",
    "access:status",
    // Codenotch notch readings and settings
    "notch:providers",
    "notch:tasks",
    "notch:settings",
    "notch:settings-set",
    "notch:refresh",
    "notch:recenter",
    "notch:hide",
    // Vault + Orbit clipboard and links
    "vault:list",
    "vault:get",
    "vault:set",
    "vault:delete",
    "orbit:clipboard:list",
    "orbit:clipboard:copy",
    "orbit:clipboard:remove",
    "orbit:clipboard:pin",
    "orbit:clipboard:clear",
    "orbit:open-external",
    "orbit:import-buffer",
    // Native widget runtime: CORS-free reads and the real shell session
    "remote:fetch",
    "terminal:start",
    "terminal:write",
    "terminal:stop"
  ]);
  var ALLOWED = new Set(WIDGET_CHANNELS);
  function isAllowedWidgetChannel(channel) {
    return typeof channel === "string" && ALLOWED.has(channel);
  }
  async function handleWidgetInvoke({ channel, args, invoke } = {}) {
    if (!isAllowedWidgetChannel(channel)) {
      throw new Error('Channel "' + String(channel) + '" is not available to widgets');
    }
    if (typeof invoke !== "function") throw new Error("No IPC bridge is available");
    const list = Array.isArray(args) ? args : [];
    return invoke(channel, ...list);
  }

  // renderer/popout/popout.js
  var WIDGETS_KEY = "wb:v1:widgets";
  var ARGON_ID = "rakazo";
  var ARGON_DEFAULT_URL = "http://127.0.0.1:5199/";
  var params = new URLSearchParams(window.location.search);
  var widgetId = String(params.get("id") || "");
  var widgetSync = typeof BroadcastChannel === "function" ? new BroadcastChannel("akra-widgets-v1") : null;
  var root = document.getElementById("popout-root");
  var statusEl = document.getElementById("popout-status");
  var statusTitleEl = document.getElementById("popout-status-title");
  var statusTextEl = document.getElementById("popout-status-text");
  var retryEl = document.getElementById("popout-retry");
  var WIDGET_BASE_CSS = [
    "html,body{height:100%;margin:0;}",
    'body{font-family:ui-sans-serif,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;',
    "color:#3f3f46;background:transparent!important;-webkit-font-smoothing:antialiased;overflow:auto;}",
    "*,*::before,*::after{box-sizing:border-box;}",
    "img,video,canvas,svg{max-width:100%;}",
    "a{color:#2563eb;}"
  ].join("");
  var WIDGET_BRIDGE_JS = [
    "(function(){",
    'function send(m){try{parent.postMessage(m,"*")}catch(e){}}',
    'window.argon={state:null,setState:function(v){send({type:"argon-widget:set-state",state:v})},resize:function(w,h){send({type:"argon-widget:resize",w:w,h:h})},notify:function(m){send({type:"argon-widget:notify",message:m})},ask:function(p){send({type:"argon-widget:ask",prompt:p})},open:function(u){send({type:"argon-widget:open",url:u})}};',
    'window.addEventListener("message",function(e){var d=e.data||{};if(d.type!=="argon-widget:state")return;window.argon.state=d.state;try{window.dispatchEvent(new CustomEvent("argon:state",{detail:d.state}))}catch(_){}});',
    'send({type:"argon-widget:ready",title:document.title||""});',
    'document.addEventListener("click",function(e){',
    'var a=e.target&&e.target.closest?e.target.closest("a[href]"):null;if(!a)return;',
    'var h=a.getAttribute("href")||"";if(!/^(https?:|mailto:)/i.test(h))return;',
    'e.preventDefault();send({type:"argon-widget:open",url:a.href});',
    "},true);",
    'try{new MutationObserver(function(){send({type:"argon-widget:title",title:document.title||""})}).observe(document.documentElement,{childList:true,subtree:true})}catch(e){}',
    "})();"
  ].join("");
  var WIDGET_GUARD_JS = [
    "(function(){",
    'function send(m){try{parent.postMessage(m,"*")}catch(e){}}',
    'window.addEventListener("error",function(e){',
    "var t=e.target;",
    'if(t&&t!==window&&t.tagName&&t.tagName!=="SCRIPT"){return}',
    'if(t&&t!==window){send({type:"argon-widget:error",message:"Script failed to load: "+String(t.src||"inline"),line:0,column:0});return}',
    'send({type:"argon-widget:error",message:String(e.message||"Script error"),line:e.lineno||0,column:e.colno||0});',
    "},true);",
    'window.addEventListener("unhandledrejection",function(e){',
    'var r=e.reason;send({type:"argon-widget:error",message:"Unhandled promise rejection: "+String((r&&r.message)||r||""),line:0,column:0});',
    "});",
    "})();"
  ].join("");
  function widgetKindLabel(kind) {
    return kind === "page" ? "ARGON page" : kind === "html" ? "HTML" : kind === "widget" ? "Widget" : kind === "computer" ? "My Computer" : kind === "os" ? "Virtual devices simulators" : kind === "zivaibot" ? "ARGON widget" : "Website";
  }
  function widgetHtmlDocument(source) {
    const html = String(source || "");
    const bridge = "<script>" + WIDGET_BRIDGE_JS + "<\/script>";
    const guard = "<script>" + WIDGET_GUARD_JS + "<\/script>";
    const withGuard = (doc) => {
      if (/<head[^>]*>/i.test(doc)) return doc.replace(/<head[^>]*>/i, (m) => m + guard);
      if (/<html[^>]*>/i.test(doc)) return doc.replace(/<html[^>]*>/i, (m) => "<head>" + guard + "</head>");
      return guard + doc;
    };
    if (/<html[\s>]/i.test(html)) {
      const withBridge = /<\/body>/i.test(html) ? html.replace(/<\/body>/i, bridge + "</body>") : html + bridge;
      return withGuard(withBridge);
    }
    return '<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' + guard + "<style>" + WIDGET_BASE_CSS + "</style></head><body>" + html + bridge + "</body></html>";
  }
  function readRegistry() {
    try {
      const raw = localStorage.getItem(WIDGETS_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch (_) {
      return {};
    }
  }
  function readWidget() {
    const all = readRegistry();
    const widget2 = all[widgetId];
    return widget2 && typeof widget2 === "object" ? widget2 : null;
  }
  function saveWidget(widget2) {
    const all = readRegistry();
    const id = widget2.id || widgetId;
    all[id] = widget2;
    try {
      localStorage.setItem(WIDGETS_KEY, JSON.stringify(all));
    } catch (_) {
    }
    try {
      if (widgetSync) widgetSync.postMessage({ type: "state", id, state: widget2.sdkState || {} });
    } catch (_) {
    }
  }
  if (widgetSync) {
    widgetSync.onmessage = (event) => {
      const msg = event && event.data;
      if (!msg || msg.type !== "widgets" || typeof msg.widgets !== "string") return;
      if (widgetId === ARGON_ID || !widget) return;
      let incoming = null;
      try {
        incoming = JSON.parse(msg.widgets);
      } catch (_) {
        return;
      }
      const remote = incoming && incoming[widgetId];
      if (!remote || typeof remote !== "object") return;
      const fields = ["name", "kind", "url", "html", "pageId", "widgetId", "botId"];
      const structural = fields.some((key) => String(remote[key] == null ? "" : remote[key]) !== String(widget[key] == null ? "" : widget[key]));
      if (structural) {
        widget = remote;
        mountWidget();
        return;
      }
      const next = remote.sdkState && typeof remote.sdkState === "object" ? remote.sdkState : {};
      const prevJson = JSON.stringify(widget.sdkState || {});
      widget.sdkState = next;
      if (JSON.stringify(next) === prevJson || !frame) return;
      try {
        const host = window.NF && window.NF.NativeWidgetHost && window.NF.NativeWidgetHost.get(frame);
        if (host && typeof host.deliverBoardMessage === "function") {
          host.deliverBoardMessage({ type: "argon-widget:state", state: next });
        }
      } catch (_) {
      }
    };
  }
  var widget = readWidget();
  var frame = null;
  var mountToken = 0;
  var retryAction = null;
  function setStatus(title, text, canRetry) {
    if (!statusEl) return;
    statusTitleEl.textContent = title || "";
    statusTextEl.textContent = text || "";
    statusEl.hidden = !title && !text;
    retryEl.hidden = !canRetry;
  }
  function clearStatus() {
    if (!statusEl) return;
    statusEl.hidden = true;
    retryEl.hidden = true;
  }
  function paintBackground() {
    const kind = widget && widget.kind;
    const widgetKey = widget && String(widget.widgetId || "").toLowerCase();
    const bg = kind === "html" ? "transparent" : kind === "widget" && widgetKey === "bot-chat" ? "#0c0e0c" : "#ffffff";
    document.documentElement.style.background = bg === "transparent" ? "#ffffff" : bg;
    document.body.style.background = bg;
  }
  function ensureFrame() {
    if (frame) return frame;
    frame = document.createElement("div");
    frame.className = "popout-frame";
    frame.setAttribute("data-w-frame", "");
    root.appendChild(frame);
    return frame;
  }
  function unmountFrame() {
    if (!frame) return;
    try {
      window.NF?.NativeWidgetHost?.unmount(frame);
    } catch (_) {
    }
    try {
      frame.remove();
    } catch (_) {
    }
    frame = null;
  }
  function showError(title, message, canRetry) {
    unmountFrame();
    setStatus(title, message, !!canRetry);
    try {
      console.error("[AKRA popout] " + title + (message ? ": " + message : ""));
    } catch (_) {
    }
  }
  function openExternal(url) {
    if (!url) return;
    try {
      if (/^https?:\/\//i.test(url) && window.electronAPI && typeof window.electronAPI.invoke === "function") {
        window.electronAPI.invoke("orbit:open-external", url).catch(() => {
        });
        return;
      }
    } catch (_) {
    }
    try {
      window.open(url, "_blank", "noopener");
    } catch (_) {
    }
  }
  var widgetInvokeSeen = /* @__PURE__ */ new Set();
  function replyToWidget(source, payload) {
    if (!source) return;
    try {
      source.postMessage(payload, "*");
    } catch (_) {
    }
  }
  function handleWidgetMessage(data) {
    const d = data;
    if (!d || typeof d !== "object" || !widget) return;
    if (d.type === "argon-widget:ready") {
      return;
    }
    if (d.type === "argon-widget:open" && typeof d.url === "string") {
      openExternal(d.url);
      return;
    }
    if (d.type === "rakazo-page:open-link" && typeof d.url === "string") {
      openExternal(d.url);
      return;
    }
    if (d.type === "rakazo-page:copy" && typeof d.text === "string") {
      let ok = false;
      try {
        navigator.clipboard.writeText(d.text);
        ok = true;
      } catch (_) {
      }
      replyToWidget(d.__source, { type: "rakazo-page:copied", id: d.id, ok });
      return;
    }
    if (d.type === "argon-widget:set-state") {
      widget.sdkState = d.state && typeof d.state === "object" ? d.state : {};
      saveWidget(widget);
      return;
    }
    if (d.type === "argon-widget:invoke" && d.requestId !== void 0) {
      const source = d.__source;
      const requestId = typeof d.requestId === "string" ? d.requestId : "";
      const invoke = window.electronAPI && typeof window.electronAPI.invoke === "function" ? (channel, ...args) => window.electronAPI.invoke(channel, ...args) : null;
      const reply = (payload) => replyToWidget(source, { type: "argon-widget:invoke-result", requestId, ...payload });
      if (requestId) {
        if (widgetInvokeSeen.has(requestId)) return;
        widgetInvokeSeen.add(requestId);
        if (widgetInvokeSeen.size > 500) widgetInvokeSeen.clear();
      }
      replyToWidget(source, { type: "argon-widget:invoke-ack", requestId });
      handleWidgetInvoke({ channel: d.channel, args: d.args, invoke }).then((result) => reply({ ok: true, result })).catch((error) => reply({ ok: false, error: error && error.message ? error.message : String(error) }));
      return;
    }
    if (d.type === "argon-widget:error") {
      console.error("[AKRA widget]", d.message || "Widget error");
      return;
    }
    if (d.type === "argon-widget:notify") {
      console.info("[AKRA widget]", d.message || "");
      return;
    }
    if (d.type === "argon-widget:resize" || d.type === "argon-widget:ask" || d.type === "argon-widget:title") {
      return;
    }
    if (d.type === "akra-app:list" && d.requestId) {
      replyToWidget(d.__source, {
        type: "akra-app:reply",
        requestId: d.requestId,
        ok: true,
        widgets: Object.values(readRegistry()).map((w) => ({
          id: w.id,
          name: w.name || "",
          kind: w.kind || "",
          widgetId: w.widgetId || ""
        }))
      });
      return;
    }
    if (typeof d.type === "string" && d.type.startsWith("akra-app:") && d.requestId) {
      replyToWidget(d.__source, {
        type: "akra-app:reply",
        requestId: d.requestId,
        ok: false,
        error: "Open the board to use this action."
      });
    }
  }
  window.addEventListener("akra:native-widget-message", (event) => {
    const detail = event && event.detail;
    if (!detail || !detail.data || typeof detail.data !== "object") return;
    const d = detail.data;
    const source = detail.source;
    if (d.type === "argon-widget:ready") {
      try {
        const state = widget && widget.sdkState && typeof widget.sdkState === "object" ? widget.sdkState : {};
        replyToWidget(source, { type: "argon-widget:state", state });
        replyToWidget(source, {
          type: "akra-app:widgets",
          requestId: "",
          widgets: Object.values(readRegistry()).map((w) => ({
            id: w.id,
            name: w.name || "",
            kind: w.kind || "",
            widgetId: w.widgetId || ""
          }))
        });
      } catch (_) {
      }
      return;
    }
    handleWidgetMessage(Object.assign({}, d, { __source: source }));
  });
  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
  async function argonBaseUrl(api, onWait) {
    if (!api || typeof api.invoke !== "function") return ARGON_DEFAULT_URL;
    let status = null;
    try {
      status = await api.invoke("get-rakazo-status");
    } catch (_) {
    }
    if (status && status.state === "ready" && status.url) return status.url;
    try {
      status = await api.invoke("start-rakazo");
    } catch (_) {
    }
    if (status && status.state === "ready" && status.url) return status.url;
    for (let i = 0; i < 120; i += 1) {
      if (onWait) onWait(i);
      await sleep(1e3);
      try {
        status = await api.invoke("get-rakazo-status");
      } catch (_) {
      }
      if (status && status.state === "ready" && status.url) return status.url;
      if (status && status.state === "failed") break;
    }
    throw new Error(status && status.error || "ARGON did not start.");
  }
  async function mountArgon() {
    document.title = "ARGON";
    paintBackground();
    clearStatus();
    unmountFrame();
    const token = ++mountToken;
    const mountFrame = ensureFrame();
    const frameEl = mountFrame;
    retryAction = () => {
      mountArgon();
    };
    setStatus("Starting ARGON\u2026", "Booting the agent app and its web interface", false);
    try {
      const base = String(await argonBaseUrl(window.electronAPI, (i) => {
        if (i === 3) setStatus("Starting ARGON\u2026", "This can take a few seconds on the first run.", false);
      })).replace(/\/+$/, "/");
      if (token !== mountToken) return;
      setStatus("Opening ARGON\u2026", "", false);
      const res = await fetch(base, { cache: "no-cache" });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const html = await res.text();
      if (token !== mountToken) return;
      if (!window.NF || !window.NF.NativeWidgetHost) throw new Error("The widget runtime could not be loaded.");
      await window.NF.NativeWidgetHost.mountHtml(frameEl, html, {
        baseUrl: base,
        widgetId: "argon",
        widgetName: "ARGON",
        fill: true,
        onReady: () => {
          if (token === mountToken) clearStatus();
        }
      });
      if (token === mountToken) clearStatus();
    } catch (err) {
      if (token !== mountToken) return;
      showError("ARGON did not open", err && err.message ? err.message : String(err || "ARGON failed to load"), true);
    }
  }
  async function mountWidget() {
    if (widgetId === ARGON_ID) {
      await mountArgon();
      return;
    }
    widget = readWidget();
    if (!widget) {
      document.title = "AKRA";
      paintBackground();
      showError("Widget not found", "This widget is no longer on the AKRA board. Open the board to see your current widgets.", false);
      return;
    }
    document.title = widget.name || widgetKindLabel(widget.kind);
    paintBackground();
    clearStatus();
    unmountFrame();
    const token = ++mountToken;
    const mountFrame = ensureFrame();
    const frameEl = mountFrame;
    retryAction = () => {
      if (token) mountWidget();
    };
    if (widget.kind === "widget") {
      if (!widget.widgetId) {
        showError("Widget missing", "This card has no widget attached. Add it again from the Widget Gallery.", false);
        return;
      }
      if (!window.NF || !window.NF.NativeWidgetHost) {
        showError("Widget unavailable", "The widget runtime could not be loaded.", true);
        return;
      }
      try {
        await window.NF.NativeWidgetHost.mount(frameEl, {
          widgetId: widget.widgetId,
          widgetName: widget.name || "",
          botId: widget.botId || "",
          params: { botId: String(widget.botId || ""), widgetKey: widget.id || widgetId },
          fill: true,
          onReload: () => {
            mountWidget();
          }
        });
      } catch (err) {
        if (token !== mountToken) return;
        showError("Widget could not load", err && err.message ? err.message : String(err || "Widget failed to load"), true);
      }
      return;
    }
    if (widget.kind === "html") {
      if (!String(widget.html || "").trim()) {
        showError("Nothing to show", "Add some HTML to this widget in Widget Studio.", false);
        return;
      }
      if (!window.NF || !window.NF.NativeWidgetHost) {
        showError("Widget unavailable", "The widget runtime could not be loaded.", true);
        return;
      }
      try {
        await window.NF.NativeWidgetHost.mountHtml(frameEl, widgetHtmlDocument(widget.html), { fill: true });
      } catch (err) {
        if (token !== mountToken) return;
        showError("Widget could not load", err && err.message ? err.message : String(err || "Widget failed to load"), true);
      }
      return;
    }
    if (widget.kind === "page") {
      if (!widget.pageId) {
        showError("No page linked", "Pick an AKRA page for this widget in Widget Studio.", false);
        return;
      }
      if (!window.electronAPI || typeof window.electronAPI.invoke !== "function") {
        showError("AKRA is only available in the desktop app.", "", false);
        return;
      }
      try {
        const res = await window.electronAPI.invoke("rakazo-page-document", { pageId: widget.pageId });
        if (token !== mountToken) return;
        if (!res || !res.ok || !res.document) {
          showError("Page unavailable", res && res.error || "This AKRA page could not be loaded.", true);
          return;
        }
        await window.NF.NativeWidgetHost.mountHtml(frameEl, res.document, { fill: true });
      } catch (err) {
        if (token !== mountToken) return;
        showError("Page unavailable", err && err.message ? err.message : "This AKRA page could not be loaded.", true);
      }
      return;
    }
    if (widget.kind === "url") {
      if (widget.url) {
        try {
          window.location.replace(widget.url);
          return;
        } catch (_) {
        }
      }
      showError("No website set", "Add a URL for this widget in Widget Studio.", false);
      return;
    }
    showError("Widget unavailable", "This kind of widget opens from the AKRA board.", false);
  }
  if (retryEl) retryEl.addEventListener("click", () => {
    if (retryAction) retryAction();
  });
  mountWidget();
})();
