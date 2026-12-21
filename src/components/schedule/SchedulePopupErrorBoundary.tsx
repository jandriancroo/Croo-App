// Keeps a crash inside one schedule pop-up card from blanking the whole schedule (Ryan, Dec 15 2026).
// Before this, an uncaught render error in the time-off card (quick approve) unmounted the whole app.
// The fallback only replaces the card's contents; the schedule grid stays on screen.
import { Component, type ErrorInfo, type ReactNode } from "react";

interface Props {
  children: ReactNode;
  /** Short label for the console log, e.g. "time-off card". */
  label?: string;
}
interface State {
  failed: boolean;
}

export class SchedulePopupErrorBoundary extends Component<Props, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("[schedule popup" + (this.props.label ? ": " + this.props.label : "") + "] render error", error, info.componentStack);
  }

  render() {
    if (this.state.failed) {
      return (
        <div className="text-sm text-muted-foreground" data-schedule-popup-error>
          Couldn't show this card. Close it and try again.
        </div>
      );
    }
    return this.props.children;
  }
}
