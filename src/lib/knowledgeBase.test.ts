import { describe, expect, it } from 'vitest';
import { highlightSegments, kbImagePaths, kbSlug, romanNumeral, validateKbImage, KB_IMAGE_MAX_BYTES } from './knowledgeBase';

describe('Knowledge Base rules', () => {
  it('allows only PNG JPEG WebP screenshots', () => {
    for (const type of ['image/png','image/jpeg','image/webp']) expect(validateKbImage({ type, size: 100 })).toBeNull();
    for (const type of ['image/svg+xml','image/gif','text/html']) expect(validateKbImage({ type, size: 100 })).not.toBeNull();
  });
  it('allows exactly 5MB but rejects anything larger', () => {
    expect(validateKbImage({ type: 'image/png', size: KB_IMAGE_MAX_BYTES })).toBeNull();
    expect(validateKbImage({ type: 'image/png', size: KB_IMAGE_MAX_BYTES + 1 })).not.toBeNull();
  });
  it('computes Roman numerals from positions, not saved category order values', () => {
    expect(Array.from({ length: 11 }, (_, i) => romanNumeral(i + 1))).toEqual(['I','II','III','IV','V','VI','VII','VIII','IX','X','XI']);
  });
  it('treats only exact mark delimiters as highlighting', () => {
    expect(highlightSegments('A <mark>count</mark> <img src=x onerror=alert(1)>')).toEqual([
      { text: 'A ', marked: false }, { text: 'count', marked: true }, { text: ' <img src=x onerror=alert(1)>', marked: false },
    ]);
  });
  it('extracts unique private storage paths only', () => {
    expect(kbImagePaths('![a](kb-images:a/b.png) ![b](kb-images:a/b.png) ![c](https://example.com/a.png)')).toEqual(['a/b.png']);
  });
  it('generates editable readable slugs', () => { expect(kbSlug('Tasks & Checklists — Café')).toBe('tasks-checklists-cafe'); });
});
