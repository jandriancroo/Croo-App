import { describe, expect, it } from 'vitest';
import { punchClockCrooLogo, PUNCH_CLOCK_LOGO_LIGHT, PUNCH_CLOCK_LOGO_DARK } from './punchClockLogo';

describe('punch clock CrooHQ logo by theme', () => {
  it('light mode uses the horizontal croo HQ logo', () => {
    expect(punchClockCrooLogo(true)).toBe(PUNCH_CLOCK_LOGO_LIGHT);
    expect(PUNCH_CLOCK_LOGO_LIGHT).toMatch(/croo-logo\.webp/);
  });

  it('dark mode uses the same horizontal logo with white croo text, not the square logo', () => {
    expect(punchClockCrooLogo(false)).toBe(PUNCH_CLOCK_LOGO_DARK);
    expect(PUNCH_CLOCK_LOGO_DARK).toMatch(/croo-logo-white\.webp/);
    expect(PUNCH_CLOCK_LOGO_DARK).not.toMatch(/inverted|square/);
    expect(PUNCH_CLOCK_LOGO_DARK).not.toBe(PUNCH_CLOCK_LOGO_LIGHT);
  });
});
