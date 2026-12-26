import { io, type Socket } from 'socket.io-client';
import type {
  BotCommandType,
  BotDifficulty,
  LobbyState,
  MapIdOrRandom,
  PlayerInput,
  PlayerLoadout,
  TacticalMapId,
  TeamId,
  WorldSnapshot,
} from '@deadshift/shared';

export interface NetworkCallbacks {
  onLobbyUpdate: (lobby: LobbyState) => void;
  onMatchStart: (payload: { playerId: string; roomCode: string; mapId?: TacticalMapId }) => void;
  onSnapshot: (snap: WorldSnapshot) => void;
  onStatus: (msg: string) => void;
  onError: (msg: string) => void;
  onDisconnected: () => void;
}

export class MultiplayerClient {
  private socket: Socket | null = null;
  private cb: NetworkCallbacks;
  public playerId: string | null = null;
  public roomCode: string | null = null;
  public pingMs = 20;
  private pingTimer: number | null = null;

  constructor(cb: NetworkCallbacks) {
    this.cb = cb;
  }

  public connect(
    sessionToken: string,
    name: string,
    serverUrlOverride?: string
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      const override = serverUrlOverride?.trim().replace(/\/+$/, '') || '';
      const configuredUrl =
        (
          import.meta as unknown as { env?: Record<string, string | undefined> }
        ).env?.VITE_SERVER_URL?.trim().replace(/\/+$/, '') || '';
      const isStaticHost = window.location.hostname.endsWith('github.io');
      const url = override || configuredUrl || (isStaticHost ? '' : window.location.origin);

      if (!url) {
        this.cb.onError(
          'Für Online-Matches auf GitHub Pages bitte oben deine Multiplayer-Server-URL (Render / Cloudflare) eintragen — Solo & Testbahn laufen sofort ohne Server!'
        );
        reject(new Error('Missing multiplayer server URL on static host'));
        return;
      }

      if (this.socket?.connected) {
        resolve();
        return;
      }
      if (this.socket) {
        this.socket.disconnect();
      }

      this.socket = io(url, {
        transports: ['websocket', 'polling'],
        auth: { sessionToken, name },
        reconnection: true,
        reconnectionAttempts: 6,
        timeout: 20000,
      });

      const onConnect = () => {
        this.socket?.off('connect_error', onErr);
        this.startPingLoop();
        resolve();
      };
      const onErr = () => {
        this.socket?.off('connect', onConnect);
        this.cb.onError(
          'Multiplayer-Server nicht erreichbar. Falls der Cloud-Server gerade startet, warte kurz und versuche es erneut.'
        );
        reject(new Error('Server unreachable'));
      };

      this.socket.once('connect', onConnect);
      this.socket.once('connect_error', onErr);

      this.socket.on('lobby:state', (lobby: LobbyState) => {
        this.roomCode = lobby.code;
        this.cb.onLobbyUpdate(lobby);
      });

      this.socket.on(
        'match:started',
        (payload: { playerId: string; roomCode: string; mapId?: TacticalMapId }) => {
          this.playerId = payload.playerId;
          this.roomCode = payload.roomCode;
          this.cb.onMatchStart(payload);
        }
      );

      this.socket.on('match:snapshot', (snap: WorldSnapshot) => {
        this.cb.onSnapshot(snap);
      });

      this.socket.on('match:status', (msg: string) => {
        this.cb.onStatus(msg);
      });

      this.socket.on('error:msg', (msg: string) => {
        this.cb.onError(msg);
      });

      this.socket.on('disconnect', () => {
        this.stopPingLoop();
        this.cb.onDisconnected();
      });
    });
  }

  private startPingLoop(): void {
    this.stopPingLoop();
    this.pingTimer = window.setInterval(() => {
      if (!this.socket?.connected) return;
      const t0 = performance.now();
      this.socket.emit('net:ping', () => {
        this.pingMs = Math.round(performance.now() - t0);
      });
    }, 2000);
  }

  private stopPingLoop(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  public createLobby(
    name: string,
    loadout: PlayerLoadout,
    botDifficulty: BotDifficulty,
    mapId: MapIdOrRandom = 'haven_coast'
  ): void {
    this.socket?.emit('lobby:create', { name, loadout, botDifficulty, mapId });
  }

  public joinLobby(code: string, name: string, loadout: PlayerLoadout): void {
    this.socket?.emit('lobby:join', {
      code: code.trim().toUpperCase(),
      name,
      loadout,
    });
  }

  public quickMatch(
    name: string,
    loadout: PlayerLoadout,
    botDifficulty: BotDifficulty,
    mapId: MapIdOrRandom = 'random'
  ): void {
    this.socket?.emit('matchmaking:join', { name, loadout, botDifficulty, mapId });
  }

  public switchTeam(team: TeamId): void {
    this.socket?.emit('lobby:team', { team });
  }

  public setDifficulty(botDifficulty: BotDifficulty): void {
    this.socket?.emit('lobby:difficulty', { botDifficulty });
  }

  public setMap(mapId: MapIdOrRandom): void {
    this.socket?.emit('lobby:map', { mapId });
  }

  public toggleReady(ready?: boolean): void {
    this.socket?.emit('lobby:ready', { ready });
  }

  public startMatch(): void {
    this.socket?.emit('lobby:start');
  }

  public leaveLobby(): void {
    this.socket?.emit('lobby:leave');
    this.roomCode = null;
  }

  public sendInput(input: PlayerInput): void {
    this.socket?.emit('match:input', {
      input,
      pingMs: this.pingMs,
    });
  }

  public sendLoadout(loadout: PlayerLoadout): void {
    this.socket?.emit('match:loadout', { loadout });
  }

  public sendBotCommand(command: BotCommandType): void {
    this.socket?.emit('match:bot_command', { command });
  }

  public requestBotTakeover(): void {
    this.socket?.emit('match:takeover');
  }

  public disconnect(): void {
    this.stopPingLoop();
    this.socket?.disconnect();
    this.socket = null;
    this.playerId = null;
    this.roomCode = null;
  }
}
