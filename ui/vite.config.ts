import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import postcss from 'postcss';
import { defineConfig } from 'vite';

// Split a selector list on top-level commas only (keeps :is(a, b) intact).
function splitSelectors(list: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let quote = '';
  let start = 0;
  for (let i = 0; i < list.length; i += 1) {
    const ch = list[i];
    if (quote) {
      if (ch === quote && list[i - 1] !== '\\') quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (ch === '(' || ch === '[') depth += 1;
    else if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1);
    else if (ch === ',' && depth === 0) {
      out.push(list.slice(start, i));
      start = i + 1;
    }
  }
  out.push(list.slice(start));
  return out;
}

const SCOPE = '#typing-bar-wrap';

// The typing bar now runs inside the board page instead of its own iframe
// document. Scope every Tailwind/bar rule under #typing-bar-wrap so it cannot
// leak into the canvas, and map the old document roots onto the wrapper.
function scopeSelector(selector: string): string {
  const s = selector.trim();
  if (!s) return s;
  if (s === '*') return SCOPE + ' *';
  // Already scoped to the bar: leave the selector as written.
  if (s === SCOPE || s.startsWith(SCOPE + ' ') || s.startsWith(SCOPE + ':') || s.startsWith(SCOPE + '.') || s.startsWith(SCOPE + '[') || s.startsWith(SCOPE + ',')) return s;
  if (s === 'html' || s === 'body' || s === ':root' || s === ':host') return SCOPE;
  if (/^(html|body|:root|:host)(?=[.:#\[ >+~])/.test(s)) {
    return s.replace(/^(html|body|:root|:host)/, SCOPE);
  }
  if (/^#root(?=[.:#\[ >+~]|$)/.test(s)) {
    return s.replace(/^#root/, SCOPE + ' #root');
  }
  return SCOPE + ' ' + s;
}

function scopeTypingBarCss() {
  return {
    name: 'scope-typing-bar-css',
    apply: 'build' as const,
    enforce: 'post' as const,
    generateBundle(_options: unknown, bundle: Record<string, any>) {
      for (const [fileName, item] of Object.entries(bundle)) {
        if (!item || item.type !== 'asset' || !fileName.endsWith('.css')) continue;
        const raw = typeof item.source === 'string' ? item.source : Buffer.from(item.source).toString('utf8');
        const root = postcss.parse(raw);
        root.walkRules((rule: any) => {
          const parent = rule.parent;
          if (parent && parent.type === 'atrule' && /keyframes$/i.test(parent.name || '')) return;
          rule.selector = splitSelectors(rule.selector).map(scopeSelector).join(', ');
        });
        item.source = root.toString();
      }
    },
  };
}

// The typing bar is built straight into resources/typing-bar, which is what
// main.js serves. It is loaded directly by renderer/index.html, so the file
// names are fixed and the CSS is scoped to the bar wrapper.
export default defineConfig(() => {
  return {
    base: '/',
    plugins: [react(), tailwindcss(), scopeTypingBarCss()],
    resolve: {
      // One React copy for the bar and metal-fx, or hooks fail with a null dispatcher.
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(__dirname, './src'),
        // Local copy of robot-heads with a 20 fps ticker. The software 3D
        // canvas renderer ran at 60 fps and used most of the bar's CPU.
        'robot-heads': path.resolve(__dirname, './vendor/robot-heads/index.js'),
      },
    },
    build: {
      outDir: path.resolve(__dirname, '../resources/typing-bar'),
      emptyOutDir: false,
      assetsDir: 'assets',
      cssCodeSplit: false,
      rollupOptions: {
        output: {
          entryFileNames: 'assets/typing-bar.js',
          chunkFileNames: 'assets/typing-bar-[hash].js',
          assetFileNames: (info: any) => {
            const names = Array.isArray(info.names) ? info.names : [info.name || ''];
            return names.some((n: string) => n.endsWith('.css'))
              ? 'assets/typing-bar.css'
              : 'assets/typing-bar-[hash][extname]';
          },
        },
      },
    },
    server: {
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
