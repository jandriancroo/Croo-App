import { PUNCH_CLOCK_LOGO_DARK } from '@/lib/punchClockLogo';

interface PortraitRotateOverlayProps {
  /** Live store name shown in the top tab (same tab as the PIN screen). Hidden when unknown. */
  locationName?: string | null;
  /** Optional store brand logo badge, same as the PIN screen tab. */
  brandLogoUrl?: string | null;
}

/**
 * Portrait "Rotate to landscape" overlay for the punch clock kiosk (Jordan approved, Dec 20 2026).
 *
 * Held upright, the kiosk stacks the photo / "Did You Know?" panel above the keypad and pushes the
 * lower keypad rows off the bottom of the screen. Instead of a cramped portrait layout, this asks the
 * person to turn the tablet sideways.
 *
 * Visibility is pure CSS: `hidden portrait:flex` (Tailwind's portrait variant =
 * `@media (orientation: portrait)`). No resize / orientation listeners, no React state, so the
 * overlay appears and disappears the instant the tablet is turned and nothing underneath re-renders.
 * In landscape it is `display: none`, so the landscape punch clock is exactly as before.
 *
 * z-[310] sits above SwipePagerHint (z-[102]), the manager dashboard / alarm / QR overlays (z-[100])
 * and the bottom-right theme toggle (z-[300]), so the overlay matches the approved mockup.
 */
export function PortraitRotateOverlay({ locationName, brandLogoUrl }: PortraitRotateOverlayProps) {
  return (
    <div
      data-testid="portrait-rotate-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="portrait-rotate-title"
      className="hidden portrait:flex fixed inset-0 z-[310] items-center justify-center touch-none"
      style={{ touchAction: 'none' }}
    >
      {/* Dim + blur so the punch clock shows softly behind */}
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-[rgba(10,10,10,0.34)] backdrop-blur-[7px] backdrop-saturate-[.9]"
      />

      {/* Store tab, kept crisp on top (matches the PIN screen location tab) */}
      {locationName && (
        <div
          data-testid="portrait-rotate-store-tab"
          className="absolute left-1/2 top-0 -translate-x-1/2 z-10 flex items-center gap-3 px-8 py-3.5 rounded-b-[24px] bg-neutral-900"
          style={{ clipPath: 'inset(0 round 0 0 24px 24px)' }}
        >
          {brandLogoUrl && (
            <img src={brandLogoUrl} alt="Brand" className="h-8 w-8 object-contain rounded-md" />
          )}
          <div className="w-2 h-2 rounded-full animate-pulse bg-primary" />
          <span className="text-base font-semibold tracking-wide text-white">{locationName}</span>
        </div>
      )}

      {/* Centered card */}
      <div className="relative z-10 w-[min(440px,calc(100%-3rem))] px-10 pt-12 pb-11 rounded-[24px] bg-neutral-800/[0.88] border border-neutral-700 shadow-[0_24px_60px_rgba(0,0,0,0.55)] flex flex-col items-center text-center">
        <div className="w-[132px] h-[132px] rounded-[28px] bg-neutral-700 border-2 border-neutral-600 flex items-center justify-center mb-8">
          <svg
            data-testid="portrait-rotate-icon"
            width="88"
            height="88"
            viewBox="0 0 96 96"
            fill="none"
            stroke="#fff"
            strokeWidth="4"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <rect x="8" y="6" width="30" height="48" rx="5" />
            <line x1="19" y1="48" x2="27" y2="48" strokeWidth="3.5" />
            <rect x="40" y="60" width="48" height="30" rx="5" stroke="#5fb3c6" />
            <line x1="82" y1="71" x2="82" y2="79" stroke="#5fb3c6" strokeWidth="3.5" />
            <path d="M50 16 C68 16 80 26 82 42" stroke="#5fb3c6" />
            <path d="M76 37 L82 43 L87.5 36.5" stroke="#5fb3c6" />
          </svg>
        </div>
        <h1 id="portrait-rotate-title" className="text-4xl font-bold tracking-tight text-white mb-3">
          Rotate to landscape
        </h1>
        <p className="text-xl font-medium leading-[1.45] text-neutral-400 max-w-[320px]">
          Turn this tablet sideways to use the punch clock.
        </p>
      </div>

      {/* Footer: same "Powered by" + logo as the PIN pad */}
      <div className="absolute left-0 right-0 bottom-11 z-10 flex items-center justify-center gap-3 opacity-80">
        <span className="text-base font-medium text-neutral-500">Powered by</span>
        <img src={PUNCH_CLOCK_LOGO_DARK} alt="Croo" className="h-8 w-auto opacity-70" />
      </div>
    </div>
  );
}

export default PortraitRotateOverlay;
