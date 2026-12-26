import { beforeEach, describe, expect, it, vi } from 'vitest';

async function fresh() {
  vi.resetModules();
  return await import('./postLoginRedirect');
}

describe('email link return after sign-in', () => {
  beforeEach(() => sessionStorage.clear());

  it('returns the linked page, keeping query and hash', async () => {
    const m = await fresh();
    m.rememberPostLoginRedirect('/billing?location=abc#top');
    expect(m.takePostLoginRedirect()).toBe('/billing?location=abc#top');
  });

  it('gives the same linked page to every sign-in navigation in one page load', async () => {
    const m = await fresh();
    m.rememberPostLoginRedirect('/messages');
    expect(m.takePostLoginRedirect()).toBe('/messages');
    expect(m.takePostLoginRedirect()).toBe('/messages');
    expect(sessionStorage.getItem('croo.postLoginRedirect')).toBeNull();
  });

  it('falls back to nothing when no link was opened', async () => {
    const m = await fresh();
    expect(m.takePostLoginRedirect()).toBeNull();
  });

  it.each(['https://evil.example', '//evil.example', '/auth', '/auth?x=1', '/', 'javascript:alert(1)'])(
    'ignores unsafe or pointless path %s', async (path) => {
      const m = await fresh();
      m.rememberPostLoginRedirect(path);
      expect(m.takePostLoginRedirect()).toBeNull();
    },
  );

  it('does not reuse a saved link on the next sign-in page load', async () => {
    const first = await fresh();
    first.rememberPostLoginRedirect('/certifications');
    expect(first.takePostLoginRedirect()).toBe('/certifications');
    const next = await fresh();
    expect(next.takePostLoginRedirect()).toBeNull();
  });
});
