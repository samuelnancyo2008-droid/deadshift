import {
  DEFAULT_LOADOUT,
  isValidTacticalMapId,
  sanitizeLoadout,
  type MapIdOrRandom,
  type PlayerLoadout,
} from '@deadshift/shared';
import {
  DEFAULT_KEYBINDS,
  sanitizeKeybinds,
  type KeybindMap,
} from './keybindings.js';
import type { GraphicsQuality } from './renderer.js';

export interface CrosshairSettings {
  color: string;
  size: number;
  gap: number;
  thickness: number;
  dot: boolean;
  dynamic: boolean;
}

export interface LocalProfile {
  name: string;
  sessionToken: string;
  loadout: PlayerLoadout;
  graphicsQuality: GraphicsQuality;
  fov: number;
  mouseSensitivity: number;
  adsSensitivity: number;
  masterVolume: number;
  crosshair: CrosshairSettings;
  keybinds: KeybindMap;
  keybindSchemaVersion?: number;
  toggleCrouch: boolean;
  toggleAds: boolean;
  hardcoreHud: boolean;
  selectedMap: MapIdOrRandom;
  customServerUrl: string;
  stats: {
    matchesPlayed: number;
    matchesWon: number;
    roundsWon: number;
    kills: number;
    deaths: number;
    headshots: number;
  };
}

const STORAGE_KEY = 'deadshift_profile_v1';
const CURRENT_KEYBIND_SCHEMA_VERSION = 2;

function randomToken(): string {
  return (
    'ds_' +
    Math.random().toString(36).slice(2, 10) +
    Date.now().toString(36).slice(-4)
  );
}

export function loadProfile(): LocalProfile {
  const fallback: LocalProfile = {
    name: 'Operator',
    sessionToken: randomToken(),
    loadout: sanitizeLoadout(DEFAULT_LOADOUT),
    graphicsQuality: 'ultra',
    fov: 78,
    mouseSensitivity: 1.0,
    adsSensitivity: 0.65,
    masterVolume: 0.8,
    crosshair: {
      color: '#4ade80',
      size: 8,
      gap: 4,
      thickness: 2,
      dot: true,
      dynamic: true,
    },
    keybinds: { ...DEFAULT_KEYBINDS },
    keybindSchemaVersion: CURRENT_KEYBIND_SCHEMA_VERSION,
    toggleCrouch: false,
    toggleAds: false,
    hardcoreHud: false,
    selectedMap: 'haven_coast',
    customServerUrl: '',
    stats: {
      matchesPlayed: 0,
      matchesWon: 0,
      roundsWon: 0,
      kills: 0,
      deaths: 0,
      headshots: 0,
    },
  };

  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      saveProfile(fallback);
      return fallback;
    }
    const parsed = JSON.parse(raw) as Partial<LocalProfile>;
    const gq: GraphicsQuality =
      parsed.graphicsQuality === 'medium' ||
      parsed.graphicsQuality === 'high' ||
      parsed.graphicsQuality === 'ultra'
        ? parsed.graphicsQuality
        : 'ultra';
    const sanitizedKeybinds = sanitizeKeybinds(parsed.keybinds);
    const storedSchemaVersion =
      typeof parsed.keybindSchemaVersion === 'number' ? parsed.keybindSchemaVersion : 1;
    let migrated = false;
    // One-time browser-safety migration: move old default L-Strg crouch to KeyC so Strg+W cannot close the tab
    if (
      storedSchemaVersion < CURRENT_KEYBIND_SCHEMA_VERSION &&
      sanitizedKeybinds.crouch === 'ControlLeft' &&
      !Object.values(sanitizedKeybinds).includes('KeyC')
    ) {
      sanitizedKeybinds.crouch = 'KeyC';
      migrated = true;
    }

    const loaded: LocalProfile = {
      name:
        typeof parsed.name === 'string' && parsed.name.trim()
          ? parsed.name.trim().slice(0, 16)
          : fallback.name,
      sessionToken: parsed.sessionToken || fallback.sessionToken,
      loadout: sanitizeLoadout(parsed.loadout),
      graphicsQuality: gq,
      fov:
        typeof parsed.fov === 'number'
          ? Math.max(68, Math.min(102, parsed.fov))
          : fallback.fov,
      mouseSensitivity:
        typeof parsed.mouseSensitivity === 'number'
          ? parsed.mouseSensitivity
          : fallback.mouseSensitivity,
      adsSensitivity:
        typeof parsed.adsSensitivity === 'number'
          ? parsed.adsSensitivity
          : fallback.adsSensitivity,
      masterVolume:
        typeof parsed.masterVolume === 'number'
          ? parsed.masterVolume
          : fallback.masterVolume,
      crosshair: { ...fallback.crosshair, ...(parsed.crosshair ?? {}) },
      keybinds: sanitizedKeybinds,
      keybindSchemaVersion: CURRENT_KEYBIND_SCHEMA_VERSION,
      toggleCrouch: Boolean(parsed.toggleCrouch),
      toggleAds: Boolean(parsed.toggleAds),
      hardcoreHud: Boolean(parsed.hardcoreHud),
      selectedMap:
        parsed.selectedMap === 'random' || isValidTacticalMapId(parsed.selectedMap)
          ? parsed.selectedMap
          : fallback.selectedMap,
      customServerUrl:
        typeof parsed.customServerUrl === 'string'
          ? parsed.customServerUrl.trim().replace(/\/+$/, '')
          : '',
      stats: { ...fallback.stats, ...(parsed.stats ?? {}) },
    };
    if (migrated || storedSchemaVersion < CURRENT_KEYBIND_SCHEMA_VERSION) {
      saveProfile(loaded);
    }
    return loaded;
  } catch {
    return fallback;
  }
}

export function saveProfile(profile: LocalProfile): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore storage quota errors
  }
}

export function getOperatorRank(stats: LocalProfile['stats']): {
  tier: string;
  code: string;
} {
  const score = stats.matchesWon * 35 + stats.kills * 4 + stats.roundsWon * 5;
  if (score >= 450) return { tier: 'GHOST COMMANDER', code: 'TIER V' };
  if (score >= 240) return { tier: 'BLACK OPS ELITE', code: 'TIER IV' };
  if (score >= 110) return { tier: 'BREACH SPECIALIST', code: 'TIER III' };
  if (score >= 35) return { tier: 'TACTICAL OPERATOR', code: 'TIER II' };
  return { tier: 'NIGHTWATCH RECRUIT', code: 'TIER I' };
}

export function recordMatchStats(
  profile: LocalProfile,
  result: {
    won: boolean;
    roundsWon: number;
    kills: number;
    deaths: number;
    headshots: number;
  }
): void {
  profile.stats.matchesPlayed += 1;
  if (result.won) profile.stats.matchesWon += 1;
  profile.stats.roundsWon += result.roundsWon;
  profile.stats.kills += result.kills;
  profile.stats.deaths += result.deaths;
  profile.stats.headshots += result.headshots;
  saveProfile(profile);
}
