import { describe, it, expect, vi, beforeEach } from 'vitest';

const inserted: any[] = [];
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: () => ({ insert: (row: any) => { inserted.push(row); return Promise.resolve({ error: null }); } }),
  },
}));

import {
  __resetClientErrorLog, installClientErrorLog, logClientEvent, scrubText, setClientErrorLogUser, MAX_ROWS_PER_SESSION,
} from './clientErrorLog';

const JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.sig_abc-123';

describe('client error log (Andy piggyback scrub)', () => {
  beforeEach(() => { inserted.length = 0; __resetClientErrorLog(); setClientErrorLogUser('user-1'); });

  it('a thrown error with ?access_token in the URL never reaches the saved row', () => {
    const stop = installClientErrorLog();
    const err = new Error('Load failed https://croohq.com/auth/callback?access_token=abc&x=1#refresh_token=def');
    err.stack = 'Error: boom\n    at f (https://croohq.com/assets/index-X.js?access_token=abc:10:5)';
    window.dispatchEvent(new ErrorEvent('error', {
      message: err.message, error: err, filename: 'https://croohq.com/dashboard?access_token=abc#frag',
    }));
    stop();
    expect(inserted).toHaveLength(1);
    const row = JSON.stringify(inserted[0]);
    expect(row).not.toContain('access_token=abc');
    expect(row).not.toContain('abc&');
    expect(row).not.toContain('def');
    expect(row).not.toContain('#frag');
    expect(inserted[0].tag).toBe('client_js_error');
    expect(inserted[0].payload.source).toBe('https://croohq.com/dashboard');
    expect(inserted[0].payload.build).toBeTruthy();
    expect(['native', 'pwa', 'web']).toContain(inserted[0].payload.shell);
  });

  it('scrubs JWTs, Bearer headers, apikeys, PINs and punch codes', () => {
    const out = scrubText('token ' + JWT + ' Authorization: Bearer ' + JWT + ' apikey=sb_secret_1 {"pin":"4321","punch_code":"9876"} refresh_token: rt_1');
    expect(out).not.toContain('eyJ');
    expect(out).not.toContain('sb_secret_1');
    expect(out).not.toContain('4321');
    expect(out).not.toContain('9876');
    expect(out).not.toContain('rt_1');
    expect(out).toContain('Bearer [redacted]');
  });

  it('caps message and stack at about 2 KB', () => {
    logClientEvent('js_error', { message: 'x'.repeat(10_000), stack: 'y'.repeat(10_000) });
    expect(inserted[0].payload.message.length).toBeLessThanOrEqual(2001);
    expect(inserted[0].payload.stack.length).toBeLessThanOrEqual(2001);
  });

  it('throttles to 20 rows per session and dedupes the same message', () => {
    for (let i = 0; i < 50; i++) logClientEvent('js_error', { message: 'err ' + i });
    expect(inserted).toHaveLength(MAX_ROWS_PER_SESSION);
    inserted.length = 0; __resetClientErrorLog(); setClientErrorLogUser('user-1');
    logClientEvent('js_error', { message: 'same' });
    logClientEvent('js_error', { message: 'same' });
    expect(inserted).toHaveLength(1);
  });

  it('logs nothing when signed out (insert needs a signed-in user)', () => {
    setClientErrorLogUser(null);
    expect(logClientEvent('js_error', { message: 'x' })).toBe(false);
    expect(inserted).toHaveLength(0);
  });

  it('stuck pointer event carries route (no query), build and shell', () => {
    window.history.pushState({}, '', '/schedule?week=2026-12-14#x');
    logClientEvent('stuck_pointer_cleared', { message: 'body pointer-events:none cleared', trigger: 'route' });
    expect(inserted[0].tag).toBe('client_stuck_pointer_cleared');
    expect(inserted[0].payload.route).toBe('/schedule');
    expect(inserted[0].payload.trigger).toBe('route');
  });
});
