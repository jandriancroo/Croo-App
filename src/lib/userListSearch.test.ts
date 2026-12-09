import { describe, expect, it } from 'vitest';
import { userMatchesSearch } from './userListSearch';

const alex = { full_name: 'Alex Carter', nickname: 'Al', email: 'alex.carter@example.com' };
const bianca = { full_name: 'Bianca Flores', nickname: null, email: 'bflores@example.com' };

describe('userMatchesSearch', () => {
  it('blank query matches everyone', () => {
    expect(userMatchesSearch(alex, '')).toBe(true);
    expect(userMatchesSearch(alex, '   ')).toBe(true);
  });
  it('matches full name, case-insensitive', () => {
    expect(userMatchesSearch(alex, 'ALEX')).toBe(true);
    expect(userMatchesSearch(bianca, 'alex')).toBe(false);
  });
  it('matches nickname', () => {
    expect(userMatchesSearch(alex, 'al')).toBe(true);
  });
  it('matches email / username', () => {
    expect(userMatchesSearch(bianca, 'BFLORES@')).toBe(true);
  });
  it('every word must match (first + last name)', () => {
    expect(userMatchesSearch(bianca, 'flores bianca')).toBe(true);
    expect(userMatchesSearch(bianca, 'bianca carter')).toBe(false);
  });
});
