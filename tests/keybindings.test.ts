import { describe, expect, it } from 'vitest';
import {
  ALL_ACTION_IDS,
  assignKeybind,
  DEFAULT_KEYBINDS,
  formatInputCode,
  sanitizeKeybinds,
} from '../client/src/keybindings.js';

describe('DEADSHIFT Customizable Keybindings', () => {
  it('defines unique valid default bindings for all 24 actions (including KeyI inspect & KeyH hardcore HUD)', () => {
    expect(ALL_ACTION_IDS.length).toBe(24);
    expect(DEFAULT_KEYBINDS.inspectWeapon).toBe('KeyI');
    expect(DEFAULT_KEYBINDS.toggleHud).toBe('KeyH');
    const values = ALL_ACTION_IDS.map((id) => DEFAULT_KEYBINDS[id]);
    const unique = new Set(values);
    expect(unique.size).toBe(ALL_ACTION_IDS.length);
    expect(unique.has('Escape')).toBe(false);
  });

  it('sanitizes partial, duplicate, or invalid stored keybinds back to unique valid bindings', () => {
    const cleaned = sanitizeKeybinds({
      crouch: 'KeyV',
      reload: 'Mouse3',
      jump: 'Escape', // reserved -> must revert to default Space
      moveForward: 'KeyV', // duplicate of crouch -> must get unique fallback
      sprint: 'invalid code!',
    });

    expect(cleaned.moveForward).toBe('KeyV');
    expect(cleaned.crouch).toBe('KeyC');
    expect(cleaned.reload).toBe('Mouse3');
    expect(cleaned.jump).toBe('Space');
    expect(cleaned.sprint).toBe('ShiftLeft');

    // Every action must remain uniquely bound
    const unique = new Set(ALL_ACTION_IDS.map((id) => cleaned[id]));
    expect(unique.size).toBe(ALL_ACTION_IDS.length);
  });

  it('swaps conflicting bindings automatically so no action is ever left unbound', () => {
    // Rebind reload (KeyR) to KeyF (currently interact) -> reload becomes KeyF, interact becomes KeyR!
    const res1 = assignKeybind(DEFAULT_KEYBINDS, 'reload', 'KeyF');
    expect(res1.swappedWith).toBe('interact');
    expect(res1.keybinds.reload).toBe('KeyF');
    expect(res1.keybinds.interact).toBe('KeyR');

    // Rebind crouch (KeyC) to free side mouse button Mouse4 -> no swap needed
    const res2 = assignKeybind(res1.keybinds, 'crouch', 'Mouse4');
    expect(res2.swappedWith).toBeNull();
    expect(res2.keybinds.crouch).toBe('Mouse4');

    // Escape is rejected safely
    const res3 = assignKeybind(res2.keybinds, 'jump', 'Escape');
    expect(res3.keybinds.jump).toBe('Space');
  });

  it('formats keyboard and mouse codes into clean German labels', () => {
    expect(formatInputCode('KeyW')).toBe('W');
    expect(formatInputCode('Digit1')).toBe('1');
    expect(formatInputCode('Space')).toBe('Leertaste');
    expect(formatInputCode('ControlLeft')).toBe('L-Strg');
    expect(formatInputCode('ShiftLeft')).toBe('L-Shift');
    expect(formatInputCode('AltLeft')).toBe('L-Alt');
    expect(formatInputCode('Mouse0')).toBe('LMB');
    expect(formatInputCode('Mouse2')).toBe('RMB');
    expect(formatInputCode('Mouse3')).toBe('Maus 4');
    expect(formatInputCode('Mouse4')).toBe('Maus 5');
  });
});
