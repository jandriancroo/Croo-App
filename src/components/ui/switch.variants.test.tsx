import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Switch } from "./switch";

afterEach(() => cleanup());

const track = (el: HTMLElement) => el.className;
const thumb = (el: HTMLElement) => (el.firstElementChild as HTMLElement).className;

describe("Switch settings variants", () => {
  for (const variant of ["compact", "regular"] as const) {
    it(`${variant}: on uses the light-green pill, not the teal primary`, () => {
      render(<Switch variant={variant} checked aria-label="t" onCheckedChange={() => {}} />);
      const el = screen.getByRole("switch", { name: "t" });
      expect(el).toHaveAttribute("data-state", "checked");
      expect(el).toHaveAttribute("data-variant", variant);
      expect(track(el)).toContain("data-[state=checked]:bg-green-500/20");
      expect(track(el)).not.toContain("bg-primary");
      expect(thumb(el)).toContain("data-[state=checked]:bg-green-500");
    });

    it(`${variant}: off shows the muted track and calls the handler on click`, () => {
      const onChange = vi.fn();
      render(<Switch variant={variant} checked={false} aria-label="t" onCheckedChange={onChange} />);
      const el = screen.getByRole("switch", { name: "t" });
      expect(el).toHaveAttribute("data-state", "unchecked");
      expect(track(el)).toContain("data-[state=unchecked]:bg-muted");
      fireEvent.click(el);
      expect(onChange).toHaveBeenCalledWith(true);
    });

    it(`${variant}: disabled does not fire`, () => {
      const onChange = vi.fn();
      render(<Switch variant={variant} checked={false} disabled aria-label="t" onCheckedChange={onChange} />);
      const el = screen.getByRole("switch", { name: "t" });
      expect(el).toBeDisabled();
      fireEvent.click(el);
      expect(onChange).not.toHaveBeenCalled();
    });
  }

  it("compact is smaller than regular (same shape, scaled)", () => {
    render(<><Switch variant="compact" aria-label="c" /><Switch variant="regular" aria-label="r" /></>);
    expect(track(screen.getByRole("switch", { name: "c" }))).toContain("h-[18px] w-8");
    expect(track(screen.getByRole("switch", { name: "r" }))).toContain("h-6 w-11");
  });

  it("no variant keeps the original look for non-settings screens", () => {
    render(<Switch aria-label="d" />);
    expect(track(screen.getByRole("switch", { name: "d" }))).toContain("data-[state=checked]:bg-primary");
  });
});
