import { describe, expect, it } from 'vitest';
import {
  autoFillSplit, evenSplit, fromServerSplits, fromTenths, splitAfterStoreChange, splitError, splitTotalTenths, toRpcSplits, toTenths,
} from './salarySplit';

const pcts = (rows: { percentage: string }[]) => rows.map((r) => r.percentage);

describe('salary split math', () => {
  it('tenths parsing: at most 1 decimal, no negatives or text', () => {
    expect(toTenths('33.3')).toBe(333);
    expect(toTenths('50')).toBe(500);
    expect(toTenths('100')).toBe(1000);
    expect(toTenths('0.1')).toBe(1);
    expect(toTenths('33.33')).toBeNull();
    expect(toTenths('-5')).toBeNull();
    expect(toTenths('')).toBeNull();
    expect(toTenths('abc')).toBeNull();
    expect(fromTenths(333)).toBe('33.3');
    expect(fromTenths(500)).toBe('50');
  });

  it('even split default: last store takes what is left, always exactly 100', () => {
    expect(pcts(evenSplit(['a']))).toEqual(['100']);
    expect(pcts(evenSplit(['a', 'b']))).toEqual(['50', '50']);
    expect(pcts(evenSplit(['a', 'b', 'c']))).toEqual(['33.3', '33.3', '33.4']);
    expect(pcts(evenSplit(['a', 'b', 'c', 'd']))).toEqual(['25', '25', '25', '25']);
    expect(pcts(evenSplit(['a', 'b', 'c', 'd', 'e', 'f', 'g']))).toEqual(['14.2', '14.2', '14.2', '14.2', '14.2', '14.2', '14.8']);
    for (let n = 1; n <= 12; n++) expect(splitTotalTenths(evenSplit(Array.from({ length: n }, (_, i) => `s${i}`)))).toBe(1000);
    expect(evenSplit([])).toEqual([]);
  });

  it('typing one store auto-fills the others with the rest, last one takes the remainder', () => {
    const three = evenSplit(['a', 'b', 'c']);
    expect(pcts(autoFillSplit(three, 'a', '50'))).toEqual(['50', '25', '25']);
    expect(pcts(autoFillSplit(three, 'a', '40.5'))).toEqual(['40.5', '29.7', '29.8']);
    expect(pcts(autoFillSplit(three, 'c', '10'))).toEqual(['45', '45', '10']); // edited last store: the one before it takes the remainder
    expect(pcts(autoFillSplit(three, 'b', '100'))).toEqual(['0', '100', '0']);
    expect(pcts(autoFillSplit(evenSplit(['a', 'b']), 'a', '66.6'))).toEqual(['66.6', '33.4']);
    for (const v of ['0.1', '12.3', '33.3', '99.9', '57']) expect(splitTotalTenths(autoFillSplit(three, 'b', v))).toBe(1000);
  });

  it('half-typed or impossible values leave the other stores alone', () => {
    const three = evenSplit(['a', 'b', 'c']);
    expect(pcts(autoFillSplit(three, 'a', ''))).toEqual(['', '33.3', '33.4']);
    expect(pcts(autoFillSplit(three, 'a', '4.'))).toEqual(['4.', '33.3', '33.4']);
    expect(pcts(autoFillSplit(three, 'a', '120'))).toEqual(['120', '33.3', '33.4']);
    expect(pcts(autoFillSplit(three, 'a', '33.33'))).toEqual(['33.33', '33.3', '33.4']);
    expect(pcts(autoFillSplit(evenSplit(['a']), 'a', '80'))).toEqual(['80']); // one store: nothing to fill
  });

  it('validation: exactly 100, every store above 0, 1 decimal, no duplicates', () => {
    expect(splitError(evenSplit(['a', 'b', 'c']))).toBeNull();
    expect(splitError([{ location_id: 'a', percentage: '100' }])).toBeNull();
    expect(splitError([])).toMatch(/at least one store/);
    expect(splitError([{ location_id: 'a', percentage: '33.3' }, { location_id: 'b', percentage: '33.3' }, { location_id: 'c', percentage: '33.3' }]))
      .toBe('Shares must add up to exactly 100% (now 99.9%)');
    expect(splitError([{ location_id: 'a', percentage: '60' }, { location_id: 'b', percentage: '50' }])).toMatch(/now 110%/);
    expect(splitError([{ location_id: 'a', percentage: '100' }, { location_id: 'b', percentage: '0' }])).toMatch(/more than 0%/);
    expect(splitError([{ location_id: 'a', percentage: '33.33' }, { location_id: 'b', percentage: '66.67' }])).toMatch(/1 decimal/);
    expect(splitError([{ location_id: 'a', percentage: '50.' }, { location_id: 'b', percentage: '50' }])).toMatch(/1 decimal/);
    expect(splitError([{ location_id: 'a', percentage: '' }, { location_id: 'b', percentage: '100' }])).toMatch(/1 decimal/);
    expect(splitError([{ location_id: 'a', percentage: '50' }, { location_id: 'a', percentage: '50' }])).toMatch(/only be listed once/);
    expect(splitError(autoFillSplit(evenSplit(['a', 'b']), 'a', '100'))).toMatch(/more than 0%/);
  });

  it('RPC payload and server rows round-trip exactly', () => {
    expect(toRpcSplits(evenSplit(['a', 'b', 'c']))).toEqual([
      { location_id: 'a', percentage: 33.3 }, { location_id: 'b', percentage: 33.3 }, { location_id: 'c', percentage: 33.4 },
    ]);
    expect(fromServerSplits([{ location_id: 'a', percentage: '33.30' }, { location_id: 'b', percentage: 66.7 }]))
      .toEqual([{ location_id: 'a', percentage: '33.3' }, { location_id: 'b', percentage: '66.7' }]);
  });

  it('store added / removed while salaried: offered split', () => {
    // added: joins the split, everyone re-divided evenly
    expect(splitAfterStoreChange(['a', 'b'], ['c'], [], ['a', 'b', 'c'])).toEqual(evenSplit(['a', 'b', 'c']));
    // removed: drops out, the rest re-divided
    expect(splitAfterStoreChange(['a', 'b', 'c'], [], ['c'], ['a', 'b'])).toEqual(evenSplit(['a', 'b']));
    // the only split store removed: even over the stores they keep
    expect(splitAfterStoreChange(['a'], [], ['a'], ['b', 'c'])).toEqual(evenSplit(['b', 'c']));
    // removed and added together
    expect(splitAfterStoreChange(['a', 'b'], ['d'], ['b'], ['a', 'd'])).toEqual(evenSplit(['a', 'd']));
  });
});
