import type React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { FailedPhotoNotice } from './FailedPhotoNotice';

vi.mock('@/components/PhotoPickerButton', () => ({
  PhotoPickerButton: ({ children, onFileSelected }: { children: React.ReactNode; onFileSelected: (f: File) => void }) => (
    <div onClick={() => onFileSelected(new File(['x'], 'retake.jpg', { type: 'image/jpeg' }))}>{children}</div>
  ),
}));

describe('FailedPhotoNotice', () => {
  it('shows the failed photo marked Not uploaded with Retry, Retake and Remove', () => {
    const onRetry = vi.fn();
    const onRetake = vi.fn();
    const onRemove = vi.fn();
    render(<FailedPhotoNotice photo={{ url: 'blob:failed' }} uploading={false} onRetry={onRetry} onRetake={onRetake} onRemove={onRemove} />);
    expect(screen.getByText('Not uploaded')).toBeTruthy();
    expect((screen.getByAltText('Photo that did not upload') as HTMLImageElement).getAttribute('src')).toBe('blob:failed');
    fireEvent.click(screen.getByText('Retry'));
    expect(onRetry).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText('Retake'));
    expect(onRetake).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText('Remove this photo'));
    expect(onRemove).toHaveBeenCalledTimes(1);
  });

  it('disables Retry while an upload is running and names the multi-photo slot', () => {
    render(<FailedPhotoNotice photo={{ url: 'blob:failed', photoIndex: 1 }} uploading onRetry={() => {}} onRetake={() => {}} onRemove={() => {}} />);
    expect((screen.getByText('Uploading…') as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/photo 2/)).toBeTruthy();
  });
});
