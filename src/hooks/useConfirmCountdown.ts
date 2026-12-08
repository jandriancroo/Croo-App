import { useEffect, useState } from "react";

/** Seconds left before a dangerous confirm button enables; restarts every time `open` turns true. */
export function useConfirmCountdown(open: boolean, seconds: number): number {
  const [remaining, setRemaining] = useState(seconds);
  useEffect(() => {
    if (!open) {
      setRemaining(seconds);
      return;
    }
    setRemaining(seconds);
    const interval = setInterval(() => {
      setRemaining((r) => (r > 0 ? r - 1 : 0));
    }, 1000);
    return () => clearInterval(interval);
  }, [open, seconds]);
  return remaining;
}
