import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { KbArticleEditor } from './KbArticleEditor';
import type { KbDraft } from '@/lib/knowledgeBase';

const mocks = vi.hoisted(() => ({ signed: vi.fn(), upload: vi.fn(), save: vi.fn(), toastError: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    storage: { from: () => ({ createSignedUrls: mocks.signed, upload: mocks.upload }) },
    from: vi.fn(),
  },
}));
vi.mock('@/lib/knowledgeBase', async importOriginal => {
  const real = await importOriginal<typeof import('@/lib/knowledgeBase')>();
  return { ...real, saveKbArticle: mocks.save };
});
vi.mock('sonner', () => ({ toast: { error: mocks.toastError, success: vi.fn() } }));

const initialDraft = (body: string): KbDraft => ({
  id: 'article-id', title: 'Guide', slug: 'guide', body, status: 'draft', categoryIds: [], tagIds: [], isNew: false,
});
const image = (name = 'one', title?: string) => `![${name}](kb-images:article-id/${name}.png${title ? ` "${title}"` : ''})`;
const file = (name = 'screen.png', type = 'image/png') => new File(['image'], name, { type });

function mount(body: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><KbArticleEditor initial={initialDraft(body)} categories={[]} tags={[]} userId="fixture-user" onClose={vi.fn()} /></QueryClientProvider>);
}
function bodyInput() { return screen.getByLabelText('Article body (Markdown)') as HTMLTextAreaElement; }
function selectAt(offset: number) {
  const input = bodyInput();
  input.setSelectionRange(offset, offset);
  fireEvent.select(input);
}
function dropData(files: File[] = [], draggedOffset?: number) {
  const values = new Map<string, string>();
  if (draggedOffset !== undefined) values.set('application/x-kb-image-offset', String(draggedOffset));
  return {
    types: files.length ? ['Files'] : ['application/x-kb-image-offset'],
    files,
    getData: (type: string) => values.get(type) || '',
    setData: (type: string, value: string) => values.set(type, value),
    dropEffect: '', effectAllowed: '',
  };
}

