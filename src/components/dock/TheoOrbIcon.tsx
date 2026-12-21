import { TheoOrb } from '@/components/dock/TheoOrb';

interface TheoOrbIconProps {
  /** Lucide-style size (number or px string). */
  size?: number | string;
  className?: string;
}

/**
 * Theo's orb mark shaped like a lucide icon, so it can be used wherever an icon
 * component is expected (e.g. DuoPageAction.icon, rendered as <Icon size={22} />).
 * Renders a non-interactive span, so it is safe inside a Button.
 */
export function TheoOrbIcon({ size = 16, className }: TheoOrbIconProps) {
  const px = typeof size === 'string' ? parseFloat(size) || 16 : size;
  return <TheoOrb size={px} asSpan className={className} />;
}
