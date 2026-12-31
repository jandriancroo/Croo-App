import { describe, expect, it } from 'vitest';
import { billingLinkStore } from './billingLinkStore';

const stores = [{ id: 'store-a' }, { id: 'store-b' }];

describe('billing email link store', () => {
  it('selects the linked store when this person can bill it', () => {
    expect(billingLinkStore('store-b', stores)).toBe('store-b');
  });
  it('ignores a store that is not in this person\'s billable list', () => {
    expect(billingLinkStore('store-other', stores)).toBeNull();
  });
  it('does nothing without a location in the link', () => {
    expect(billingLinkStore(null, stores)).toBeNull();
  });
  it('waits until billable stores have loaded', () => {
    expect(billingLinkStore('store-a', [])).toBeNull();
  });
});
