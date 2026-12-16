import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { AlertDialog, AlertDialogAction, AlertDialogContent, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "./alert-dialog";

afterEach(() => { cleanup(); document.documentElement.classList.remove("duo"); });

const renderAlert = (className?: string) =>
  render(
    <AlertDialog open>
      <AlertDialogContent className={className}>
        <AlertDialogHeader><AlertDialogTitle>Delete?</AlertDialogTitle></AlertDialogHeader>
        <AlertDialogFooter><AlertDialogAction>OK</AlertDialogAction></AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>,
  );

describe("AlertDialogContent safe default cap (RC-168 batch 8)", () => {
  it("is capped at 90dvh within the safe areas and scrolls", () => {
    renderAlert();
    const c = screen.getByRole("alertdialog").className;
    expect(c).toContain("app-dialog");
    expect(c).toContain("max-h-[90dvh]");
    expect(c).toContain("overflow-y-auto");
    expect(c).toContain("overscroll-contain");
    expect(c).toContain("pb-[max(1.5rem,env(safe-area-inset-bottom))]");
    // Buttons stay pinned when a long alert scrolls.
    expect(screen.getByText("OK").parentElement!.className).toContain("sticky");
  });
  it("a caller's own max-h still wins", () => {
    renderAlert("max-h-[80vh]");
    const c = screen.getByRole("alertdialog").className;
    expect(c).toContain("max-h-[80vh]");
    expect(c).not.toContain("max-h-[90dvh]");
  });
  it("on Duo it is the centered popup and can still scroll", () => {
    document.documentElement.classList.add("duo");
    renderAlert();
    expect(screen.getByRole("alertdialog").className).toContain("duo-popup");
    const css = fs.readFileSync(path.resolve(__dirname, "../duo/duo-dash.css"), "utf8");
    expect(css).toContain("html.duo .duo-popup.overflow-y-auto{overflow-y:auto!important}");
  });
});
