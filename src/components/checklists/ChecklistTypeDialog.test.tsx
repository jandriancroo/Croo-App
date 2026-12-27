import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ChecklistTypeDialog } from './ChecklistTypeDialog';

describe('ChecklistTypeDialog', () => {
  it('renders checklist type options in order: Standard, Dynamic, Training (without "Dynamic Weekly")', () => {
    render(
      <MemoryRouter>
        <ChecklistTypeDialog open={true} onOpenChange={() => {}} />
      </MemoryRouter>,
    );

    const buttons = screen.getAllByRole('button').filter((btn) =>
      /Standard|Dynamic|Training/.test(btn.textContent || ''),
    );
    expect(buttons).toHaveLength(3);
    expect(buttons[0].textContent).toContain('Standard');
    expect(buttons[1].textContent).toContain('Dynamic');
    expect(buttons[1].textContent).not.toContain('Dynamic Weekly');
    expect(buttons[2].textContent).toContain('Training');
  });
});
