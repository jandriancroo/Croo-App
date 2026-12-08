import { describe, expect, it } from 'vitest';
import {
  KB_IMAGE_DEFAULTS,
  formatKbImageTitle,
  insertKbImageBlock,
  kbImageLineAt,
  moveKbImageLine,
  parseKbImageOptions,
  setKbImageOptions,
} from './kbImageLayout';
import { kbImagePaths } from './knowledgeBase';

const image = (name = 'one', title?: string) => `![${name}](kb-images:article/${name}.png${title ? ` "${title}"` : ''})`;

describe('Knowledge Base image option parsing', () => {
  it('leaves legacy images without layout options', () => {
    expect(parseKbImageOptions()).toEqual({ explicit: false });
    expect(parseKbImageOptions('caption only')).toEqual({ explicit: false });
    expect(kbImagePaths(image('one', 'size=medium align=right'))).toEqual(['article/one.png']);
  });

  it('accepts only whitelisted sizes and sides, case-insensitively', () => {
    for (const size of ['small', 'medium', 'full']) {
      expect(parseKbImageOptions(`SIZE=${size.toUpperCase()}`)).toEqual({ size, explicit: true });
    }
    for (const align of ['left', 'center', 'right', 'auto']) {
      expect(parseKbImageOptions(`ALIGN=${align.toUpperCase()}`)).toEqual({ align, explicit: true });
    }
    expect(parseKbImageOptions('size=huge align=diagonal')).toEqual({ explicit: false });
    expect(parseKbImageOptions('size=small align=right size=full')).toEqual({ size: 'full', align: 'right', explicit: true });
  });

  it('ignores hostile, malformed, unicode, and overlong titles as options', () => {
    for (const title of ['\"><script>alert(1)</script>', 'onerror=alert(1)', 'size=småll', 'size=small\nalign=right', 'x'.repeat(81), 'size=small '.padEnd(100, 'x')]) {
      const parsed = parseKbImageOptions(title);
      expect(parsed.size).toBeUndefined();
      expect(parsed.align).toBeUndefined();
      expect(parsed.explicit).toBe(false);
    }
  });

  it('formats fixed values and preserves unrelated tokens', () => {
    expect(formatKbImageTitle(KB_IMAGE_DEFAULTS, 'caption=yes size=huge')).toBe('size=medium align=right caption=yes');
  });
});

describe('Knowledge Base image source edits', () => {
  it('changes only the selected image title and writes both explicit options', () => {
    const body = `Before\n\n${image('one', 'caption=yes')}\n\n${image('two', 'size=full align=center')}\n\nAfter`;
    const lineStart = body.indexOf(image('one', 'caption=yes'));
    const next = setKbImageOptions(body, lineStart, { size: 'small' });
    expect(next).toContain(image('one', 'size=small align=right caption=yes'));
    expect(next).toContain(image('two', 'size=full align=center'));
    expect(next.startsWith('Before\n\n')).toBe(true);
    expect(next.endsWith('\n\nAfter')).toBe(true);
  });

  it('ignores images inside backtick and tilde fences', () => {
    for (const fence of ['```', '~~~']) {
      const body = `${fence}md\n${image()}\n${fence}`;
      expect(kbImageLineAt(body, body.indexOf('!['))).toBeNull();
      expect(setKbImageOptions(body, body.indexOf('!['), { size: 'small' })).toBe(body);
    }
  });

  it('inserts at a line start with blank lines on both sides', () => {
    const body = 'First line\ncontinued\n\nLast';
    expect(insertKbImageBlock(body, 4, image())).toBe(`\n\n${image()}\n\nFirst line\ncontinued\n\nLast`.trimStart());
    expect(insertKbImageBlock(body, body.length, image())).toBe(`First line\ncontinued\n\nLast\n\n${image()}`);
    expect(insertKbImageBlock('', 0, image())).toBe(image());
  });

  it('moves up and down across top-level blocks, with no movement past the ends', () => {
    const body = `# Heading\n\nIntro\n\n${image()}\n\n- one\n- two\n\nLast`;
    const start = body.indexOf(image());
    const up = moveKbImageLine(body, start, 'up');
    expect(up.indexOf(image())).toBeLessThan(up.indexOf('Intro'));
    expect(up).toContain('# Heading');
    const down = moveKbImageLine(body, start, 'down');
    expect(down.indexOf(image())).toBeGreaterThan(down.indexOf('- two'));
    expect(moveKbImageLine(image(), 0, 'up')).toBe(image());
    expect(moveKbImageLine(image(), 0, 'down')).toBe(image());
  });

  it('keeps fenced blocks atomic when moving', () => {
    const body = `${image()}\n\n\`\`\`md\nfirst\n\nsecond\n\`\`\`\n\nAfter`;
    const next = moveKbImageLine(body, 0, 'down');
    expect(next.indexOf(image())).toBeGreaterThan(next.indexOf('```md\nfirst\n\nsecond\n```'));
    expect(next).toContain('```md\nfirst\n\nsecond\n```');
  });

  it('cuts an inline image out of its paragraph before moving it', () => {
    const body = `Before ${image()} after\n\nNext`;
    const next = moveKbImageLine(body, 0, 'down');
    expect(next.indexOf('Before')).toBeLessThan(next.indexOf(image()));
    expect(next.indexOf('after')).toBeLessThan(next.indexOf(image()));
    expect(next.indexOf(image())).toBeLessThan(next.indexOf('Next'));
    expect(next).not.toContain(`Before ${image()} after`);
  });

  it('moves an existing image to an explicit drop slot', () => {
    const body = `${image()}\n\nMiddle\n\nLast`;
    const next = moveKbImageLine(body, 0, { offset: body.length });
    expect(next.endsWith(image())).toBe(true);
    expect(next.indexOf('Middle')).toBeLessThan(next.indexOf(image()));
  });
});
