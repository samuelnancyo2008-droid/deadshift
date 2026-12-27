import {
  DEFAULT_LOADOUT,
  MATCH_RULES,
  MatchSimulation,
  resolveTacticalMapId,
  sanitizeLoadout,
  type BotCommandType,
  type BotDifficulty,
  type LobbyPlayerInfo,
  type LobbyState,
  type MapIdOrRandom,
  type PlayerInput,
  type PlayerLoadout,
  type SimEvent,
  type TacticalMapId,
  type TeamId,
} from '@deadshift/shared';
import type { Server, Socket } from 'socket.io';

export interface RoomMember {
  id: string;
  sessionToken: string;
  socketId: string;
  name: string;
  team: TeamId;
  loadout: PlayerLoadout;
  ready: boolean;
  isHost: boolean;
  connected: boolean;
  disconnectedAt: number | null;
}

export class GameRoom {
  public readonly code: string;
  public mapId: TacticalMapId;
  public botDifficulty: BotDifficulty;
  public members: RoomMember[] = [];
  public sim: MatchSimulation | null = null;

  private io: Server;
  private tickHandle: NodeJS.Timeout | null = null;
  private bufferedEvents: SimEvent[] = [];
  private tickCounter = 0;
  private onEmpty: (code: string) => void;

  constructor(
    io: Server,
    code: string,
    botDifficulty: BotDifficulty,
    onEmpty: (code: string) => void,
    initialMap?: MapIdOrRandom | string
  ) {
    this.io = io;
    this.code = code;
    this.mapId = resolveTacticalMapId(initialMap);
    this.botDifficulty = botDifficulty;
    this.onEmpty = onEmpty;
  }

  public addMember(params: {
    socket: Socket;
    sessionToken: string;
    name: string;
    loadout?: Partial<PlayerLoadout>;
    preferredTeam?: TeamId;
  }): { ok: boolean; error?: string; member?: RoomMember } {
    // Check for reconnect by sessionToken!
    const existing = this.members.find((m) => m.sessionToken === params.sessionToken);
    if (existing) {
      existing.socketId = params.socket.id;
      existing.connected = true;
      existing.disconnectedAt = null;
      existing.name = params.name || existing.name;
      params.socket.join(this.code);
      if (this.sim) {
        this.sim.setPlayerConnected(existing.id, true);
        params.socket.emit('match:started', {
          playerId: existing.id,
          roomCode: this.code,
          mapId: this.sim.map.id as TacticalMapId,
        });
        params.socket.emit('match:snapshot', this.sim.getSnapshot());
        this.io.to(this.code).emit('match:status', `${existing.name} ist wieder verbunden!`);
      } else {
        this.broadcastLobby();
      }
      return { ok: true, member: existing };
    }

    if (this.sim) {
      return { ok: false, error: 'Dieses Match läuft bereits.' };
    }
    if (this.members.length >= MATCH_RULES.TEAM_SIZE * 2) {
      return { ok: false, error: 'Raum ist bereits voll (max. 6 Spieler).' };
    }

    const atkCount = this.members.filter((m) => m.team === 'attack').length;
    const defCount = this.members.filter((m) => m.team === 'defense').length;
    let team: TeamId =
      params.preferredTeam &&
      ((params.preferredTeam === 'attack' && atkCount < MATCH_RULES.TEAM_SIZE) ||
        (params.preferredTeam === 'defense' && defCount < MATCH_RULES.TEAM_SIZE))
        ? params.preferredTeam
        : atkCount <= defCount
          ? 'attack'
          : 'defense';

    const member: RoomMember = {
      id: `p_${Math.random().toString(36).slice(2, 9)}`,
      sessionToken: params.sessionToken,
      socketId: params.socket.id,
      name: (params.name || 'Operator').trim().slice(0, 16),
      team,
      loadout: sanitizeLoadout(params.loadout ?? DEFAULT_LOADOUT),
      ready: true,
      isHost: this.members.length === 0,
      connected: true,
      disconnectedAt: null,
    };
    this.members.push(member);
    params.socket.join(this.code);
    this.broadcastLobby();
    return { ok: true, member };
  }

  public switchTeam(socketId: string, targetTeam: TeamId): void {
    if (this.sim) return;
    const m = this.members.find((x) => x.socketId === socketId);
    if (!m || m.team === targetTeam) return;
    const count = this.members.filter((x) => x.team === targetTeam).length;
    if (count >= MATCH_RULES.TEAM_SIZE) return;
    m.team = targetTeam;
    this.broadcastLobby();
  }

  public setDifficulty(socketId: string, diff: BotDifficulty): void {
    if (this.sim) return;
    const m = this.members.find((x) => x.socketId === socketId);
    if (!m?.isHost) return;
    this.botDifficulty = diff;
    this.broadcastLobby();
  }

  public setMap(socketId: string, mapChoice: MapIdOrRandom | string): void {
    if (this.sim) return;
    const m = this.members.find((x) => x.socketId === socketId);
    if (!m?.isHost) return;
    this.mapId = resolveTacticalMapId(mapChoice);
    this.broadcastLobby();
  }

  public setReady(socketId: string, ready?: boolean): void {
    if (this.sim) return;
    const m = this.members.find((x) => x.socketId === socketId);
    if (!m) return;
    m.ready = typeof ready === 'boolean' ? ready : !m.ready;
    this.broadcastLobby();
  }

