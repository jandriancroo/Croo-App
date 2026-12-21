import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { PIN_LENGTH } from './PunchClock';

// 0169 cutover: the kiosk keypad takes 6-digit PINs only.
const src = readFileSync('src/pages/PunchClock.tsx', 'utf8');

describe('punch clock 6-digit keypad', () => {
  it('PIN length is 6', () => {
    expect(PIN_LENGTH).toBe(6);
  });
  it('caps entry and auto-submits at 6 digits, never 4', () => {
    expect(src).toContain('if (pin.length < PIN_LENGTH) {');
    expect(src).toContain('if (newPin.length === PIN_LENGTH) {');
    expect(src).toContain('if (pinValue.length !== PIN_LENGTH) {');
    expect(src).not.toMatch(/pin\.length < 4|newPin\.length === 4|pinValue\.length !== 4/);
  });
  it('draws 6 PIN slots', () => {
    expect(src).toContain('Array.from({ length: PIN_LENGTH }, (_, i) => i).map((i) => (');
    expect(src).not.toContain('{[0, 1, 2, 3].map((i) => (');
  });
  it('no longer asks for a 4-digit PIN', () => {
    expect(src).not.toContain('Please enter a 4-digit PIN');
    expect(src).toContain("toast.error('Please enter your 6-digit PIN')");
  });
  it('keeps the portrait rotate overlay that is already on main', () => {
    expect(src).toContain('PortraitRotateOverlay');
  });
});
