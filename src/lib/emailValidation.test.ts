import { describe, it, expect } from 'vitest';
import { normalizeEmail, validateEmail } from '../../supabase/functions/_shared/emailValidation';

describe('emailValidation', () => {
  it('strips invisible characters, trims and lowercases', () => {
    expect(normalizeEmail('\u200B Jane.Doe+Work@Gmail.com\uFEFF\u00A0')).toBe('jane.doe+work@gmail.com');
  });
  it('keeps gmail dots and plus tags', () => {
    expect(validateEmail('a.b+c@gmail.com')).toEqual({ email: 'a.b+c@gmail.com', valid: true, typoSuggestion: null });
  });
  it('rejects bad format', () => {
    expect(validateEmail('nope').valid).toBe(false);
    expect(validateEmail('a@b').valid).toBe(false);
    expect(validateEmail('a b@c.com').valid).toBe(false);
  });
  it('suggests a fix for typo domains', () => {
    expect(validateEmail('sam@gmial.com').typoSuggestion).toBe('sam@gmail.com');
    expect(validateEmail('sam@gmail.con').typoSuggestion).toBe('sam@gmail.com');
    expect(validateEmail('sam@icoud.com').typoSuggestion).toBe('sam@icloud.com');
    expect(validateEmail('sam@yahooo.com').typoSuggestion).toBe('sam@yahoo.com');
    expect(validateEmail('sam@hotmial.com').typoSuggestion).toBe('sam@hotmail.com');
    expect(validateEmail('sam@outlok.com').typoSuggestion).toBe('sam@outlook.com');
  });
});