beforeEach(() => {
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { callback(0); return 1; });
  vi.stubGlobal('crypto', { randomUUID: () => 'fixed-uuid' });
  mocks.signed.mockReset();
  mocks.upload.mockReset();
  mocks.save.mockReset();
  mocks.toastError.mockReset();
  mocks.signed.mockImplementation(async (paths: string[]) => ({ data: paths.map(path => ({ path, signedUrl: `https://signed.test/${path}`, error: null })), error: null }));
  mocks.upload.mockResolvedValue({ error: null });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Knowledge Base editor image layout', () => {
  it('opens the toolbar from the caret and rewrites only that image title', async () => {
    const body = `Intro\n\n${image('one')}\n\n${image('two', 'size=full align=center')}\n\nAfter`;
    mount(body);
    selectAt(body.indexOf(image('one')));
    expect(screen.getByLabelText('Image layout controls')).toBeInTheDocument();
    fireEvent.click(screen.getByText('S'));
    expect(bodyInput().value).toContain(image('one', 'size=small align=right'));
    expect(bodyInput().value).toContain(image('two', 'size=full align=center'));
    expect(bodyInput().value.startsWith('Intro\n\n')).toBe(true);
    expect(bodyInput().value.endsWith('\n\nAfter')).toBe(true);
    fireEvent.click(screen.getByText('Alternate'));
    expect(bodyInput().value).toContain(image('one', 'size=small align=auto'));
  });

  it('opens the toolbar from a preview image click and changes size and side', async () => {
    mount(image('one', 'size=medium align=right'));
    fireEvent.click(await screen.findByAltText('one'));
    expect(screen.getByLabelText('Image layout controls')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Full'));
    fireEvent.click(screen.getByText('Center'));
    expect(bodyInput().value).toBe(image('one', 'size=full align=center'));
  });

  it('edits the right line when an image inside an adjacent-line row is clicked', async () => {
    const body = `Intro\n\n${image('one', 'size=small align=right')}\n${image('two', 'size=small align=right')}\n\nAfter`;
    mount(body);
    fireEvent.click(await screen.findByAltText('two'));
    fireEvent.click(screen.getByText('Full'));
    expect(bodyInput().value).toBe(`Intro\n\n${image('one', 'size=small align=right')}\n${image('two', 'size=full align=right')}\n\nAfter`);
  });

  it('moves up and down and restores the prior layout with Undo', async () => {
    const body = `First\n\n${image()}\n\nLast`;
    mount(body);
    selectAt(body.indexOf(image()));
    fireEvent.click(screen.getByRole('button', { name: 'Move up' }));
    expect(bodyInput().value.indexOf(image())).toBeLessThan(bodyInput().value.indexOf('First'));
    fireEvent.click(screen.getByRole('button', { name: 'Move down' }));
    expect(bodyInput().value.indexOf('First')).toBeLessThan(bodyInput().value.indexOf(image()));
    fireEvent.click(screen.getByRole('button', { name: 'Undo layout change' }));
    expect(bodyInput().value.indexOf(image())).toBeLessThan(bodyInput().value.indexOf('First'));
  });

  it('uploads with the existing path scheme and inserts medium/right with blank lines', async () => {
    mount('Before\n\nAfter');
    const input = bodyInput();
    input.setSelectionRange(input.value.length, input.value.length);
    fireEvent.change(screen.getByLabelText('Upload screenshot'), { target: { files: [file()] } });
    await waitFor(() => expect(mocks.upload).toHaveBeenCalledTimes(1));
    expect(mocks.upload).toHaveBeenCalledWith('article-id/fixed-uuid.png', expect.any(File), { contentType: 'image/png', upsert: false });
    await waitFor(() => expect(bodyInput().value).toContain('"size=medium align=right"'));
    expect(bodyInput().value).toBe(`Before\n\nAfter\n\n![Screenshot](kb-images:article-id/fixed-uuid.png "size=medium align=right")`);
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it('rejects SVG and files over 5 MB without uploading', async () => {
    mount('Text');
    const input = screen.getByLabelText('Upload screenshot');
    fireEvent.change(input, { target: { files: [file('bad.svg', 'image/svg+xml')] } });
    const large = file('large.png');
    Object.defineProperty(large, 'size', { value: 5 * 1024 * 1024 + 1 });
    fireEvent.change(input, { target: { files: [large] } });
    await waitFor(() => expect(mocks.toastError).toHaveBeenCalledTimes(2));
    expect(mocks.upload).not.toHaveBeenCalled();
  });

  it('drops a file on the textarea at the caret line', async () => {
    mount('Before\n\nAfter');
    selectAt(8);
    fireEvent.drop(bodyInput(), { dataTransfer: dropData([file()]), clientX: 0, clientY: 0 });
    await waitFor(() => expect(mocks.upload).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(bodyInput().value.indexOf('![Screenshot]')).toBeGreaterThan(-1));
    expect(bodyInput().value.indexOf('![Screenshot]')).toBeLessThan(bodyInput().value.indexOf('After'));
    expect(bodyInput().value).toContain('"size=medium align=right"');
  });

  it('drops a file on the preview at the indicated end slot', async () => {
    const { container } = mount('Before\n\nAfter');
    const preview = document.querySelector('.kb-article')!;
    const dataTransfer = dropData([file()]);
    fireEvent.dragOver(preview, { dataTransfer, clientY: 100 });
    expect(screen.getByTestId('kb-drop-line')).toBeInTheDocument();
    fireEvent.drop(preview, { dataTransfer, clientY: 100 });
    await waitFor(() => expect(mocks.upload).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(bodyInput().value).toContain('![Screenshot]'));
    expect(bodyInput().value.startsWith('Before\n\nAfter\n\n![Screenshot]')).toBe(true);
    expect(screen.queryByTestId('kb-drop-line')).toBeNull();
  });

  it('rejects a non-image preview drop', async () => {
    const { container } = mount('Text');
    fireEvent.drop(document.querySelector('.kb-article')!, { dataTransfer: dropData([file('note.txt', 'text/plain')]) });
    await waitFor(() => expect(mocks.toastError).toHaveBeenCalled());
    expect(mocks.upload).not.toHaveBeenCalled();
  });

  it('uploads multiple dropped files one at a time and in order', async () => {
    let finishFirst!: (value: { error: null }) => void;
    mocks.upload.mockImplementationOnce(() => new Promise(resolve => { finishFirst = resolve; })).mockResolvedValueOnce({ error: null });
    const { container } = mount('Text');
    const preview = document.querySelector('.kb-article')!;
    fireEvent.drop(preview, { dataTransfer: dropData([file('first.png')]), clientY: 100 });
    fireEvent.drop(preview, { dataTransfer: dropData([file('second.png')]), clientY: 100 });
    await waitFor(() => expect(mocks.upload).toHaveBeenCalledTimes(1));
    await act(async () => { finishFirst({ error: null }); });
    await waitFor(() => expect(mocks.upload).toHaveBeenCalledTimes(2));
    expect(mocks.upload.mock.calls[0][1]).toHaveProperty('name', 'first.png');
    expect(mocks.upload.mock.calls[1][1]).toHaveProperty('name', 'second.png');
  });

  it('drags an existing preview image to a new slot', async () => {
    const body = `${image()}\n\nMiddle\n\nLast`;
    const { container } = mount(body);
    const previewImage = await screen.findByAltText('one');
    const dataTransfer = dropData();
    fireEvent.click(previewImage);
    fireEvent.dragStart(previewImage, { dataTransfer });
    fireEvent.drop(document.querySelector('.kb-article')!, { dataTransfer, clientY: 100 });
    await waitFor(() => expect(bodyInput().value.endsWith(image())).toBe(true));
    expect(bodyInput().value.indexOf('Middle')).toBeLessThan(bodyInput().value.indexOf(image()));
    expect(bodyInput().value.indexOf('Last')).toBeLessThan(bodyInput().value.indexOf(image()));
  });

  it('keeps the phone-width preview as a fixed 390px choice', async () => {
    const { container } = mount('Text');
    fireEvent.click(screen.getByLabelText('Phone width'));
    expect(document.querySelector('.w-\\[390px\\]')).not.toBeNull();
  });
});
