import type { Element, ElementContent, Root, RootContent } from 'hast';

export const KB_IMAGE_RE = /!\[([^\]]*)\]\(kb-images:([^\s)"]+)(?:\s+"([^"]*)")?\s*\)/;
export const KB_IMAGE_DEFAULTS = { size: 'medium', align: 'right' } as const;

export type KbImageSize = 'small' | 'medium' | 'full';
export type KbImageAlign = 'left' | 'center' | 'right' | 'auto';
export interface KbImageOptions {
  size?: KbImageSize;
  align?: KbImageAlign;
  explicit: boolean;
}
export interface KbImageLine {
  lineStart: number;
  lineEnd: number;
  offset: number;
  match: RegExpExecArray;
  options: KbImageOptions;
}
export interface KbImageRehypeOptions {
  urls: Record<string, string>;
  pending: boolean;
  editable?: boolean;
  selectedOffset?: number | null;
}

const SIZES = new Set<KbImageSize>(['small', 'medium', 'full']);
const ALIGNS = new Set<KbImageAlign>(['left', 'center', 'right', 'auto']);
const PARAGRAPH_CLASSES = ['mt-3', 'text-sm', 'leading-[1.6]'];

export function parseKbImageOptions(title?: string): KbImageOptions {
  const result: KbImageOptions = { explicit: false };
  if (!title || title.length > 80) return result;
  for (const token of title.split(' ').filter(Boolean)) {
    const match = /^([a-z]+)=([a-z]+)$/i.exec(token);
    if (!match) continue;
    const key = match[1].toLowerCase();
    const value = match[2].toLowerCase();
    if (key === 'size' && SIZES.has(value as KbImageSize)) {
      result.size = value as KbImageSize;
      result.explicit = true;
    } else if (key === 'align' && ALIGNS.has(value as KbImageAlign)) {
      result.align = value as KbImageAlign;
      result.explicit = true;
    }
  }
  return result;
}

export function formatKbImageTitle(
  options: { size?: KbImageSize; align?: KbImageAlign },
  existingTitle?: string,
): string {
  const tokens: string[] = [];
  if (options.size && SIZES.has(options.size)) tokens.push(`size=${options.size}`);
  if (options.align && ALIGNS.has(options.align)) tokens.push(`align=${options.align}`);
  if (existingTitle) {
    for (const token of existingTitle.split(' ').filter(Boolean)) {
      const key = /^([a-z]+)=/i.exec(token)?.[1]?.toLowerCase();
      if (key !== 'size' && key !== 'align') tokens.push(token);
    }
  }
  return tokens.join(' ');
}

interface SourceLine {
  start: number;
  end: number;
  next: number;
  text: string;
  fenced: boolean;
}

function sourceLines(body: string): SourceLine[] {
  const lines: SourceLine[] = [];
  let start = 0;
  let fence: { character: string; length: number } | null = null;
  while (start <= body.length) {
    const newline = body.indexOf('\n', start);
    const end = newline === -1 ? body.length : newline;
    const next = newline === -1 ? body.length + 1 : newline + 1;
    const text = body.slice(start, end).replace(/\r$/, '');
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(text);
    const fenced = !!fence;
    if (marker) {
      const character = marker[1][0];
      if (!fence) fence = { character, length: marker[1].length };
      else if (character === fence.character && marker[1].length >= fence.length) fence = null;
    }
    lines.push({ start, end, next, text, fenced: fenced || !!fence && marker?.[1][0] === fence.character });
    if (newline === -1) break;
    start = next;
  }
  return lines;
}

export function kbImageLineAt(body: string, offset: number): KbImageLine | null {
  const lines = sourceLines(body);
  const safeOffset = Math.max(0, Math.min(offset, body.length));
  const line = lines.find((item, index) =>
    safeOffset >= item.start && (safeOffset < item.next || index === lines.length - 1 && safeOffset === item.end));
  if (!line || line.fenced) return null;
  const regex = new RegExp(KB_IMAGE_RE.source, 'g');
  const matches = Array.from(line.text.matchAll(regex));
  if (!matches.length) return null;
  const localOffset = safeOffset - line.start;
  const match = matches.find(item => localOffset >= item.index && localOffset <= item.index + item[0].length) || matches[0];
  return {
    lineStart: line.start,
    lineEnd: line.end,
    offset: line.start + match.index,
    match,
    options: parseKbImageOptions(match[3]),
  };
}

export function setKbImageOptions(
  body: string,
  lineStart: number,
  patch: { size?: KbImageSize; align?: KbImageAlign },
): string {
  const image = kbImageLineAt(body, lineStart);
  if (!image || image.lineStart !== lineStart) return body;
  const current = image.options;
  const title = formatKbImageTitle({
    size: patch.size || current.size || KB_IMAGE_DEFAULTS.size,
    align: patch.align || current.align || KB_IMAGE_DEFAULTS.align,
  }, image.match[3]);
  const replacement = `![${image.match[1]}](kb-images:${image.match[2]} "${title}")`;
  return body.slice(0, image.offset) + replacement + body.slice(image.offset + image.match[0].length);
}

export function insertKbImageBlock(body: string, offset: number, markdown: string): string {
  const safeOffset = Math.max(0, Math.min(offset, body.length));
  const previousNewline = body.lastIndexOf('\n', Math.max(0, safeOffset - 1));
  const start = safeOffset === body.length || safeOffset > 0 && previousNewline === safeOffset - 1
    ? safeOffset
    : previousNewline + 1;
  const block = markdown.trim();
  const before = body.slice(0, start);
  const after = body.slice(start);
  const beforeGap = !before ? '' : /\n\n$/.test(before) ? '' : /\n$/.test(before) ? '\n' : '\n\n';
  const afterGap = !after ? '' : /^\n\n/.test(after) ? '' : /^\n/.test(after) ? '\n' : '\n\n';
  return before + beforeGap + block + afterGap + after;
}

interface TextBlock {
  start: number;
  end: number;
}

function topLevelBlocks(body: string): TextBlock[] {
  const blocks: TextBlock[] = [];
  let current: TextBlock | null = null;
  for (const line of sourceLines(body)) {
    if (!line.fenced && !line.text.trim()) {
      if (current) blocks.push(current);
      current = null;
      continue;
    }
    if (!current) current = { start: line.start, end: line.end };
    else current.end = line.end;
  }
  if (current) blocks.push(current);
  return blocks;
}

function afterBlock(body: string, block: TextBlock): number {
  if (block.end >= body.length) return body.length;
  const newline = body.indexOf('\n', block.end);
  return newline === -1 ? body.length : newline + 1;
}

export function moveKbImageLine(
  body: string,
  lineStart: number,
  destination: 'up' | 'down' | { offset: number },
): string {
  const image = kbImageLineAt(body, lineStart);
  if (!image || image.lineStart !== lineStart) return body;
  const markdown = image.match[0];
  const imageEnd = image.offset + markdown.length;
  const linePrefix = body.slice(image.lineStart, image.offset);
  const lineSuffix = body.slice(imageEnd, image.lineEnd);
  const splitInlineParagraph = !!(linePrefix.trim() && lineSuffix.trim());
  const left = body.slice(0, image.offset).replace(/\n{3,}$/, '\n\n');
  const right = body.slice(imageEnd).replace(/^\n{3,}/, '\n\n');
  const cleaned = left + (splitInlineParagraph ? '\n\n' : '') + right;
  const cleanedOffset = left.length;
  const blocks = topLevelBlocks(cleaned).filter(block => bodySliceNonBlank(cleaned, block));
  let insertionOffset: number | null = null;

  if (destination === 'up') {
    const previous = blocks.filter(block => block.end <= cleanedOffset).at(-1);
    if (previous) insertionOffset = previous.start;
  } else if (destination === 'down') {
    const next = blocks.find(block => block.start >= cleanedOffset);
    if (next) insertionOffset = afterBlock(cleaned, next);
  } else {
    const rawOffset = Math.max(0, Math.min(destination.offset, body.length));
    const mappedOffset = rawOffset <= image.offset
      ? rawOffset
      : cleaned.length - (body.length - rawOffset);
    const target = mappedOffset >= cleaned.length ? undefined : blocks.find(block => mappedOffset <= block.end);
    insertionOffset = target ? target.start : cleaned.length;
  }

  if (insertionOffset === null) return body;
  return insertKbImageBlock(cleaned, insertionOffset, markdown);
}

function bodySliceNonBlank(body: string, block: TextBlock): boolean {
  return !!body.slice(block.start, block.end).trim();
}

interface ImageInfo {
  options: KbImageOptions;
  offset?: number;
}

function properties(node: Element): Record<string, unknown> {
  if (!node.properties) node.properties = {};
  return node.properties as Record<string, unknown>;
}

function setClasses(node: Element, extra: string[]): void {
  properties(node).className = [...PARAGRAPH_CLASSES, ...extra];
}

function offsetOf(node: Element): number | undefined {
  return node.position?.start.offset;
}

function endOffsetOf(node: Element): number | undefined {
  return node.position?.end.offset;
}

/**
 * Resolves private screenshots and adds whitelist-only layout attributes.
 * The input Markdown is never rewritten, so hast offsets remain saved-body offsets.
 */
export function rehypeKbImages(options: KbImageRehypeOptions) {
  return (tree: Root): void => {
    const imageInfo = new WeakMap<Element, ImageInfo>();
    const blockInfo = new WeakMap<Element, { info: ImageInfo; inRow: boolean }>();
    const handled = new WeakSet<Element>();

    const resolve = (parent: Root | Element): void => {
      for (let index = 0; index < parent.children.length; index += 1) {
        const node = parent.children[index];
        if (node.type !== 'element') continue;
        const props = properties(node);
        if (node.tagName === 'img' && typeof props.src === 'string' && props.src.startsWith('kb-images:')) {
          const path = props.src.slice('kb-images:'.length);
          const info: ImageInfo = { options: parseKbImageOptions(props.title as string | undefined), offset: offsetOf(node) };
          const alt = typeof props.alt === 'string' ? props.alt : '';
          const signedUrl = options.urls[path];
          delete props.title;
          let resolved = node;
          if (signedUrl) {
            props.src = signedUrl;
          } else {
            resolved = {
              type: 'element',
              tagName: 'em',
              properties: {},
              children: [{ type: 'text', value: `${alt || 'Screenshot'} (${options.pending ? 'loading screenshot' : 'screenshot unavailable'})` }],
              position: node.position,
            };
            parent.children[index] = resolved as ElementContent & RootContent;
          }
          imageInfo.set(resolved, info);
          if (options.editable && info.offset !== undefined) properties(resolved)['data-kb-offset'] = info.offset;
        } else {
          resolve(node);
        }
      }
    };
    resolve(tree);

    const makeBlock = (child: Element, info: ImageInfo, inRow = false): Element => {
      const block: Element = {
        type: 'element',
        tagName: 'span',
        properties: {
          className: ['kb-block'],
          'data-size': info.options.size,
          'data-align': info.options.align,
        },
        children: [],
        position: child.position,
      };
      blockInfo.set(block, { info, inRow });
      if (options.editable && info.offset === options.selectedOffset) {
        properties(block)['data-kb-selected'] = true;
        properties(child).draggable = true;
      }
      return block;
    };

    const imageOnlyParagraph = (node: RootContent): { paragraph: Element; child: Element; info: ImageInfo } | null => {
      if (node.type !== 'element' || node.tagName !== 'p') return null;
      const meaningful = node.children.filter(child => child.type !== 'text' || !!child.value.trim());
      if (meaningful.length !== 1 || meaningful[0].type !== 'element') return null;
      const child = meaningful[0];
      const info = imageInfo.get(child);
      return info ? { paragraph: node, child, info } : null;
    };

    const convertParagraph = (item: { paragraph: Element; child: Element; info: ImageInfo }): Element => {
      handled.add(item.child);
      if (!item.info.options.explicit) {
        setClasses(item.paragraph, ['clear-both']);
        if (options.editable && item.info.offset === options.selectedOffset) {
          properties(item.child)['data-kb-selected'] = true;
          properties(item.child).draggable = true;
        }
        return item.paragraph;
      }
      setClasses(item.paragraph, ['kb-imgp']);
      const block = makeBlock(item.child, item.info);
      block.children = [item.paragraph];
      return block;
    };

    // An image-only paragraph holding 2+ signed images that all carry options
    // (adjacent lines, no blank line) splits into one paragraph per image so it
    // joins the same row run. Positions come from each image, so offsets still
    // point at the original saved line.
    const splitChildren: RootContent[] = [];
    for (const node of tree.children) {
      if (node.type === 'element' && node.tagName === 'p') {
        const meaningful = node.children.filter(child => child.type !== 'text' || !!child.value.trim());
        const allRowImages =
          meaningful.length >= 2 &&
          meaningful.every(
            child => child.type === 'element' && child.tagName === 'img' && !!imageInfo.get(child)?.options.explicit,
          );
        if (allRowImages) {
          for (const child of meaningful as Element[]) {
            splitChildren.push({ type: 'element', tagName: 'p', properties: {}, children: [child], position: child.position });
          }
          continue;
        }
      }
      splitChildren.push(node);
    }
    tree.children = splitChildren;

    const converted = tree.children.map(node => {
      const paragraph = imageOnlyParagraph(node);
      return paragraph ? { original: node, paragraph, converted: convertParagraph(paragraph) } : { original: node };
    });
    const output: RootContent[] = [];
    let index = 0;
    while (index < converted.length) {
      const current = converted[index];
      if (!current.paragraph?.info.options.explicit) {
        output.push(current.converted || current.original);
        index += 1;
        continue;
      }
      const run: { converted: Element; position: Element['position'] }[] = [];
      let cursor = index;
      let lastExplicit = index;
      while (cursor < converted.length) {
        const entry = converted[cursor];
        if (entry.paragraph?.info.options.explicit) {
          run.push({ converted: entry.converted!, position: entry.original.position });
          lastExplicit = cursor;
          cursor += 1;
        } else if (entry.original.type === 'text' && !entry.original.value.trim()) cursor += 1;
        else break;
      }
      if (run.length === 1) {
        output.push(run[0].converted);
        index += 1;
        continue;
      }
      let runIndex = 0;
      while (runIndex < run.length) {
        const remaining = run.length - runIndex;
        const count = remaining === 4 ? 2 : Math.min(3, remaining);
        const members = run.slice(runIndex, runIndex + count);
        for (const member of members) {
          const old = blockInfo.get(member.converted);
          if (old) blockInfo.set(member.converted, { ...old, inRow: true });
        }
        output.push({
          type: 'element',
          tagName: 'span',
          properties: { className: ['kb-row'] },
          children: members.map(member => member.converted),
          position: { start: members[0].position!.start, end: members[members.length - 1].position!.end },
        });
        runIndex += count;
      }
      index = lastExplicit + 1;
    }
    tree.children = output;

    // Images embedded in other elements still get safe, explicit layout wrappers.
    const wrapEmbedded = (parent: Root | Element): void => {
      for (let index = 0; index < parent.children.length; index += 1) {
        const node = parent.children[index];
        if (node.type !== 'element') continue;
        const info = imageInfo.get(node);
        if (info?.options.explicit && !handled.has(node)) {
          const block = makeBlock(node, info);
          block.children = [node];
          parent.children[index] = block as ElementContent & RootContent;
          handled.add(node);
        } else if (!blockInfo.has(node)) wrapEmbedded(node);
      }
    };
    wrapEmbedded(tree);

    if (options.editable) {
      for (const node of tree.children) {
        if (node.type !== 'element') continue;
        const start = offsetOf(node);
        const end = endOffsetOf(node);
        if (start !== undefined) properties(node)['data-kb-start'] = start;
        if (end !== undefined) properties(node)['data-kb-end'] = end;
      }
    }

    let nextAuto: 'right' | 'left' = 'right';
    const alternate = (node: Root | Element, inRow = false): void => {
      if (node.type === 'element') {
        const item = blockInfo.get(node);
        if (item && !inRow && item.info.options.align === 'auto' && item.info.options.size !== 'full') {
          properties(node)['data-align'] = nextAuto;
          nextAuto = nextAuto === 'right' ? 'left' : 'right';
        }
        if (node.properties?.className && String(node.properties.className).includes('kb-row')) inRow = true;
      }
      if ('children' in node) for (const child of node.children) if (child.type === 'element') alternate(child, inRow);
    };
    alternate(tree);
  };
}
