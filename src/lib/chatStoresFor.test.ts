import { describe, it, expect } from 'vitest';
import { chatStoresFor } from './chatScope';

describe('chatStoresFor', () => {
  const mine = ['a', 'b', 'c'];
  it('stays on the current store when everyone is there', () => {
    expect(chatStoresFor([['a'], ['a', 'b', 'c']], mine, 'a', true)).toEqual(['a']);
  });
  it('adds only the stores needed to cover everyone', () => {
    expect(chatStoresFor([['a'], ['b', 'c'], ['c']], mine, 'a', true).sort()).toEqual(['a', 'c']);
  });
  it('moves to the other store when nobody is at the current one', () => {
    expect(chatStoresFor([['b']], mine, 'a', true)).toEqual(['b']);
  });
  it('keeps every shared store on a one-to-one chat', () => {
    expect(chatStoresFor([['b', 'c', 'x']], mine, 'a', false)).toEqual(['b', 'c']);
  });
});
