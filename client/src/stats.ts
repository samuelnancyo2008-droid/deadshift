import {
  DEFAULT_LOADOUT,
  sanitizeLoadout,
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
  toggleCrouch: boolean;
  toggleAds: boolean;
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
    toggleCrouch: false,
    toggleAds: false,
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
    return {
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
      keybinds: sanitizeKeybinds(parsed.keybinds),
      toggleCrouch: Boolean(parsed.toggleCrouch),
      toggleAds: Boolean(parsed.toggleAds),
      stats: { ...fallback.stats, ...(parsed.stats ?? {}) },
    };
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
