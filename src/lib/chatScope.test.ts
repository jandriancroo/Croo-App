import { describe, expect, it } from 'vitest';
import { chatStores, storeTag } from './chatScope';

const s = (id: string, org: string) => ({ id, name: id, organization_id: org });
const all = [s('b', 'o1'), s('a', 'o1'), s('z', 'o2')];

describe('chat location scope', () => {
  it('lists only the current organization, by name', () => {
    expect(chatStores(all, all[0]).map((x) => x.id)).toEqual(['a', 'b']);
    expect(chatStores(all, all[2]).map((x) => x.id)).toEqual(['z']);
    expect(chatStores(all, null)).toEqual([]);
  });
  it('tags one store, some, or all, and nothing for single-store viewers', () => {
    const three = [s('a', 'o'), s('b', 'o'), s('c', 'o')];
    expect(storeTag(['a'], three)).toBe('a');
    expect(storeTag(['a', 'b', 'elsewhere'], three)).toBe('2 stores');
    expect(storeTag(['a', 'b', 'c'], three)).toBe('All stores');
    expect(storeTag(['a'], [three[0]])).toBeNull();
  });
});
