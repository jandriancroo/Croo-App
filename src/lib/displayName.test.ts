import { describe, expect, it } from 'vitest';
import { resolveDisplayName, resolveFirstName } from './displayName';

describe('display name fallback', () => {
  const all = { nickname: 'Jo', fullName: 'Jordan Andrian', metadataFullName: 'Meta Name', email: 'j@x.com' };
  it('uses nickname first', () => {
    expect(resolveFirstName(all)).toBe('Jo');
    expect(resolveDisplayName(all)).toBe('Jo Andrian');
  });
  it('then profile full name', () => {
    expect(resolveFirstName({ ...all, nickname: '' })).toBe('Jordan');
    expect(resolveDisplayName({ ...all, nickname: null })).toBe('Jordan Andrian');
  });
  it('then sign-up full name', () => {
    expect(resolveDisplayName({ metadataFullName: 'Meta Name', email: 'j@x.com', fullName: '  ' })).toBe('Meta Name');
    expect(resolveFirstName({ metadataFullName: 'Meta Name', email: 'j@x.com' })).toBe('Meta');
  });
  it('then email', () => {
    expect(resolveDisplayName({ email: 'j@x.com' })).toBe('j@x.com');
    expect(resolveFirstName({ email: 'j@x.com' })).toBe('j@x.com');
  });
  it("then 'User'", () => {
    expect(resolveDisplayName({})).toBe('User');
    expect(resolveFirstName({ nickname: ' ', email: null })).toBe('User');
  });
});
