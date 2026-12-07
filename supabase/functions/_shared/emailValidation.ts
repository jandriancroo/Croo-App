// Pure email helpers shared by the browser (user management) and user-service.
// No Deno or browser imports.

const INVISIBLE = /[\u200B-\u200D\u2060\uFEFF\u00A0]/g;

/** Strip invisible characters, trim, lowercase. Gmail dots and +tags are kept. */
export function normalizeEmail(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(INVISIBLE, '').trim().toLowerCase();
}

const TYPO_DOMAINS: Record<string, string> = {
  'gmial.com': 'gmail.com', 'gmal.com': 'gmail.com', 'gmai.com': 'gmail.com', 'gnail.com': 'gmail.com',
  'gmail.co': 'gmail.com', 'gmail.con': 'gmail.com',
  'icloud.con': 'icloud.com', 'iclould.com': 'icloud.com', 'iclou.com': 'icloud.com', 'icoud.com': 'icloud.com',
  'yahooo.com': 'yahoo.com', 'yaho.com': 'yahoo.com', 'yahoo.con': 'yahoo.com',
  'hotmial.com': 'hotmail.com', 'hotmal.com': 'hotmail.com', 'hotmail.con': 'hotmail.com',
  'outlok.com': 'outlook.com', 'outlook.con': 'outlook.com',
};

const FORMAT = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export interface EmailCheck {
  email: string;
  valid: boolean;
  /** Full corrected address when the domain is a known typo, else null. */
  typoSuggestion: string | null;
}

export function validateEmail(raw: unknown): EmailCheck {
  const email = normalizeEmail(raw);
  const valid = email.length <= 254 && FORMAT.test(email);
  let typoSuggestion: string | null = null;
  if (valid) {
    const at = email.lastIndexOf('@');
    const fix = TYPO_DOMAINS[email.slice(at + 1)];
    if (fix) typoSuggestion = `${email.slice(0, at)}@${fix}`;
  }
  return { email, valid, typoSuggestion };
}
