import cors from 'cors';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Server, type Socket } from 'socket.io';
import type {
  BotCommandType,
  BotDifficulty,
  MapIdOrRandom,
  PlayerInput,
  PlayerLoadout,
  TeamId,
} from '@deadshift/shared';
import { GameRoom } from './gameRoom.js';

interface QueueEntry {
  socket: Socket;
  sessionToken: string;
  name: string;
  loadout?: Partial<PlayerLoadout>;
  botDifficulty: BotDifficulty;
  mapId?: MapIdOrRandom;
  timer: NodeJS.Timeout;
}

function generateRoomCode(existing: Set<string>): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 100; attempt++) {
    let code = '';
    for (let i = 0; i < 6; i++) {
      code += chars[Math.floor(Math.random() * chars.length)];
    }
    if (!existing.has(code)) return code;
  }
  return `DS${Date.now().toString().slice(-4)}`;
}

export interface DeadshiftServerInstance {
  app: express.Express;
  httpServer: http.Server;
  io: Server;
  rooms: Map<string, GameRoom>;
  start: (port?: number) => Promise<number>;
  close: () => Promise<void>;
}

export function createDeadshiftServer(options?: {
  quickMatchGraceMs?: number;
}): DeadshiftServerInstance {
  const app = express();
  app.set('trust proxy', 1);
  app.use(cors());
  app.use(express.json());

  const rooms = new Map<string, GameRoom>();
  const socketToRoom = new Map<string, string>();
  const tokenToRoom = new Map<string, string>();
  const matchmakingQueue: QueueEntry[] = [];
  const quickMatchGraceMs = options?.quickMatchGraceMs ?? 4500;

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      game: 'DEADSHIFT',
      activeRooms: rooms.size,
      queueSize: matchmakingQueue.length,
    });
  });

  // Single-origin production hosting for built client/dist
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const clientDist = path.resolve(__dirname, '../../client/dist');
  if (existsSync(clientDist)) {
    app.use(
      express.static(clientDist, {
        setHeaders: (res, filePath) => {
          const normalized = filePath.replace(/\\/g, '/');
          if (normalized.includes('/assets/')) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else if (
            normalized.includes('/models/') ||
            normalized.includes('/env/')
          ) {
            res.setHeader('Cache-Control', 'public, max-age=604800');
          } else if (normalized.endsWith('/index.html')) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );
    app.get(/^\/(?!api|socket\.io).*/, (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  const httpServer = http.createServer(app);
  const io = new Server(httpServer, {
    cors: { origin: '*' },
  });

  const removeFromQueue = (socketId: string) => {
    const idx = matchmakingQueue.findIndex((q) => q.socket.id === socketId);
    if (idx !== -1) {
      clearTimeout(matchmakingQueue[idx].timer);
      matchmakingQueue.splice(idx, 1);
    }
  };

  const launchQueuedMatch = (entries: QueueEntry[]) => {
    if (entries.length === 0) return;
    const code = generateRoomCode(new Set(rooms.keys()));
    const diff = entries[0].botDifficulty;
    const room = new GameRoom(
      io,
      code,
      diff,
      (c) => {
        rooms.delete(c);
        for (const [tok, rc] of Array.from(tokenToRoom.entries())) {
          if (rc === c) tokenToRoom.delete(tok);
        }
      },
      entries[0].mapId ?? 'random'
    );
    rooms.set(code, room);

    entries.forEach((entry, idx) => {
      clearTimeout(entry.timer);
      const preferredTeam: TeamId = idx % 2 === 0 ? 'attack' : 'defense';
      const res = room.addMember({
        socket: entry.socket,
        sessionToken: entry.sessionToken,
        name: entry.name,
        loadout: entry.loadout,
        preferredTeam,
      });
      if (res.ok) {
        socketToRoom.set(entry.socket.id, code);
        tokenToRoom.set(entry.sessionToken, code);
      }
    });

    room.startMatch();
  };

  io.on('connection', (socket) => {
    const auth = (socket.handshake.auth ?? {}) as {
      sessionToken?: string;
      name?: string;
    };
    const sessionToken =
      typeof auth.sessionToken === 'string' && auth.sessionToken.trim()
        ? auth.sessionToken.trim()
        : `tok_${socket.id}`;

    // Automatic mid-match Reconnect if this sessionToken belongs to an active room!
    const existingCode = tokenToRoom.get(sessionToken);
    if (existingCode && rooms.has(existingCode)) {
      const room = rooms.get(existingCode)!;
      const re = room.addMember({
        socket,
        sessionToken,
        name: auth.name || 'Operator',
      });
      if (re.ok) {
        socketToRoom.set(socket.id, existingCode);
      }
    }

    socket.on('net:ping', (ack?: () => void) => {
      if (typeof ack === 'function') ack();
    });

    socket.on(
      'lobby:create',
      (payload: {
        name?: string;
        loadout?: Partial<PlayerLoadout>;
        botDifficulty?: BotDifficulty;
        mapId?: MapIdOrRandom;
      }) => {
        removeFromQueue(socket.id);
        const code = generateRoomCode(new Set(rooms.keys()));
        const room = new GameRoom(
          io,
          code,
          payload?.botDifficulty ?? 'tactician',
          (c) => {
            rooms.delete(c);
            for (const [tok, rc] of Array.from(tokenToRoom.entries())) {
              if (rc === c) tokenToRoom.delete(tok);
            }
          },
          payload?.mapId ?? 'haven_coast'
        );
        rooms.set(code, room);
        const res = room.addMember({
          socket,
          sessionToken,
          name: payload?.name || auth.name || 'Operator',
          loadout: payload?.loadout,
        });
        if (res.ok) {
          socketToRoom.set(socket.id, code);
          tokenToRoom.set(sessionToken, code);
        }
      }
    );

    socket.on(
      'lobby:join',
      (payload: {
        code?: string;
        name?: string;
        loadout?: Partial<PlayerLoadout>;
      }) => {
        removeFromQueue(socket.id);
        const code = (payload?.code || '').trim().toUpperCase();
        const room = rooms.get(code);
        if (!room) {
          socket.emit('error:msg', `Raum "${code}" wurde nicht gefunden.`);
          return;
        }
        const res = room.addMember({
          socket,
          sessionToken,
          name: payload?.name || auth.name || 'Operator',
          loadout: payload?.loadout,
        });
        if (!res.ok) {
          socket.emit('error:msg', res.error || 'Beitritt fehlgeschlagen.');
          return;
        }
        socketToRoom.set(socket.id, code);
        tokenToRoom.set(sessionToken, code);
      }
    );

    socket.on(
      'matchmaking:join',
      (payload: {
        name?: string;
        loadout?: Partial<PlayerLoadout>;
        botDifficulty?: BotDifficulty;
        mapId?: MapIdOrRandom;
      }) => {
        removeFromQueue(socket.id);
        const entry: QueueEntry = {
          socket,
          sessionToken,
          name: payload?.name || auth.name || 'Operator',
          loadout: payload?.loadout,
          botDifficulty: payload?.botDifficulty ?? 'tactician',
          mapId: payload?.mapId,
          timer: setTimeout(() => {
            // If still waiting after grace window, start 3v3 match filled with tactical bots
            const idx = matchmakingQueue.findIndex((q) => q.socket.id === socket.id);
            if (idx !== -1) {
              const batch = matchmakingQueue.splice(0, Math.min(6, matchmakingQueue.length));
              launchQueuedMatch(batch);
            }
          }, quickMatchGraceMs),
        };
        matchmakingQueue.push(entry);
        socket.emit('match:status', 'Suche Mitspieler für 3v3 Taktik-Einsatz...');

        // Pair immediately as soon as 2+ human players are waiting (Attack vs Defense + Bot fill)
        if (matchmakingQueue.length >= 2) {
          const batch = matchmakingQueue.splice(0, Math.min(6, matchmakingQueue.length));
          launchQueuedMatch(batch);
        }
      }
    );

    socket.on('lobby:team', (payload: { team: TeamId }) => {
      const code = socketToRoom.get(socket.id);
      if (code) rooms.get(code)?.switchTeam(socket.id, payload.team);
    });

    socket.on('lobby:difficulty', (payload: { botDifficulty: BotDifficulty }) => {
      const code = socketToRoom.get(socket.id);
      if (code) rooms.get(code)?.setDifficulty(socket.id, payload.botDifficulty);
    });

    socket.on('lobby:map', (payload: { mapId: MapIdOrRandom }) => {
      const code = socketToRoom.get(socket.id);
      if (code && payload?.mapId) rooms.get(code)?.setMap(socket.id, payload.mapId);
    });

    socket.on('lobby:ready', (payload?: { ready?: boolean }) => {
      const code = socketToRoom.get(socket.id);
      if (code) rooms.get(code)?.setReady(socket.id, payload?.ready);
    });

    socket.on('lobby:start', () => {
      const code = socketToRoom.get(socket.id);
      if (!code) return;
      const res = rooms.get(code)?.startMatch(socket.id);
      if (res && !res.ok) {
        socket.emit('error:msg', res.error || 'Start fehlgeschlagen.');
      }
    });

    socket.on('lobby:leave', () => {
      removeFromQueue(socket.id);
      const code = socketToRoom.get(socket.id);
      if (code) {
        rooms.get(code)?.handleDisconnect(socket.id, true);
        socket.leave(code);
        socketToRoom.delete(socket.id);
        tokenToRoom.delete(sessionToken);
      }
    });

    socket.on(
      'match:input',
      (payload: { input: PlayerInput; pingMs?: number }) => {
        const code = socketToRoom.get(socket.id);
        if (code && payload?.input) {
          rooms.get(code)?.handleInput(socket.id, payload.input, payload.pingMs ?? 0);
        }
      }
    );

    socket.on('match:loadout', (payload: { loadout: Partial<PlayerLoadout> }) => {
      const code = socketToRoom.get(socket.id);
      if (code && payload?.loadout) {
        rooms.get(code)?.updateLoadout(socket.id, payload.loadout);
      }
    });

    socket.on('match:bot_command', (payload: { command: BotCommandType }) => {
      const code = socketToRoom.get(socket.id);
      if (code && payload?.command) {
        rooms.get(code)?.handleBotCommand(socket.id, payload.command);
      }
    });

    socket.on('match:takeover', () => {
      const code = socketToRoom.get(socket.id);
      if (code) rooms.get(code)?.handleTakeover(socket.id);
    });

    socket.on('disconnect', () => {
      removeFromQueue(socket.id);
      const code = socketToRoom.get(socket.id);
      if (code) {
        rooms.get(code)?.handleDisconnect(socket.id, false);
        socketToRoom.delete(socket.id);
      }
    });
  });

  return {
    app,
    httpServer,
    io,
    rooms,
    start: (port = Number(process.env.PORT) || 3001) =>
      new Promise<number>((resolve) => {
        const host = process.env.HOST || '0.0.0.0';
        httpServer.listen(port, host, () => {
          const addr = httpServer.address();
          const boundPort =
            typeof addr === 'object' && addr ? addr.port : port;
          resolve(boundPort);
        });
      }),
    close: async () => {
      for (const q of matchmakingQueue) clearTimeout(q.timer);
      matchmakingQueue.length = 0;
      for (const room of rooms.values()) room.destroy();
      rooms.clear();
      await new Promise<void>((resolve) => {
        io.close(() => {
          httpServer.close(() => resolve());
        });
      });
    },
  };
}

// Start directly when executed as main entry point
const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  const srv = createDeadshiftServer();
  const host = process.env.HOST || '0.0.0.0';
  void srv.start().then((port) => {
    console.log(`[DEADSHIFT Server] listening on http://${host}:${port}`);
  });
  const shutdown = () => {
    void srv.close().finally(() => process.exit(0));
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}
