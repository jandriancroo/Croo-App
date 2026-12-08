import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { KbArticleBody } from './KbArticleBody';

const mocks = vi.hoisted(() => ({ signed: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: { storage: { from: () => ({ createSignedUrls: mocks.signed }) } },
}));

function mount(body: string, props: Partial<Parameters<typeof KbArticleBody>[0]> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(<QueryClientProvider client={client}><KbArticleBody body={body} {...props} /></QueryClientProvider>);
  return { ...view, client };
}
const markdownImage = (name: string, title?: string) => `![${name}](kb-images:article/${name}.png${title ? ` "${title}"` : ''})`;

beforeEach(() => {
  mocks.signed.mockReset();
  mocks.signed.mockImplementation(async (paths: string[]) => ({ data: paths.map(path => ({ path, signedUrl: `https://signed.test/${path}`, error: null })), error: null }));
});
afterEach(cleanup);

describe('Knowledge Base image rendering', () => {
  it('keeps the legacy image element and paragraph presentation unchanged', async () => {
    mount(`Before\n\n${markdownImage('legacy')}\n\nAfter`);
    const image = await screen.findByAltText('legacy');
    await waitFor(() => expect(image).toHaveAttribute('src', 'https://signed.test/article/legacy.png'));
    expect(image).toMatchInlineSnapshot(`
      <img
        alt="legacy"
        aria-label="Open legacy full size"
        role="button"
        src="https://signed.test/article/legacy.png"
        tabindex="0"
      />
    `);
    expect(image.parentElement).toHaveClass('mt-3', 'text-sm', 'leading-[1.6]', 'clear-both');
    expect(image.closest('.kb-block')).toBeNull();
    expect(image.closest('.kb-row')).toBeNull();
    expect(image).not.toHaveAttribute('title');
    expect(image).not.toHaveAttribute('width');
    expect(image).not.toHaveAttribute('style');
  });

  it('adds a whitelist wrapper and signed URL for an option image', async () => {
    mount(markdownImage('styled', 'SIZE=small ALIGN=left'));
    const image = await screen.findByAltText('styled');
    const block = image.closest('.kb-block');
    expect(block).toHaveAttribute('data-size', 'small');
    expect(block).toHaveAttribute('data-align', 'left');
    expect(block).not.toHaveAttribute('style');
    expect(image).toHaveAttribute('src', 'https://signed.test/article/styled.png');
    expect(image).not.toHaveAttribute('title');
    expect(image.parentElement).toHaveClass('kb-imgp');
  });

  it('signs titled images and does not refetch for text-only edits', async () => {
    const body = `First\n\n${markdownImage('one', 'size=medium align=right')}`;
    const view = mount(body);
    await screen.findByAltText('one');
    await waitFor(() => expect(mocks.signed).toHaveBeenCalledTimes(1));
    expect(mocks.signed).toHaveBeenCalledWith(['article/one.png'], 3600);
    view.rerender(<QueryClientProvider client={view.client}><KbArticleBody body={body.replace('First', 'Changed text only')} /></QueryClientProvider>);
    await waitFor(() => expect(screen.getByText('Changed text only')).toBeInTheDocument());
    expect(mocks.signed).toHaveBeenCalledTimes(1);
  });

  it('retains click-to-zoom and keyboard opening', async () => {
    mount(markdownImage('legacy'));
    const image = await screen.findByAltText('legacy');
    fireEvent.click(image);
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'legacy' })).toBeInTheDocument();
    fireEvent.keyDown(document.activeElement || document.body, { key: 'Escape' });
    fireEvent.keyDown(image, { key: 'Enter' });
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });

  it('uses the existing loading and unavailable placeholder text', async () => {
    mocks.signed.mockReturnValue(new Promise(() => {}));
    const view = mount(markdownImage('Waiting'));
    expect(await screen.findByText('Waiting (loading screenshot)')).toBeInTheDocument();
    view.unmount();
    mocks.signed.mockResolvedValue({ data: [], error: null });
    mount(markdownImage('Missing'));
    expect(await screen.findByText('Missing (screenshot unavailable)')).toBeInTheDocument();
    expect(document.querySelector('img')).toBeNull();
    expect(document.body.textContent).not.toContain('kb-images:article/Missing.png');
  });

  it('alternates auto sides continuously and excludes full images and rows', async () => {
    const body = [
      markdownImage('a', 'size=small align=auto'),
      'Text separates single images.',
      markdownImage('full', 'size=full align=auto'),
      'More text.',
      markdownImage('b', 'size=medium align=auto'),
      'Rows start here.',
      markdownImage('c', 'size=small align=auto'),
      markdownImage('d', 'size=small align=auto'),
    ].join('\n\n');
    const { container } = mount(body);
    await screen.findByAltText('d');
    await waitFor(() => expect(container.querySelectorAll('.kb-row')).toHaveLength(1));
    const blocks = Array.from(container.querySelectorAll('.kb-block'));
    expect(blocks[0]).toHaveAttribute('data-align', 'right');
    expect(blocks[1]).toHaveAttribute('data-align', 'auto');
    expect(blocks[2]).toHaveAttribute('data-align', 'left');
    expect(blocks[3]).toHaveAttribute('data-align', 'auto');
    expect(blocks[4]).toHaveAttribute('data-align', 'auto');
  });

  it.each([
    [2, [2]],
    [3, [3]],
    [4, [2, 2]],
    [5, [3, 2]],
    [6, [3, 3]],
  ])('groups a run of %i images into rows of %s', async (count, expected) => {
    const body = Array.from({ length: count }, (_, index) => markdownImage(`r${index}`, 'size=small align=right')).join('\n\n');
    const { container } = mount(body);
    await screen.findByAltText(`r${count - 1}`);
    await waitFor(() => expect(container.querySelectorAll('.kb-row').length).toBe(expected.length));
    expect(Array.from(container.querySelectorAll('.kb-row')).map(row => row.children.length)).toEqual(expected);
  });

  it('breaks rows at text and never pulls legacy images into a row', async () => {
    const body = [markdownImage('a', 'size=small align=right'), markdownImage('b', 'size=small align=right'), 'Text breaks the run', markdownImage('c', 'size=small align=right'), markdownImage('legacy'), markdownImage('d', 'size=small align=right')].join('\n\n');
    const { container } = mount(body);
    await screen.findByAltText('legacy');
    await waitFor(() => expect(container.querySelectorAll('.kb-row')).toHaveLength(1));
    expect(container.querySelector('.kb-row')).toHaveTextContent('');
    expect(container.querySelector('.kb-row')?.children).toHaveLength(2);
    expect(screen.getByAltText('legacy').closest('.kb-row')).toBeNull();
    expect(screen.getByAltText('c').closest('.kb-row')).toBeNull();
    expect(screen.getByAltText('d').closest('.kb-row')).toBeNull();
  });

  it('forms a row of 2 from option images on adjacent lines', async () => {
    const body = `${markdownImage('a', 'size=small align=center')}\n${markdownImage('b', 'size=small align=center')}`;
    const { container } = mount(body, { editable: true });
    await screen.findByAltText('b');
    await waitFor(() => expect(container.querySelectorAll('.kb-row')).toHaveLength(1));
    expect(container.querySelector('.kb-row')?.children).toHaveLength(2);
    expect(screen.getByAltText('a')).toHaveAttribute('data-kb-offset', '0');
    expect(screen.getByAltText('b')).toHaveAttribute('data-kb-offset', String(body.indexOf(markdownImage('b', 'size=small align=center'))));
    const row = container.querySelector('.kb-row')!;
    expect(row).toHaveAttribute('data-kb-start', '0');
    expect(row).toHaveAttribute('data-kb-end', String(body.length));
    expect(row.outerHTML).not.toMatch(/style=|\son\w+=/);
  });

  it('joins an adjacent-line pair and a blank-line image into one row of 3', async () => {
    const body = `${markdownImage('a', 'size=small align=right')}\n${markdownImage('b', 'size=small align=right')}\n\n${markdownImage('c', 'size=small align=right')}`;
    const { container } = mount(body);
    await screen.findByAltText('c');
    await waitFor(() => expect(container.querySelectorAll('.kb-row')).toHaveLength(1));
    expect(container.querySelector('.kb-row')?.children).toHaveLength(3);
  });

  it('keeps adjacent lines out of a row when text sits between them', async () => {
    const body = `${markdownImage('a', 'size=small align=right')}\nSome words\n${markdownImage('b', 'size=small align=right')}`;
    const { container } = mount(body);
    await screen.findByAltText('b');
    expect(container.querySelectorAll('.kb-row')).toHaveLength(0);
  });

  it('never pulls an adjacent legacy image into a row', async () => {
    const body = `${markdownImage('legacy')}\n${markdownImage('b', 'size=small align=right')}`;
    const { container } = mount(body);
    await screen.findByAltText('b');
    expect(container.querySelectorAll('.kb-row')).toHaveLength(0);
    expect(screen.getByAltText('legacy').closest('.kb-block')).toBeNull();
  });

  it('never turns hostile titles or body text into HTML, style, or event attributes', async () => {
    const hostileTitle = 'size=small align=right onerror=alert(1) ><script>alert(1)</script>';
    const body = `${markdownImage('safe', hostileTitle)}\n\n<script>alert(1)</script>\n\n![External](https://example.com/x.png "onerror=alert(1)")`;
    const { container } = mount(body);
    const image = await screen.findByAltText('safe');
    expect(image.closest('.kb-block')).toHaveAttribute('data-size', 'small');
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('[onerror]')).toBeNull();
    expect(image).not.toHaveAttribute('title');
    expect(image).not.toHaveAttribute('style');
    const external = screen.getByAltText('External');
    expect(external).toHaveAttribute('src', 'https://example.com/x.png');
    expect(external).toHaveAttribute('title', 'onerror=alert(1)');
    expect(external.closest('.kb-block')).toBeNull();
  });

  it('marks tall blocks and supplies intrinsic aspect ratios to row items', async () => {
    mount([markdownImage('a', 'size=small align=right'), markdownImage('b', 'size=small align=left')].join('\n\n'));
    const first = await screen.findByAltText('a');
    const second = screen.getByAltText('b');
    Object.defineProperties(first, { naturalWidth: { value: 400 }, naturalHeight: { value: 800 } });
    Object.defineProperties(second, { naturalWidth: { value: 600 }, naturalHeight: { value: 300 } });
    fireEvent.load(first);
    fireEvent.load(second);
    expect(first.closest('.kb-block')).toHaveAttribute('data-tall');
    expect(first.closest('.kb-block')).toHaveStyle('--kb-ar: 0.5');
    expect(second.closest('.kb-block')).toHaveStyle('--kb-ar: 2');
  });

  it('does not mistake external images or empty drag data for a private image at offset zero', async () => {
    const onSelectImage = vi.fn();
    const onDropAt = vi.fn();
    const { container } = mount('![External](https://example.com/x.png)', { editable: true, onSelectImage, onDropAt });
    fireEvent.click(await screen.findByAltText('External'));
    expect(onSelectImage).not.toHaveBeenCalled();
    fireEvent.drop(container.querySelector('.kb-article')!, {
      dataTransfer: { types: ['application/x-kb-image-offset'], files: [], getData: () => '', dropEffect: '' },
    });
    expect(onDropAt).not.toHaveBeenCalled();
  });

  it('marks editor offsets and the selected image without changing viewer behavior', async () => {
    const onSelectImage = vi.fn();
    const { container } = mount(markdownImage('edit', 'size=medium align=right'), { editable: true, selectedOffset: 0, onSelectImage });
    const image = await screen.findByAltText('edit');
    expect(image).toHaveAttribute('data-kb-offset', '0');
    expect(image).toHaveAttribute('draggable', 'true');
    expect(container.querySelector('[data-kb-selected]')).not.toBeNull();
    expect(container.querySelector('[data-kb-start]')).toHaveAttribute('data-kb-start', '0');
    fireEvent.click(image);
    expect(onSelectImage).toHaveBeenCalledWith(0);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
