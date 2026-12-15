import * as React from "react";
import * as SwitchPrimitives from "@radix-ui/react-switch";

import { cn } from "@/lib/utils";

/**
 * Settings toggle variants (Jordan, 2026-12-15): one shared light-green pill,
 * the same look as the Location settings integration rows (QuBeyond, PFG,
 * Produce Alliance, OvationUp), in two sizes.
 *  - "compact": dense rows (integration cards, notification and role lists)
 *  - "regular": main settings cards
 * With no variant the switch keeps its original look (non-settings screens).
 */
export type SwitchVariant = "compact" | "regular";

const SETTINGS_TRACK =
  "data-[state=checked]:bg-green-500/20 data-[state=unchecked]:bg-muted";
const SETTINGS_THUMB =
  "bg-white data-[state=checked]:bg-green-500 data-[state=unchecked]:bg-muted-foreground/30 shadow-none";

const variantTrack: Record<SwitchVariant, string> = {
  compact: "h-[18px] w-8 px-[3px] p-0",
  regular: "h-6 w-11 px-[3px] p-0",
};
const variantThumb: Record<SwitchVariant, string> = {
  compact: "h-3 w-3 data-[state=checked]:translate-x-[14px]",
  regular: "h-[18px] w-[18px] data-[state=checked]:translate-x-5",
};

const Switch = React.forwardRef<
  React.ElementRef<typeof SwitchPrimitives.Root>,
  React.ComponentPropsWithoutRef<typeof SwitchPrimitives.Root> & { small?: boolean; variant?: SwitchVariant }
>(({ className, small, variant, ...props }, ref) => (
  <SwitchPrimitives.Root
    data-variant={variant}
    className={cn(
      "peer inline-flex p-[2px] shrink-0 cursor-pointer items-center rounded-full border-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50",
      variant
        ? cn(SETTINGS_TRACK, variantTrack[variant])
        : cn(
            "data-[state=checked]:bg-primary data-[state=unchecked]:bg-foreground/15",
            small ? "h-5 w-9" : "h-[31px] w-[51px]",
          ),
      className,
    )}
    {...props}
    ref={ref}
  >
    <SwitchPrimitives.Thumb
      className={cn(
        "pointer-events-none block rounded-full ring-0 transition-transform data-[state=unchecked]:translate-x-0",
        variant
          ? cn(SETTINGS_THUMB, variantThumb[variant])
          : cn(
              "bg-white shadow-[0_3px_8px_rgba(0,0,0,0.15),0_1px_1px_rgba(0,0,0,0.16)]",
              small ? "h-4 w-4 data-[state=checked]:translate-x-4" : "h-[27px] w-[27px] data-[state=checked]:translate-x-5",
            ),
      )}
    />
  </SwitchPrimitives.Root>
));
Switch.displayName = SwitchPrimitives.Root.displayName;

export { Switch };
