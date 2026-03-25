import 'dotenv/config';
import http from 'http';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { SSEServerTransport } from '@modelcontextprotocol/sdk/server/sse.js';
import { verifyApiKey } from './auth.js';
import { registerTools } from './tools/index.js';

/** @type {Map<string, { transport: SSEServerTransport, server: McpServer }>} */
const sessions = new Map();

function createMcpServer(user) {
  const server = new McpServer({
    name: 'songbook',
    version: '1.0.0',
  });
  registerTools(server, user);
  return server;
}

const httpServer = http.createServer(async (req, res) => {
  const baseUrl = `http://${req.headers.host ?? 'localhost'}`;
  const url = new URL(req.url ?? '/', baseUrl);

  if (req.method === 'GET' && url.pathname === '/sse') {
    const user = await verifyApiKey(req);
    if (!user) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Unauthorized', code: 'UNAUTHORIZED' }));
      return;
    }

    const server = createMcpServer(user);
    const transport = new SSEServerTransport('/messages', res);

    sessions.set(transport.sessionId, { transport, server });
    transport.onclose = () => sessions.delete(transport.sessionId);

    await server.connect(transport);
  } else if (req.method === 'POST' && url.pathname === '/messages') {
    const sessionId = url.searchParams.get('sessionId');
    const session = sessions.get(sessionId);
    if (!session) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Session not found' }));
      return;
    }
    await session.transport.handlePostMessage(req, res);
  } else {
    res.writeHead(404);
    res.end();
  }
});

const port = Number(process.env.PORT ?? 3001);
httpServer.listen(port, () => {
  console.log(`Songbook MCP server listening on port ${port}`);
  console.log(`SSE endpoint: http://localhost:${port}/sse`);
});
