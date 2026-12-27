export type ActionId =
  | 'moveForward'
  | 'moveBackward'
  | 'moveLeft'
  | 'moveRight'
  | 'sprint'
  | 'walk'
  | 'crouch'
  | 'jump'
  | 'fire'
  | 'ads'
  | 'reload'
  | 'leanLeft'
  | 'leanRight'
  | 'interact'
  | 'slot1'
  | 'slot2'
  | 'slot3'
  | 'slot4'
  | 'slot5'
  | 'gunsmith'
  | 'inspectWeapon'
  | 'radio'
  | 'toggleHud'
  | 'scoreboard';

export type KeybindMap = Record<ActionId, string>;

export interface KeybindActionMeta {
  id: ActionId;
  label: string;
  hint?: string;
}

export interface KeybindCategory {
  title: string;
  actions: KeybindActionMeta[];
}

export const DEFAULT_KEYBINDS: KeybindMap = {
  moveForward: 'KeyW',
  moveBackward: 'KeyS',
  moveLeft: 'KeyA',
  moveRight: 'KeyD',
  sprint: 'ShiftLeft',
  walk: 'AltLeft',
  crouch: 'KeyC',
  jump: 'Space',
  fire: 'Mouse0',
  ads: 'Mouse2',
  reload: 'KeyR',
  leanLeft: 'KeyQ',
  leanRight: 'KeyE',
  interact: 'KeyF',
  slot1: 'Digit1',
  slot2: 'Digit2',
  slot3: 'Digit3',
  slot4: 'Digit4',
  slot5: 'Digit5',
  gunsmith: 'KeyB',
  inspectWeapon: 'KeyI',
  radio: 'KeyY',
  toggleHud: 'KeyH',
  scoreboard: 'Tab',
};

export const KEYBIND_CATEGORIES: KeybindCategory[] = [
  {
    title: 'BEWEGUNG',
    actions: [
      { id: 'moveForward', label: 'Vorwärts' },
      { id: 'moveBackward', label: 'Rückwärts' },
      { id: 'moveLeft', label: 'Links (Strafe)' },
      { id: 'moveRight', label: 'Rechts (Strafe)' },
      { id: 'sprint', label: 'Sprinten', hint: 'Waffe gesenkt' },
      { id: 'walk', label: 'Lautlos schleichen' },
      { id: 'crouch', label: 'Ducken' },
      { id: 'jump', label: 'Springen / Klettern', hint: 'Vaulting an Deckungen' },
    ],
  },
  {
    title: 'KAMPF & TAKTIK',
    actions: [
      { id: 'fire', label: 'Feuern / Granate werfen' },
      { id: 'ads', label: 'Zielen (ADS) / Unterhandwurf' },
      { id: 'reload', label: 'Nachladen' },
      { id: 'leanLeft', label: 'Links lehnen' },
      { id: 'leanRight', label: 'Rechts lehnen' },
      { id: 'interact', label: 'Interagieren', hint: 'Plant · Defuse · Bot übernehmen' },
    ],
  },
  {
    title: 'WAFFEN-SLOTS',
    actions: [
      { id: 'slot1', label: 'Primärwaffe' },
      { id: 'slot2', label: 'Sekundärwaffe' },
      { id: 'slot3', label: 'Taktik-Messer' },
      { id: 'slot4', label: 'Granaten-Slot 1' },
      { id: 'slot5', label: 'Granaten-Slot 2' },
    ],
  },
  {
    title: 'MENÜ & TEAM',
    actions: [
      { id: 'gunsmith', label: 'Schnell-Gunsmith', hint: 'Freeze-Time & Schießstand' },
      { id: 'inspectWeapon', label: 'Waffe inspizieren', hint: '360°-Waffenansicht' },
      { id: 'radio', label: 'Bot-Funkbefehle' },
      { id: 'toggleHud', label: 'Hardcore-HUD umschalten', hint: 'Minimal-Ansicht' },
      { id: 'scoreboard', label: 'Scoreboard (halten)' },
    ],
  },
];

export const ALL_ACTION_IDS: ActionId[] = Object.keys(DEFAULT_KEYBINDS) as ActionId[];

const LABEL_BY_ACTION = new Map<ActionId, string>();
for (const cat of KEYBIND_CATEGORIES) {
  for (const act of cat.actions) {
    LABEL_BY_ACTION.set(act.id, act.label);
  }
}

