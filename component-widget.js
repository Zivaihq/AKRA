/* Turns a pasted React component into a widget that runs the component itself.
 *
 * Hand-porting a 900-line component to vanilla JS loses sections, so nothing is
 * rewritten here: the source is type-stripped and compiled to plain h() calls,
 * and it runs on Preact, which is bundled into assets/react-runtime.js.
 */
const fs = require('fs');
const path = require('path');
const ts = require('typescript');

const RUNTIME_PATH = path.join(__dirname, 'assets', 'react-runtime.js');
let runtimeCache = null;

function reactRuntime() {
  if (runtimeCache !== null) return runtimeCache;
  try {
    runtimeCache = fs.readFileSync(RUNTIME_PATH, 'utf8');
  } catch (_) {
    runtimeCache = '';
  }
  return runtimeCache;
}

function escapeScript(code) {
  // A literal </script> inside the component would end our script element early.
  return String(code).replace(/<\/(script)/gi, '<\\/$1');
}

function compileComponent(source) {
  const out = ts.transpileModule(String(source || ''), {
    compilerOptions: {
      target: ts.ScriptTarget.ES2019,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.React,
      jsxFactory: 'React.createElement',
      jsxFragmentFactory: 'React.Fragment',
      esModuleInterop: true,
      allowJs: true,
      removeComments: false,
    },
    reportDiagnostics: true,
  });
  const fatal = (out.diagnostics || []).filter((d) => d.category === ts.DiagnosticCategory.Error);
  // transpileModule only reports syntactic errors; those are real.
  if (fatal.length) {
    const first = fatal[0];
    const text = ts.flattenDiagnosticMessageText(first.messageText, ' ');
    const pos = first.file && typeof first.start === 'number'
      ? first.file.getLineAndCharacterOfPosition(first.start)
      : null;
    const where = pos ? ' (line ' + (pos.line + 1) + ':' + (pos.character + 1) + ')' : '';
    throw new Error('The component has a syntax error' + where + ': ' + text);
  }
  return out.outputText;
}

function componentHtml({ component, props, title }) {
  const code = compileComponent(component);
  const runtime = reactRuntime();
  if (!runtime) throw new Error('The React runtime is missing from this build.');
  const data = JSON.stringify(props && typeof props === 'object' ? props : {});
  const heading = String(title || 'React component').replace(/[<>&]/g, ' ');
  return '<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
    '<title>' + heading + '</title>\n' +
    '<style>\n' +
    'html,body{margin:0;padding:0;height:100%;background:transparent;overflow:hidden}\n' +
    '#argon-root{height:100%;width:100%;display:flex;align-items:center;justify-content:center}\n' +
    '*{box-sizing:border-box}\n' +
    '</style>\n</head>\n<body>\n<div id="argon-root"></div>\n' +
    '<script>' + escapeScript(runtime) + '</script>\n' +
    '<script>\n' +
    'var React = window.ArgonReact;\n' +
    'var preact = window.preact;\n' +
    'var exports = {};\n' +
    'var module = { exports: exports };\n' +
    'function require(name){\n' +
    '  if(name==="react"||name==="preact") return window.ArgonReact;\n' +
    '  if(name==="react-dom") return window.preact;\n' +
    '  throw new Error("The component imports " + name + ", which a widget cannot load.");\n' +
    '}\n' +
    '</script>\n' +
    '<script>\n' + escapeScript(code) + '</script>\n' +
    '<script>\n' +
    '(function(){\n' +
    '  var React = window.ArgonReact;\n' +
    '  var preact = window.preact;\n' +
    '  var names = Object.keys(exports);\n' +
    '  var Comp = exports.default;\n' +
    '  if(typeof Comp !== "function"){\n' +
    '    var named = names.filter(function(k){ return typeof exports[k] === "function" && /^[A-Z]/.test(k); });\n' +
    '    Comp = named.length ? exports[named[0]] : null;\n' +
    '  }\n' +
    '  if(typeof Comp !== "function") throw new Error("No React component was exported from the source.");\n' +
    '  preact.render(React.createElement(Comp, ' + data + '), document.getElementById("argon-root"));\n' +
    '})();\n' +
    '</script>\n' +
    '</body>\n</html>\n';
}

module.exports = { componentHtml, compileComponent };
