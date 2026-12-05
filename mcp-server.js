/* ARGON MCP server.
 *
 * ARGON reaches the board, the host computer, the virtual devices and the
 * wallet through this one local streamable-HTTP endpoint. Every call is bearer
 * authenticated with a token ARGON generates on first launch.
 */
const http = require('http');
const express = require('express');
const { z } = require('zod');
const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const { StreamableHTTPServerTransport } = require('@modelcontextprotocol/sdk/server/streamableHttp.js');
const { componentHtml } = require('./component-widget');

const MCP_PORT = Number(process.env.ARGON_MCP_PORT) || 54322;

function textResult(value) {
  return { content: [{ type: 'text', text: JSON.stringify(value, null, 2) }] };
}

function errorResult(error) {
  return {
    isError: true,
    content: [{ type: 'text', text: JSON.stringify({ ok: false, error: String(error && error.message || error) }) }],
  };
}

function imageResult(frame, extra) {
  if (!frame || !frame.ok) return errorResult(new Error((frame && frame.error) || 'No image available.'));
  const match = /^data:([^;]+);base64,(.*)$/.exec(String(frame.dataUrl || ''));
  const content = [];
  if (match) content.push({ type: 'image', data: match[2], mimeType: match[1] });
  content.push({
    type: 'text',
    text: JSON.stringify({ ok: true, width: frame.width, height: frame.height, ...extra }),
  });
  return { content };
}

