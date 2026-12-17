import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express from 'express';
import { WebSocket, WebSocketServer } from 'ws';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);

interface ChatMessage {
  id: string;
  sender: string;
  role: 'host' | 'viewer';
  text: string;
  timestamp: number;
}

interface StreamSummary {
  id: string;
  title: string;
  hostName: string;
  category: string;
  resolution: '720p' | '1080p';
  startedAt: number;
  viewerCount: number;
  thumbnail: string | null;
}

interface StreamRoom {
  id: string;
  title: string;
  hostName: string;
  category: string;
  resolution: '720p' | '1080p';
  startedAt: number;
  thumbnail: string | null;
  broadcaster: WebSocket;
  broadcasterId: string;
  viewers: Map<string, WebSocket>;
  chatHistory: ChatMessage[];
  pinnedMessage: ChatMessage | null;
}

interface ClientSession {
  id: string;
  ws: WebSocket;
  roomId: string | null;
  role: 'directory' | 'broadcaster' | 'viewer';
  displayName: string;
  isAlive: boolean;
}

const rooms = new Map<string, StreamRoom>();
const sessions = new Map<WebSocket, ClientSession>();
const directorySubscribers = new Set<WebSocket>();

function generateRoomCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i += 1) {
    code += alphabet[crypto.randomInt(0, alphabet.length)];
  }
  return rooms.has(code) ? generateRoomCode() : code;
}

function sendJson(ws: WebSocket, payload: Record<string, unknown>): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function buildStreamSummary(room: StreamRoom): StreamSummary {
  return {
    id: room.id,
    title: room.title,
    hostName: room.hostName,
    category: room.category,
    resolution: room.resolution,
    startedAt: room.startedAt,
    viewerCount: room.viewers.size,
    thumbnail: room.thumbnail,
  };
}

function getActiveStreams(): StreamSummary[] {
  return Array.from(rooms.values())
    .sort((a, b) => b.startedAt - a.startedAt)
    .map(buildStreamSummary);
}

function broadcastDirectoryUpdate(): void {
  const streams = getActiveStreams();
  for (const subscriber of directorySubscribers) {
    sendJson(subscriber, { type: 'directory:update', streams });
  }
}

function broadcastToRoom(room: StreamRoom, payload: Record<string, unknown>): void {
  sendJson(room.broadcaster, payload);
  for (const viewerWs of room.viewers.values()) {
    sendJson(viewerWs, payload);
  }
}

function closeRoom(roomId: string, reason = 'El anfitrión finalizó la transmisión.'): void {
  const room = rooms.get(roomId);
  if (!room) return;

  for (const viewerWs of room.viewers.values()) {
    sendJson(viewerWs, { type: 'stream:ended', roomId, reason });
    const viewerSession = sessions.get(viewerWs);
    if (viewerSession) {
      viewerSession.roomId = null;
      viewerSession.role = 'directory';
    }
  }

  const hostSession = sessions.get(room.broadcaster);
  if (hostSession && hostSession.roomId === roomId) {
    hostSession.roomId = null;
    hostSession.role = 'directory';
  }

  rooms.delete(roomId);
  broadcastDirectoryUpdate();
}

