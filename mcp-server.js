// mcp-server.js
// MCP (Model Context Protocol) server for AKRA
// Runs in main process, communicates with renderer via board:rpc

const { Server } = require('@modelcontextprotocol/sdk/server/index.js');
const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js');
const { CallToolRequestSchema, ListToolsRequestSchema } = require('@modelcontextprotocol/sdk/types.js');

let boardRpc = null;
let mainWindow = null;

function setRpc(rpc, window) {
  boardRpc = rpc;
  mainWindow = window;
}

// Tool definitions
const tools = [
  // Board operations
  {
    name: 'board_list',
    description: 'List all boards',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'board_get',
    description: 'Get a board by ID (decrypted, requires user key)',
    inputSchema: { type: 'object', properties: { boardId: { type: 'string', format: 'uuid' } }, required: ['boardId'] },
  },
  {
    name: 'board_create',
    description: 'Create a new board',
    inputSchema: { type: 'object', properties: { name: { type: 'string' }, template: { type: 'string' } }, required: ['name'] },
  },
  {
    name: 'board_update',
    description: 'Update board metadata',
    inputSchema: { type: 'object', properties: { boardId: { type: 'string', format: 'uuid' }, name: { type: 'string' } }, required: ['boardId'] },
  },
  {
    name: 'board_delete',
    description: 'Delete a board',
    inputSchema: { type: 'object', properties: { boardId: { type: 'string', format: 'uuid' } }, required: ['boardId'] },
  },
  {
    name: 'board_switch',
    description: 'Switch to a different board',
    inputSchema: { type: 'object', properties: { boardId: { type: 'string', format: 'uuid' } }, required: ['boardId'] },
  },
  {
    name: 'board_duplicate',
    description: 'Duplicate a board',
    inputSchema: { type: 'object', properties: { boardId: { type: 'string', format: 'uuid' } }, required: ['boardId'] },
  },

  // Widget operations
  {
    name: 'widget_create',
    description: 'Create a new widget',
    inputSchema: { type: 'object', properties: { kind: { type: 'string' }, name: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' }, w: { type: 'number' }, h: { type: 'number' }, config: { type: 'object' } }, required: ['kind'] },
  },
  {
    name: 'widget_update',
    description: 'Update a widget',
    inputSchema: { type: 'object', properties: { widgetId: { type: 'string' }, name: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' }, w: { type: 'number' }, h: { type: 'number' }, config: { type: 'object' } }, required: ['widgetId'] },
  },
  {
    name: 'widget_delete',
    description: 'Delete a widget',
    inputSchema: { type: 'object', properties: { widgetId: { type: 'string' } }, required: ['widgetId'] },
  },
  {
    name: 'widget_list',
    description: 'List all widgets on current board',
    inputSchema: { type: 'object', properties: {} },
  },

  // Note operations
  {
    name: 'note_create',
    description: 'Create a note',
    inputSchema: { type: 'object', properties: { text: { type: 'string' }, color: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' }, w: { type: 'number' }, h: { type: 'number' } }, required: ['text'] },
  },
  {
    name: 'note_update',
    description: 'Update a note',
    inputSchema: { type: 'object', properties: { noteId: { type: 'string' }, text: { type: 'string' }, color: { type: 'string' } }, required: ['noteId'] },
  },
  {
    name: 'note_delete',
    description: 'Delete a note',
    inputSchema: { type: 'object', properties: { noteId: { type: 'string' } }, required: ['noteId'] },
  },

  // Frame operations
  {
    name: 'frame_create',
    description: 'Create a frame',
    inputSchema: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' }, w: { type: 'number' }, h: { type: 'number' }, title: { type: 'string' }, color: { type: 'string' } }, required: ['x', 'y', 'w', 'h', 'title'] },
  },
  {
    name: 'frame_update',
    description: 'Update a frame',
    inputSchema: { type: 'object', properties: { frameId: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' }, w: { type: 'number' }, h: { type: 'number' }, title: { type: 'string' }, color: { type: 'string' }, collapsed: { type: 'boolean' } }, required: ['frameId'] },
  },
  {
    name: 'frame_delete',
    description: 'Delete a frame',
    inputSchema: { type: 'object', properties: { frameId: { type: 'string' } }, required: ['frameId'] },
  },
  {
    name: 'frame_list',
    description: 'List all frames on current board',
    inputSchema: { type: 'object', properties: {} },
  },

  // Camera bookmarks
  {
    name: 'camera_bookmarks_list',
    description: 'List camera bookmarks',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'camera_goto',
    description: 'Go to a camera bookmark',
    inputSchema: { type: 'object', properties: { bookmarkId: { type: 'string' }, index: { type: 'number' } }, required: [] },
  },
  {
    name: 'camera_bookmark_save',
    description: 'Save current camera as bookmark',
    inputSchema: { type: 'object', properties: { name: { type: 'string' } } },
  },

  // Calendar & Tasks
  {
    name: 'calendar_list',
    description: 'List calendar events',
    inputSchema: { type: 'object', properties: { timeMin: { type: 'string' }, timeMax: { type: 'string' } } },
  },
  {
    name: 'calendar_create_event',
    description: 'Create a calendar event',
    inputSchema: { type: 'object', properties: { summary: { type: 'string' }, start: { type: 'string', format: 'date-time' }, end: { type: 'string', format: 'date-time' }, calendarId: { type: 'string' } }, required: ['summary', 'start', 'end'] },
  },
  {
    name: 'tasks_create',
    description: 'Create a task',
    inputSchema: { type: 'object', properties: { title: { type: 'string' }, dueDate: { type: 'string', format: 'date' }, notes: { type: 'string' } }, required: ['title'] },
  },
  {
    name: 'tasks_update',
    description: 'Update a task',
    inputSchema: { type: 'object', properties: { taskId: { type: 'string' }, title: { type: 'string' }, completed: { type: 'boolean' }, dueDate: { type: 'string', format: 'date' } }, required: ['taskId'] },
  },

  // Web Clipper
  {
    name: 'clipper_clip',
    description: 'Clip a URL into Orbit',
    inputSchema: { type: 'object', properties: { url: { type: 'string', format: 'uri' } }, required: ['url'] },
  },
  {
    name: 'clipper_get_reader',
    description: 'Get reader mode content',
    inputSchema: { type: 'object', properties: { clipId: { type: 'string' } }, required: ['clipId'] },
  },
  {
    name: 'clipper_list',
    description: 'List clipped articles',
    inputSchema: { type: 'object', properties: {} },
  },

  // Live Data
  {
    name: 'live_data_add_symbol',
    description: 'Add a stock symbol',
    inputSchema: { type: 'object', properties: { symbol: { type: 'string' } }, required: ['symbol'] },
  },
  {
    name: 'live_data_add_crypto',
    description: 'Add a cryptocurrency',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
  },
  {
    name: 'live_data_set_weather',
    description: 'Set weather location',
    inputSchema: { type: 'object', properties: { location: { type: 'string' } }, required: ['location'] },
  },
  {
    name: 'live_data_add_feed',
    description: 'Add a news RSS feed',
    inputSchema: { type: 'object', properties: { url: { type: 'string', format: 'uri' } }, required: ['url'] },
  },
  {
    name: 'live_data_remove_symbol',
    description: 'Remove a stock symbol',
    inputSchema: { type: 'object', properties: { symbol: { type: 'string' } }, required: ['symbol'] },
  },
  {
    name: 'live_data_remove_crypto',
    description: 'Remove a cryptocurrency',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
  },
  {
    name: 'live_data_remove_feed',
    description: 'Remove a news RSS feed',
    inputSchema: { type: 'object', properties: { url: { type: 'string', format: 'uri' } }, required: ['url'] },
  },

  // Terminal/Editor
  {
    name: 'terminal_exec',
    description: 'Execute terminal command (requires armed terminal)',
    inputSchema: { type: 'object', properties: { command: { type: 'string' }, cwd: { type: 'string' } }, required: ['command'] },
  },
  {
    name: 'editor_open',
    description: 'Open file in editor',
    inputSchema: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
  },
  {
    name: 'editor_save',
    description: 'Save file in editor',
    inputSchema: { type: 'object', properties: { path: { type: 'string' }, content: { type: 'string' } }, required: ['path', 'content'] },
  },
  {
    name: 'editor_list_files',
    description: 'List files in the editor workspace',
    inputSchema: { type: 'object', properties: {} },
  },

  // Charts
  {
    name: 'charts_set_data',
    description: 'Set chart data',
    inputSchema: { type: 'object', properties: { panelId: { type: 'string' }, series: { type: 'array', items: { type: 'object' } }, type: { type: 'string', enum: ['line', 'bar', 'area', 'pie', 'scatter', 'kpi'] } }, required: ['panelId', 'series', 'type'] },
  },
  {
    name: 'charts_add_panel',
    description: 'Add a chart panel',
    inputSchema: { type: 'object', properties: { type: { type: 'string', enum: ['line', 'bar', 'area', 'pie', 'scatter', 'kpi'] }, title: { type: 'string' }, data: { type: 'array', items: { type: 'number' } } }, required: ['type'] },
  },
  {
    name: 'charts_remove_panel',
    description: 'Remove a chart panel',
    inputSchema: { type: 'object', properties: { panelId: { type: 'string' } }, required: ['panelId'] },
  },
  {
    name: 'charts_update_panel',
    description: 'Update a chart panel',
    inputSchema: { type: 'object', properties: { panelId: { type: 'string' }, title: { type: 'string' }, type: { type: 'string', enum: ['line', 'bar', 'area', 'pie', 'scatter', 'kpi'] }, data: { type: 'array', items: { type: 'number' } }, delta: { type: 'number' } }, required: ['panelId'] },
  },

  // Kanban
  {
    name: 'kanban_create_card',
    description: 'Create a Kanban card',
    inputSchema: { type: 'object', properties: { columnId: { type: 'string' }, title: { type: 'string' }, description: { type: 'string' }, dueDate: { type: 'string', format: 'date' }, labels: { type: 'array', items: { type: 'string' } } }, required: ['columnId', 'title'] },
  },
  {
    name: 'kanban_move_card',
    description: 'Move a Kanban card',
    inputSchema: { type: 'object', properties: { cardId: { type: 'string' }, columnId: { type: 'string' }, position: { type: 'number' } }, required: ['cardId', 'columnId'] },
  },
  {
    name: 'kanban_create_column',
    description: 'Create a Kanban column',
    inputSchema: { type: 'object', properties: { title: { type: 'string' } }, required: ['title'] },
  },
  {
    name: 'kanban_update_card',
    description: 'Update a Kanban card',
    inputSchema: { type: 'object', properties: { cardId: { type: 'string' }, title: { type: 'string' }, description: { type: 'string' }, dueDate: { type: 'string', format: 'date' }, labels: { type: 'array', items: { type: 'string' } }, columnId: { type: 'string' } }, required: ['cardId'] },
  },

  // Media Player
  {
    name: 'media_play',
    description: 'Play media',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'media_pause',
    description: 'Pause media',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'media_next',
    description: 'Next track',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'media_prev',
    description: 'Previous track',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'media_add_to_queue',
    description: 'Add to queue',
    inputSchema: { type: 'object', properties: { trackId: { type: 'string' }, url: { type: 'string' }, name: { type: 'string' } }, required: [] },
  },
  {
    name: 'media_set_volume',
    description: 'Set media player volume',
    inputSchema: { type: 'object', properties: { volume: { type: 'number', minimum: 0, maximum: 1 } }, required: ['volume'] },
  },

  // Email
  {
    name: 'email_list',
    description: 'List emails',
    inputSchema: { type: 'object', properties: { maxResults: { type: 'number' }, query: { type: 'string' } } },
  },
  {
    name: 'email_get_thread',
    description: 'Get email thread',
    inputSchema: { type: 'object', properties: { threadId: { type: 'string' } }, required: ['threadId'] },
  },
  {
    name: 'email_mark_read',
    description: 'Mark an email as read',
    inputSchema: { type: 'object', properties: { emailId: { type: 'string' } }, required: ['emailId'] },
  },

  // PDF
  {
    name: 'pdf_open',
    description: 'Open PDF',
    inputSchema: { type: 'object', properties: { url: { type: 'string', format: 'uri' } }, required: ['url'] },
  },
  {
    name: 'pdf_add_annotation',
    description: 'Add annotation to PDF',
    inputSchema: { type: 'object', properties: { page: { type: 'number' }, type: { type: 'string', enum: ['highlight', 'note', 'ink'] }, content: { type: 'string' }, position: { type: 'object' } }, required: ['page', 'type', 'content'] },
  },
  {
    name: 'pdf_get_annotations',
    description: 'Get annotations for the open PDF',
    inputSchema: { type: 'object', properties: {} },
  },

  // AI Image
  {
    name: 'ai_image_generate',
    description: 'Generate image',
    inputSchema: { type: 'object', properties: { prompt: { type: 'string' }, provider: { type: 'string', enum: ['openai', 'replicate', 'local'] }, model: { type: 'string' }, width: { type: 'number' }, height: { type: 'number' } }, required: ['prompt'] },
  },
  {
    name: 'ai_image_save',
    description: 'Save generated image to Orbit',
    inputSchema: { type: 'object', properties: { imageId: { type: 'string' } }, required: ['imageId'] },
  },
  {
    name: 'ai_image_history',
    description: 'List generated images',
    inputSchema: { type: 'object', properties: {} },
  },

  // Gallery
  {
    name: 'gallery_search',
    description: 'Search widget gallery',
    inputSchema: { type: 'object', properties: { query: { type: 'string' }, category: { type: 'string' } } },
  },
  {
    name: 'gallery_install',
    description: 'Install widget (requires user confirmation)',
    inputSchema: { type: 'object', properties: { widgetId: { type: 'string' } }, required: ['widgetId'] },
  },

  // Agent undo (user-only, NOT exposed to agent)
  {
    name: 'board_undo_run',
    description: 'Undo last agent run (user-only)',
    inputSchema: { type: 'object', properties: { runId: { type: 'string' } } },
  },
  {
    name: 'board_list_agent_runs',
    description: 'List agent runs (user-only)',
    inputSchema: { type: 'object', properties: {} },
  },
];

// Create MCP server
const server = new Server(
  { name: 'akra-mcp', version: '1.0.0' },
  { capabilities: { tools: {} } }
);

// Tool handlers
server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools }));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;
  
  if (!boardRpc) {
    return { content: [{ type: 'text', text: 'Board RPC not initialized' }], isError: true };
  }

  try {
    // Forward to renderer via board RPC
    const result = await boardRpc(name, args);
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
  } catch (error) {
    return { content: [{ type: 'text', text: error.message }], isError: true };
  }
});

async function startMcpServer(rpc, window) {
  setRpc(rpc, window);
  
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.log('MCP server started on stdio');
  
  // Handle shutdown
  process.on('SIGINT', async () => {
    await server.close();
    process.exit(0);
  });
}

// ============================================================
// HTTP MCP endpoint (Streamable HTTP, JSON responses)
// The ARGON app connects to AKRA as an MCP server over http on this port.
// ============================================================
const http = require('http');

const MCP_HTTP_PORT = Number(process.env.AKRA_MCP_HTTP_PORT) || 54322;

function mcpResult(id, result) {
  return { jsonrpc: '2.0', id, result };
}

function mcpError(id, code, message) {
  return { jsonrpc: '2.0', id: id === undefined ? null : id, error: { code, message } };
}

// One JSON-RPC message in, one reply out (or null for notifications).
async function mcpHandleMessage(message, rpc) {
  if (!message || typeof message !== 'object' || typeof message.method !== 'string') {
    return mcpError(message && message.id, -32600, 'Invalid Request');
  }
  const { id, method, params } = message;
  const isNotification = id === undefined || id === null;

  if (method === 'initialize') {
    const asked = params && params.protocolVersion;
    return mcpResult(id, {
      protocolVersion: typeof asked === 'string' && asked ? asked : '2024-11-05',
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: 'argon-mcp', version: '1.0.0' },
    });
  }
  if (method === 'ping') return mcpResult(id, {});
  if (method === 'tools/list') return mcpResult(id, { tools });
  if (method === 'resources/list') return mcpResult(id, { resources: [] });
  if (method === 'resources/templates/list') return mcpResult(id, { resourceTemplates: [] });
  if (method === 'prompts/list') return mcpResult(id, { prompts: [] });
  if (method === 'tools/call') {
    const name = params && params.name;
    const args = (params && params.arguments) || {};
    if (!rpc) return mcpResult(id, { content: [{ type: 'text', text: 'Board RPC not initialized' }], isError: true });
    try {
      const result = await rpc(name, args);
      return mcpResult(id, { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] });
    } catch (error) {
      return mcpResult(id, { content: [{ type: 'text', text: error.message }], isError: true });
    }
  }
  if (isNotification || method.startsWith('notifications/')) return null;
  return mcpError(id, -32601, 'Method not found: ' + method);
}

function startMcpHttpServer(rpc, port = MCP_HTTP_PORT) {
  setRpc(rpc, null);
  const httpServer = http.createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
    if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
    const url = String(req.url || '');
    if (!url.startsWith('/mcp')) { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('Not found'); return; }
    if (req.method === 'GET' || req.method === 'DELETE') {
      // Stateless server: no SSE stream and no session to delete.
      res.writeHead(405, { Allow: 'POST', 'Content-Type': 'text/plain' });
      res.end('Use POST');
      return;
    }
    if (req.method !== 'POST') { res.writeHead(405, { Allow: 'POST' }); res.end(); return; }
    let body = '';
    req.on('data', (chunk) => { body += chunk; if (body.length > 4 * 1024 * 1024) req.destroy(); });
    req.on('end', async () => {
      let payload;
      try {
        payload = JSON.parse(body || '{}');
      } catch (_) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(mcpError(null, -32700, 'Parse error')));
        return;
      }
      const batch = Array.isArray(payload) ? payload : [payload];
      const replies = [];
      for (const message of batch) {
        const reply = await mcpHandleMessage(message, rpc);
        if (reply) replies.push(reply);
      }
      if (!replies.length) { res.writeHead(202); res.end(); return; }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(Array.isArray(payload) ? replies : replies[0]));
    });
  });
  httpServer.on('error', (error) => console.warn('MCP HTTP server not started:', error.message));
  httpServer.listen(port, '127.0.0.1', () => {
    console.log('MCP HTTP server listening on http://127.0.0.1:' + port + '/mcp');
  });
  return httpServer;
}

module.exports = { startMcpServer, startMcpHttpServer, server, tools, setRpc };