import React from "react";
import { render, screen, cleanup } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  AppDialog, AppDialogBody, AppDialogContent, AppDialogFooter, AppDialogHeader, AppDialogTitle,
  appDialogContentClasses, APP_DIALOG_CONTENT_CLASSES,
} from "./app-dialog";

// RC-168: the one dialog template. Cap + pinned header/footer + scrolling body with ring room + Duo popup.
afterEach(cleanup);
const cls = (el: HTMLElement) => el.className.split(/\s+/);

function Sample({ className }: { className?: string }) {
  return (
    <AppDialog open>
      <AppDialogContent className={className} data-testid="content">
        <AppDialogHeader data-testid="header"><AppDialogTitle>Title</AppDialogTitle></AppDialogHeader>
        <AppDialogBody data-testid="body"><input aria-label="field" /></AppDialogBody>
        <AppDialogFooter data-testid="footer"><button>Save</button></AppDialogFooter>
      </AppDialogContent>
    </AppDialog>
  );
}

describe("AppDialog template (RC-168)", () => {
  it("content: 90dvh cap (+ safe-area class), flex column, overflow hidden, Duo popup, safe-area bottom padding", () => {
    render(<Sample />);
    const c = cls(screen.getByTestId("content"));
    expect(c).toEqual(expect.arrayContaining(["app-dialog", "max-h-[90dvh]", "flex", "flex-col", "overflow-hidden", "duo-popup", "pb-[max(1.5rem,env(safe-area-inset-bottom))]"]));
    expect(c).not.toContain("grid"); // base grid replaced by flex column (tailwind-merge)
    expect(c).toContain("w-[calc(100%-1.5rem)]"); // phone width from the base dialog
  });

  it("body scrolls with 8px ring room on every side; header and footer don't shrink and sit outside the scroll area", () => {
    render(<Sample />);
    expect(cls(screen.getByTestId("body"))).toEqual(expect.arrayContaining(["min-h-0", "flex-1", "overflow-y-auto", "overflow-x-hidden", "overscroll-contain", "px-2", "-mx-2", "py-2"]));
    expect(cls(screen.getByTestId("header"))).toContain("shrink-0");
    expect(cls(screen.getByTestId("footer"))).toContain("shrink-0");
    expect(screen.getByTestId("body").contains(screen.getByRole("button", { name: "Save" }))).toBe(false);
  });

  it("duo-native opts out (full-screen viewers); an explicit duo layout keeps the cap but not the popup", () => {
    expect(appDialogContentClasses("duo-native max-w-none")).toBe("");
    expect(appDialogContentClasses("duo-slide")).not.toContain("duo-popup");
    expect(appDialogContentClasses("duo-slide")).toContain("max-h-[90dvh]");
    expect(appDialogContentClasses("sm:max-w-md")).toBe(APP_DIALOG_CONTENT_CLASSES);
    expect(appDialogContentClasses("max-w-md duo-new-shift")).toContain("duo-popup"); // named Duo hook, not a layout
    render(<Sample className="duo-native" />);
    const c = cls(screen.getByTestId("content"));
    expect(c).not.toContain("app-dialog");
    expect(c).not.toContain("duo-popup");
  });

  it("caller width classes still apply", () => {
    render(<Sample className="sm:max-w-[500px] md:max-w-[760px]" />);
    expect(cls(screen.getByTestId("content"))).toEqual(expect.arrayContaining(["sm:max-w-[500px]", "md:max-w-[760px]"]));
  });
});