function buildServer(ctx) {
  const server = new McpServer({ name: 'argon', version: '1.0.0' });
  const service = ctx.service;
  const board = ctx.board;

  const boardCall = async (method, params) => {
    if (!board) throw new Error('The board is not connected.');
    return board.request(method, params || {});
  };

  /* ------------------------------------------------------------- Host Mac */
  server.registerTool(
    'computer_status',
    {
      title: 'Computer status',
      description: 'Report whether this Mac can be observed and controlled, including macOS permission state.',
      inputSchema: {},
    },
    async () => textResult(await service.hostStatus()),
  );

  server.registerTool(
    'computer_observe',
    {
      title: 'See the Mac screen',
      description: 'Capture the full Mac desktop as a PNG. Use the returned size as the coordinate space for clicks.',
      inputSchema: {},
    },
    async () => {
      try {
        return imageResult(await service.hostFrame(true));
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    'computer_act',
    {
      title: 'Control the Mac',
      description:
        'One tool for every pointer and keyboard action on the Mac: click, double-click, right-click, type, key or scroll. Click coordinates are true screen pixels from computer_observe. Requires the user to turn on “Let ARGON control” in the My Computer widget; otherwise it is refused.',
      inputSchema: {
        action: z.enum(['click', 'double-click', 'right-click', 'type', 'key', 'scroll']),
        x: z.number().optional().describe('X in true screen pixels (click)'),
        y: z.number().optional().describe('Y in true screen pixels (click)'),
        text: z.string().optional().describe('Text to type'),
        key: z.string().optional().describe('Key name for action=key, e.g. return, escape, tab, a, f5'),
        modifiers: z.array(z.enum(['cmd', 'shift', 'alt', 'ctrl'])).optional(),
        direction: z.enum(['up', 'down']).optional().describe('Scroll direction'),
        amount: z.number().int().min(1).max(50).optional(),
      },
    },
    async (args) => {
      try {
        const action = String(args.action || 'click');
        if (action === 'type') return textResult(await service.hostAgentInput({ kind: 'type', text: args.text || '' }));
        if (action === 'key') return textResult(await service.hostAgentInput({ kind: 'key', key: args.key || 'return', modifiers: args.modifiers }));
        if (action === 'scroll') {
          return textResult(
            await service.hostAgentInput({ kind: 'scroll', direction: args.direction, amount: args.amount, x: args.x, y: args.y }),
          );
        }
        const count = action === 'double-click' ? 2 : 1;
        const button = action === 'right-click' ? 'right' : 'left';
        return textResult(await service.hostAgentInput({ kind: 'click', x: args.x, y: args.y, button, count }));
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    'computer_open_app',
    {
      title: 'Open an app',
      description: 'Open a macOS application by name, e.g. Safari or Notes. Requires the user to turn on “Let ARGON control” in the My Computer widget; otherwise it is refused.',
      inputSchema: { name: z.string() },
    },
    async (args) => {
      try {
        return textResult(await service.hostAgentOpenApp(args.name));
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    'computer_windows',
    {
      title: 'List windows',
      description: 'List visible windows with their owning app, title and bounds.',
      inputSchema: {},
    },
    async () => {
      try {
        return textResult(await service.hostWindows());
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  /* --------------------------------------------- Virtual devices simulators */
  server.registerTool(
    'os_status',
    {
      title: 'List or inspect virtual devices',
      description:
        'With no arguments, list the available virtual device simulators and their machines (iPhone Duo via duorex, macOS VM, iPhone, UTM). With provider and id, report that machine’s lifecycle status.',
      inputSchema: {
        provider: z.enum(['duorex', 'terminal-mac', 'terminal-phone', 'utm']).optional(),
        id: z.string().optional(),
      },
    },
    async (args) => {
      try {
        if (!args.provider || !args.id) return textResult(await service.osList());
        return textResult(await service.osLifecycle({ provider: args.provider, id: args.id }, 'status'));
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    'os_lifecycle',
    {
      title: 'Start or stop a virtual device',
      description:
        'Boot or shut down a provider machine. Starting duorex installs it and the iOS simulator runtime on a fresh Mac if needed, so the first start can take a while.',
      inputSchema: {
        provider: z.enum(['duorex', 'terminal-mac', 'terminal-phone', 'utm']),
        id: z.string(),
        action: z.enum(['start', 'stop']),
      },
    },
    async (args) => {
      try {
        return textResult(await service.osLifecycle({ provider: args.provider, id: args.id }, args.action));
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    'os_observe',
    {
      title: 'See a virtual device',
      description: 'Capture a virtual device screen as a PNG.',
      inputSchema: {
        provider: z.enum(['duorex', 'terminal-mac', 'terminal-phone', 'utm']),
        id: z.string(),
      },
    },
    async (args) => {
      try {
        return imageResult(await service.osFrame({ provider: args.provider, id: args.id }, true));
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    'os_act',
    {
      title: 'Act inside a virtual device',
      description:
        'Click, double-click, right-click, scroll, type or press a key inside a virtual device. x and y are pixels in the observed frame.',
      inputSchema: {
        provider: z.enum(['duorex', 'terminal-mac', 'terminal-phone', 'utm']),
        id: z.string(),
        action: z.enum(['click', 'double-click', 'right-click', 'scroll', 'type', 'key']),
        x: z.number().optional(),
        y: z.number().optional(),
        direction: z.enum(['up', 'down']).optional(),
        text: z.string().optional(),
        key: z.string().optional(),
      },
    },
    async (args) => {
      try {
        const device = { provider: args.provider, id: args.id };
        const action = String(args.action || 'click');
        // The board sends coordinates already scaled to 0..1; the MCP contract
        // gives pixels in the observed frame, so convert with the frame size.
        let frameWidth = 1;
        let frameHeight = 1;
        if (args.provider === 'duorex') {
          const frame = await service.osFrame(device, false);
          if (frame && frame.ok) {
            frameWidth = frame.width || 1;
            frameHeight = frame.height || 1;
          }
        }
        const point = {
          x: frameWidth > 1 ? (Number(args.x) || 0) / frameWidth : (Number(args.x) || 0),
          y: frameHeight > 1 ? (Number(args.y) || 0) / frameHeight : (Number(args.y) || 0),
        };
        if (action === 'type') {
          return textResult(
            await service.osInput(device, { action: 'type', text: args.text || '' }),
          );
        }
        if (action === 'key') {
          return textResult(
            await service.osInput(device, { action: 'key', key: args.key || 'return' }),
          );
        }
        return textResult(
          await service.osInput(
            device,
            { ...args, ...point, frameWidth, frameHeight },
          ),
        );
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  /* --------------------------------------------------------------- Wallet */
  server.registerTool(
    'wallet_control',
    {
      title: 'Wallet status and controls',
      description:
        'status reports whether the local e-wallet is installed and running; setup installs and builds it once; start launches it; stop shuts it down.',
      inputSchema: { action: z.enum(['status', 'setup', 'start', 'stop']) },
    },
    async (args) => {
      try {
        const action = String(args.action || 'status');
        if (action === 'setup') return textResult(await service.walletSetup());
        if (action === 'start') return textResult(await service.walletStart());
        if (action === 'stop') return textResult(await service.walletStop());
        return textResult(await service.walletStatus());
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  /* -------------------------------------------------------------- Widgets */
  server.registerTool(
    'widgets_list',
    {
      title: 'List board widgets',
      description: 'List every widget on the ARGON board with its id, kind, name, geometry and state.',
      inputSchema: {},
    },
    async () => {
      try {
        return textResult(await boardCall('widgets.list'));
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    'widgets_create',
    {
      title: 'Create a board widget',
      description:
        'Create any kind of widget on the ARGON board: HTML/JS/CSS (html), a website or app (url), a React/TSX component exactly as pasted (component), one of the user\'s ARGON pages (page), this Mac (computer), a virtual device simulator (os) or the wallet (wallet). kind is optional and inferred from what you pass. It appears on the canvas immediately. If the user pasted a React or TSX component, do not rewrite it: pass the source unchanged as component (plus optional props) and the board compiles it and runs it for you. For a large HTML widget, pass draft:true with no html, add the code with widgets_update append, then finish with widgets_update commit:true. Anything that runs on the web can be a widget: 3D scenes, games, editors, charts, video, maps, terminals, embeds, OpenMausBot widgets.',
      inputSchema: {
        kind: z.enum(['html', 'url', 'page', 'computer', 'os', 'wallet', 'component', 'react', 'tsx', 'openmausbot']).optional(),
        name: z.string().optional(),
        html: z.string().optional(),
        url: z.string().optional(),
        pageId: z.string().optional(),
        x: z.number().optional(),
        y: z.number().optional(),
        w: z.number().optional(),
        h: z.number().optional(),
        draft: z.boolean().optional(),
        component: z.string().optional(),
        props: z.record(z.string(), z.any()).optional(),
      },
    },
    async (args) => {
      try {
        const input = { ...args };
        const component = typeof input.component === 'string' && input.component.trim()
          ? input.component
          : (['component', 'react', 'tsx'].includes(input.kind) && typeof input.html === 'string' && input.html.trim()
            ? input.html
            : '');
        if (component) {
          input.html = componentHtml({ component, props: input.props, title: input.name });
          input.kind = 'html';
          delete input.draft;
        }
        if (!input.kind) {
          if (typeof input.pageId === 'string' && input.pageId) input.kind = 'page';
          else if (typeof input.url === 'string' && input.url.trim()) input.kind = 'url';
          else input.kind = 'html';
        }
        if (['component', 'react', 'tsx'].includes(input.kind) && !component) {
          return textResult({ ok: false, error: 'Pass the component source as component (or html) to create that widget.' });
        }
        delete input.component;
        delete input.props;
        return textResult(await boardCall('widgets.create', input));
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    'widgets_update',
    {
      title: 'Update a board widget',
      description:
        'Rename a widget or replace its HTML, URL or linked page. To build a large widget, call this repeatedly with append to add one section of the HTML at a time (nothing renders while you draft), then call it once with commit:true to put the assembled document on screen. Sending html replaces the widget in one go and is checked; a broken or incomplete document is rejected and the previous version is kept.',
      inputSchema: {
        id: z.string(),
        name: z.string().optional(),
        html: z.string().optional(),
        append: z.string().optional(),
        commit: z.boolean().optional(),
        component: z.string().optional(),
        props: z.record(z.string(), z.any()).optional(),
        url: z.string().optional(),
        pageId: z.string().optional(),
      },
    },
    async (args) => {
      try {
        const input = { ...args };
        if (typeof input.component === 'string' && input.component.trim() && input.id) {
          const current = await boardCall('widgets.list');
          const found = (current && current.widgets || []).find((w) => w.id === input.id);
          input.html = componentHtml({
            component: input.component,
            props: input.props,
            title: input.name || (found && found.name),
          });
        }
        delete input.component;
        delete input.props;
        return textResult(await boardCall('widgets.update', input));
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    'widgets_move',
    {
      title: 'Move a widget',
      description: 'Move a widget to board coordinates.',
      inputSchema: { id: z.string(), x: z.number(), y: z.number() },
    },
    async (args) => {
      try {
        return textResult(await boardCall('widgets.move', args));
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    'widgets_resize',
    {
      title: 'Resize a widget',
      description: 'Resize a widget on the board.',
      inputSchema: { id: z.string(), w: z.number(), h: z.number() },
    },
    async (args) => {
      try {
        return textResult(await boardCall('widgets.resize', args));
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    'widgets_focus',
    {
      title: 'Focus a widget',
      description: 'Pan and zoom the board to a widget and select it.',
      inputSchema: { id: z.string() },
    },
    async (args) => {
      try {
        return textResult(await boardCall('widgets.focus', args));
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    'widgets_delete',
    {
      title: 'Delete a widget',
      description: 'Remove a widget from the board.',
      inputSchema: { id: z.string() },
    },
    async (args) => {
      try {
        return textResult(await boardCall('widgets.delete', args));
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    'widgets_state_get',
    {
      title: 'Read widget state',
      description: 'Read the JSON state a widget stored through the argon SDK.',
      inputSchema: { id: z.string() },
    },
    async (args) => {
      try {
        return textResult(await boardCall('widgets.state.get', args));
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    'widgets_state_set',
    {
      title: 'Write widget state',
      description: 'Write JSON state that the widget receives through the argon SDK.',
      inputSchema: { id: z.string(), state: z.any() },
    },
    async (args) => {
      try {
        return textResult(await boardCall('widgets.state.set', args));
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    'notes_create',
    {
      title: 'Create a note',
      description: 'Put a text note on the board.',
      inputSchema: {
        text: z.string(),
        x: z.number().optional(),
        y: z.number().optional(),
        w: z.number().optional(),
        h: z.number().optional(),
      },
    },
    async (args) => {
      try {
        return textResult(await boardCall('notes.create', args));
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  return server;
}

function startArgonMcp(ctx) {
  const token = ctx.token;
  const app = express();
  app.use(express.json({ limit: '25mb' }));

  app.use((req, res, next) => {
    const auth = String(req.headers.authorization || '');
    if (auth !== `Bearer ${token}`) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    next();
  });

  app.get('/health', (_req, res) => res.json({ ok: true, name: 'argon' }));

  // Stateless streamable HTTP: a fresh transport + server per request keeps the
  // endpoint simple and avoids session bookkeeping in the desktop app.
  app.all('/mcp', async (req, res) => {
    const server = buildServer(ctx);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on('close', () => {
      try { transport.close(); } catch (_) {}
      try { server.close(); } catch (_) {}
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (error) {
      if (!res.headersSent) {
        res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: String(error.message || error) }, id: null });
      }
    }
  });

  return new Promise((resolve, reject) => {
    const httpServer = http.createServer(app);
    httpServer.once('error', reject);
    httpServer.listen(MCP_PORT, '127.0.0.1', () => resolve({ port: MCP_PORT, server: httpServer }));
  });
}

module.exports = { startArgonMcp, MCP_PORT };
