import './styles.css';
import {
  ATTACHMENT_LABELS,
  clamp,
  computeEffectiveWeaponStats,
  getMapById,
  getPlayerEyePosition,
  GRENADE_INFO,
  MatchSimulation,
  PRIMARY_WEAPONS,
  resolveTacticalMapId,
  SECONDARY_WEAPONS,
  TACTICAL_MAPS,
  WEAPONS,
  type BotCommandType,
  type BotDifficulty,
  type GameMode,
  type GrenadeType,
  type LobbyPlayerInfo,
  type LobbyState,
  type MagazineAttachment,
  type MapDefinition,
  type MapIdOrRandom,
  type MuzzleAttachment,
  type OpticAttachment,
  type PlayerInput,
  type PlayerState,
  type PrimaryWeaponId,
  type TacticalMapId,
  type TeamId,
  type UnderbarrelAttachment,
  type Vec3,
  type WeaponSlot,
  type WorldSnapshot,
} from '@deadshift/shared';
import { SpatialAudioEngine } from './audio.js';
import {
  ALL_ACTION_IDS,
  assignKeybind,
  DEFAULT_KEYBINDS,
  formatInputCode,
  getActionLabel,
  KEYBIND_CATEGORIES,
  type ActionId,
} from './keybindings.js';
import { MultiplayerClient } from './network.js';
import { TacticalRadar } from './radar.js';
import {
  DeadshiftRenderer,
  type GraphicsQuality,
} from './renderer.js';
import {
  getOperatorRank,
  loadProfile,
  recordMatchStats,
  saveProfile,
  type LocalProfile,
} from './stats.js';

type SessionType = 'menu' | 'offline_solo' | 'offline_range' | 'online';
type MenuNavTab = 'play' | 'gunsmith' | 'maps' | 'career' | 'options';
type PlayModeId = 'solo' | 'quickplay' | 'private' | 'range';

const $ = <T extends HTMLElement = HTMLElement>(id: string): T =>
  document.getElementById(id) as T;

class DeadshiftApp {
  private profile: LocalProfile;
  private renderer: DeadshiftRenderer;
  private audio: SpatialAudioEngine;
  private radar: TacticalRadar;
  private net: MultiplayerClient;

  private session: SessionType = 'menu';
  private activeNavTab: MenuNavTab = 'play';
  private selectedPlayMode: PlayModeId = 'solo';
  private gs3dCat: 'primary' | 'secondary' | 'grenades' = 'primary';
  private gs3dGrenadePreviewSlot: 4 | 5 = 4;
  private menuDragging = false;
  private menuDragLastX = 0;
  private menuDragLastY = 0;

  private activeMap: MapDefinition;
  private localSim: MatchSimulation | null = null;
  private latestSnapshot: WorldSnapshot | null = null;
  private localPlayerId = 'local_player';
  private activeLobby: LobbyState | null = null;
  private lastRecordedMatchKey = '';
  private lastRadioId = '';
  private compassInitialized = false;

  // Gameplay input state (unified KeyboardEvent.code + Mouse0..4)
  private pressedInputs = new Set<string>();
  private fireJustPressedLatch = false;
  private reloadJustPressedLatch = false;
  private throwUnderhandLatch = false;
  private crouchToggled = false;
  private adsToggled = false;
  private rebindingAction: ActionId | null = null;
  private activeSlot: WeaponSlot = 1;
  private yaw = 0;
  private pitch = 0;
  private inputSeq = 0;
  private isPointerLocked = false;
  private gameplayFocused = false;
  private lastMouseX: number | null = null;
  private lastMouseY: number | null = null;
  private gunsmithModalOpen = false;
  private gunsmithModalTab: 'primary' | 'secondary' | 'grenades' = 'primary';
  private settingsOpen = false;
  private radioMenuOpen = false;
  private lastHp = 150;
  private damageVignetteTimer = 0;
  private hitmarkerTimer = 0;
  private hitmarkerMode: 'body' | 'head' | 'kill' = 'body';
  private dealtTally = {
    victimId: '',
    victimName: '',
    total: 0,
    hits: 0,
    lastHead: false,
    armorBroken: false,
    killed: false,
    timer: 0,
  };
  private incomingPop = { text: '', timer: 0 };
  private floatingDamages: Array<{
    text: string;
    sub: string;
    pos: Vec3;
    color: string;
    head: boolean;
    age: number;
    maxAge: number;
  }> = [];
  private damageArcs: Array<{
    sourcePos: Vec3;
    age: number;
    maxAge: number;
    heavy: boolean;
  }> = [];
  private roundCombat = {
    round: 0,
    dealtByVictim: new Map<string, { name: string; dmg: number; hits: number; hs: number }>(),
    takenByAttacker: new Map<string, { name: string; dmg: number; hits: number; hs: number }>(),
    killedBy: null as { attackerId: string; name: string; weapon: string; headshot: boolean } | null,
  };
  private lastNetSendTime = 0;
  private simAccumulator = 0;
  private lastFrameTime = performance.now();

  constructor() {
    this.profile = loadProfile();
    this.renderer = new DeadshiftRenderer(
      $('viewport'),
      this.profile.graphicsQuality
    );
    this.renderer.setBaseFov(this.profile.fov);
    this.audio = new SpatialAudioEngine();
    this.audio.setVolume(this.profile.masterVolume);
    this.renderer.setOnShellBounce((pos) => this.audio.playShellBounce(pos));
    document.body.classList.toggle('hardcore-hud', Boolean(this.profile.hardcoreHud));
    this.radar = new TacticalRadar($<HTMLCanvasElement>('radar-canvas'));

    this.activeMap = getMapById(resolveTacticalMapId(this.profile.selectedMap));
    this.renderer.setMenuHeroTeam('defense');
    this.renderer.syncMenuShowcase(this.profile.loadout, 1);
    this.renderer.setMenuStageVisible(true);

    this.net = new MultiplayerClient({
      onLobbyUpdate: (lobby) => this.handleLobbyUpdate(lobby),
      onMatchStart: ({ playerId, mapId }) => this.handleOnlineMatchStart(playerId, mapId),
      onSnapshot: (snap) => this.handleOnlineSnapshot(snap),
      onStatus: (msg) => {
        $('mp-status-text').textContent = msg;
        $('lobby-msg').textContent = msg;
      },
      onError: (msg) => {
        $('mp-status-text').textContent = msg;
        $('lobby-msg').textContent = msg;
      },
      onDisconnected: () => {
        if (this.session === 'online') {
          $('mp-status-text').textContent = 'Verbindung zum Server getrennt.';
        }
      },
    });

    this.bindMenuNavigation();
    this.bindMenu3DInteraction();
    this.bindInMatchModals();
    this.bindKeybindUI();
    this.bindGameplayInputs();
    this.syncProfileToUI();
    this.renderMapDiscoveryGrid();
    this.updatePlayModeUI();
    this.syncMenuSquadPodiums();
    this.applyInviteLinkFromUrl();
    this.applyCrosshairStyles(0);

    requestAnimationFrame((t) => this.loop(t));
  }

  private applyInviteLinkFromUrl(): void {
    const params = new URLSearchParams(window.location.search);
    const rawServer = params.get('server')?.trim().replace(/\/+$/, '') ?? '';
    if (rawServer && /^https?:\/\//i.test(rawServer)) {
      this.profile.customServerUrl = rawServer;
      saveProfile(this.profile);
      $<HTMLInputElement>('mp-server-url-input').value = rawServer;
    }
    const rawRoom = params.get('room')?.trim().toUpperCase() ?? '';
    const cleaned = rawRoom.replace(/[^A-Z0-9]/g, '').slice(0, 6);
    if (cleaned.length < 4) return;
    this.selectedPlayMode = 'private';
    this.updatePlayModeUI();
    $<HTMLInputElement>('lobby-code-input').value = cleaned;
    $('mp-status-text').textContent =
      `Einladungslink erkannt: Raum ${cleaned} — klicke auf BEITRETEN.`;
  }