function leaveViewerFromRoom(session: ClientSession): void {
  if (!session.roomId || session.role !== 'viewer') return;
  const room = rooms.get(session.roomId);
  if (room) {
    room.viewers.delete(session.id);
    sendJson(room.broadcaster, { type: 'viewer:left', viewerId: session.id });
    broadcastToRoom(room, {
      type: 'viewer:count',
      roomId: room.id,
      viewerCount: room.viewers.size,
    });
    broadcastDirectoryUpdate();
  }
  session.roomId = null;
  session.role = 'directory';
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, activeStreams: rooms.size });
  });

  app.get('/api/streams', (_req, res) => {
    res.json({ streams: getActiveStreams() });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws: WebSocket) => {
    const clientId = crypto.randomUUID();
    const session: ClientSession = {
      id: clientId,
      ws,
      roomId: null,
      role: 'directory',
      displayName: 'Espectador',
      isAlive: true,
    };
    sessions.set(ws, session);

    ws.on('pong', () => {
      session.isAlive = true;
    });

    ws.on('message', (rawData) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(rawData.toString()) as Record<string, unknown>;
      } catch {
        return;
      }

      const type = typeof msg.type === 'string' ? msg.type : '';

      switch (type) {
        case 'directory:subscribe': {
          directorySubscribers.add(ws);
          sendJson(ws, { type: 'directory:update', streams: getActiveStreams() });
          break;
        }

        case 'directory:unsubscribe': {
          directorySubscribers.delete(ws);
          break;
        }

        case 'stream:create': {
          if (session.roomId && session.role === 'broadcaster') {
            closeRoom(session.roomId);
          } else if (session.role === 'viewer') {
            leaveViewerFromRoom(session);
          }

          const roomId = generateRoomCode();
          const title = typeof msg.title === 'string' && msg.title.trim()
            ? msg.title.trim().slice(0, 90)
            : 'Transmisión en directo';
          const hostName = typeof msg.hostName === 'string' && msg.hostName.trim()
            ? msg.hostName.trim().slice(0, 40)
            : 'Anfitrión';
          const category = typeof msg.category === 'string' && msg.category.trim()
            ? msg.category.trim().slice(0, 32)
            : 'General';
          const resolution = msg.resolution === '1080p' ? '1080p' : '720p';

          const room: StreamRoom = {
            id: roomId,
            title,
            hostName,
            category,
            resolution,
            startedAt: Date.now(),
            thumbnail: null,
            broadcaster: ws,
            broadcasterId: session.id,
            viewers: new Map(),
            chatHistory: [],
            pinnedMessage: null,
          };

          rooms.set(roomId, room);
          session.roomId = roomId;
          session.role = 'broadcaster';
          session.displayName = hostName;

          sendJson(ws, {
            type: 'stream:created',
            stream: buildStreamSummary(room),
            chatHistory: room.chatHistory,
            pinnedMessage: room.pinnedMessage,
          });
          broadcastDirectoryUpdate();
          break;
        }

        case 'stream:update': {
          if (!session.roomId || session.role !== 'broadcaster') return;
          const room = rooms.get(session.roomId);
          if (!room) return;

          if (typeof msg.title === 'string' && msg.title.trim()) {
            room.title = msg.title.trim().slice(0, 90);
          }
          if (typeof msg.hostName === 'string' && msg.hostName.trim()) {
            room.hostName = msg.hostName.trim().slice(0, 40);
            session.displayName = room.hostName;
          }
          if (typeof msg.category === 'string' && msg.category.trim()) {
            room.category = msg.category.trim().slice(0, 32);
          }
          if (typeof msg.thumbnail === 'string' && msg.thumbnail.startsWith('data:image/jpeg;base64,') && msg.thumbnail.length < 220_000) {
            room.thumbnail = msg.thumbnail;
          }

          broadcastToRoom(room, {
            type: 'room:metadata',
            stream: buildStreamSummary(room),
          });
          broadcastDirectoryUpdate();
          break;
        }

        case 'stream:end': {
          if (session.roomId && session.role === 'broadcaster') {
            closeRoom(session.roomId);
          }
          break;
        }

        case 'viewer:join': {
          const requestedId = typeof msg.roomId === 'string' ? msg.roomId.trim().toUpperCase() : '';
          const room = rooms.get(requestedId);
          if (!room) {
            sendJson(ws, {
              type: 'room:error',
              message: 'La sala solicitada no está transmitiendo en este momento.',
            });
            return;
          }

          if (session.role === 'viewer' && session.roomId && session.roomId !== requestedId) {
            leaveViewerFromRoom(session);
          }

          const displayName = typeof msg.displayName === 'string' && msg.displayName.trim()
            ? msg.displayName.trim().slice(0, 32)
            : 'Espectador';

          session.roomId = room.id;
          session.role = 'viewer';
          session.displayName = displayName;
          room.viewers.set(session.id, ws);

          sendJson(ws, {
            type: 'room:state',
            viewerId: session.id,
            stream: buildStreamSummary(room),
            chatHistory: room.chatHistory,
            pinnedMessage: room.pinnedMessage,
          });

          sendJson(room.broadcaster, {
            type: 'viewer:joined',
            viewerId: session.id,
            displayName,
          });

          broadcastToRoom(room, {
            type: 'viewer:count',
            roomId: room.id,
            viewerCount: room.viewers.size,
          });
          broadcastDirectoryUpdate();
          break;
        }

        case 'viewer:leave': {
          leaveViewerFromRoom(session);
          break;
        }

        case 'rtc:offer': {
          if (!session.roomId || session.role !== 'broadcaster') return;
          const room = rooms.get(session.roomId);
          if (!room) return;
          const viewerId = typeof msg.viewerId === 'string' ? msg.viewerId : '';
          const viewerWs = room.viewers.get(viewerId);
          if (viewerWs && msg.sdp) {
            sendJson(viewerWs, {
              type: 'rtc:offer',
              sdp: msg.sdp,
            });
          }
          break;
        }

        case 'rtc:answer': {
          if (!session.roomId || session.role !== 'viewer') return;
          const room = rooms.get(session.roomId);
          if (!room || !msg.sdp) return;
          sendJson(room.broadcaster, {
            type: 'rtc:answer',
            viewerId: session.id,
            sdp: msg.sdp,
          });
          break;
        }

        case 'rtc:ice-candidate': {
          if (!session.roomId || !msg.candidate) return;
          const room = rooms.get(session.roomId);
          if (!room) return;
          if (session.role === 'broadcaster') {
            const viewerId = typeof msg.viewerId === 'string' ? msg.viewerId : '';
            const viewerWs = room.viewers.get(viewerId);
            if (viewerWs) {
              sendJson(viewerWs, {
                type: 'rtc:ice-candidate',
                candidate: msg.candidate,
              });
            }
          } else if (session.role === 'viewer') {
            sendJson(room.broadcaster, {
              type: 'rtc:ice-candidate',
              viewerId: session.id,
              candidate: msg.candidate,
            });
          }
          break;
        }

        case 'chat:send': {
          if (!session.roomId) return;
          const room = rooms.get(session.roomId);
          if (!room) return;
          const text = typeof msg.text === 'string' ? msg.text.trim().slice(0, 280) : '';
          if (!text) return;

          const senderName = typeof msg.sender === 'string' && msg.sender.trim()
            ? msg.sender.trim().slice(0, 32)
            : session.displayName;
          session.displayName = senderName;

          const chatMsg: ChatMessage = {
            id: crypto.randomUUID(),
            sender: senderName,
            role: session.role === 'broadcaster' ? 'host' : 'viewer',
            text,
            timestamp: Date.now(),
          };

          room.chatHistory.push(chatMsg);
          if (room.chatHistory.length > 100) {
            room.chatHistory.shift();
          }

          broadcastToRoom(room, { type: 'chat:message', message: chatMsg });
          break;
        }

        case 'chat:pin': {
          if (!session.roomId || session.role !== 'broadcaster') return;
          const room = rooms.get(session.roomId);
          if (!room) return;
          const messageId = typeof msg.messageId === 'string' ? msg.messageId : '';
          if (!messageId) {
            room.pinnedMessage = null;
          } else {
            const found = room.chatHistory.find((m) => m.id === messageId) ?? null;
            room.pinnedMessage = found;
          }
          broadcastToRoom(room, { type: 'chat:pinned', pinnedMessage: room.pinnedMessage });
          break;
        }

        case 'reaction:send': {
          if (!session.roomId) return;
          const room = rooms.get(session.roomId);
          if (!room) return;
          const validKinds = ['applause', 'fire', 'heart', 'spark'];
          const kind = typeof msg.kind === 'string' && validKinds.includes(msg.kind) ? msg.kind : 'heart';
          const sender = typeof msg.sender === 'string' && msg.sender.trim()
            ? msg.sender.trim().slice(0, 32)
            : session.displayName;

          broadcastToRoom(room, {
            type: 'reaction:burst',
            reaction: {
              id: crypto.randomUUID(),
              kind,
              sender,
              timestamp: Date.now(),
            },
          });
          break;
        }

        default:
          break;
      }
    });

    ws.on('close', () => {
      directorySubscribers.delete(ws);
      const current = sessions.get(ws);
      if (current) {
        if (current.roomId && current.role === 'broadcaster') {
          closeRoom(current.roomId, 'El anfitrión cerró la sesión de transmisión.');
        } else if (current.role === 'viewer') {
          leaveViewerFromRoom(current);
        }
      }
      sessions.delete(ws);
    });
  });

  const heartbeatInterval = setInterval(() => {
    for (const [ws, session] of sessions.entries()) {
      if (!session.isAlive) {
        ws.terminate();
        continue;
      }
      session.isAlive = false;
      ws.ping();
    }
  }, 25000);

  wss.on('close', () => {
    clearInterval(heartbeatInterval);
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexPath = path.join(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Build not found');
      }
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Onda Vivo server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