  public updateLoadout(socketId: string, raw: Partial<PlayerLoadout>): void {
    const m = this.members.find((x) => x.socketId === socketId);
    if (!m) return;
    m.loadout = sanitizeLoadout(raw);
    if (this.sim) {
      this.sim.updateLoadout(m.id, m.loadout);
    } else {
      this.broadcastLobby();
    }
  }

  public startMatch(requestingSocketId?: string): { ok: boolean; error?: string } {
    if (this.sim) return { ok: false, error: 'Match läuft bereits.' };
    if (requestingSocketId) {
      const m = this.members.find((x) => x.socketId === requestingSocketId);
      if (!m?.isHost) return { ok: false, error: 'Nur der Host kann starten.' };
    }
    if (this.members.length === 0) return { ok: false, error: 'Keine Spieler im Raum.' };

    this.sim = new MatchSimulation({
      mode: 'team_deathmatch',
      mapId: this.mapId,
      botDifficulty: this.botDifficulty,
      humans: this.members.map((m) => ({
        id: m.id,
        name: m.name,
        team: m.team,
        loadout: m.loadout,
      })),
      fillWithBots: true,
    });

    for (const m of this.members) {
      this.io.to(m.socketId).emit('match:started', {
        playerId: m.id,
        roomCode: this.code,
        mapId: this.mapId,
      });
    }

    this.bufferedEvents = [];
    this.tickCounter = 0;

    // Authoritative 60-Hz server simulation, 25-Hz snapshot broadcast
    const dt = 1 / MATCH_RULES.TICK_RATE;
    this.tickHandle = setInterval(() => {
      if (!this.sim) return;
      const snap = this.sim.step(dt);
      if (snap.events.length > 0) {
        this.bufferedEvents.push(...snap.events);
      }
      this.tickCounter++;

      // Emit at ~25–30 Hz (every 2 sim ticks = 30 Hz crisp updates!)
      if (this.tickCounter % 2 === 0) {
        snap.events = this.bufferedEvents;
        this.bufferedEvents = [];
        this.io.to(this.code).emit('match:snapshot', snap);
      }

      // Cleanup empty rooms after 30s reconnect window expires
      const now = Date.now();
      const anyConnected = this.members.some((m) => m.connected);
      const allExpired = this.members.every(
        (m) => !m.connected && m.disconnectedAt !== null && now - m.disconnectedAt > 30_000
      );
      if (!anyConnected && allExpired) {
        this.destroy();
      }
    }, Math.round(1000 / MATCH_RULES.TICK_RATE));

    return { ok: true };
  }

  public handleInput(socketId: string, input: PlayerInput, pingMs: number): void {
    if (!this.sim) return;
    const m = this.members.find((x) => x.socketId === socketId);
    if (!m) return;
    // Server-side lag compensation rewind (half RTT, capped at 180ms)
    const rewindMs = Math.max(0, Math.min(180, (pingMs || 0) * 0.5));
    this.sim.setPlayerInput(m.id, input, rewindMs);
  }

  public handleBotCommand(socketId: string, command: BotCommandType): void {
    if (!this.sim) return;
    const m = this.members.find((x) => x.socketId === socketId);
    if (!m) return;
    this.sim.issueBotCommand(m.id, command);
  }

  public handleTakeover(socketId: string): void {
    if (!this.sim) return;
    const m = this.members.find((x) => x.socketId === socketId);
    if (!m) return;
    this.sim.takeoverBot(m.id);
  }

  public handleDisconnect(socketId: string, explicitLeave = false): void {
    const idx = this.members.findIndex((m) => m.socketId === socketId);
    if (idx === -1) return;
    const member = this.members[idx];

    if (!this.sim || explicitLeave) {
      this.members.splice(idx, 1);
      if (this.members.length === 0) {
        this.destroy();
        return;
      }
      if (member.isHost && this.members.length > 0) {
        this.members[0].isHost = true;
      }
      if (!this.sim) {
        this.broadcastLobby();
      } else {
        this.sim.setPlayerConnected(member.id, false);
      }
    } else {
      // Mid-match disconnect: keep slot open for 30s Reconnect Window!
      member.connected = false;
      member.disconnectedAt = Date.now();
      this.sim.setPlayerConnected(member.id, false);
      this.io
        .to(this.code)
        .emit('match:status', `${member.name} getrennt – 30s Reconnect-Fenster aktiv.`);
    }
  }

  public getLobbyState(): LobbyState {
    const players: LobbyPlayerInfo[] = this.members.map((m) => ({
      id: m.id,
      name: m.name,
      team: m.team,
      ready: m.ready,
      isHost: m.isHost,
      connected: m.connected,
      primaryWeapon: m.loadout.primary,
    }));
    return {
      code: this.code,
      mode: 'team_deathmatch',
      mapId: this.mapId,
      botDifficulty: this.botDifficulty,
      inMatch: this.sim !== null,
      players,
    };
  }

  public broadcastLobby(): void {
    this.io.to(this.code).emit('lobby:state', this.getLobbyState());
  }

  public destroy(): void {
    if (this.tickHandle) {
      clearInterval(this.tickHandle);
      this.tickHandle = null;
    }
    this.sim = null;
    this.onEmpty(this.code);
  }
}