  // =========================================================================
  // AAA MAIN MENU NAVIGATION & PLAY MODE STACK
  // =========================================================================
  private bindMenuNavigation(): void {
    // Top Navigation Tabs
    document.querySelectorAll<HTMLButtonElement>('.nav-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.nav!;
        if (target === 'range') {
          this.audio.unlock();
          this.startOfflineMatch('shooting_range', 'attack', 'tactician');
          return;
        }
        this.switchMenuTab(target as MenuNavTab);
      });
    });

    // Left-rail Mode Tiles
    document.querySelectorAll<HTMLButtonElement>('.mode-tile').forEach((tile) => {
      tile.addEventListener('click', () => {
        this.selectedPlayMode = tile.dataset.mode as PlayModeId;
        this.updatePlayModeUI();
      });
    });

    // Live Operator Uniform Preview synced with Solo Side selector & quick toggle!
    const syncTeamPreview = (team: TeamId) => {
      if (this.activeLobby) {
        this.net.switchTeam(team);
      }
      this.renderer.setMenuHeroTeam(team);
      this.renderer.syncMenuShowcase(this.profile.loadout, 1);
      $('btn-preview-atk').classList.toggle('active', team === 'attack');
      $('btn-preview-def').classList.toggle('active', team === 'defense');
      $<HTMLSelectElement>('solo-team-select').value = team;
      this.syncMenuSquadPodiums();
    };
    $<HTMLSelectElement>('solo-team-select').addEventListener('change', (e) => {
      syncTeamPreview((e.target as HTMLSelectElement).value as TeamId);
    });
    document.getElementById('solo-ruleset-select')?.addEventListener('change', () => {
      this.updateDiscoveryCardUI();
    });
    $('btn-preview-atk').addEventListener('click', () => syncTeamPreview('attack'));
    $('btn-preview-def').addEventListener('click', () => syncTeamPreview('defense'));

    // Mini loadout card jumps straight to 3D Gunsmith Workbench!
    $('btn-play-loadout-preview').addEventListener('click', () => {
      this.switchMenuTab('gunsmith');
    });

    // Fortnite Map Discovery Card & Back button
    $('btn-open-map-picker').addEventListener('click', () => {
      this.switchMenuTab('maps');
    });
    $('btn-maps-back').addEventListener('click', () => {
      this.switchMenuTab('play');
    });

    // Inline Fortnite 3D Squad-Lobby Controls
    $('btn-inline-copy').addEventListener('click', () => this.copyActiveLobbyInviteLink());
    $('btn-inline-leave').addEventListener('click', () => this.leaveActiveLobby());
    $('btn-inline-roster').addEventListener('click', () => {
      if (this.activeLobby) {
        $('lobby-screen').classList.remove('hidden');
      }
    });
    $('btn-inline-team-atk').addEventListener('click', () => this.net.switchTeam('attack'));
    $('btn-inline-team-def').addEventListener('click', () => this.net.switchTeam('defense'));

    // Bottom-right Iconic Fortnite SPIELEN! / BEREIT! CTA
    $('btn-deploy-cta').addEventListener('click', async () => {
      this.audio.unlock();

      // If currently inside a live Online Squad-Lobby, button acts as MATCH STARTEN! (Host) or BEREIT! (Guest)
      if (this.activeLobby && this.selectedPlayMode === 'private') {
        if (this.amLobbyHost(this.activeLobby)) {
          this.net.startMatch();
        } else {
          this.net.toggleReady();
        }
        return;
      }

      if (this.selectedPlayMode === 'solo') {
        const team = $<HTMLSelectElement>('solo-team-select').value as TeamId;
        const diff = $<HTMLSelectElement>('solo-diff-select').value as BotDifficulty;
        const ruleset =
          ($<HTMLSelectElement>('solo-ruleset-select')?.value as GameMode) || 'team_deathmatch';
        this.startOfflineMatch(ruleset, team, diff);
      } else if (this.selectedPlayMode === 'range') {
        this.startOfflineMatch('shooting_range', 'attack', 'tactician');
      } else if (this.selectedPlayMode === 'quickplay') {
        $('mp-status-text').textContent = 'Suche schnelles 3v3-Match...';
        try {
          await this.net.connect(
            this.profile.sessionToken,
            this.profile.name,
            this.profile.customServerUrl
          );
          const diff = $<HTMLSelectElement>('qp-diff-select').value as BotDifficulty;
          this.net.quickMatch(
            this.profile.name,
            this.profile.loadout,
            diff,
            this.profile.selectedMap
          );
        } catch {
          // Error callback displays status
        }
      } else if (this.selectedPlayMode === 'private') {
        $('mp-status-text').textContent = 'Erstelle 3D-Squad-Lobby...';
        try {
          await this.net.connect(
            this.profile.sessionToken,
            this.profile.name,
            this.profile.customServerUrl
          );
          const diff = $<HTMLSelectElement>('solo-diff-select').value as BotDifficulty;
          this.net.createLobby(
            this.profile.name,
            this.profile.loadout,
            diff,
            this.profile.selectedMap
          );
        } catch {
          // Error callback displays status
        }
      }
    });

    // Join private lobby by 6-char code
    $('btn-join-lobby').addEventListener('click', async () => {
      this.audio.unlock();
      const code = $<HTMLInputElement>('lobby-code-input').value.trim().toUpperCase();
      if (code.length < 4) {
        $('mp-status-text').textContent = 'Bitte gültigen 6-stelligen Raum-Code eingeben.';
        return;
      }
      $('mp-status-text').textContent = `Trete Raum ${code} bei...`;
      try {
        await this.net.connect(
          this.profile.sessionToken,
          this.profile.name,
          this.profile.customServerUrl
        );
        this.net.joinLobby(code, this.profile.name, this.profile.loadout);
      } catch {
        // Error callback displays status
      }
    });

    // Custom Multiplayer Server URL input (for GitHub Pages / remote backend)
    const serverUrlInput = $<HTMLInputElement>('mp-server-url-input');
    serverUrlInput.value = this.profile.customServerUrl || '';
    const saveCustomServer = () => {
      this.profile.customServerUrl = serverUrlInput.value.trim().replace(/\/+$/, '');
      serverUrlInput.value = this.profile.customServerUrl;
      saveProfile(this.profile);
    };
    serverUrlInput.addEventListener('change', saveCustomServer);
    serverUrlInput.addEventListener('blur', saveCustomServer);

    // 3D Gunsmith Category Switcher
    document.querySelectorAll<HTMLButtonElement>('.gs3d-cat').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.gs3d-cat').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.gs3dCat = btn.dataset.gscat as 'primary' | 'secondary' | 'grenades';
        this.render3DGunsmithPanels();
      });
    });

    // Career Callsign Input
    const nameInput = $<HTMLInputElement>('player-name-input');
    nameInput.addEventListener('change', () => {
      const cleaned = nameInput.value.trim().slice(0, 16) || 'Operator';
      this.profile.name = cleaned;
      nameInput.value = cleaned;
      saveProfile(this.profile);
      this.syncProfileToUI();
    });

    // Menu Options Tab: Graphics Quality Picker
    document.querySelectorAll<HTMLButtonElement>('#menu-quality-picker .q-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const q = btn.dataset.q as GraphicsQuality;
        this.applyGraphicsQuality(q);
      });
    });

    // Menu Options Sliders & Crosshair
    this.bindSettingControls('m-');
    this.bindSettingControls('');
  }

  private bindMenu3DInteraction(): void {
    const vp = $('viewport');
    vp.addEventListener('mousedown', (e) => {
      if (this.session !== 'menu' || e.button !== 0) return;
      this.menuDragging = true;
      this.menuDragLastX = e.clientX;
      this.menuDragLastY = e.clientY;
    });
    window.addEventListener('mousemove', (e) => {
      if (!this.menuDragging || this.session !== 'menu') return;
      const dx = e.clientX - this.menuDragLastX;
      const dy = e.clientY - this.menuDragLastY;
      this.menuDragLastX = e.clientX;
      this.menuDragLastY = e.clientY;
      this.renderer.orbitMenuShowcase(dx, dy);
    });
    window.addEventListener('mouseup', () => {
      this.menuDragging = false;
    });
    vp.addEventListener(
      'wheel',
      (e) => {
        if (this.session !== 'menu') return;
        this.renderer.zoomMenuGunsmith(e.deltaY);
      },
      { passive: true }
    );
  }

  private switchMenuTab(tab: MenuNavTab): void {
    this.cancelRebinding();
    this.activeNavTab = tab;
    document.querySelectorAll<HTMLButtonElement>('.nav-tab').forEach((b) => {
      b.classList.toggle('active', b.dataset.nav === tab);
    });
    $('tab-play').classList.toggle('hidden', tab !== 'play');
    $('tab-gunsmith').classList.toggle('hidden', tab !== 'gunsmith');
    $('tab-maps').classList.toggle('hidden', tab !== 'maps');
    $('tab-career').classList.toggle('hidden', tab !== 'career');
    $('tab-options').classList.toggle('hidden', tab !== 'options');

    if (tab === 'gunsmith') {
      this.renderer.setMenuCameraMode('gunsmith');
      this.render3DGunsmithPanels();
    } else if (tab === 'maps') {
      this.renderer.setMenuCameraMode('operator');
      this.renderMapDiscoveryGrid();
    } else if (tab === 'career') {
      this.renderer.setMenuCameraMode('career');
      this.syncProfileToUI();
    } else {
      this.renderer.setMenuCameraMode('operator');
      this.renderer.syncMenuShowcase(this.profile.loadout, 1);
      this.syncMenuSquadPodiums();
      this.updatePlayModeUI();
      this.syncProfileToUI();
    }
  }

  private getEffectiveMenuMapChoice(): MapIdOrRandom {
    if (this.activeLobby && this.selectedPlayMode === 'private') {
      return this.activeLobby.mapId;
    }
    return this.profile.selectedMap;
  }

  private selectMapChoice(choice: MapIdOrRandom): void {
    this.profile.selectedMap = choice;
    saveProfile(this.profile);
    if (this.activeLobby && this.amLobbyHost(this.activeLobby)) {
      this.net.setMap(choice);
    }
    this.renderMapDiscoveryGrid();
    this.updatePlayModeUI();
    this.switchMenuTab('play');
  }

  private renderMapDiscoveryGrid(): void {
    const grid = document.getElementById('map-discovery-grid');
    if (!grid) return;
    const currentChoice = this.getEffectiveMenuMapChoice();

    const cardsHtml = TACTICAL_MAPS.map((m) => {
      const isSel = currentChoice === m.id;
      const grad = `linear-gradient(130deg, ${m.bannerGradient[0]} 0%, ${m.bannerGradient[1]} 55%, ${m.bannerGradient[2]} 100%)`;
      return `
        <button class="dmap-card ${isSel ? 'selected' : ''}" data-map-choice="${m.id}" type="button">
          <div class="dmap-banner" style="background:${grad}">
            <div class="dmap-top-row">
              <span class="dmap-code">${this.esc(m.code)} · 3v3</span>
              ${isSel ? '<span class="dmap-active-pill">AKTIV ✓</span>' : ''}
            </div>
            <div class="dmap-biome">${this.esc(m.biome)}</div>
          </div>
          <div class="dmap-content">
            <div class="dmap-name">${this.esc(m.name)}</div>
            <div class="dmap-loc">${this.esc(m.location)}</div>
            <div class="dmap-desc">${this.esc(m.summary)}</div>
            <div class="dmap-tags">
              ${m.highlights.map((h) => `<span class="dmap-tag">${this.esc(h)}</span>`).join('')}
            </div>
          </div>
        </button>
      `;
    });

    const isRandom = currentChoice === 'random';
    cardsHtml.push(`
      <button class="dmap-card ${isRandom ? 'selected' : ''}" data-map-choice="random" type="button">
        <div class="dmap-banner" style="background:linear-gradient(130deg, #0284c7 0%, #7c3aed 50%, #f59e0b 100%)">
          <div class="dmap-top-row">
            <span class="dmap-code">ROTATION · ALLE 6 MAPS</span>
            ${isRandom ? '<span class="dmap-active-pill">AKTIV ✓</span>' : ''}
          </div>
          <div class="dmap-biome">COMPETITIVE MAP-POOL</div>
        </div>
        <div class="dmap-content">
          <div class="dmap-name">ZUFALLS-ROTATION</div>
          <div class="dmap-loc">Alle 6 Ultra-HD Arenen im Wechsel</div>
          <div class="dmap-desc">Wählt bei jedem Match-Start automatisch eine der 6 taktischen 3v3-Karten aus.</div>
          <div class="dmap-tags">
            <span class="dmap-tag">Haven Coast</span>
            <span class="dmap-tag">Neo Shibuya</span>
            <span class="dmap-tag">+4 weitere</span>
          </div>
        </div>
      </button>
    `);

    grid.innerHTML = cardsHtml.join('');
    grid.querySelectorAll<HTMLButtonElement>('[data-map-choice]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.selectMapChoice(btn.dataset.mapChoice as MapIdOrRandom);
      });
    });
  }

  private updateDiscoveryCardUI(): void {
    const choice = this.getEffectiveMenuMapChoice();
    const art = $('discovery-card-art');
    const codeEl = $('discovery-card-code');
    const titleEl = $('discovery-card-title');
    const locEl = $('discovery-card-loc');
    const mapCard = $('btn-open-map-picker');

    if (this.selectedPlayMode === 'range') {
      mapCard.classList.add('hidden');
      return;
    }
    mapCard.classList.remove('hidden');

    const ruleset =
      (document.getElementById('solo-ruleset-select') as HTMLSelectElement | null)?.value ??
      'team_deathmatch';
    const modeTag =
      ruleset === 'bomb_defuse' ? '3v3 Bomb/Defuse' : '5-Min TDM · 3v3 Respawn';

    if (choice === 'random') {
      art.style.background = 'linear-gradient(125deg, #0284c7, #7c3aed, #f59e0b)';
      codeEl.textContent = 'POOL · ALLE 6 ARENEN';
      titleEl.textContent = 'ZUFALLS-ROTATION';
      locEl.textContent = `Wechselnder Pool · ${modeTag}`;
      return;
    }

    const meta = TACTICAL_MAPS.find((m) => m.id === choice) ?? TACTICAL_MAPS[0];
    art.style.background = `linear-gradient(125deg, ${meta.bannerGradient[0]}, ${meta.bannerGradient[1]}, ${meta.bannerGradient[2]})`;
    codeEl.textContent = `${meta.code} · ${meta.biome}`;
    titleEl.textContent = meta.name;
    locEl.textContent = `${meta.location} · ${modeTag}`;
  }

  private updatePlayModeUI(): void {
    document.querySelectorAll<HTMLButtonElement>('.mode-tile').forEach((t) => {
      t.classList.toggle('active', t.dataset.mode === this.selectedPlayMode);
    });
    const inActivePrivateRoom = Boolean(this.activeLobby && this.selectedPlayMode === 'private');
    $('mode-config-solo').classList.toggle('hidden', this.selectedPlayMode !== 'solo');
    $('mode-config-quickplay').classList.toggle('hidden', this.selectedPlayMode !== 'quickplay');
    $('mode-config-private').classList.toggle(
      'hidden',
      this.selectedPlayMode !== 'private' || inActivePrivateRoom
    );
    $('mode-config-range').classList.toggle('hidden', this.selectedPlayMode !== 'range');
    $('inline-lobby-panel').classList.toggle('hidden', !this.activeLobby);

    const showServerBox =
      (this.selectedPlayMode === 'quickplay' || this.selectedPlayMode === 'private') &&
      !this.activeLobby &&
      (window.location.hostname.endsWith('github.io') || Boolean(this.profile.customServerUrl));
    $('mp-server-url-box').classList.toggle('hidden', !showServerBox);

    this.updateDiscoveryCardUI();

    const choice = this.getEffectiveMenuMapChoice();
    const mapLabel =
      choice === 'random'
        ? 'ZUFALLS-MAP'
        : (TACTICAL_MAPS.find((m) => m.id === choice)?.name ?? 'HAVEN COAST');

    const ctaBtn = $('btn-deploy-cta');
    ctaBtn.classList.remove('is-ready-state');

    if (inActivePrivateRoom && this.activeLobby) {
      const amHost = this.amLobbyHost(this.activeLobby);
      const me = this.findMeInLobby(this.activeLobby);
      const readyCount = this.activeLobby.players.filter((p) => p.ready || p.isHost).length;
      if (amHost) {
        $('deploy-cta-label').textContent = 'MATCH STARTEN!';
        $('deploy-cta-sub').textContent = `${mapLabel} · ${readyCount}/${this.activeLobby.players.length} BEREIT`;
      } else {
        const isRdy = Boolean(me?.ready);
        ctaBtn.classList.toggle('is-ready-state', isRdy);
        $('deploy-cta-label').textContent = isRdy ? 'BEREIT ✓' : 'BEREIT!';
        $('deploy-cta-sub').textContent = `${mapLabel} · WARTE AUF HOST`;
      }
    } else {
      const ctaMap: Record<PlayModeId, { label: string; sub: string }> = {
        solo: { label: 'SPIELEN!', sub: `${mapLabel} · 3v3 SOLO SQUAD` },
        quickplay: { label: 'SPIELEN!', sub: `${mapLabel} · ONLINE 3v3 MATCH` },
        private: { label: 'SQUAD ERSTELLEN!', sub: `${mapLabel} · 6-STELLIGER CODE` },
        range: { label: 'SCHIESSSTAND!', sub: 'TESTBAHN 04 · RELOAD & WALLBANG' },
      };
      const c = ctaMap[this.selectedPlayMode];
      $('deploy-cta-label').textContent = c.label;
      $('deploy-cta-sub').textContent = c.sub;
    }

    this.syncMenuSquadPodiums();
  }

  // =========================================================================
  // INTERACTIVE 3D GUNSMITH WORKBENCH UI (WAFFENKAMMER TAB)
  // =========================================================================
  private render3DGunsmithPanels(): void {
    const left = $('gs3d-left');
    const right = $('gs3d-right');
    const lo = this.profile.loadout;

    if (this.gs3dCat === 'grenades') {
      this.renderer.syncMenuShowcase(lo, this.gs3dGrenadePreviewSlot);
      left.innerHTML = `
        <div class="rail-kicker">GRANATEN-SLOTS</div>
        <button class="weapon-choice ${this.gs3dGrenadePreviewSlot === 4 ? 'selected' : ''}" data-gprev="4">
          <div class="w-name">SLOT 1 (TASTE 4)</div>
          <div class="w-role">${GRENADE_INFO[lo.grenades[0]].name}</div>
        </button>
        <button class="weapon-choice ${this.gs3dGrenadePreviewSlot === 5 ? 'selected' : ''}" data-gprev="5">
          <div class="w-name">SLOT 2 (TASTE 5)</div>
          <div class="w-role">${GRENADE_INFO[lo.grenades[1]].name}</div>
        </button>
        <div class="cfg-note">Duplikate erlaubt (z. B. 2× Flash oder 2× Smoke für Solo-Executes).</div>
      `;
      left.querySelectorAll<HTMLButtonElement>('[data-gprev]').forEach((b) => {
        b.addEventListener('click', () => {
          this.gs3dGrenadePreviewSlot = Number(b.dataset.gprev) as 4 | 5;
          this.render3DGunsmithPanels();
        });
      });

      const slotIdx: 0 | 1 = this.gs3dGrenadePreviewSlot === 4 ? 0 : 1;
      const types: GrenadeType[] = ['smoke', 'flash', 'he', 'molotov'];
      right.innerHTML = `
        <div class="att-slot-box">
          <h4>GRANATE FÜR SLOT ${slotIdx + 1} WÄHLEN</h4>
          ${types
            .map(
              (gt) => `
              <button class="att-opt ${lo.grenades[slotIdx] === gt ? 'selected' : ''}" data-gs3d-gt="${gt}">
                <div class="ao-name" style="color:${GRENADE_INFO[gt].color}">${GRENADE_INFO[gt].name} (${GRENADE_INFO[gt].shortName})</div>
                <div class="ao-desc">${GRENADE_INFO[gt].description}</div>
              </button>
            `
            )
            .join('')}
        </div>
      `;
      right.querySelectorAll<HTMLButtonElement>('[data-gs3d-gt]').forEach((b) => {
        b.addEventListener('click', () => {
          lo.grenades[slotIdx] = b.dataset.gs3dGt as GrenadeType;
          saveProfile(this.profile);
          this.syncProfileToUI();
          this.render3DGunsmithPanels();
        });
      });
      return;
    }

    const isPrimary = this.gs3dCat === 'primary';
    const weaponList = isPrimary ? PRIMARY_WEAPONS : SECONDARY_WEAPONS;
    const selectedId = isPrimary ? lo.primary : lo.secondary;
    const att = isPrimary ? lo.primaryAttachments : lo.secondaryAttachments;
    const eff = computeEffectiveWeaponStats(selectedId, att);

    this.renderer.syncMenuShowcase(lo, isPrimary ? 1 : 2);

    left.innerHTML = `
      <div class="rail-kicker">${isPrimary ? 'PRIMÄRWAFFEN' : 'SEKUNDÄRWAFFEN'}</div>
      ${weaponList
        .map((wid) => {
          const w = WEAPONS[wid];
          return `
            <button class="weapon-choice ${wid === selectedId ? 'selected' : ''}" data-gs3d-wid="${wid}">
              <div class="w-name">${w.name}</div>
              <div class="w-role">${w.roleLabel}</div>
            </button>
          `;
        })
        .join('')}
      <div class="cfg-note" style="margin-top:4px">${WEAPONS[selectedId].description}</div>
    `;

    left.querySelectorAll<HTMLButtonElement>('[data-gs3d-wid]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (isPrimary) {
          const nextW = btn.dataset.gs3dWid as LocalProfile['loadout']['primary'];
          if (nextW === 'longshot' && lo.primary !== 'longshot') {
            lo.primaryAttachments.optic = 'tactical_2x';
          }
          lo.primary = nextW;
        } else {
          lo.secondary = btn.dataset.gs3dWid as LocalProfile['loadout']['secondary'];
        }
        saveProfile(this.profile);
        this.syncProfileToUI();
        this.render3DGunsmithPanels();
      });
    });

    const pct = (v: number, min: number, max: number) =>
      Math.round(clamp(((v - min) / (max - min)) * 100, 6, 100));

    const renderSlot = <K extends keyof typeof ATTACHMENT_LABELS>(
      title: string,
      slotKey: K,
      currentVal: string
    ) => {
      const entries = Object.entries(ATTACHMENT_LABELS[slotKey]) as Array<
        [string, { name: string; tradeOff: string }]
      >;
      return `
        <div class="att-slot-box">
          <h4>${title}</h4>
          ${entries
            .map(
              ([val, info]) => `
              <button class="att-opt ${currentVal === val ? 'selected' : ''}" data-gs3d-slot="${slotKey}" data-gs3d-val="${val}">
                <div class="ao-name">${info.name}</div>
                <div class="ao-desc">${info.tradeOff}</div>
              </button>
            `
            )
            .join('')}
        </div>
      `;
    };

    right.innerHTML = `
      <div class="rail-kicker">4 SICHTBARE 3D-AUFSATZ-SLOTS</div>
      <div class="gs3d-stat-grid">
        <div class="stat-bar-item">
          <span>KOPF: <b>${Math.round(eff.damageHead * eff.pellets)}</b></span>
          <div class="stat-bar-track"><div class="stat-bar-fill" style="width:${pct(eff.damageHead * eff.pellets, 50, 260)}%"></div></div>
        </div>
        <div class="stat-bar-item">
          <span>KONTROLLE</span>
          <div class="stat-bar-track"><div class="stat-bar-fill" style="width:${pct(0.085 - eff.recoilVertical, 0, 0.075)}%"></div></div>
        </div>
        <div class="stat-bar-item">
          <span>ADS: <b>${Math.round(eff.adsTime * 1000)} ms</b></span>
          <div class="stat-bar-track"><div class="stat-bar-fill" style="width:${pct(0.5 - eff.adsTime, 0, 0.4)}%"></div></div>
        </div>
        <div class="stat-bar-item">
          <span>MAG: <b>${eff.magSize} · ${eff.reloadTime.toFixed(1)}s</b></span>
          <div class="stat-bar-track"><div class="stat-bar-fill" style="width:${pct(eff.magSize, 4, 44)}%"></div></div>
        </div>
        <div class="stat-bar-item">
          <span>TEMPO: <b>${eff.sprintSpeed.toFixed(1)} m/s</b></span>
          <div class="stat-bar-track"><div class="stat-bar-fill" style="width:${pct(eff.sprintSpeed, 5.0, 7.5)}%"></div></div>
        </div>
        <div class="stat-bar-item">
          <span>SCHALL: <b>${Math.round(eff.soundRadius)} m</b></span>
          <div class="stat-bar-track"><div class="stat-bar-fill" style="width:${pct(75 - eff.soundRadius, 0, 65)}%"></div></div>
        </div>
      </div>
      ${renderSlot('1. MÜNDUNG', 'muzzle', att.muzzle)}
      ${renderSlot('2. OPTIK (3D-VISIER)', 'optic', att.optic)}
      ${renderSlot('3. UNTERLAUF', 'underbarrel', att.underbarrel)}
      ${renderSlot('4. MAGAZIN', 'magazine', att.magazine)}
    `;

    right.querySelectorAll<HTMLButtonElement>('[data-gs3d-slot]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const slot = btn.dataset.gs3dSlot as keyof typeof ATTACHMENT_LABELS;
        const val = btn.dataset.gs3dVal!;
        if (slot === 'muzzle') att.muzzle = val as MuzzleAttachment;
        if (slot === 'optic') att.optic = val as OpticAttachment;
        if (slot === 'underbarrel') att.underbarrel = val as UnderbarrelAttachment;
        if (slot === 'magazine') att.magazine = val as MagazineAttachment;
        saveProfile(this.profile);
        this.syncProfileToUI();
        this.render3DGunsmithPanels();
      });
    });
  }

  // =========================================================================
  // SETTINGS, LOBBY & IN-MATCH FREEZE-TIME MODALS
  // =========================================================================
  private bindSettingControls(prefix: '' | 'm-'): void {
    const bindRange = (
      id: string,
      valId: string,
      fmt: (v: number) => string,
      onChange: (v: number) => void
    ) => {
      const el = $<HTMLInputElement>(prefix + id);
      if (!el) return;
      el.addEventListener('input', () => {
        const v = parseFloat(el.value);
        $(prefix + valId).textContent = fmt(v);
        onChange(v);
        saveProfile(this.profile);
        this.syncProfileToUI();
      });
    };

    bindRange('inp-fov', 'val-fov', (v) => `${Math.round(v)}°`, (v) => {
      this.profile.fov = Math.round(v);
      this.renderer.setBaseFov(this.profile.fov);
    });
    bindRange('inp-sens', 'val-sens', (v) => v.toFixed(2), (v) => {
      this.profile.mouseSensitivity = v;
    });
    bindRange('inp-ads-sens', 'val-ads-sens', (v) => v.toFixed(2), (v) => {
      this.profile.adsSensitivity = v;
    });
    bindRange('inp-vol', 'val-vol', (v) => `${Math.round(v * 100)}%`, (v) => {
      this.profile.masterVolume = v;
      this.audio.setVolume(v);
    });
    bindRange('inp-ch-size', 'val-ch-size', (v) => String(Math.round(v)), (v) => {
      this.profile.crosshair.size = Math.round(v);
      this.applyCrosshairStyles(0);
    });
    bindRange('inp-ch-gap', 'val-ch-gap', (v) => String(Math.round(v)), (v) => {
      this.profile.crosshair.gap = Math.round(v);
      this.applyCrosshairStyles(0);
    });

    const colorEl = $<HTMLSelectElement>(prefix + 'inp-ch-color');
    colorEl?.addEventListener('change', () => {
      this.profile.crosshair.color = colorEl.value;
      saveProfile(this.profile);
      this.syncProfileToUI();
      this.applyCrosshairStyles(0);
    });

    const dotEl = $<HTMLInputElement>(prefix + 'inp-ch-dot');
    dotEl?.addEventListener('change', () => {
      this.profile.crosshair.dot = dotEl.checked;
      saveProfile(this.profile);
      this.syncProfileToUI();
      this.applyCrosshairStyles(0);
    });

    const dynEl = $<HTMLInputElement>(prefix + 'inp-ch-dyn');
    dynEl?.addEventListener('change', () => {
      this.profile.crosshair.dynamic = dynEl.checked;
      saveProfile(this.profile);
      this.syncProfileToUI();
    });

    const tCrouchEl = $<HTMLInputElement>(prefix + 'inp-toggle-crouch');
    tCrouchEl?.addEventListener('change', () => {
      this.profile.toggleCrouch = tCrouchEl.checked;
      this.crouchToggled = false;
      saveProfile(this.profile);
      this.syncProfileToUI();
    });

    const tAdsEl = $<HTMLInputElement>(prefix + 'inp-toggle-ads');
    tAdsEl?.addEventListener('change', () => {
      this.profile.toggleAds = tAdsEl.checked;
      this.adsToggled = false;
      saveProfile(this.profile);
      this.syncProfileToUI();
    });

    const hcHudEl = $<HTMLInputElement>(prefix + 'inp-hardcore-hud');
    hcHudEl?.addEventListener('change', () => {
      this.profile.hardcoreHud = hcHudEl.checked;
      document.body.classList.toggle('hardcore-hud', this.profile.hardcoreHud);
      saveProfile(this.profile);
      this.syncProfileToUI();
    });
  }

  // =========================================================================
  // INTERACTIVE KEYBINDING UI (MAIN MENU OPTIONS & IN-MATCH PAUSE MODAL)
  // =========================================================================
  private bindKeybindUI(): void {
    // Switch sub-tabs between "Grafik/Maus/Audio" and "Tastaturbelegung" in both Menu & Pause Modal
    document.querySelectorAll<HTMLElement>('.opt-subtabs').forEach((bar) => {
      const scope = bar.dataset.optScope;
      const prefix = scope === 'menu' ? 'm-' : 'p-';
      bar.querySelectorAll<HTMLButtonElement>('.opt-subtab').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.cancelRebinding();
          bar.querySelectorAll('.opt-subtab').forEach((b) => b.classList.remove('active'));
          btn.classList.add('active');
          const pane = btn.dataset.optPane;
          $(`${prefix}opt-pane-general`).classList.toggle('hidden', pane !== 'general');
          $(`${prefix}opt-pane-keybinds`).classList.toggle('hidden', pane !== 'keybinds');
          if (pane === 'keybinds') {
            this.renderKeybindGrids();
          }
        });
      });
    });

    // Reset to defaults buttons (Menu + Pause)
    for (const resetId of ['m-btn-reset-keybinds', 'btn-reset-keybinds']) {
      $(resetId).addEventListener('click', () => {
        this.cancelRebinding();
        this.profile.keybinds = { ...DEFAULT_KEYBINDS };
        this.profile.toggleCrouch = false;
        this.profile.toggleAds = false;
        this.crouchToggled = false;
        this.adsToggled = false;
        saveProfile(this.profile);
        this.syncProfileToUI();
        this.setKeybindStatus('Standard-Tastaturbelegung wiederhergestellt.', 'swapped');
      });
    }

    // Capture-phase listeners for interactive key / mouse-button rebinding!
    window.addEventListener(
      'keydown',
      (e) => {
        if (!this.rebindingAction) return;
        e.preventDefault();
        e.stopPropagation();
        if (e.code === 'Escape') {
          this.cancelRebinding('Belegung abgebrochen.');
          return;
        }
        this.completeRebinding(e.code);
      },
      true
    );

    window.addEventListener(
      'mousedown',
      (e) => {
        if (!this.rebindingAction) return;
        e.preventDefault();
        e.stopPropagation();
        this.completeRebinding(`Mouse${e.button}`);
      },
      true
    );

    window.addEventListener(
      'contextmenu',
      (e) => {
        if (this.rebindingAction) {
          e.preventDefault();
          e.stopPropagation();
        }
      },
      true
    );
  }

  private startRebinding(action: ActionId): void {
    this.rebindingAction = action;
    this.renderKeybindGrids();
    this.setKeybindStatus(
      `Neue Taste oder Maustaste für „${getActionLabel(action)}“ drücken... (Esc = Abbruch)`,
      'listening'
    );
  }

  private cancelRebinding(statusMsg?: string): void {
    if (!this.rebindingAction) return;
    this.rebindingAction = null;
    this.renderKeybindGrids();
    this.setKeybindStatus(
      statusMsg ??
        'Klicke auf eine Taste, um sie neu zu belegen (Tastatur oder Maus 1–5 · Esc = Abbruch).',
      'idle'
    );
  }

  private completeRebinding(newCode: string): void {
    const action = this.rebindingAction;
    if (!action) return;
    this.rebindingAction = null;

    const { keybinds, swappedWith } = assignKeybind(this.profile.keybinds, action, newCode);
    this.profile.keybinds = keybinds;
    this.pressedInputs.clear();
    this.crouchToggled = false;
    this.adsToggled = false;
    saveProfile(this.profile);
    this.syncProfileToUI();

    const ctrlWarn =
      newCode === 'ControlLeft' || newCode === 'ControlRight'
        ? ' · Hinweis: Im Browser-Fenster kann Strg+W den Tab schließen (Vollbild nutzen!)'
        : '';

    if (swappedWith) {
      this.setKeybindStatus(
        `Getauscht: ${getActionLabel(action)} (${formatInputCode(newCode)}) ↔ ${getActionLabel(swappedWith)} (${formatInputCode(keybinds[swappedWith])})${ctrlWarn}`,
        'swapped'
      );
    } else {
      this.setKeybindStatus(
        `Gespeichert: ${getActionLabel(action)} → ${formatInputCode(newCode)}${ctrlWarn}`,
        'swapped'
      );
    }
  }

  private setKeybindStatus(msg: string, mode: 'idle' | 'listening' | 'swapped'): void {
    for (const id of ['m-kb-status', 'p-kb-status']) {
      const el = document.getElementById(id);
      if (!el) continue;
      el.textContent = msg;
      el.classList.toggle('listening', mode === 'listening');
      el.classList.toggle('swapped', mode === 'swapped');
    }
  }

  private renderKeybindGrids(): void {
    const html = KEYBIND_CATEGORIES.map(
      (cat) => `
        <div class="kb-cat-card">
          <div class="kb-cat-title">${this.esc(cat.title)}</div>
          ${cat.actions
            .map((act) => {
              const isListening = this.rebindingAction === act.id;
              const code = this.profile.keybinds[act.id];
              const lbl = isListening ? 'DRÜCKEN...' : formatInputCode(code);
              return `
                <div class="kb-row">
                  <div class="kb-act-info">
                    <span class="kb-act-label">${this.esc(act.label)}</span>
                    ${act.hint ? `<span class="kb-act-hint">${this.esc(act.hint)}</span>` : ''}
                  </div>
                  <button class="kb-bind-btn ${isListening ? 'listening' : ''}" data-kb-action="${act.id}">
                    ${this.esc(lbl)}
                  </button>
                </div>
              `;
            })
            .join('')}
        </div>
      `
    ).join('');

    for (const gridId of ['m-kb-grid', 'p-kb-grid']) {
      const grid = document.getElementById(gridId);
      if (!grid) continue;
      grid.innerHTML = html;
      grid.querySelectorAll<HTMLButtonElement>('[data-kb-action]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const actId = btn.dataset.kbAction as ActionId;
          this.startRebinding(actId);
        });
      });
    }
  }

  private keyLabel(action: ActionId): string {
    return formatInputCode(this.profile.keybinds[action]);
  }

  private isActionDown(action: ActionId): boolean {
    return this.pressedInputs.has(this.profile.keybinds[action]);
  }

  private matchesAction(code: string, action: ActionId): boolean {
    return this.profile.keybinds[action] === code;
  }

  private isCodeBound(code: string): boolean {
    for (const id of ALL_ACTION_IDS) {
      if (this.profile.keybinds[id] === code) return true;
    }
    return false;
  }

  private syncKeybindLabelsToUI(): void {
    const k = (a: ActionId) => this.esc(this.keyLabel(a));
    // Career controls quick-reference grid
    const careerGrid = document.getElementById('career-controls-grid');
    if (careerGrid) {
      careerGrid.innerHTML = `
        <span><b>${k('moveForward')}${k('moveLeft')}${k('moveBackward')}${k('moveRight')}</b> Bewegen</span>
        <span><b>${k('sprint')}</b> Sprint (Waffe gesenkt)</span>
        <span><b>${k('walk')}</b> Lautlos schleichen</span>
        <span><b>${k('crouch')}</b> Ducken${this.profile.toggleCrouch ? ' (Toggle)' : ''}</span>
        <span><b>${k('leanLeft')} / ${k('leanRight')}</b> Taktisches Lehnen</span>
        <span><b>${k('fire')} / ${k('ads')}</b> Feuer / 3D-ADS${this.profile.toggleAds ? ' (Toggle)' : ''}</span>
        <span><b>${k('reload')} / ${k('inspectWeapon')}</b> Nachladen / Waffe inspizieren</span>
        <span><b>${k('interact')}</b> Plant · Defuse · Bot-Übernahme</span>
        <span><b>${k('gunsmith')}</b> Live-Gunsmith</span>
        <span><b>${k('radio')}</b> Bot-Funkbefehle</span>
        <span><b>${k('scoreboard')} / Esc</b> Scoreboard / Menü</span>
        <span><b>${k('slot1')}–${k('slot5')}</b> Waffen &amp; Granaten</span>
      `;
    }

    // Pause prompt & modal Gunsmith labels
    const plHints = document.getElementById('pl-sub-hints');
    if (plHints) {
      plHints.innerHTML = `<b>${k('gunsmith')}</b> Gunsmith · <b>${k('radio')}</b> Bot-Funk · <b>${k('scoreboard')}</b> Scoreboard · <b>Esc</b> Optionen`;
    }
    const btnPlGs = document.getElementById('btn-pl-gunsmith');
    if (btnPlGs) btnPlGs.textContent = `GUNSMITH (${this.keyLabel('gunsmith')})`;
    const btnPauseGs = document.getElementById('btn-open-loadout-from-pause');
    if (btnPauseGs) btnPauseGs.textContent = `GUNSMITH (${this.keyLabel('gunsmith')})`;
  }

  private applyGraphicsQuality(q: GraphicsQuality): void {
    this.profile.graphicsQuality = q;
    saveProfile(this.profile);
    this.renderer.setQuality(q);
    this.syncProfileToUI();
  }

  private bindInMatchModals(): void {
    // Pause modal Graphics dropdown
    $<HTMLSelectElement>('inp-quality').addEventListener('change', (e) => {
      this.applyGraphicsQuality((e.target as HTMLSelectElement).value as GraphicsQuality);
    });

    // Lobby controls
    $('btn-switch-attack').addEventListener('click', () => this.net.switchTeam('attack'));
    $('btn-switch-defense').addEventListener('click', () => this.net.switchTeam('defense'));
    $('lobby-diff-select').addEventListener('change', (e) => {
      this.net.setDifficulty((e.target as HTMLSelectElement).value as BotDifficulty);
    });
    $('lobby-map-select').addEventListener('change', (e) => {
      const m = (e.target as HTMLSelectElement).value as TacticalMapId;
      this.profile.selectedMap = m;
      saveProfile(this.profile);
      this.net.setMap(m);
    });
    $('btn-lobby-ready').addEventListener('click', () => this.net.toggleReady());
    $('btn-lobby-close-modal').addEventListener('click', () => {
      $('lobby-screen').classList.add('hidden');
      $('main-menu').classList.remove('hidden');
      this.switchMenuTab('play');
    });
    $('btn-lobby-start').addEventListener('click', () => this.net.startMatch());
    $('btn-copy-invite').addEventListener('click', () => this.copyActiveLobbyInviteLink());
    $('btn-lobby-leave').addEventListener('click', () => this.leaveActiveLobby());
    $('btn-lobby-loadout').addEventListener('click', () => {
      $('lobby-screen').classList.add('hidden');
      $('main-menu').classList.remove('hidden');
      this.switchMenuTab('gunsmith');
    });

    // In-match Freeze-Time Gunsmith Modal
    document.querySelectorAll<HTMLButtonElement>('.gs-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.gs-tab').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.gunsmithModalTab = btn.dataset.tab as 'primary' | 'secondary' | 'grenades';
        this.renderGunsmithModalBody();
      });
    });
    $('btn-close-loadout').addEventListener('click', () => this.closeGunsmithModal());

    // Pause / Settings Modal
    $('btn-close-settings').addEventListener('click', () => this.closeSettings());
    $('btn-open-loadout-from-pause').addEventListener('click', () => {
      this.closeSettings();
      this.openGunsmithModal();
    });
    $('btn-quit-match').addEventListener('click', () => this.returnToMainMenu());

    // Pointer lock resume & direct quick-action buttons (single Esc press UX!)
    $('pointer-lock-prompt').addEventListener('click', () => {
      this.audio.unlock();
      this.gameplayFocused = true;
      $('pointer-lock-prompt').classList.add('hidden');
      this.requestPointerLock();
    });
    $('btn-pl-resume').addEventListener('click', (e) => {
      e.stopPropagation();
      this.audio.unlock();
      this.gameplayFocused = true;
      $('pointer-lock-prompt').classList.add('hidden');
      this.requestPointerLock();
    });
    $('btn-pl-fullscreen').addEventListener('click', (e) => {
      e.stopPropagation();
      this.audio.unlock();
      this.toggleFullscreenWithKeyboardLock();
      this.gameplayFocused = true;
      $('pointer-lock-prompt').classList.add('hidden');
      this.requestPointerLock();
    });
    $('btn-pl-gunsmith').addEventListener('click', (e) => {
      e.stopPropagation();
      if (this.canEditLoadoutNow()) {
        this.openGunsmithModal();
      } else {
        this.showTempActionHint('Loadout-Wechsel nur in der Freeze-Time (oder am Schießstand)!');
      }
    });
    $('btn-pl-settings').addEventListener('click', (e) => {
      e.stopPropagation();
      this.openSettings();
    });
    $('btn-pl-quit').addEventListener('click', (e) => {
      e.stopPropagation();
      this.returnToMainMenu();
    });

    // Match end buttons
    $('btn-rematch').addEventListener('click', () => {
      $('match-end-modal').classList.add('hidden');
      if (this.session === 'offline_solo') {
        const team = $<HTMLSelectElement>('solo-team-select').value as TeamId;
        const diff = $<HTMLSelectElement>('solo-diff-select').value as BotDifficulty;
        this.startOfflineMatch('bomb_defuse', team, diff);
      } else {
        this.returnToMainMenu();
      }
    });
    $('btn-back-menu').addEventListener('click', () => this.returnToMainMenu());
  }

  private syncProfileToUI(): void {
    const s = this.profile.stats;
    const rank = getOperatorRank(s);
    const kd = s.deaths > 0 ? (s.kills / s.deaths).toFixed(2) : s.kills.toFixed(2);
    const hs = s.kills > 0 ? Math.round((s.headshots / s.kills) * 100) : 0;
    const wr = s.matchesPlayed > 0 ? Math.round((s.matchesWon / s.matchesPlayed) * 100) : 0;

    // Topbar badge
    $('topbar-rank').textContent = rank.code;
    $('topbar-name').textContent = this.profile.name.toUpperCase();
    $('topbar-sub').textContent = `K/D ${kd} · ${this.profile.graphicsQuality.toUpperCase()}`;

    // Play-tab Loadout Preview Card
    const lo = this.profile.loadout;
    $('lmc-primary-name').textContent = WEAPONS[lo.primary].name;
    const modBits: string[] = [];
    if (lo.primaryAttachments.muzzle !== 'none') {
      modBits.push(ATTACHMENT_LABELS.muzzle[lo.primaryAttachments.muzzle].name);
    }
    if (lo.primaryAttachments.optic !== 'iron') {
      modBits.push(ATTACHMENT_LABELS.optic[lo.primaryAttachments.optic].name.split(' ')[0]);
    }
    if (lo.primaryAttachments.underbarrel !== 'none') {
      modBits.push(ATTACHMENT_LABELS.underbarrel[lo.primaryAttachments.underbarrel].name);
    }
    modBits.push(
      `${GRENADE_INFO[lo.grenades[0]].shortName} + ${GRENADE_INFO[lo.grenades[1]].shortName}`
    );
    $('lmc-mods').textContent = modBits.join(' · ');

    // Career tab
    $<HTMLInputElement>('player-name-input').value = this.profile.name;
    $('career-rank-title').textContent = `${rank.tier} (${rank.code})`;
    $('career-stats-grid').innerHTML = `
      <div class="cstat-box"><div class="cstat-val">${s.matchesPlayed}</div><div class="cstat-lbl">EINSÄTZE</div></div>
      <div class="cstat-box"><div class="cstat-val">${s.matchesWon} (${wr}%)</div><div class="cstat-lbl">SIEGE</div></div>
      <div class="cstat-box"><div class="cstat-val">${kd}</div><div class="cstat-lbl">K/D-QUOTE</div></div>
      <div class="cstat-box"><div class="cstat-val">${s.kills}</div><div class="cstat-lbl">ELIMINIERUNGEN</div></div>
      <div class="cstat-box"><div class="cstat-val">${hs}%</div><div class="cstat-lbl">HEADSHOT-QUOTE</div></div>
      <div class="cstat-box"><div class="cstat-val">${s.roundsWon}</div><div class="cstat-lbl">RUNDEN GEWONNEN</div></div>
    `;

    // Quality pickers (Menu + Pause modal)
    document.querySelectorAll<HTMLButtonElement>('#menu-quality-picker .q-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.q === this.profile.graphicsQuality);
    });
    $<HTMLSelectElement>('inp-quality').value = this.profile.graphicsQuality;

    // Sync sliders in both Menu Options & In-Match Pause Modal
    for (const p of ['m-', '']) {
      const setVal = (id: string, val: string) => {
        const el = document.getElementById(p + id) as HTMLInputElement | HTMLSelectElement | null;
        if (el) el.value = val;
      };
      const setText = (id: string, txt: string) => {
        const el = document.getElementById(p + id);
        if (el) el.textContent = txt;
      };
      const setChk = (id: string, chk: boolean) => {
        const el = document.getElementById(p + id) as HTMLInputElement | null;
        if (el) el.checked = chk;
      };

      setVal('inp-fov', String(this.profile.fov));
      setText('val-fov', `${this.profile.fov}°`);
      setVal('inp-sens', String(this.profile.mouseSensitivity));
      setText('val-sens', this.profile.mouseSensitivity.toFixed(2));
      setVal('inp-ads-sens', String(this.profile.adsSensitivity));
      setText('val-ads-sens', this.profile.adsSensitivity.toFixed(2));
      setVal('inp-vol', String(this.profile.masterVolume));
      setText('val-vol', `${Math.round(this.profile.masterVolume * 100)}%`);
      setVal('inp-ch-color', this.profile.crosshair.color);
      setVal('inp-ch-size', String(this.profile.crosshair.size));
      setText('val-ch-size', String(this.profile.crosshair.size));
      setVal('inp-ch-gap', String(this.profile.crosshair.gap));
      setText('val-ch-gap', String(this.profile.crosshair.gap));
      setChk('inp-ch-dot', this.profile.crosshair.dot);
      setChk('inp-ch-dyn', this.profile.crosshair.dynamic);
      setChk('inp-toggle-crouch', this.profile.toggleCrouch);
      setChk('inp-toggle-ads', this.profile.toggleAds);
      setChk('inp-hardcore-hud', Boolean(this.profile.hardcoreHud));
    }
    document.body.classList.toggle('hardcore-hud', Boolean(this.profile.hardcoreHud));

    this.renderKeybindGrids();
    this.syncKeybindLabelsToUI();
    if (this.session === 'menu' && this.activeLobby) {
      this.net.sendLoadout(this.profile.loadout);
    }
    this.syncMenuSquadPodiums();
  }

  private findMeInLobby(lobby: LobbyState): LobbyPlayerInfo | undefined {
    return (
      lobby.players.find((p) => this.net.playerId && p.id === this.net.playerId) ??
      lobby.players.find((p) => p.name === this.profile.name)
    );
  }

  private amLobbyHost(lobby: LobbyState): boolean {
    return Boolean(this.findMeInLobby(lobby)?.isHost);
  }

  private copyActiveLobbyInviteLink(): void {
    const code = this.activeLobby?.code || this.net.roomCode;
    if (!code) return;
    const serverParam = this.profile.customServerUrl
      ? `&server=${encodeURIComponent(this.profile.customServerUrl)}`
      : '';
    const inviteUrl = `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(code)}${serverParam}`;
    const onCopied = () => {
      $('lobby-msg').textContent = `Einladungslink kopiert: ${inviteUrl}`;
      $('mp-status-text').textContent = `Einladungslink kopiert (Code ${code})!`;
      for (const id of ['btn-copy-invite', 'btn-inline-copy']) {
        const btn = document.getElementById(id);
        if (!btn) continue;
        const orig = btn.textContent;
        btn.textContent = 'KOPIERT ✓';
        window.setTimeout(() => {
          btn.textContent = orig;
        }, 2000);
      }
    };
    if (navigator.clipboard?.writeText) {
      navigator.clipboard
        .writeText(inviteUrl)
        .then(onCopied)
        .catch(() => {
          window.prompt('Einladungslink kopieren:', inviteUrl);
        });
    } else {
      window.prompt('Einladungslink kopieren:', inviteUrl);
    }
  }

  private leaveActiveLobby(): void {
    this.net.leaveLobby();
    this.activeLobby = null;
    $('lobby-screen').classList.add('hidden');
    $('main-menu').classList.remove('hidden');
    this.updatePlayModeUI();
  }

  private podiumTagModels: Array<{
    title: string;
    crown: boolean;
    sub: string;
    badge: string;
    badgeClass: 'is-ready' | 'is-wait' | 'is-invite';
    inviteAction: 'none' | 'create_lobby' | 'copy_invite' | 'gunsmith';
  }> = [];

  /** Syncs the 3D Fortnite Sky-Island Squad Podiums + overhead nameplate data! */
  private syncMenuSquadPodiums(): void {
    const rank = getOperatorRank(this.profile.stats);
    const heroWeaponName = WEAPONS[this.profile.loadout.primary].name;
    const previewTeam = ($<HTMLSelectElement>('solo-team-select')?.value as TeamId) || 'defense';

    if (this.activeLobby) {
      const me = this.findMeInLobby(this.activeLobby);
      const myTeam = me?.team ?? previewTeam;
      this.renderer.setMenuHeroTeam(myTeam);
      this.renderer.syncMenuShowcase(this.profile.loadout, this.menuGunsmithSlotForSync());

      const others = this.activeLobby.players.filter((p) => p.id !== me?.id);
      const p1 = others[0];
      const p2 = others[1];

      this.renderer.setMenuSquadCompanions([
        p1
          ? { active: true, team: p1.team, weapon: p1.primaryWeapon ?? 'vanguard' }
          : { active: false, team: myTeam, weapon: 'vector9' },
        p2
          ? { active: true, team: p2.team, weapon: p2.primaryWeapon ?? 'marksman' }
          : { active: true, team: myTeam, weapon: 'marksman' },
      ]);

      const meReady = Boolean(me?.ready || me?.isHost);
      this.podiumTagModels = [
        {
          title: this.profile.name.toUpperCase(),
          crown: Boolean(me?.isHost),
          sub: `${heroWeaponName} · ${myTeam === 'attack' ? 'ATK' : 'DEF'}`,
          badge: meReady ? '✓ BEREIT' : 'NICHT BEREIT',
          badgeClass: meReady ? 'is-ready' : 'is-wait',
          inviteAction: 'gunsmith',
        },
        p1
          ? {
              title: p1.name.toUpperCase(),
              crown: p1.isHost,
              sub: `${WEAPONS[p1.primaryWeapon ?? 'vanguard'].name} · ${p1.team === 'attack' ? 'ATK' : 'DEF'}`,
              badge: p1.ready || p1.isHost ? '✓ BEREIT' : 'WARTET...',
              badgeClass: p1.ready || p1.isHost ? 'is-ready' : 'is-wait',
              inviteAction: 'none',
            }
          : {
              title: '+ FREUND EINLADEN',
              crown: false,
              sub: `RAUM-CODE: ${this.activeLobby.code}`,
              badge: 'LINK KOPIEREN',
              badgeClass: 'is-invite',
              inviteAction: 'copy_invite',
            },
        p2
          ? {
              title: p2.name.toUpperCase(),
              crown: p2.isHost,
              sub: `${WEAPONS[p2.primaryWeapon ?? 'marksman'].name} · ${p2.team === 'attack' ? 'ATK' : 'DEF'}`,
              badge: p2.ready || p2.isHost ? '✓ BEREIT' : 'WARTET...',
              badgeClass: p2.ready || p2.isHost ? 'is-ready' : 'is-wait',
              inviteAction: 'none',
            }
          : {
              title: '[BOT] KRONOS',
              crown: false,
              sub: `BOT-FILL · ${this.activeLobby.botDifficulty.toUpperCase()}`,
              badge: '✓ SQUAD-FILL',
              badgeClass: 'is-ready',
              inviteAction: 'none',
            },
      ];
    } else {
      const botWeapons: [PrimaryWeaponId, PrimaryWeaponId] =
        this.profile.loadout.primary === 'vector9'
          ? ['vanguard', 'marksman']
          : ['vector9', 'marksman'];
      const isPrivateIdle = this.selectedPlayMode === 'private';

      this.renderer.setMenuSquadCompanions([
        isPrivateIdle
          ? { active: false, team: previewTeam, weapon: botWeapons[0] }
          : { active: true, team: previewTeam, weapon: botWeapons[0] },
        { active: true, team: previewTeam, weapon: botWeapons[1] },
      ]);

      this.podiumTagModels = [
        {
          title: this.profile.name.toUpperCase(),
          crown: true,
          sub: `${rank.code} · ${heroWeaponName}`,
          badge: '✓ BEREIT',
          badgeClass: 'is-ready',
          inviteAction: 'gunsmith',
        },
        isPrivateIdle
          ? {
              title: '+ SQUAD EINLADEN',
              crown: false,
              sub: '3v3 PRIVATE SQUAD-LOBBY',
              badge: 'RAUM STARTEN',
              badgeClass: 'is-invite',
              inviteAction: 'create_lobby',
            }
          : {
              title: '[BOT] VEGA',
              crown: false,
              sub: `ENTRY · ${WEAPONS[botWeapons[0]].name}`,
              badge: '✓ SQUAD-BOT',
              badgeClass: 'is-ready',
              inviteAction: 'create_lobby',
            },
        {
          title: '[BOT] KRONOS',
          crown: false,
          sub: `SUPPORT · ${WEAPONS[botWeapons[1]].name}`,
          badge: '✓ SQUAD-BOT',
          badgeClass: 'is-ready',
          inviteAction: 'create_lobby',
        },
      ];
    }

    this.renderPodiumTagContents();
  }

  private menuGunsmithSlotForSync(): 1 | 2 | 4 | 5 {
    if (this.activeNavTab !== 'gunsmith') return 1;
    if (this.gs3dCat === 'secondary') return 2;
    if (this.gs3dCat === 'grenades') return this.gs3dGrenadePreviewSlot;
    return 1;
  }

  private renderPodiumTagContents(): void {
    for (let i = 0; i < 3; i++) {
      const el = document.getElementById(`podium-tag-${i}`);
      const m = this.podiumTagModels[i];
      if (!el || !m) continue;
      el.classList.toggle('podium-invite', m.inviteAction === 'copy_invite' || m.inviteAction === 'create_lobby');
      el.innerHTML = `
        <div class="pt-top">
          ${m.crown ? '<span class="pt-crown">👑</span>' : ''}
          <span>${this.esc(m.title)}</span>
        </div>
        <div class="pt-sub">${this.esc(m.sub)}</div>
        <span class="pt-ready ${m.badgeClass}">${this.esc(m.badge)}</span>
      `;
      el.onclick = () => {
        if (m.inviteAction === 'copy_invite') {
          this.copyActiveLobbyInviteLink();
        } else if (m.inviteAction === 'create_lobby') {
          this.selectedPlayMode = 'private';
          this.updatePlayModeUI();
        } else if (m.inviteAction === 'gunsmith') {
          this.switchMenuTab('gunsmith');
        }
      };
    }
  }

  private updateSquadPodiumTagsScreenPos(): void {
    const wrap = document.getElementById('squad-podium-tags');
    if (!wrap) return;
    if (this.activeNavTab !== 'play') {
      wrap.classList.add('hidden');
      return;
    }
    wrap.classList.remove('hidden');
    const coords = this.renderer.getSquadPodiumScreenPositions();
    for (let i = 0; i < 3; i++) {
      const el = document.getElementById(`podium-tag-${i}`);
      const c = coords[i];
      if (!el || !c) continue;
      if (!c.visible) {
        el.style.display = 'none';
      } else {
        el.style.display = 'block';
        el.style.left = `${c.x.toFixed(1)}px`;
        el.style.top = `${c.y.toFixed(1)}px`;
      }
    }
  }

  // =========================================================================
  // GAMEPLAY CONTROLS & POINTER LOCK
  // =========================================================================
  private bindGameplayInputs(): void {
    const canvas = this.renderer.renderer.domElement;

    document.addEventListener('pointerlockchange', () => {
      const nowLocked = document.pointerLockElement === canvas;
      const wasLocked = this.isPointerLocked;
      this.isPointerLocked = nowLocked;
      if (this.session !== 'menu') {
        if (nowLocked) {
          this.gameplayFocused = true;
          $('pointer-lock-prompt').classList.add('hidden');
        } else if (wasLocked) {
          // User exited pointer lock (e.g. via Esc) -> show Pause Quick-Actions card immediately!
          this.gameplayFocused = false;
          if (!this.gunsmithModalOpen && !this.settingsOpen) {
            $('pointer-lock-prompt').classList.remove('hidden');
          }
          this.pressedInputs.clear();
          this.adsToggled = false;
        }
      }
    });

    window.addEventListener('blur', () => {
      this.pressedInputs.clear();
      this.adsToggled = false;
      $('scoreboard-overlay').classList.add('hidden');
    });

    // Guard against accidental Ctrl+W / Ctrl+R tab close during active matches
    window.addEventListener('beforeunload', (e) => {
      if (this.session !== 'menu') {
        e.preventDefault();
        e.returnValue = '';
      }
    });

    // Engage Chromium Keyboard Lock in Fullscreen so even Strg+W / Strg+1..5 stay inside the game
    document.addEventListener('fullscreenchange', () => {
      const fsBtn = document.getElementById('btn-pl-fullscreen');
      const isFs = Boolean(document.fullscreenElement);
      if (fsBtn) fsBtn.textContent = isFs ? 'FENSTERMODUS' : 'VOLLBILD';
      if (isFs && this.session !== 'menu') {
        this.lockGameKeyboardShortcuts();
      } else {
        this.unlockGameKeyboardShortcuts();
      }
    });

    window.addEventListener('mousemove', (e) => {
      if (this.session === 'menu' || this.gunsmithModalOpen || this.settingsOpen) return;
      let dx = 0;
      let dy = 0;
      if (this.isPointerLocked) {
        dx = e.movementX;
        dy = e.movementY;
      } else if (
        this.gameplayFocused &&
        (this.isActionDown('fire') || this.isActionDown('ads') || e.buttons > 0)
      ) {
        if (this.lastMouseX !== null && this.lastMouseY !== null) {
          dx = e.clientX - this.lastMouseX;
          dy = e.clientY - this.lastMouseY;
        }
      }
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
      if (dx === 0 && dy === 0) return;

      const viewer = this.getLocalPlayer();
      const adsScale =
        viewer && viewer.adsAmount > 0.2
          ? 1 - (1 - this.profile.adsSensitivity) * viewer.adsAmount
          : 1;
      const sens = 0.0022 * this.profile.mouseSensitivity * adsScale;
      this.yaw -= dx * sens;
      this.pitch = clamp(this.pitch - dy * sens, -1.46, 1.46);
      this.renderer.addWeaponSway(dx, dy);
    });

    window.addEventListener('mousedown', (e) => {
      if (this.rebindingAction) return;
      if (this.session === 'menu' || this.gunsmithModalOpen || this.settingsOpen) return;
      if (!this.isPointerLocked && !this.gameplayFocused) return;
      const mCode = `Mouse${e.button}`;
      if (e.button >= 3 && this.isCodeBound(mCode)) {
        // Prevent browser Back/Forward navigation when Mouse 4 / Mouse 5 is bound!
        e.preventDefault();
      }
      this.audio.unlock();
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
      if (!this.isPointerLocked && e.target === canvas && e.button === 0) {
        this.requestPointerLock();
      }
      this.pressedInputs.add(mCode);
      this.handleActionInputDown(mCode, false);
    });

    window.addEventListener('mouseup', (e) => {
      const mCode = `Mouse${e.button}`;
      this.pressedInputs.delete(mCode);
      if (this.matchesAction(mCode, 'scoreboard')) {
        $('scoreboard-overlay').classList.add('hidden');
      }
    });

    window.addEventListener('auxclick', (e) => {
      if (this.session !== 'menu' && this.isCodeBound(`Mouse${e.button}`)) {
        e.preventDefault();
      }
    });

    window.addEventListener('contextmenu', (e) => {
      if (this.session !== 'menu') e.preventDefault();
    });

    window.addEventListener(
      'wheel',
      (e) => {
        if (this.session !== 'menu' && (e.ctrlKey || e.metaKey)) {
          // Block Ctrl+Wheel browser zoom while in match
          e.preventDefault();
        }
        if ((!this.isPointerLocked && !this.gameplayFocused) || this.session === 'menu') return;
        e.preventDefault();
        const dir = e.deltaY > 0 ? 1 : -1;
        const me = this.getLocalPlayer();
        for (let step = 1; step <= 5; step++) {
          const candidate = ((((this.activeSlot - 1 + dir * step) % 5) + 5) % 5 + 1) as WeaponSlot;
          if (
            (candidate === 4 || candidate === 5) &&
            me &&
            me.alive &&
            me.grenadeCounts[candidate === 4 ? 0 : 1] <= 0
          ) {
            continue;
          }
          this.activeSlot = candidate;
          break;
        }
      },
      { passive: false }
    );

    window.addEventListener(
      'keydown',
      (e) => {
        if (this.rebindingAction) return;
        const code = e.code;
        if (this.session === 'menu') return;

        // Prevent browser shortcuts during active matches (Ctrl+R/S/D/F/E/A/B/Y/Q/W, Alt menu bar, Tab, Space, Arrows)
        if (
          e.ctrlKey ||
          e.metaKey ||
          code === 'ControlLeft' ||
          code === 'ControlRight' ||
          code === 'AltLeft' ||
          code === 'AltRight' ||
          code === 'Space' ||
          code === 'Tab' ||
          (this.isCodeBound(code) && code.startsWith('Arrow'))
        ) {
          if (code !== 'F12') {
            e.preventDefault();
          }
        }

      if (code === 'Escape') {
        if (this.gunsmithModalOpen) {
          this.closeGunsmithModal();
        } else if (this.settingsOpen) {
          this.closeSettings();
        } else if (!this.isPointerLocked) {
          if (this.gameplayFocused && $('pointer-lock-prompt').classList.contains('hidden')) {
            this.gameplayFocused = false;
            this.pressedInputs.clear();
            this.adsToggled = false;
            $('pointer-lock-prompt').classList.remove('hidden');
          } else {
            this.openSettings();
          }
        }
        return;
      }

      if (this.matchesAction(code, 'gunsmith')) {
        if (this.gunsmithModalOpen) {
          this.closeGunsmithModal();
        } else if (!this.settingsOpen) {
          if (this.canEditLoadoutNow()) {
            this.openGunsmithModal();
          } else {
            this.showTempActionHint('Loadout-Wechsel nur in der Freeze-Time (oder am Schießstand)!');
          }
        }
        return;
      }

      if (this.gunsmithModalOpen || this.settingsOpen) return;

      if (this.radioMenuOpen && ['Digit1', 'Digit2', 'Digit3', 'Digit4'].includes(code)) {
        const cmds: Record<string, BotCommandType> = {
          Digit1: 'follow',
          Digit2: 'attack_a',
          Digit3: 'attack_b',
          Digit4: 'hold',
        };
        this.sendBotCommand(cmds[code]);
        this.radioMenuOpen = false;
        $('radio-menu').classList.add('hidden');
        return;
      }

      const wasDown = this.pressedInputs.has(code);
      this.pressedInputs.add(code);
      this.handleActionInputDown(code, wasDown || e.repeat);
    },
      true
    );

    window.addEventListener('keyup', (e) => {
      const code = e.code;
      if (
        this.session !== 'menu' &&
        (code === 'ControlLeft' ||
          code === 'ControlRight' ||
          code === 'AltLeft' ||
          code === 'AltRight')
      ) {
        e.preventDefault();
      }
      if (this.matchesAction(code, 'scoreboard')) {
        $('scoreboard-overlay').classList.add('hidden');
      }
      this.pressedInputs.delete(code);
    });
  }

  private handleActionInputDown(code: string, isRepeat: boolean): void {
    if (this.matchesAction(code, 'scoreboard')) {
      $('scoreboard-overlay').classList.remove('hidden');
      return;
    }

    if (isRepeat) return;

    if (this.matchesAction(code, 'radio')) {
      this.radioMenuOpen = !this.radioMenuOpen;
      $('radio-menu').classList.toggle('hidden', !this.radioMenuOpen);
      return;
    }

    if (this.matchesAction(code, 'toggleHud')) {
      this.profile.hardcoreHud = !this.profile.hardcoreHud;
      document.body.classList.toggle('hardcore-hud', this.profile.hardcoreHud);
      saveProfile(this.profile);
      this.syncProfileToUI();
      this.showTempActionHint(
        this.profile.hardcoreHud
          ? 'HARDCORE-HUD AKTIV (Minimal-Ansicht · [H] zum Zurückschalten)'
          : 'STANDARD-MILITÄR-HUD AKTIV'
      );
      return;
    }

    if (this.matchesAction(code, 'fire')) {
      this.fireJustPressedLatch = true;
      this.throwUnderhandLatch = false;
    }
    if (this.matchesAction(code, 'reload')) {
      this.reloadJustPressedLatch = true;
    }
    if (this.matchesAction(code, 'ads')) {
      if (this.activeSlot === 4 || this.activeSlot === 5) {
        this.fireJustPressedLatch = true;
        this.throwUnderhandLatch = true;
      } else if (this.profile.toggleAds) {
        this.adsToggled = !this.adsToggled;
      }
    }
    if (this.matchesAction(code, 'crouch') && this.profile.toggleCrouch) {
      this.crouchToggled = !this.crouchToggled;
    }
    if (this.matchesAction(code, 'sprint')) {
      this.adsToggled = false;
    }

    const me = this.getLocalPlayer();
    if (this.matchesAction(code, 'slot1')) this.activeSlot = 1;
    else if (this.matchesAction(code, 'slot2')) this.activeSlot = 2;
    else if (this.matchesAction(code, 'slot3')) this.activeSlot = 3;
    else if (this.matchesAction(code, 'slot4')) {
      if (!me || !me.alive || me.grenadeCounts[0] > 0) this.activeSlot = 4;
    } else if (this.matchesAction(code, 'slot5')) {
      if (!me || !me.alive || me.grenadeCounts[1] > 0) this.activeSlot = 5;
    }

    if (this.matchesAction(code, 'inspectWeapon')) {
      this.renderer.triggerWeaponInspect();
    }

    if (this.matchesAction(code, 'interact')) {
      if (me && !me.alive) {
        this.tryBotTakeover();
      }
    }
  }

  private requestPointerLock(): void {
    if (document.fullscreenElement && this.session !== 'menu') {
      this.lockGameKeyboardShortcuts();
    }
    try {
      const maybePromise = this.renderer.renderer.domElement.requestPointerLock?.() as
        | Promise<void>
        | undefined;
      if (maybePromise && typeof maybePromise.catch === 'function') {
        maybePromise.catch(() => {
          // Ignore browser / embedded pointer-lock rejections gracefully
        });
      }
    } catch {
      // Ignore browser gesture rejections
    }
  }

  private exitPointerLock(): void {
    try {
      if (document.pointerLockElement) document.exitPointerLock?.();
    } catch {
      // Ignore
    }
  }

  private lockGameKeyboardShortcuts(): void {
    try {
      const kb = (
        navigator as unknown as {
          keyboard?: { lock?: (codes?: string[]) => Promise<void> };
        }
      ).keyboard;
      kb?.lock?.([
        'ControlLeft',
        'ControlRight',
        'AltLeft',
        'AltRight',
        'KeyW',
        'KeyA',
        'KeyS',
        'KeyD',
        'KeyR',
        'KeyE',
        'KeyQ',
        'KeyF',
        'KeyB',
        'KeyY',
        'KeyC',
        'KeyI',
        'Tab',
        'Space',
        'Digit1',
        'Digit2',
        'Digit3',
        'Digit4',
        'Digit5',
      ])?.catch(() => {
        // Keyboard Lock API not available or denied outside fullscreen
      });
    } catch {
      // Ignore
    }
  }

  private unlockGameKeyboardShortcuts(): void {
    try {
      const kb = (
        navigator as unknown as {
          keyboard?: { unlock?: () => void };
        }
      ).keyboard;
      kb?.unlock?.();
    } catch {
      // Ignore
    }
  }

  private toggleFullscreenWithKeyboardLock(): void {
    try {
      if (document.fullscreenElement) {
        document.exitFullscreen?.().catch(() => {});
      } else {
        document.documentElement
          .requestFullscreen?.()
          .then(() => this.lockGameKeyboardShortcuts())
          .catch(() => {});
      }
    } catch {
      // Ignore
    }
  }

  private canEditLoadoutNow(): boolean {
    if (this.session === 'menu' || this.session === 'offline_range') return true;
    const snap = this.latestSnapshot;
    if (!snap) return false;
    if (snap.phase === 'freeze') return true;
    if (snap.mode === 'team_deathmatch') {
      const me = this.getLocalPlayer();
      return Boolean(me && (!me.alive || me.spawnProtectionTimer > 0));
    }
    return false;
  }

  // =========================================================================
  // MATCH LIFECYCLE
  // =========================================================================
  private startOfflineMatch(
    mode: GameMode,
    team: TeamId,
    diff: BotDifficulty
  ): void {
    this.net.disconnect();
    this.session = mode === 'shooting_range' ? 'offline_range' : 'offline_solo';
    this.localPlayerId = 'local_player';
    this.lastRecordedMatchKey = '';

    const chosenMapId: TacticalMapId | undefined =
      mode === 'shooting_range'
        ? undefined
        : resolveTacticalMapId(this.profile.selectedMap);

    this.localSim = new MatchSimulation({
      mode,
      mapId: chosenMapId,
      botDifficulty: diff,
      humans: [
        {
          id: this.localPlayerId,
          name: this.profile.name,
          team,
          loadout: this.profile.loadout,
        },
      ],
      fillWithBots: mode === 'bomb_defuse' || mode === 'team_deathmatch',
    });

    this.activeMap = this.localSim.map;
    this.audio.setBiomeReverb(this.activeMap.theme?.archStyle ?? 'industrial_ruhr');
    this.renderer.loadMap(this.activeMap);
    this.renderer.setMenuStageVisible(false);
    this.latestSnapshot = this.localSim.getSnapshot();

    const me = this.getLocalPlayer();
    if (me) {
      this.yaw = me.yaw;
      this.pitch = me.pitch;
      this.lastHp = me.hp;
      this.activeSlot = 1;
    }

    $('main-menu').classList.add('hidden');
    $('lobby-screen').classList.add('hidden');
    $('match-end-modal').classList.add('hidden');
    $('pointer-lock-prompt').classList.add('hidden');
    $('game-hud').classList.remove('hidden');
    $('range-telemetry').classList.toggle('hidden', mode !== 'shooting_range');
    if (mode === 'shooting_range') {
      $('range-telemetry').textContent =
        `TESTBAHN 04 · [${this.keyLabel('gunsmith')}] Gunsmith · [${this.keyLabel('reload')}] 4-Stufen-Reload · [${this.keyLabel('inspectWeapon')}] Waffe inspizieren · Links: Wallbang-Station`;
    }
    this.crouchToggled = false;
    this.adsToggled = false;
    this.gameplayFocused = true;
    this.requestPointerLock();
  }

  private handleLobbyUpdate(lobby: LobbyState): void {
    this.activeLobby = lobby;
    if (this.session === 'online') return;

    this.selectedPlayMode = 'private';
    $('inline-lobby-code').textContent = lobby.code;
    $('lobby-code-display').textContent = lobby.code;
    $<HTMLSelectElement>('lobby-diff-select').value = lobby.botDifficulty;
    $<HTMLSelectElement>('lobby-map-select').value = lobby.mapId;

    const me = this.findMeInLobby(lobby);
    const atkPlayers = lobby.players.filter((p) => p.team === 'attack');
    const defPlayers = lobby.players.filter((p) => p.team === 'defense');
    const btnAtk = $('btn-inline-team-atk');
    const btnDef = $('btn-inline-team-def');
    btnAtk.textContent = `ATK (${atkPlayers.length}/3)`;
    btnDef.textContent = `DEF (${defPlayers.length}/3)`;
    btnAtk.classList.toggle('active-atk', me?.team === 'attack');
    btnDef.classList.toggle('active-def', me?.team === 'defense');

    $('inline-lobby-roster').innerHTML = lobby.players
      .map(
        (p) => `
          <div class="ilp-member">
            <span>${p.isHost ? '👑 ' : ''}${this.esc(p.name)} (${p.team === 'attack' ? 'ATK' : 'DEF'})</span>
            <span style="color:${p.ready || p.isHost ? '#4ade80' : '#fbbf24'}">${p.ready || p.isHost ? '✓ BEREIT' : 'WARTET'}</span>
          </div>
        `
      )
      .join('');

    const renderTeamList = (team: TeamId, ulId: string) => {
      const ul = $(ulId);
      ul.innerHTML = '';
      const members = lobby.players.filter((p) => p.team === team);
      for (const m of members) {
        const li = document.createElement('li');
        const wShort = WEAPONS[m.primaryWeapon ?? 'vanguard'].name.split(' ')[0];
        const statusTxt = !m.connected ? 'OFFLINE' : m.ready || m.isHost ? '✓ BEREIT' : 'WARTET';
        li.innerHTML = `<span>${this.esc(m.name)} ${m.isHost ? '👑' : ''} <small style="color:#94a3b8">[${wShort}]</small></span><span>${statusTxt}</span>`;
        ul.appendChild(li);
      }
      for (let i = members.length; i < 3; i++) {
        const li = document.createElement('li');
        li.className = 'bot-slot';
        li.textContent = `[BOT-AUFFÜLLUNG · ${lobby.botDifficulty.toUpperCase()}]`;
        ul.appendChild(li);
      }
    };
    renderTeamList('attack', 'lobby-list-attack');
    renderTeamList('defense', 'lobby-list-defense');

    const amHost = this.amLobbyHost(lobby);
    $('btn-lobby-start').classList.toggle('hidden', !amHost && lobby.players.length > 0);
    $<HTMLSelectElement>('lobby-map-select').disabled = !amHost;
    $<HTMLSelectElement>('lobby-diff-select').disabled = !amHost;
    $('btn-lobby-ready').textContent = me?.ready ? 'BEREIT ✓' : 'BEREIT MELDEN';

    // Keep user in the sunlit 3D Fortnite Squad Lobby so 3D teammates stand live on the podiums!
    $('main-menu').classList.remove('hidden');
    this.updatePlayModeUI();
    this.renderMapDiscoveryGrid();
  }

  private handleOnlineMatchStart(playerId: string, mapId?: TacticalMapId): void {
    this.localSim = null;
    this.session = 'online';
    this.localPlayerId = playerId;
    this.lastRecordedMatchKey = '';
    const resolvedMapId = mapId ?? this.activeLobby?.mapId ?? 'haven_coast';
    this.activeMap = getMapById(resolvedMapId);
    this.audio.setBiomeReverb(this.activeMap.theme?.archStyle ?? 'industrial_ruhr');
    this.renderer.loadMap(this.activeMap);
    this.renderer.setMenuStageVisible(false);

    $('main-menu').classList.add('hidden');
    $('lobby-screen').classList.add('hidden');
    $('match-end-modal').classList.add('hidden');
    $('pointer-lock-prompt').classList.add('hidden');
    $('game-hud').classList.remove('hidden');
    $('range-telemetry').classList.add('hidden');
    this.gameplayFocused = true;
    this.requestPointerLock();
  }

  private handleOnlineSnapshot(snap: WorldSnapshot): void {
    if (snap.mapId && this.activeMap.id !== snap.mapId) {
      this.activeMap = getMapById(snap.mapId);
      this.audio.setBiomeReverb(this.activeMap.theme?.archStyle ?? 'industrial_ruhr');
      this.renderer.loadMap(this.activeMap);
    }
    const prevRound = this.latestSnapshot?.roundNumber ?? 0;
    const prevAlive = this.getLocalPlayer()?.alive ?? false;
    this.latestSnapshot = snap;
    const me = this.getLocalPlayer();
    if (me && snap.roundNumber !== prevRound) {
      this.yaw = me.yaw;
      this.pitch = me.pitch;
      this.activeSlot = 1;
    } else if (me && me.alive && !prevAlive) {
      // Sync view & slot after online Bot Takeover
      this.yaw = me.yaw;
      this.pitch = me.pitch;
      this.activeSlot = me.activeSlot;
    } else if (
      me &&
      me.alive &&
      (this.activeSlot === 4 || this.activeSlot === 5) &&
      me.grenadeCounts[this.activeSlot === 4 ? 0 : 1] <= 0
    ) {
      this.activeSlot = 1;
    }
    this.processSnapshotFeedback(snap);
  }

  private returnToMainMenu(): void {
    this.cancelRebinding();
    this.exitPointerLock();
    this.unlockGameKeyboardShortcuts();
    this.gameplayFocused = false;
    this.pressedInputs.clear();
    this.crouchToggled = false;
    this.adsToggled = false;
    this.localSim = null;
    this.latestSnapshot = null;
    this.activeLobby = null;
    this.net.disconnect();
    this.session = 'menu';
    this.gunsmithModalOpen = false;
    this.settingsOpen = false;
    this.radioMenuOpen = false;

    this.renderer.setMenuStageVisible(true);
    this.renderer.syncMenuShowcase(this.profile.loadout, 1);

    $('game-hud').classList.add('hidden');
    $('lobby-screen').classList.add('hidden');
    $('loadout-modal').classList.add('hidden');
    $('settings-modal').classList.add('hidden');
    $('match-end-modal').classList.add('hidden');
    $('scoreboard-overlay').classList.add('hidden');
    $('pointer-lock-prompt').classList.add('hidden');
    $('sniper-scope').classList.add('hidden');
    $('tactical-scope').classList.add('hidden');
    $('hitmarker').classList.add('hidden');
    $('dealt-damage-tally').classList.add('hidden');
    $('incoming-damage-pop').classList.add('hidden');
    $('combat-recap').classList.add('hidden');
    $('damage-arc-layer').innerHTML = '';
    $('world-markers').innerHTML = '';
    this.floatingDamages = [];
    this.damageArcs = [];
    this.hitmarkerTimer = 0;
    this.dealtTally.timer = 0;
    this.incomingPop.timer = 0;
    $('main-menu').classList.remove('hidden');
    this.switchMenuTab('play');
    this.syncProfileToUI();
  }

  // =========================================================================
  // IN-MATCH FREEZE-TIME GUNSMITH MODAL (B)
  // =========================================================================
  private openGunsmithModal(): void {
    this.cancelRebinding();
    this.gunsmithModalOpen = true;
    this.gameplayFocused = false;
    this.pressedInputs.clear();
    this.adsToggled = false;
    this.exitPointerLock();
    $('pointer-lock-prompt').classList.add('hidden');
    $('loadout-modal').classList.remove('hidden');
    this.renderGunsmithModalBody();
  }

  private closeGunsmithModal(): void {
    this.gunsmithModalOpen = false;
    $('loadout-modal').classList.add('hidden');
    saveProfile(this.profile);
    this.syncProfileToUI();

    if (this.localSim) {
      this.localSim.updateLoadout(this.localPlayerId, this.profile.loadout);
    } else if (this.session === 'online' || this.activeLobby) {
      this.net.sendLoadout(this.profile.loadout);
    }

    if (this.session !== 'menu') {
      this.gameplayFocused = true;
      this.requestPointerLock();
    }
  }

  private renderGunsmithModalBody(): void {
    const body = $('gunsmith-body');
    const lo = this.profile.loadout;

    if (this.gunsmithModalTab === 'grenades') {
      const types: GrenadeType[] = ['smoke', 'flash', 'he', 'molotov'];
      const buildCol = (slotIdx: 0 | 1) => `
        <div class="att-slot-box">
          <h4>GRANATEN-SLOT ${slotIdx + 1} (TASTE ${slotIdx + 4}) — DUPLIKATE ERLAUBT</h4>
          ${types
            .map(
              (gt) => `
              <button class="att-opt ${lo.grenades[slotIdx] === gt ? 'selected' : ''}" data-gslot="${slotIdx}" data-gtype="${gt}">
                <div class="ao-name" style="color:${GRENADE_INFO[gt].color}">${GRENADE_INFO[gt].name} (${GRENADE_INFO[gt].shortName})</div>
                <div class="ao-desc">${GRENADE_INFO[gt].description}</div>
              </button>
            `
            )
            .join('')}
        </div>
      `;
      body.innerHTML = `<div class="grenade-grid">${buildCol(0)}${buildCol(1)}</div>`;
      body.querySelectorAll<HTMLButtonElement>('[data-gslot]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const idx = Number(btn.dataset.gslot) as 0 | 1;
          lo.grenades[idx] = btn.dataset.gtype as GrenadeType;
          this.applyLiveLoadoutPreview();
          this.renderGunsmithModalBody();
        });
      });
      return;
    }

    const isPrimary = this.gunsmithModalTab === 'primary';
    const weaponList = isPrimary ? PRIMARY_WEAPONS : SECONDARY_WEAPONS;
    const selectedId = isPrimary ? lo.primary : lo.secondary;
    const att = isPrimary ? lo.primaryAttachments : lo.secondaryAttachments;
    const eff = computeEffectiveWeaponStats(selectedId, att);

    const pct = (v: number, min: number, max: number) =>
      Math.round(clamp(((v - min) / (max - min)) * 100, 6, 100));

    const renderAttSlot = <K extends keyof typeof ATTACHMENT_LABELS>(
      title: string,
      slotKey: K,
      currentVal: string
    ) => {
      const entries = Object.entries(ATTACHMENT_LABELS[slotKey]) as Array<
        [string, { name: string; tradeOff: string }]
      >;
      return `
        <div class="att-slot-box">
          <h4>${title}</h4>
          ${entries
            .map(
              ([val, info]) => `
              <button class="att-opt ${currentVal === val ? 'selected' : ''}" data-aslot="${slotKey}" data-aval="${val}">
                <div class="ao-name">${info.name}</div>
                <div class="ao-desc">${info.tradeOff}</div>
              </button>
            `
            )
            .join('')}
        </div>
      `;
    };

    body.innerHTML = `
      <div class="weapon-list-col">
        ${weaponList
          .map((wid) => {
            const w = WEAPONS[wid];
            return `
              <button class="weapon-choice ${wid === selectedId ? 'selected' : ''}" data-wid="${wid}">
                <div class="w-name">${w.name}</div>
                <div class="w-role">${w.roleLabel}</div>
              </button>
            `;
          })
          .join('')}
      </div>
      <div class="att-panel">
        <div class="card-desc">${WEAPONS[selectedId].description}</div>
        <div class="stat-bars">
          <div class="stat-bar-item">
            <span>KOPF: <b>${Math.round(eff.damageHead * eff.pellets)}</b></span>
            <div class="stat-bar-track"><div class="stat-bar-fill" style="width:${pct(eff.damageHead * eff.pellets, 50, 260)}%"></div></div>
          </div>
          <div class="stat-bar-item">
            <span>KONTROLLE</span>
            <div class="stat-bar-track"><div class="stat-bar-fill" style="width:${pct(0.085 - eff.recoilVertical, 0, 0.075)}%"></div></div>
          </div>
          <div class="stat-bar-item">
            <span>ADS: <b>${Math.round(eff.adsTime * 1000)} ms</b></span>
            <div class="stat-bar-track"><div class="stat-bar-fill" style="width:${pct(0.5 - eff.adsTime, 0, 0.4)}%"></div></div>
          </div>
        </div>
        <div class="att-grid">
          ${renderAttSlot('1. MÜNDUNG', 'muzzle', att.muzzle)}
          ${renderAttSlot('2. OPTIK (3D-VISIER)', 'optic', att.optic)}
          ${renderAttSlot('3. UNTERLAUF', 'underbarrel', att.underbarrel)}
          ${renderAttSlot('4. MAGAZIN', 'magazine', att.magazine)}
        </div>
      </div>
    `;

    body.querySelectorAll<HTMLButtonElement>('[data-wid]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (isPrimary) {
          const nextW = btn.dataset.wid as LocalProfile['loadout']['primary'];
          if (nextW === 'longshot' && lo.primary !== 'longshot') {
            lo.primaryAttachments.optic = 'tactical_2x';
          }
          lo.primary = nextW;
        } else {
          lo.secondary = btn.dataset.wid as LocalProfile['loadout']['secondary'];
        }
        this.applyLiveLoadoutPreview();
        this.renderGunsmithModalBody();
      });
    });

    body.querySelectorAll<HTMLButtonElement>('[data-aslot]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const slot = btn.dataset.aslot as keyof typeof ATTACHMENT_LABELS;
        const val = btn.dataset.aval!;
        if (slot === 'muzzle') att.muzzle = val as MuzzleAttachment;
        if (slot === 'optic') att.optic = val as OpticAttachment;
        if (slot === 'underbarrel') att.underbarrel = val as UnderbarrelAttachment;
        if (slot === 'magazine') att.magazine = val as MagazineAttachment;
        this.applyLiveLoadoutPreview();
        this.renderGunsmithModalBody();
      });
    });
  }

  private applyLiveLoadoutPreview(): void {
    saveProfile(this.profile);
    if (this.localSim && this.canEditLoadoutNow()) {
      this.localSim.updateLoadout(this.localPlayerId, this.profile.loadout);
    }
  }

  private openSettings(): void {
    this.settingsOpen = true;
    this.gameplayFocused = false;
    this.pressedInputs.clear();
    this.adsToggled = false;
    this.exitPointerLock();
    $('pointer-lock-prompt').classList.add('hidden');
    $('settings-modal').classList.remove('hidden');
    this.renderKeybindGrids();
  }

  private closeSettings(): void {
    this.cancelRebinding();
    this.settingsOpen = false;
    $('settings-modal').classList.add('hidden');
    if (this.session !== 'menu') {
      this.gameplayFocused = true;
      this.requestPointerLock();
    }
  }

  private sendBotCommand(cmd: BotCommandType): void {
    if (this.localSim) {
      this.localSim.issueBotCommand(this.localPlayerId, cmd);
    } else if (this.session === 'online') {
      this.net.sendBotCommand(cmd);
    }
  }

  private tryBotTakeover(): void {
    if (this.localSim) {
      const ok = this.localSim.takeoverBot(this.localPlayerId);
      if (ok) {
        const me = this.getLocalPlayer();
        if (me) {
          this.yaw = me.yaw;
          this.pitch = me.pitch;
          this.activeSlot = me.activeSlot;
        }
      }
    } else if (this.session === 'online') {
      this.net.requestBotTakeover();
    }
  }

  // =========================================================================
  // MAIN 60-FPS LOOP
  // =========================================================================
  private loop(now: number): void {
    const dt = Math.min(0.05, (now - this.lastFrameTime) / 1000);
    this.lastFrameTime = now;

    if (this.session === 'menu') {
      this.renderer.renderMenuFrame(dt);
      this.updateSquadPodiumTagsScreenPos();
      requestAnimationFrame((t) => this.loop(t));
      return;
    }

    const input = this.buildCurrentInput();

    if (this.localSim) {
      this.localSim.setPlayerInput(this.localPlayerId, input);
      this.fireJustPressedLatch = false;
      this.reloadJustPressedLatch = false;
      this.throwUnderhandLatch = false;

      this.simAccumulator += dt;
      const stepDt = 1 / 60;
      let steps = 0;
      while (this.simAccumulator >= stepDt && steps < 4) {
        const prevRound = this.localSim.roundNumber;
        const prevAlive = this.getLocalPlayer()?.alive ?? false;
        const snap = this.localSim.step(stepDt);
        this.latestSnapshot = snap;
        const me = this.getLocalPlayer();
        if (snap.roundNumber !== prevRound || (me && me.alive && !prevAlive)) {
          if (me) {
            this.yaw = me.yaw;
            this.pitch = me.pitch;
            this.activeSlot = 1;
            this.lastHp = me.hp;
          }
        } else if (
          me &&
          me.alive &&
          (this.activeSlot === 4 || this.activeSlot === 5) &&
          me.grenadeCounts[this.activeSlot === 4 ? 0 : 1] <= 0
        ) {
          // Immediately sync back to primary weapon after throwing a grenade!
          this.activeSlot = 1;
        }
        this.processSnapshotFeedback(snap);
        this.simAccumulator -= stepDt;
        steps++;
      }
    } else if (
      this.session === 'online' &&
      (this.fireJustPressedLatch || this.reloadJustPressedLatch || now - this.lastNetSendTime >= 16)
    ) {
      // Never clear latches on >60Hz monitors before actually transmitting to the server!
      this.lastNetSendTime = now;
      this.net.sendInput(input);
      this.fireJustPressedLatch = false;
      this.reloadJustPressedLatch = false;
      this.throwUnderhandLatch = false;
    }

    if (this.latestSnapshot) {
      const viewer = this.getActiveCameraPlayer(this.latestSnapshot);
      const me = this.getLocalPlayer();
      const isViewingLocalAlive = Boolean(viewer && me && viewer.id === me.id && me.alive);
      const localAngles = isViewingLocalAlive
        ? { yaw: this.yaw, pitch: this.pitch }
        : undefined;

      if (viewer) {
        const viewYaw = localAngles ? localAngles.yaw : viewer.yaw;
        const viewPitch = localAngles ? localAngles.pitch : viewer.pitch;
        const eye = getPlayerEyePosition({
          pos: viewer.pos,
          yaw: viewYaw,
          crouchAmount: viewer.crouchAmount,
          leanAmount: viewer.leanAmount,
        });
        this.audio.updateListener(eye, viewYaw, viewPitch);
      }

      this.renderer.renderFrame(this.latestSnapshot, viewer, dt, localAngles);
      this.audio.setListenerEnvironment(this.renderer.isViewerIndoors());
      this.audio.updateVitalAudio(me?.hp ?? 150, Boolean(me?.alive), dt);
      this.radar.render(
        this.activeMap,
        this.latestSnapshot,
        viewer && localAngles ? { ...viewer, yaw: localAngles.yaw } : viewer
      );
      this.updateHUD(this.latestSnapshot, viewer, dt);
    }

    requestAnimationFrame((t) => this.loop(t));
  }

  private buildCurrentInput(): PlayerInput {
    const active =
      (this.isPointerLocked || this.gameplayFocused) &&
      !this.gunsmithModalOpen &&
      !this.settingsOpen;
    const fwd =
      (this.isActionDown('moveForward') ? 1 : 0) -
      (this.isActionDown('moveBackward') ? 1 : 0);
    const right =
      (this.isActionDown('moveRight') ? 1 : 0) -
      (this.isActionDown('moveLeft') ? 1 : 0);
    const leanRaw =
      (this.isActionDown('leanRight') ? 1 : 0) -
      (this.isActionDown('leanLeft') ? 1 : 0);
    const lean: -1 | 0 | 1 = leanRaw < 0 ? -1 : leanRaw > 0 ? 1 : 0;

    const crouch =
      active &&
      (this.profile.toggleCrouch ? this.crouchToggled : this.isActionDown('crouch'));
    const ads =
      active &&
      this.activeSlot <= 2 &&
      (this.profile.toggleAds ? this.adsToggled : this.isActionDown('ads'));

    return {
      moveForward: active ? fwd : 0,
      moveRight: active ? right : 0,
      yaw: this.yaw,
      pitch: this.pitch,
      sprint: active && this.isActionDown('sprint'),
      walk: active && this.isActionDown('walk'),
      crouch,
      jump: active && this.isActionDown('jump'),
      lean: active ? lean : 0,
      fire: active && this.isActionDown('fire'),
      fireJustPressed: active && this.fireJustPressedLatch,
      ads,
      reload: active && (this.isActionDown('reload') || this.reloadJustPressedLatch),
      interact: active && this.isActionDown('interact'),
      slot: this.activeSlot,
      throwUnderhand:
        active &&
        (this.activeSlot === 4 || this.activeSlot === 5) &&
        (this.isActionDown('ads') || this.throwUnderhandLatch),
      seq: ++this.inputSeq,
    };
  }

  private getLocalPlayer(): PlayerState | null {
    return (
      this.latestSnapshot?.players.find((p) => p.id === this.localPlayerId) ??
      null
    );
  }

  private getActiveCameraPlayer(snap: WorldSnapshot): PlayerState | null {
    const me = snap.players.find((p) => p.id === this.localPlayerId);
    if (!me) return snap.players[0] ?? null;
    if (me.alive) return me;
    return (
      snap.players.find((p) => p.alive && p.team === me.team) ??
      snap.players.find((p) => p.alive) ??
      me
    );
  }

  private resetRoundCombatLog(roundNum: number): void {
    this.roundCombat.round = roundNum;
    this.roundCombat.dealtByVictim.clear();
    this.roundCombat.takenByAttacker.clear();
    this.roundCombat.killedBy = null;
    this.damageArcs = [];
    this.floatingDamages = [];
    this.dealtTally.timer = 0;
    this.incomingPop.timer = 0;
  }

  private processSnapshotFeedback(snap: WorldSnapshot): void {
    if (snap.roundNumber !== this.roundCombat.round) {
      this.resetRoundCombatLog(snap.roundNumber);
    }

    const me = this.getLocalPlayer();
    const localFlash = me?.flashIntensity ?? 0;

    this.renderer.processEvents(snap.events, this.localPlayerId);
    this.audio.processEvents(snap.events, this.localPlayerId, localFlash, (whizStrength) => {
      this.renderer.triggerSuppression(whizStrength);
    });

    if (me) {
      if (me.hp < this.lastHp) {
        this.damageVignetteTimer = 0.35;
        this.renderer.triggerDamageChromatic();
      }
      this.lastHp = me.hp;
    }

    for (const ev of snap.events) {
      if (ev.type === 'player_damage') {
        const wLabel =
          ev.weaponId in WEAPONS
            ? WEAPONS[ev.weaponId as keyof typeof WEAPONS].name
            : ev.weaponId.toUpperCase();

        // 1. Outgoing Damage Dealt by local player
        if (ev.attackerId === this.localPlayerId && ev.victimId !== this.localPlayerId) {
          this.hitmarkerTimer = ev.killed ? 0.34 : ev.headshot ? 0.24 : 0.16;
          this.hitmarkerMode = ev.killed ? 'kill' : ev.headshot ? 'head' : 'body';

          if (this.dealtTally.victimId === ev.victimId && this.dealtTally.timer > 0) {
            this.dealtTally.total += ev.totalDamage;
            this.dealtTally.hits++;
          } else {
            this.dealtTally.victimId = ev.victimId;
            this.dealtTally.victimName = ev.victimName;
            this.dealtTally.total = ev.totalDamage;
            this.dealtTally.hits = 1;
          }
          this.dealtTally.lastHead = ev.headshot;
          this.dealtTally.armorBroken = ev.armorDamage > 0 && ev.remainingArmor === 0;
          this.dealtTally.killed = ev.killed;
          this.dealtTally.timer = 1.9;

          const subParts: string[] = [];
          if (ev.headshot) subParts.push('HS');
          if (ev.wallbang) subParts.push('WB');
          if (ev.armorDamage > 0) subParts.push('AP');
          if (ev.killed) subParts.push('KILL');

          this.floatingDamages.push({
            text: `-${ev.totalDamage}`,
            sub: subParts.join(' '),
            pos: {
              x: ev.pos.x + (Math.random() - 0.5) * 0.22,
              y: ev.pos.y + 0.18,
              z: ev.pos.z + (Math.random() - 0.5) * 0.22,
            },
            color: ev.killed
              ? '#f87171'
              : ev.headshot
                ? '#fbbf24'
                : ev.armorDamage > 0
                  ? '#7dd3fc'
                  : '#f8fafc',
            head: ev.headshot || ev.killed,
            age: 0,
            maxAge: 0.9,
          });

          const rec = this.roundCombat.dealtByVictim.get(ev.victimId) ?? {
            name: ev.victimName,
            dmg: 0,
            hits: 0,
            hs: 0,
          };
          rec.dmg += ev.totalDamage;
          rec.hits++;
          if (ev.headshot) rec.hs++;
          this.roundCombat.dealtByVictim.set(ev.victimId, rec);
        }

        // 2. Incoming Damage Received by local player
        if (ev.victimId === this.localPlayerId) {
          const apText = ev.armorDamage > 0 ? ` · -${ev.armorDamage} AP` : '';
          const hsText = ev.headshot ? ' (KOPF)' : '';
          this.incomingPop.text = `-${ev.damage} HP${apText}${hsText}`;
          this.incomingPop.timer = 1.4;

          if (ev.attackerPos) {
            this.damageArcs.push({
              sourcePos: { ...ev.attackerPos },
              age: 0,
              maxAge: 1.15,
              heavy: ev.totalDamage >= 40 || ev.headshot,
            });
            if (this.damageArcs.length > 6) this.damageArcs.shift();
          }

          const aKey = ev.attackerId ?? 'world';
          const rec = this.roundCombat.takenByAttacker.get(aKey) ?? {
            name: ev.attackerName,
            dmg: 0,
            hits: 0,
            hs: 0,
          };
          rec.dmg += ev.totalDamage;
          rec.hits++;
          if (ev.headshot) rec.hs++;
          this.roundCombat.takenByAttacker.set(aKey, rec);

          if (ev.killed) {
            this.roundCombat.killedBy = {
              attackerId: aKey,
              name: ev.attackerName,
              weapon: wLabel,
              headshot: ev.headshot,
            };
          }
        }
      } else if (ev.type === 'target_hit' && snap.mode === 'shooting_range') {
        const tgt = snap.targets.find((t) => t.id === ev.targetId);
        const zLabel =
          ev.zone === 'head' ? 'KOPFTREFFER' : ev.zone === 'body' ? 'OBERKÖRPER' : 'BEINE';
        const wbLabel = ev.wallbang ? ' · WALLBANG!' : '';
        $('range-telemetry').textContent =
          `${tgt?.label ?? 'ZIEL'} (${tgt?.distanceLabel ?? ''}) — ${zLabel}: ${ev.damage} SCHADEN${wbLabel} | Rest-HP: ${tgt?.hp ?? 0}`;

        this.hitmarkerTimer = ev.zone === 'head' ? 0.24 : 0.16;
        this.hitmarkerMode = ev.zone === 'head' ? 'head' : 'body';
        this.dealtTally.victimId = ev.targetId;
        this.dealtTally.victimName = tgt?.label ?? 'ZIEL';
        this.dealtTally.total = ev.damage;
        this.dealtTally.hits = 1;
        this.dealtTally.lastHead = ev.zone === 'head';
        this.dealtTally.armorBroken = false;
        this.dealtTally.killed = Boolean(tgt && tgt.hp <= 0);
        this.dealtTally.timer = 1.5;

        this.floatingDamages.push({
          text: `-${ev.damage}`,
          sub: `${ev.zone === 'head' ? 'HS' : ''}${ev.wallbang ? ' WB' : ''}`.trim(),
          pos: {
            x: ev.pos.x + (Math.random() - 0.5) * 0.18,
            y: ev.pos.y + 0.16,
            z: ev.pos.z,
          },
          color: ev.zone === 'head' ? '#fbbf24' : ev.wallbang ? '#38bdf8' : '#f8fafc',
          head: ev.zone === 'head',
          age: 0,
          maxAge: 0.9,
        });
      }
    }

    if (snap.phase === 'match_end' && snap.mode === 'bomb_defuse' && me) {
      const key = `${snap.roundNumber}_${snap.scoreAttack}_${snap.scoreDefense}`;
      if (this.lastRecordedMatchKey !== key) {
        this.lastRecordedMatchKey = key;
        const myTeamWon =
          (me.team === 'attack' && snap.scoreAttack > snap.scoreDefense) ||
          (me.team === 'defense' && snap.scoreDefense > snap.scoreAttack);
        const roundsWon = me.team === 'attack' ? snap.scoreAttack : snap.scoreDefense;
        recordMatchStats(this.profile, {
          won: myTeamWon,
          roundsWon,
          kills: me.kills,
          deaths: me.deaths,
          headshots: me.headshots,
        });
        this.showMatchEndModal(snap, me, myTeamWon);
      }
    }
  }

  private showMatchEndModal(
    snap: WorldSnapshot,
    me: PlayerState,
    won: boolean
  ): void {
    this.exitPointerLock();
    $('pointer-lock-prompt').classList.add('hidden');
    $('match-end-modal').classList.remove('hidden');
    $('match-end-title').textContent = won ? 'EINSATZ ERFOLGREICH' : 'NIEDERLAGE';
    $('match-end-title').style.color = won ? '#4ade80' : '#f87171';
    $('match-end-sub').textContent = `Endstand auf ${this.activeMap.name} — Angreifer ${snap.scoreAttack} : ${snap.scoreDefense} Verteidiger`;
    const hsPct = me.kills > 0 ? Math.round((me.headshots / me.kills) * 100) : 0;
    $('match-end-stats').innerHTML = `
      <div class="me-stat"><div class="v">${me.kills}</div><div class="k">KILLS</div></div>
      <div class="me-stat"><div class="v">${me.deaths}</div><div class="k">TODE</div></div>
      <div class="me-stat"><div class="v">${hsPct}%</div><div class="k">HEADSHOTS</div></div>
      <div class="me-stat"><div class="v">${me.damageDealt}</div><div class="k">SCHADEN</div></div>
    `;
  }

  private showTempActionHint(msg: string): void {
    const el = $('action-hint');
    el.textContent = msg;
    el.classList.remove('hidden');
    window.setTimeout(() => {
      if (el.textContent === msg) el.classList.add('hidden');
    }, 2600);
  }

  // =========================================================================
  // HARDCORE HUD UPDATE
  // =========================================================================
  private updateHUD(
    snap: WorldSnapshot,
    viewer: PlayerState | null,
    dt: number
  ): void {
    const me = this.getLocalPlayer();

    const flashAlpha = clamp(viewer?.flashIntensity ?? 0, 0, 1);
    $('flash-overlay').style.opacity = String(flashAlpha);
    this.damageVignetteTimer = Math.max(0, this.damageVignetteTimer - dt);
    const lowHpBlood =
      me && me.alive && me.hp < 55
        ? clamp(((55 - me.hp) / 50) * 0.72, 0, 0.72)
        : 0;
    const hitBlood = this.damageVignetteTimer > 0 ? Math.min(1, this.damageVignetteTimer * 2.8) : 0;
    $('damage-vignette').style.opacity = String(Math.max(hitBlood, lowHpBlood));

    // Live 3.0s Spawn-Protection HUD Shield Pill
    const spEl = $('spawn-protection-pill');
    if (me && me.alive && me.spawnProtectionTimer > 0 && snap.phase === 'live') {
      spEl.classList.remove('hidden');
      $('sp-label').textContent = `🛡 SPAWNSCHUTZ AKTIV · ${me.spawnProtectionTimer.toFixed(1)}s`;
      const spPct = clamp((me.spawnProtectionTimer / 3.0) * 100, 0, 100);
      $('sp-bar-fill').style.width = `${spPct.toFixed(1)}%`;
    } else {
      spEl.classList.add('hidden');
    }

    $('hud-score-atk').textContent = String(snap.scoreAttack);
    $('hud-score-def').textContent = String(snap.scoreDefense);

    const mins = Math.floor(Math.max(0, snap.phaseTimer) / 60);
    const secs = Math.floor(Math.max(0, snap.phaseTimer) % 60);
    $('hud-timer').textContent =
      snap.mode === 'shooting_range'
        ? '∞'
        : `${mins}:${secs.toString().padStart(2, '0')}`;
    $('hud-phase-label').textContent =
      snap.mode === 'shooting_range'
        ? 'SCHIESSSTAND'
        : snap.phase === 'freeze'
          ? `BEREIT [${this.keyLabel('gunsmith')} = LOADOUT]`
          : snap.phase === 'bomb_planted'
            ? `BOMBE AUF SITE ${snap.bomb.site ?? '?'}`
            : snap.phase === 'round_end'
              ? 'RUNDENENDE'
              : snap.mode === 'team_deathmatch'
                ? '5-MIN TDM'
                : 'LIVE';
    $('hud-round-label').textContent =
      snap.mode === 'shooting_range'
        ? 'TESTBAHN 04'
        : snap.mode === 'team_deathmatch'
          ? `RUNDE ${snap.roundNumber} · RESPAWN · 3s SCHUTZ`
          : `RUNDE ${snap.roundNumber} · FIRST TO ${snap.maxWins}`;

    const renderDots = (team: TeamId, elId: string) => {
      const list = snap.players.filter((p) => p.team === team);
      $(elId).innerHTML = list
        .map(
          (p) =>
            `<span class="alive-dot ${team === 'attack' ? 'atk' : 'def'} ${p.alive ? 'on' : 'off'}"></span>`
        )
        .join('');
    };
    renderDots('attack', 'alive-atk');
    renderDots('defense', 'alive-def');
    $('bomb-status-pill').classList.toggle('hidden', snap.bomb.status !== 'planted');
    $('callout-label').textContent = viewer?.callout || this.activeMap.name;

    $('killfeed').innerHTML = snap.killFeed
      .slice(0, 5)
      .map((kf) => {
        const wName =
          kf.weaponId in WEAPONS
            ? WEAPONS[kf.weaponId as keyof typeof WEAPONS].name
            : kf.weaponId.toUpperCase();
        return `
          <div class="kf-row ${kf.teamkill ? 'tk' : ''}">
            <span class="${kf.killerTeam === 'attack' ? 'kf-atk' : 'kf-def'}">${this.esc(kf.killerName)}</span>
            <span class="kf-wep">[${wName}]</span>
            ${kf.wallbang ? '<span class="kf-tag">WB</span>' : ''}
            ${kf.headshot ? '<span class="kf-tag">HS</span>' : ''}
            ${kf.teamkill ? '<span class="kf-tag">TK</span>' : ''}
            <span class="${kf.victimTeam === 'attack' ? 'kf-atk' : 'kf-def'}">${this.esc(kf.victimName)}</span>
          </div>
        `;
      })
      .join('');

    const myTeam = me?.team ?? 'attack';
    const teamRadios = snap.radioLog.filter((r) => r.team === myTeam).slice(0, 4);
    if (teamRadios.length > 0 && teamRadios[0].id !== this.lastRadioId) {
      if (this.lastRadioId) {
        this.audio.playRadioSquelch();
      }
      this.lastRadioId = teamRadios[0].id;
    }
    $('radio-log').innerHTML = teamRadios
      .map(
        (r) =>
          `<div class="radio-line"><b>${this.esc(r.senderName)}:</b> ${this.esc(r.text)}</div>`
      )
      .join('');

    if (viewer) {
      const activeYaw =
        me && viewer.id === me.id && me.alive ? this.yaw : viewer.yaw;
      this.updateMilitaryCompass(activeYaw, viewer.callout || this.activeMap.name);
    }

    const rb = $('round-banner');
    if (snap.phase === 'round_end') {
      rb.classList.remove('hidden');
      const winTeam = snap.roundWinner === 'attack' ? 'ANGREIFER GEWINNEN' : 'VERTEIDIGER GEWINNEN';
      rb.innerHTML = `${winTeam}<div style="font-size:12px;color:#cbd5e1;margin-top:4px;font-weight:500">${this.esc(snap.roundEndReason)}</div>`;
    } else {
      rb.classList.add('hidden');
    }

    if (viewer) {
      const hpVal = Math.ceil(viewer.hp);
      const armorVal = Math.ceil(viewer.armor ?? 0);
      $('hud-hp').textContent = String(hpVal);
      $('hud-hp').style.color =
        hpVal <= 40 ? '#ef4444' : hpVal <= 85 ? '#fbbf24' : '#f8fafc';
      $('hud-armor').textContent = String(armorVal);
      const hpPct = clamp((viewer.hp / 150) * 100, 0, 100);
      const apPct = clamp((armorVal / 50) * 100, 0, 100);
      const hpBar = $('hud-hp-bar');
      hpBar.style.width = `${hpPct}%`;
      hpBar.style.background =
        hpVal <= 40
          ? 'linear-gradient(90deg, #ef4444, #dc2626)'
          : hpVal <= 85
            ? 'linear-gradient(90deg, #fbbf24, #f59e0b)'
            : 'linear-gradient(90deg, #4ade80, #22c55e)';
      $('hud-armor-bar').style.width = `${apPct}%`;

      $('badge-stance').textContent =
        viewer.vaultTimer > 0
          ? 'KLETTERN'
          : viewer.isSprinting
            ? 'TAKTIK-SPRINT'
            : viewer.crouchAmount > 0.5
              ? 'GEDUCKT'
              : viewer.isWalking
                ? 'SCHLEICHEN'
                : 'STEHEND';
      const leanEl = $('badge-lean');
      if (Math.abs(viewer.leanAmount) > 0.25) {
        leanEl.classList.remove('hidden');
        leanEl.textContent = viewer.leanAmount < 0 ? 'LEHNEN ◄' : 'LEHNEN ►';
      } else {
        leanEl.classList.add('hidden');
      }
      $('badge-bomb').classList.toggle('hidden', !viewer.hasBomb);

      const wStats =
        viewer.activeSlot === 1
          ? computeEffectiveWeaponStats(viewer.loadout.primary, viewer.loadout.primaryAttachments)
          : viewer.activeSlot === 2
            ? computeEffectiveWeaponStats(
                viewer.loadout.secondary,
                viewer.loadout.secondaryAttachments
              )
            : computeEffectiveWeaponStats('knife');

      if (viewer.activeSlot === 4 || viewer.activeSlot === 5) {
        const gi = viewer.activeSlot === 4 ? 0 : 1;
        const gType = viewer.loadout.grenades[gi];
        $('hud-weapon-name').textContent = GRENADE_INFO[gType].name.toUpperCase();
        $('hud-weapon-mods').textContent = `${this.keyLabel('fire')}: WEITWURF · ${this.keyLabel('ads')}: UNTERHANDWURF`;
        $('hud-ammo-mag').textContent = String(viewer.grenadeCounts[gi]);
        $('hud-ammo-res').textContent = '1';
      } else if (viewer.activeSlot === 3) {
        $('hud-weapon-name').textContent = wStats.name;
        $('hud-weapon-mods').textContent = 'MAXIMALES ROTATIONS-TEMPO';
        $('hud-ammo-mag').textContent = '∞';
        $('hud-ammo-res').textContent = '';
      } else {
        $('hud-weapon-name').textContent = wStats.name;
        const mods: string[] = [];
        if (wStats.muzzleType !== 'none')
          mods.push(ATTACHMENT_LABELS.muzzle[wStats.muzzleType].name);
        if (wStats.opticType !== 'iron')
          mods.push(ATTACHMENT_LABELS.optic[wStats.opticType].name);
        if (wStats.underbarrelType !== 'none')
          mods.push(ATTACHMENT_LABELS.underbarrel[wStats.underbarrelType].name);
        if (wStats.magazineType !== 'standard')
          mods.push(ATTACHMENT_LABELS.magazine[wStats.magazineType].name);
        $('hud-weapon-mods').textContent = mods.length ? mods.join(' · ') : 'STANDARD-KONFIG';
        $('hud-ammo-mag').textContent = String(
          viewer.activeSlot === 1 ? viewer.primaryAmmo : viewer.secondaryAmmo
        );
        $('hud-ammo-res').textContent =
          snap.mode === 'shooting_range'
            ? '∞'
            : String(
                viewer.activeSlot === 1
                  ? viewer.primaryReserve
                  : viewer.secondaryReserve
              );
      }

      const g0 = GRENADE_INFO[viewer.loadout.grenades[0]].shortName;
      const g1 = GRENADE_INFO[viewer.loadout.grenades[1]].shortName;
      $('hud-slots-bar').innerHTML = [
        { s: 1, l: `${this.keyLabel('slot1')} ${WEAPONS[viewer.loadout.primary].name.split(' ')[0]}`, ok: true },
        { s: 2, l: `${this.keyLabel('slot2')} ${WEAPONS[viewer.loadout.secondary].name.split(' ')[0]}`, ok: true },
        { s: 3, l: `${this.keyLabel('slot3')} MESSER`, ok: true },
        { s: 4, l: `${this.keyLabel('slot4')} ${g0}`, ok: viewer.grenadeCounts[0] > 0 },
        { s: 5, l: `${this.keyLabel('slot5')} ${g1}`, ok: viewer.grenadeCounts[1] > 0 },
      ]
        .map(
          (item) =>
            `<span class="slot-pill ${viewer.activeSlot === item.s ? 'active' : ''} ${item.ok ? '' : 'empty'}">${item.l}</span>`
        )
        .join('');

      const rWrap = $('reload-bar-wrap');
      if (viewer.reloadTimer > 0 && viewer.reloadDuration > 0) {
        rWrap.classList.remove('hidden');
        const pct = (1 - viewer.reloadTimer / viewer.reloadDuration) * 100;
        $('reload-bar-fill').style.width = `${clamp(pct, 0, 100)}%`;
      } else {
        rWrap.classList.add('hidden');
      }

      const inAds = viewer.adsAmount > 0.45 && viewer.activeSlot <= 2;
      $('crosshair').classList.toggle(
        'hidden',
        !viewer.alive || inAds || viewer.isSprinting
      );
      const usesScopeOverlay =
        viewer.alive && viewer.activeSlot <= 2 && wStats.opticType === 'tactical_2x';
      $('sniper-scope').classList.toggle(
        'hidden',
        !(usesScopeOverlay && wStats.isSniper && viewer.adsAmount > 0.72)
      );
      $('tactical-scope').classList.toggle(
        'hidden',
        !(usesScopeOverlay && !wStats.isSniper && viewer.adsAmount > 0.72)
      );

      if (this.profile.crosshair.dynamic) {
        const spd = Math.hypot(viewer.vel.x, viewer.vel.z);
        const spreadPx = spd * 2.2 + viewer.recoilPitch * 160 + (viewer.onGround ? 0 : 14);
        this.applyCrosshairStyles(spreadPx);
      }

      const iWrap = $('interact-bar-wrap');
      if (viewer.isPlanting || viewer.isDefusing) {
        iWrap.classList.remove('hidden');
        $('interact-bar-label').textContent = viewer.isPlanting
          ? 'BOMBE WIRD PLATZIERT (3,5 s)...'
          : 'ENTSCHÄRFE BOMBE (5,0 s AM STÜCK)...';
        $('interact-bar-fill').style.width = `${Math.round(viewer.interactProgress * 100)}%`;
      } else {
        iWrap.classList.add('hidden');
      }

      const hint = $('action-hint');
      if (snap.phase === 'freeze') {
        hint.textContent = `FREEZE-TIME — Drücke [${this.keyLabel('gunsmith')}] für Gunsmith (Waffen, 4 Aufsätze & 2 Granaten)`;
        hint.classList.remove('hidden');
      } else if (
        me?.alive &&
        me.team === 'attack' &&
        me.hasBomb &&
        snap.bomb.status === 'carried' &&
        this.activeMap.bombsites.some(
          (s) =>
            me.pos.x >= s.min.x &&
            me.pos.x <= s.max.x &&
            me.pos.y >= s.min.y - 0.3 &&
            me.pos.y <= s.max.y &&
            me.pos.z >= s.min.z &&
            me.pos.z <= s.max.z
        )
      ) {
        hint.textContent = `Halte [${this.keyLabel('interact')}] zum Platzieren der Bombe (3,5 s)`;
        hint.classList.remove('hidden');
      } else if (
        me?.alive &&
        me.team === 'defense' &&
        snap.bomb.status === 'planted' &&
        Math.hypot(
          me.pos.x - snap.bomb.pos.x,
          me.pos.y - snap.bomb.pos.y,
          me.pos.z - snap.bomb.pos.z
        ) < 2.5
      ) {
        hint.textContent = `Halte [${this.keyLabel('interact')}] zum Entschärfen (5,0 s ohne Checkpoint!)`;
        hint.classList.remove('hidden');
      } else if (!hint.textContent?.includes('Loadout-Wechsel')) {
        hint.classList.add('hidden');
      }
    }

    // Step Hitmarker, Cumulative Dealt Damage Readout, Incoming Damage Pop & 360° Hit Arcs
    this.hitmarkerTimer = Math.max(0, this.hitmarkerTimer - dt);
    const hmEl = $('hitmarker');
    hmEl.classList.toggle('hidden', this.hitmarkerTimer <= 0);
    hmEl.classList.toggle('headshot', this.hitmarkerMode === 'head');
    hmEl.classList.toggle('kill', this.hitmarkerMode === 'kill');

    this.dealtTally.timer = Math.max(0, this.dealtTally.timer - dt);
    const ddtEl = $('dealt-damage-tally');
    if (this.dealtTally.timer > 0) {
      ddtEl.classList.remove('hidden');
      ddtEl.classList.toggle('head', this.dealtTally.lastHead && !this.dealtTally.killed);
      ddtEl.classList.toggle('kill', this.dealtTally.killed);
      ddtEl.style.opacity = String(clamp(this.dealtTally.timer / 0.45, 0, 1));
      $('ddt-num').textContent = `-${this.dealtTally.total}`;
      const tags = [`${this.dealtTally.hits}×`];
      if (this.dealtTally.killed) tags.push('ELIMINIERT');
      else if (this.dealtTally.armorBroken) tags.push('RÜSTUNG BRUCH');
      else if (this.dealtTally.lastHead) tags.push('KOPF');
      $('ddt-meta').textContent = tags.join(' · ');
    } else {
      ddtEl.classList.add('hidden');
    }

    this.incomingPop.timer = Math.max(0, this.incomingPop.timer - dt);
    const incEl = $('incoming-damage-pop');
    if (this.incomingPop.timer > 0) {
      incEl.classList.remove('hidden');
      incEl.textContent = this.incomingPop.text;
      incEl.style.opacity = String(clamp(this.incomingPop.timer / 0.4, 0, 1));
    } else {
      incEl.classList.add('hidden');
    }

    // 360° Directional Incoming Damage Indicator Arcs
    const arcLayer = $('damage-arc-layer');
    for (let i = this.damageArcs.length - 1; i >= 0; i--) {
      this.damageArcs[i].age += dt;
      if (this.damageArcs[i].age >= this.damageArcs[i].maxAge) {
        this.damageArcs.splice(i, 1);
      }
    }
    if (this.damageArcs.length > 0 && viewer) {
      const myYaw = me && viewer.id === me.id && me.alive ? this.yaw : viewer.yaw;
      arcLayer.innerHTML = this.damageArcs
        .map((arc) => {
          const dx = arc.sourcePos.x - viewer.pos.x;
          const dz = arc.sourcePos.z - viewer.pos.z;
          // Angle in world coordinates relative to forward (-sin(yaw), -cos(yaw))
          const worldBearing = Math.atan2(-dx, -dz);
          const relRad = myYaw - worldBearing;
          const deg = (relRad * 180) / Math.PI;
          const alpha = clamp(1 - arc.age / arc.maxAge, 0, 1);
          return `<div class="dmg-arc ${arc.heavy ? 'heavy' : ''}" style="transform:rotate(${deg.toFixed(1)}deg);opacity:${alpha.toFixed(2)}"></div>`;
        })
        .join('');
    } else if (arcLayer.innerHTML) {
      arcLayer.innerHTML = '';
    }

    // Step 3D Floating Damage Popups
    for (let i = this.floatingDamages.length - 1; i >= 0; i--) {
      this.floatingDamages[i].age += dt;
      if (this.floatingDamages[i].age >= this.floatingDamages[i].maxAge) {
        this.floatingDamages.splice(i, 1);
      }
    }

    const specEl = $('spectate-banner');
    const recapEl = $('combat-recap');
    if (me && !me.alive && snap.phase !== 'round_end' && snap.phase !== 'match_end') {
      specEl.classList.remove('hidden');
      if (snap.mode === 'team_deathmatch') {
        const rem = Math.max(0, me.respawnTimer).toFixed(1);
        specEl.innerHTML = `ELIMINIERT — <b style="color:#7dd3fc">NEU-SPAWN IN ${rem}s</b> (3s Spawnschutz) · <b style="color:#fbbf24">[${this.esc(this.keyLabel('gunsmith'))}]</b> Loadout wechseln`;
      } else {
        const livingBot = snap.players.find(
          (p) => p.isBot && p.alive && p.team === me.team
        );
        specEl.innerHTML = livingBot
          ? `BEOBACHTE: <b>${this.esc(viewer?.name ?? '')}</b> · Drücke <b style="color:#fbbf24">[${this.esc(this.keyLabel('interact'))}]</b> um <b>${this.esc(livingBot.name)}</b> zu übernehmen!`
          : `ELIMINIERT — Beobachte ${this.esc(viewer?.name ?? 'Team')}`;
      }

      if (this.roundCombat.killedBy) {
        const kb = this.roundCombat.killedBy;
        const taken = this.roundCombat.takenByAttacker.get(kb.attackerId);
        const dealt = this.roundCombat.dealtByVictim.get(kb.attackerId);
        recapEl.classList.remove('hidden');
        recapEl.innerHTML = `
          <div class="cr-title">ELIMINIERT VON ${this.esc(kb.name)} · [${this.esc(kb.weapon)}]${kb.headshot ? ' · KOPFTREFFER' : ''}</div>
          <div class="cr-row">ERLITTEN: <b>${taken?.dmg ?? 0} SCHADEN</b> (${taken?.hits ?? 0} Treffer${taken && taken.hs > 0 ? `, ${taken.hs}× Kopf` : ''}) &nbsp;|&nbsp; AUSGETEILT AN GEGNER: <b>${dealt?.dmg ?? 0} SCHADEN</b> (${dealt?.hits ?? 0} Treffer)</div>
        `;
      } else {
        recapEl.classList.add('hidden');
      }
    } else {
      specEl.classList.add('hidden');
      recapEl.classList.add('hidden');
    }

    this.updateWorldMarkers(snap, viewer);
    if (!$('scoreboard-overlay').classList.contains('hidden')) {
      this.updateScoreboard(snap);
    }
  }

  private updateWorldMarkers(
    snap: WorldSnapshot,
    viewer: PlayerState | null
  ): void {
    const host = $('world-markers');
    if (!viewer) {
      host.innerHTML = '';
      return;
    }

    const parts: string[] = [];

    for (const p of snap.players) {
      if (!p.alive || p.id === viewer.id || p.team !== viewer.team) continue;
      const headPos = {
        x: p.pos.x,
        y: p.pos.y + (p.crouchAmount > 0.5 ? 1.4 : 2.02),
        z: p.pos.z,
      };
      const proj = this.renderer.projectToScreen(headPos);
      if (!proj.visible) continue;
      const col = p.team === 'attack' ? '#fbbf24' : '#38bdf8';
      parts.push(`
        <div class="teammate-marker" style="left:${proj.x.toFixed(1)}px;top:${proj.y.toFixed(1)}px;color:${col}">
          <div>${this.esc(p.name.replace('[BOT] ', ''))}</div>
          <div class="teammate-chevron"></div>
        </div>
      `);
    }

    if (snap.mode === 'shooting_range') {
      for (const t of snap.targets) {
        if (t.behindCover && t.lastHitDamage <= 0) continue;
        const proj = this.renderer.projectToScreen({
          x: t.pos.x,
          y: t.pos.y + 2.08,
          z: t.pos.z,
        });
        if (!proj.visible) continue;
        const hitStr =
          t.lastHitDamage > 0
            ? `${t.lastHitZone === 'head' ? 'KOPF' : t.lastHitZone === 'body' ? 'BODY' : 'BEIN'} -${t.lastHitDamage}${t.lastWallbang ? ' WB' : ''}`
            : t.distanceLabel;
        parts.push(`
          <div class="target-popup" style="left:${proj.x.toFixed(1)}px;top:${proj.y.toFixed(1)}px">
            ${this.esc(hitStr)}
          </div>
        `);
      }
    }

    // 3D World-Projected Floating Damage Numbers (smooth rise & fade!)
    for (const fd of this.floatingDamages) {
      const riseY = fd.age * 0.72;
      const proj = this.renderer.projectToScreen({
        x: fd.pos.x,
        y: fd.pos.y + riseY,
        z: fd.pos.z,
      });
      if (!proj.visible) continue;
      const alpha = clamp(1 - fd.age / fd.maxAge, 0, 1);
      const subHtml = fd.sub ? `<span class="dmg-float-sub">${this.esc(fd.sub)}</span>` : '';
      parts.push(`
        <div class="dmg-float ${fd.head ? 'head' : ''}" style="left:${proj.x.toFixed(1)}px;top:${proj.y.toFixed(1)}px;color:${fd.color};opacity:${alpha.toFixed(2)}">
          ${this.esc(fd.text)}${subHtml}
        </div>
      `);
    }

    host.innerHTML = parts.join('');
  }

  private updateScoreboard(snap: WorldSnapshot): void {
    $('sb-map-title').textContent = `${this.activeMap.name} — 3v3 BOMB/DEFUSE`;
    $('sb-score-summary').textContent = `${snap.scoreAttack} : ${snap.scoreDefense}`;
    const renderRows = (team: TeamId, elId: string) => {
      const list = snap.players
        .filter((p) => p.team === team)
        .sort((a, b) => b.kills - a.kills);
      $(elId).innerHTML = list
        .map(
          (p) => `
          <tr class="${p.alive ? '' : 'dead'} ${p.id === this.localPlayerId ? 'me' : ''}">
            <td>${this.esc(p.name)}</td>
            <td>${WEAPONS[p.loadout.primary].name.split(' ')[0]}</td>
            <td>${p.kills}</td>
            <td>${p.deaths}</td>
            <td>${p.headshots}</td>
            <td>${p.damageDealt}</td>
          </tr>
        `
        )
        .join('');
    };
    renderRows('attack', 'sb-body-atk');
    renderRows('defense', 'sb-body-def');
  }

  private applyCrosshairStyles(dynamicOffsetPx: number): void {
    const ch = this.profile.crosshair;
    const gap = ch.gap + Math.round(dynamicOffsetPx);
    const sz = ch.size;
    const th = ch.thickness;

    const top = document.querySelector<HTMLElement>('.ch-top');
    const bot = document.querySelector<HTMLElement>('.ch-bot');
    const left = document.querySelector<HTMLElement>('.ch-left');
    const right = document.querySelector<HTMLElement>('.ch-right');
    const dot = document.querySelector<HTMLElement>('.ch-dot');
    if (!top || !bot || !left || !right || !dot) return;

    for (const el of [top, bot, left, right, dot]) {
      el.style.background = ch.color;
    }
    top.style.width = `${th}px`;
    top.style.height = `${sz}px`;
    top.style.left = `${-th / 2}px`;
    top.style.top = `${-(gap + sz)}px`;

    bot.style.width = `${th}px`;
    bot.style.height = `${sz}px`;
    bot.style.left = `${-th / 2}px`;
    bot.style.top = `${gap}px`;

    left.style.height = `${th}px`;
    left.style.width = `${sz}px`;
    left.style.top = `${-th / 2}px`;
    left.style.left = `${-(gap + sz)}px`;

    right.style.height = `${th}px`;
    right.style.width = `${sz}px`;
    right.style.top = `${-th / 2}px`;
    right.style.left = `${gap}px`;

    dot.style.display = ch.dot ? 'block' : 'none';
  }

  private updateMilitaryCompass(yawRad: number, callout: string): void {
    const tape = document.getElementById('compass-tape');
    const degEl = document.getElementById('compass-deg');
    const callEl = document.getElementById('compass-callout');
    if (!tape || !degEl || !callEl) return;

    if (!this.compassInitialized) {
      this.compassInitialized = true;
      const labels: Record<number, string> = {
        0: 'N',
        45: 'NE',
        90: 'E',
        135: 'SE',
        180: 'S',
        225: 'SW',
        270: 'W',
        315: 'NW',
      };
      // Build 3 repeated 360° cycles (every 15° = 36px -> 864px per 360°) for seamless wrap-around!
      const ticks: string[] = [];
      for (let rep = 0; rep < 3; rep++) {
        for (let deg = 0; deg < 360; deg += 15) {
          const lbl = labels[deg] ?? String(deg).padStart(3, '0');
          const cls =
            deg === 0
              ? 'compass-tick cardinal north'
              : deg % 45 === 0
                ? 'compass-tick cardinal'
                : 'compass-tick';
          ticks.push(`<span class="${cls}">${lbl}</span>`);
        }
      }
      tape.innerHTML = ticks.join('');
    }

    // Yaw 0 = -Z (North = 0°), turning right decreases yaw -> compass bearing increases clockwise!
    const rawDeg = ((-yawRad * 180) / Math.PI) % 360;
    const bearing = ((rawDeg + 360) % 360);
    const pxPerDeg = 36 / 15; // 2.4px per degree
    // Center of middle 360° cycle (offset 360° + bearing) aligned to 170px viewport midpoint
    const offsetX = 170 - (360 + bearing) * pxPerDeg - 18;
    tape.style.transform = `translate3d(${offsetX.toFixed(1)}px, 0, 0)`;

    const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    const cardinal = dirs[Math.round(bearing / 45) % 8];
    degEl.textContent = `${String(Math.round(bearing) % 360).padStart(3, '0')}° ${cardinal}`;
    callEl.textContent = callout.toUpperCase();
  }

  private esc(s: string): string {
    return s
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }
}

new DeadshiftApp();
