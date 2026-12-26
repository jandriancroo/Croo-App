import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { DataTileBuilder } from './DataTileBuilder';

const base = () => ({
  faceMetrics: [['sales_today', 'sales_pace'], [], [], []] as any,
  setFaceMetrics: vi.fn(), faceTitles: ['Daily', '', '', ''], setFaceTitles: vi.fn(),
  numFaces: 2, setNumFaces: vi.fn(), activeFace: 0, setActiveFace: vi.fn(),
  accentColor: 'primary', onAccentColor: vi.fn(),
});

describe('DataTileBuilder', () => {
  it('removes a small number without touching the hero', () => {
    const p = base();
    render(<DataTileBuilder {...p} />);
    fireEvent.click(screen.getByLabelText(/Remove Pace/i));
    expect(p.setFaceMetrics).toHaveBeenCalledWith([['sales_today'], [], [], []]);
  });
  it('shows Add hero on an empty face and adds faces up to 4', () => {
    const p = { ...base(), activeFace: 1 };
    render(<DataTileBuilder {...p} />);
    expect(screen.getByText('Add hero')).toBeTruthy();
    fireEvent.click(screen.getByText('Face'));
    expect(p.setNumFaces).toHaveBeenCalledWith(3);
  });
});
