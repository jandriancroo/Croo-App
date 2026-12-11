import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { PhotoPickerButton } from './PhotoPickerButton';

// RC-112: Deep Clean reference photo "From Library" menu did nothing inside the
// edit Sheet. Radix modal layers set pointer-events: none on <body>, and the
// menu is portaled to <body>, so it must opt back in with pointer-events: auto.
describe('PhotoPickerButton portaled menu (RC-112)', () => {
  it('sets pointer-events: auto on the portaled menu container when opened inside a modal layer', () => {
    // Simulate an open Radix modal Sheet/Dialog.
    document.body.style.pointerEvents = 'none';
    try {
      render(
        <PhotoPickerButton onFileSelected={vi.fn()}>
          <button type="button">Add reference photo</button>
        </PhotoPickerButton>,
      );
      fireEvent.click(screen.getByText('Add reference photo'));

      const library = screen.getByRole('menuitem', { name: /from library/i });
      let portalContainer: HTMLElement = library;
      while (portalContainer.parentElement && portalContainer.parentElement !== document.body) {
        portalContainer = portalContainer.parentElement;
      }
      expect(portalContainer.parentElement).toBe(document.body);
      expect(portalContainer.contains(library)).toBe(true);
      expect(portalContainer.style.position).toBe('fixed');
      expect(portalContainer.style.pointerEvents).toBe('auto');
    } finally {
      document.body.style.pointerEvents = '';
    }
  });

  it('From Library closes the menu and opens the library file input', () => {
    const clickSpy = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {});
    render(
      <PhotoPickerButton onFileSelected={vi.fn()}>
        <button type="button">Add reference photo</button>
      </PhotoPickerButton>,
    );
    fireEvent.click(screen.getByText('Add reference photo'));
    fireEvent.click(screen.getByRole('menuitem', { name: /from library/i }));
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).toBeNull();
    clickSpy.mockRestore();
  });
});
