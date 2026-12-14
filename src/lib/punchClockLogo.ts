// Which CrooHQ logo the punch clock shows for its light/dark toggle.
//
// Both modes use the same horizontal "croo HQ" logo. Dark mode uses the variant whose "croo" text is
// white (the teal HQ box is unchanged) so it stands out on the dark background. The old square
// inverted logo is no longer used here.
//
// This is only the "Powered by" / header CrooHQ mark. The store's brand logo badge is separate and
// unchanged (a store with a brand logo still shows it).
import crooLogo from '@/assets/croo-logo.webp';
import crooLogoWhiteText from '@/assets/croo-logo-white.webp';

export const PUNCH_CLOCK_LOGO_LIGHT: string = crooLogo;
export const PUNCH_CLOCK_LOGO_DARK: string = crooLogoWhiteText;

export function punchClockCrooLogo(isDayMode: boolean): string {
  return isDayMode ? PUNCH_CLOCK_LOGO_LIGHT : PUNCH_CLOCK_LOGO_DARK;
}
