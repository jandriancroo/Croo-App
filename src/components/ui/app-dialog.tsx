import * as React from "react";

import { cn } from "@/lib/utils";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

/**
 * RC-168 AppDialog: the one dialog template (Jordan, Dec 15 2026).
 *
 *   <AppDialog open onOpenChange>
 *     <AppDialogContent>
 *       <AppDialogHeader><AppDialogTitle>…</AppDialogTitle></AppDialogHeader>
 *       <AppDialogBody>…form…</AppDialogBody>
 *       <AppDialogFooter>…buttons…</AppDialogFooter>
 *     </AppDialogContent>
 *   </AppDialog>
 *
 * - The card never grows past the screen: 90dvh, and never under the notch / home bar (.app-dialog in index.css).
 * - Header and footer stay put; only the body scrolls.
 * - The body has 8px of room on every side (px-2 -mx-2 py-2), so a focused full-width field shows its whole
 *   focus ring (2px ring + 2px offset) instead of being clipped by the scroll edge.
 * - Phones: width = screen minus 1.5rem (from the base DialogContent).
 * - iPhone Duo: centered popup (duo-popup). Full-screen viewers opt out with `duo-native`
 *   (then no cap and no Duo popup are added; the base dialog's Duo rules in duoOverlay.ts decide).
 * Layout and classes only; the base dialog.tsx defaults are unchanged.
 */
export const APP_DIALOG_CONTENT_CLASSES =
  "app-dialog duo-popup max-h-[90dvh] flex flex-col overflow-hidden pb-[max(1.5rem,env(safe-area-inset-bottom))]";
// overflow-x-hidden: clips at the padding edge, so rings (inside the 8px padding) stay visible, but a 1-2px rounding
// overflow no longer shows a sideways scrollbar. Wide tables need their own overflow-x-auto wrapper.
export const APP_DIALOG_BODY_CLASSES = "-mx-2 min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain px-2 py-2";

/** Classes AppDialogContent adds for a given caller className (exported for tests). */
export function appDialogContentClasses(className?: string): string {
  const c = className || "";
  // Opt-out for full-screen viewers (cameras, lightboxes): leave sizing and Duo layout to the caller.
  if (/(^|\s)duo-native(\s|$)/.test(c)) return "";
  // Caller already picked a Duo layout (duo-slide etc.): keep the cap and scroll, don't force the popup.
  if (/(^|\s)duo-[a-z-]+/.test(c)) return APP_DIALOG_CONTENT_CLASSES.replace(" duo-popup", "");
  return APP_DIALOG_CONTENT_CLASSES;
}

export const AppDialog = Dialog;
export const AppDialogTrigger = DialogTrigger;
export const AppDialogClose = DialogClose;
export const AppDialogTitle = DialogTitle;
export const AppDialogDescription = DialogDescription;

export const AppDialogContent = React.forwardRef<
  React.ElementRef<typeof DialogContent>,
  React.ComponentPropsWithoutRef<typeof DialogContent>
>(({ className, ...props }, ref) => (
  <DialogContent ref={ref} data-app-dialog="" className={cn(appDialogContentClasses(className), className)} {...props} />
));
AppDialogContent.displayName = "AppDialogContent";

export const AppDialogHeader = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <DialogHeader className={cn("shrink-0 pr-8", className)} {...props} />
);
AppDialogHeader.displayName = "AppDialogHeader";

export const AppDialogBody = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div ref={ref} data-app-dialog-body="" className={cn(APP_DIALOG_BODY_CLASSES, className)} {...props} />
  ),
);
AppDialogBody.displayName = "AppDialogBody";

export const AppDialogFooter = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <DialogFooter className={cn("shrink-0 gap-2 sm:gap-0", className)} {...props} />
);
AppDialogFooter.displayName = "AppDialogFooter";
