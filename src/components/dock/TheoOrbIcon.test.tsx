import { render } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { TheoOrbIcon } from './TheoOrbIcon';
import type { DuoPageAction } from '@/lib/duoPageActions';

describe('TheoOrbIcon', () => {
  it('renders a non-interactive span (safe inside a Button), never a nested button', () => {
    const { container } = render(<button><TheoOrbIcon size={16} /></button>);
    expect(container.querySelectorAll('button')).toHaveLength(1);
    const orb = container.querySelector('.theo-orb-span') as HTMLElement;
    expect(orb).toBeTruthy();
    expect(orb.style.width).toBe('16px');
  });
  it('accepts a lucide-style string size and fits the DuoPageAction icon prop', () => {
    const action: DuoPageAction = { label: 'Build with Theo', icon: TheoOrbIcon, run: () => {} };
    const Icon = action.icon;
    const { container } = render(<Icon size={22} />);
    expect((container.querySelector('.theo-orb-span') as HTMLElement).style.width).toBe('22px');
  });
});
