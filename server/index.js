import http from 'node:http';
import { WebSocketServer } from 'ws';
import { COOKIE_NAME, getUserFromToken } from './auth.js';
import { createApp } from './app.js';

const PORT = Number(process.env.PORT || 3000);
const wsClients = new Set();

function getOnlineStudentIds() {
  const ids = new Set();
  for (const c of wsClients) {
    if (c.ws.readyState === 1 && c.role === 'student') ids.add(c.userId);
  }
  return Array.from(ids);
}

function broadcast(type) {
  const msg = JSON.stringify({
    type,
    onlineStudentIds: getOnlineStudentIds(),
    ts: Date.now(),
  });
  for (const c of wsClients) {
    if (c.ws.readyState === 1) {
      try {
        c.ws.send(msg);
      } catch {
        // ignore
      }
    }
  }
}

function parseCookieHeader(str = '') {
  const out = {};
  for (const part of String(str).split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

const app = createApp({ broadcast, getWsOnlineIds: getOnlineStudentIds });
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

wss.on('connection', async (ws, req) => {
  try {
    const url = new URL(req.url || '/ws', `http://${req.headers.host || 'localhost'}`);
    const cookies = parseCookieHeader(req.headers.cookie || '');
    const token = url.searchParams.get('token') || cookies[COOKIE_NAME];
    const user = await getUserFromToken(token);
    if (!user) {
      ws.close(4001, 'Unauthorized');
      return;
    }

    const client = { ws, userId: user.id, role: user.role };
    wsClients.add(client);
    ws.send(JSON.stringify({ type: 'connected', onlineStudentIds: getOnlineStudentIds() }));
    broadcast('presence');

    ws.on('message', (raw) => {
      try {
        const m = JSON.parse(String(raw));
        if (m.type === 'ping') ws.send(JSON.stringify({ type: 'pong' }));
      } catch {
        // ignore
      }
    });

    ws.on('close', () => {
      wsClients.delete(client);
      broadcast('presence');
    });
  } catch {
    ws.close(4001, 'Unauthorized');
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`NotVer CAKU sade surum http://localhost:${PORT} adresinde calisiyor.`);
});