export function getActionLabel(id: ActionId): string {
  return LABEL_BY_ACTION.get(id) ?? id;
}

export function isValidInputCode(code: unknown): code is string {
  if (typeof code !== 'string') return false;
  const trimmed = code.trim();
  if (!trimmed || trimmed.length > 24) return false;
  if (trimmed === 'Escape') return false;
  return /^[A-Za-z0-9]+$/.test(trimmed);
}

/** Validates partial/stored keybinds and cleanly fills any missing or invalid entries with defaults */
export function sanitizeKeybinds(raw?: Partial<Record<string, unknown>>): KeybindMap {
  const result: KeybindMap = { ...DEFAULT_KEYBINDS };
  if (!raw || typeof raw !== 'object') return result;

  const used = new Set<string>();
  const assigned = new Set<ActionId>();

  // First pass: keep valid unique custom bindings
  for (const id of ALL_ACTION_IDS) {
    const val = raw[id];
    if (isValidInputCode(val) && !used.has(val)) {
      result[id] = val;
      used.add(val);
      assigned.add(id);
    }
  }

  // Second pass: fill unassigned actions with their default if unused, else any unused fallback key
  for (const id of ALL_ACTION_IDS) {
    if (assigned.has(id)) continue;
    const def = DEFAULT_KEYBINDS[id];
    if (!used.has(def)) {
      result[id] = def;
      used.add(def);
    } else {
      const freeDefault = ALL_ACTION_IDS.map((k) => DEFAULT_KEYBINDS[k]).find(
        (c) => !used.has(c)
      );
      if (freeDefault) {
        result[id] = freeDefault;
        used.add(freeDefault);
      }
    }
  }

  return result;
}

/**
 * Assigns `newCode` to `action`. If another action already uses `newCode`,
 * cleanly swaps both actions' bindings so no action is ever left unbound.
 */
export function assignKeybind(
  current: KeybindMap,
  action: ActionId,
  newCode: string
): { keybinds: KeybindMap; swappedWith: ActionId | null } {
  if (!isValidInputCode(newCode)) {
    return { keybinds: { ...current }, swappedWith: null };
  }
  const next: KeybindMap = { ...current };
  const prevCode = next[action];
  if (prevCode === newCode) {
    return { keybinds: next, swappedWith: null };
  }

  let swappedWith: ActionId | null = null;
  for (const other of ALL_ACTION_IDS) {
    if (other !== action && next[other] === newCode) {
      next[other] = prevCode;
      swappedWith = other;
      break;
    }
  }
  next[action] = newCode;
  return { keybinds: next, swappedWith };
}

/** Formats canonical KeyboardEvent.code or Mouse0..4 into clean German keycap labels */
export function formatInputCode(code: string): string {
  const special: Record<string, string> = {
    Mouse0: 'LMB',
    Mouse1: 'MMB',
    Mouse2: 'RMB',
    Mouse3: 'Maus 4',
    Mouse4: 'Maus 5',
    Space: 'Leertaste',
    ShiftLeft: 'L-Shift',
    ShiftRight: 'R-Shift',
    ControlLeft: 'L-Strg',
    ControlRight: 'R-Strg',
    AltLeft: 'L-Alt',
    AltRight: 'AltGr',
    Tab: 'Tab',
    CapsLock: 'Feststell',
    Enter: 'Enter',
    Backspace: 'Rück',
    Delete: 'Entf',
    Insert: 'Einfg',
    Home: 'Pos1',
    End: 'Ende',
    PageUp: 'Bild ↑',
    PageDown: 'Bild ↓',
    ArrowUp: '↑',
    ArrowDown: '↓',
    ArrowLeft: '←',
    ArrowRight: '→',
    Backquote: '^',
    Minus: 'ß',
    Equal: '´',
    BracketLeft: 'Ü',
    BracketRight: '+',
    Semicolon: 'Ö',
    Quote: 'Ä',
    Backslash: '#',
    IntlBackslash: '<',
    Comma: ',',
    Period: '.',
    Slash: '-',
  };
  if (code in special) return special[code];
  if (code.startsWith('Key') && code.length === 4) return code.slice(3).toUpperCase();
  if (code.startsWith('Digit') && code.length === 6) return code.slice(5);
  if (code.startsWith('Numpad')) return 'Num ' + code.slice(6);
  if (code.startsWith('Mouse')) return 'Maus ' + (Number(code.slice(5)) + 1);
  return code;
}
