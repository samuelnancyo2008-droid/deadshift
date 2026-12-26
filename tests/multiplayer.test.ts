import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { io, type Socket } from 'socket.io-client';
import type { LobbyState, WorldSnapshot } from '@deadshift/shared';
import {
  createDeadshiftServer,
  type DeadshiftServerInstance,
} from '../server/src/index.js';

function waitForEvent<T>(socket: Socket, event: string, timeoutMs = 6000): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Timeout waiting for "${event}"`)),
      timeoutMs
    );
    socket.once(event, (data: T) => {
      clearTimeout(timer);
      resolve(data);
    });
  });
}

describe('DEADSHIFT Authoritative Socket.io Multiplayer', () => {
  let server: DeadshiftServerInstance;
  let port = 0;

  beforeAll(async () => {
    server = createDeadshiftServer({ quickMatchGraceMs: 3000 });
    port = await server.start(0);
  });

  afterAll(async () => {
    await server.close();
  });

  it('exposes /api/health endpoint for cloud hosting readiness checks', async () => {
    const res = await fetch(`http://127.0.0.1:${port}/api/health`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      ok: boolean;
      game: string;
      activeRooms: number;
      queueSize: number;
    };
    expect(body.ok).toBe(true);
    expect(body.game).toBe('DEADSHIFT');
    expect(typeof body.activeRooms).toBe('number');
    expect(typeof body.queueSize).toBe('number');
  });

  it('supports 6-digit private room code lobby, 3v3 bot-fill start, live snapshots & sessionToken reconnect', async () => {
    const url = `http://127.0.0.1:${port}`;
    const c1 = io(url, {
      transports: ['websocket'],
      auth: { sessionToken: 'tok_alpha', name: 'Alpha' },
    });
    const c2 = io(url, {
      transports: ['websocket'],
      auth: { sessionToken: 'tok_bravo', name: 'Bravo' },
    });

    try {
      await Promise.all([
        waitForEvent(c1, 'connect'),
        waitForEvent(c2, 'connect'),
      ]);

      // 1. Alpha creates a 6-digit private room
      const createdP = waitForEvent<LobbyState>(c1, 'lobby:state');
      c1.emit('lobby:create', { name: 'Alpha', botDifficulty: 'tactician' });
      const lobby1 = await createdP;
      expect(lobby1.code).toHaveLength(6);
      expect(lobby1.players).toHaveLength(1);

      // 2. Bravo joins via room code
      const joinedP = waitForEvent<LobbyState>(c2, 'lobby:state');
      c2.emit('lobby:join', { code: lobby1.code, name: 'Bravo' });
      const lobby2 = await joinedP;
      expect(lobby2.players).toHaveLength(2);

      // 3. Host starts match -> server auto-fills to 6 players (3v3) & streams snapshots
      const start1P = waitForEvent<{ playerId: string; roomCode: string }>(c1, 'match:started');
      const start2P = waitForEvent<{ playerId: string; roomCode: string }>(c2, 'match:started');
      c1.emit('lobby:start');
      const [s1, s2] = await Promise.all([start1P, start2P]);
      expect(s1.roomCode).toBe(lobby1.code);
      expect(s2.roomCode).toBe(lobby1.code);

      const snap = await waitForEvent<WorldSnapshot>(c1, 'match:snapshot');
      expect(snap.players).toHaveLength(6);
      expect(snap.players.filter((p) => p.isBot)).toHaveLength(4);

      // 4. Mid-match Reconnect test with same sessionToken!
      c1.disconnect();
      await new Promise((r) => setTimeout(r, 80));

      const c1Re = io(url, {
        transports: ['websocket'],
        auth: { sessionToken: 'tok_alpha', name: 'Alpha' },
      });
      const reconStartP = waitForEvent<{ playerId: string; roomCode: string }>(
        c1Re,
        'match:started'
      );
      const reconSnapP = waitForEvent<WorldSnapshot>(c1Re, 'match:snapshot');
      const [reconStart, reconSnap] = await Promise.all([reconStartP, reconSnapP]);
      expect(reconStart.playerId).toBe(s1.playerId);
      expect(reconSnap.players).toHaveLength(6);
      c1Re.disconnect();
    } finally {
      c1.disconnect();
      c2.disconnect();
    }
  });

  it('pairs 2 players immediately via Quick Matchmaking into opposite teams', async () => {
    const url = `http://127.0.0.1:${port}`;
    const q1 = io(url, {
      transports: ['websocket'],
      auth: { sessionToken: 'tok_q1', name: 'Quick1' },
    });
    const q2 = io(url, {
      transports: ['websocket'],
      auth: { sessionToken: 'tok_q2', name: 'Quick2' },
    });

    try {
      await Promise.all([
        waitForEvent(q1, 'connect'),
        waitForEvent(q2, 'connect'),
      ]);

      const m1P = waitForEvent<{ playerId: string; roomCode: string }>(q1, 'match:started');
      const m2P = waitForEvent<{ playerId: string; roomCode: string }>(q2, 'match:started');
      q1.emit('matchmaking:join', { name: 'Quick1', botDifficulty: 'tactician' });
      q2.emit('matchmaking:join', { name: 'Quick2', botDifficulty: 'tactician' });

      const [m1, m2] = await Promise.all([m1P, m2P]);
      expect(m1.roomCode).toBe(m2.roomCode);

      const snap = await waitForEvent<WorldSnapshot>(q1, 'match:snapshot');
      const p1 = snap.players.find((p) => p.id === m1.playerId)!;
      const p2 = snap.players.find((p) => p.id === m2.playerId)!;
      expect(p1.team).not.toBe(p2.team);
    } finally {
      q1.disconnect();
      q2.disconnect();
    }
  });

  it('syncs Fortnite 3D Squad Lobby map selection (lobby:map), ready status (lobby:ready), and launches on selected new map', async () => {
    const url = `http://127.0.0.1:${port}`;
    const host = io(url, {
      transports: ['websocket'],
      auth: { sessionToken: 'tok_fn_host', name: 'HostOp' },
    });
    const mate = io(url, {
      transports: ['websocket'],
      auth: { sessionToken: 'tok_fn_mate', name: 'MateOp' },
    });

    try {
      await Promise.all([waitForEvent(host, 'connect'), waitForEvent(mate, 'connect')]);

      const createdP = waitForEvent<LobbyState>(host, 'lobby:state');
      host.emit('lobby:create', {
        name: 'HostOp',
        botDifficulty: 'elite',
        mapId: 'haven_coast',
      });
      const created = await createdP;
      expect(created.mapId).toBe('haven_coast');

      const joinHostP = waitForEvent<LobbyState>(host, 'lobby:state');
      const joinedP = waitForEvent<LobbyState>(mate, 'lobby:state');
      mate.emit('lobby:join', {
        code: created.code,
        name: 'MateOp',
        loadout: { primary: 'longshot' },
      });
      const [, joined] = await Promise.all([joinHostP, joinedP]);
      expect(joined.players.find((p) => p.name === 'MateOp')?.primaryWeapon).toBe('longshot');

      // Mate toggles ready -> broadcasted in LobbyState to both sockets
      const readyHostP = waitForEvent<LobbyState>(host, 'lobby:state');
      const readyMateP = waitForEvent<LobbyState>(mate, 'lobby:state');
      mate.emit('lobby:ready', { ready: true });
      const [afterReady] = await Promise.all([readyHostP, readyMateP]);
      expect(afterReady.players.find((p) => p.name === 'MateOp')?.ready).toBe(true);

      // Host switches map to neo_shibuya -> broadcasted to both sockets
      const mapHostP = waitForEvent<LobbyState>(host, 'lobby:state');
      const mapChangedP = waitForEvent<LobbyState>(mate, 'lobby:state');
      host.emit('lobby:map', { mapId: 'neo_shibuya' });
      const [, afterMap] = await Promise.all([mapHostP, mapChangedP]);
      expect(afterMap.mapId).toBe('neo_shibuya');

      // Host launches match -> snapshot reports mapId === 'neo_shibuya'
      const startedP = waitForEvent<{ playerId: string; roomCode: string; mapId?: string }>(
        mate,
        'match:started'
      );
      host.emit('lobby:start');
      const started = await startedP;
      expect(started.mapId).toBe('neo_shibuya');

      const snap = await waitForEvent<WorldSnapshot>(mate, 'match:snapshot');
      expect(snap.mapId).toBe('neo_shibuya');
    } finally {
      host.disconnect();
      mate.disconnect();
    }
  });
});
