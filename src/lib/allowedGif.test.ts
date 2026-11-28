import { describe, expect, it } from 'vitest';
import { allowedCommentGifs, isAllowedGifUrl } from './allowedGif';

describe('Giphy comment media', () => {
  it.each([
    'https://i.giphy.com/example.gif',
    'https://media.giphy.com/media/example/giphy.gif',
    'https://media0.giphy.com/example.gif',
    'https://media123.giphy.com/example.gif?test=1',
    'https://MEDIA2.GIPHY.COM/example.gif',
    'https://media2.giphy.com:443/example.gif',
  ])('accepts allowed HTTPS Giphy CDN URL %s', url => {
    expect(isAllowedGifUrl(url)).toBe(true);
  });
  it.each([
    'http://media.giphy.com/example.gif',
    'https://giphy.com/example.gif',
    'https://evil.com/example.gif',
    'https://media1.giphy.com.evil.com/example.gif',
    'https://evil.com/?url=https://media.giphy.com/example.gif',
    'https://mediaevil.giphy.com/example.gif',
    'https://media.giphy.com@evil.com/example.gif',
    'https://user@media.giphy.com/example.gif',
    'https://media.giphy.com:444/example.gif',
    'https://media.giphy.com\\@evil.com/example.gif',
    ' https://media.giphy.com/example.gif',
    'javascript:alert(1)',
    'data:image/gif;base64,R0lGODlh',
    '//media.giphy.com/example.gif',
    'https:media.giphy.com/example.gif',
    'https://media%31.giphy.com/example.gif',
    '<img src="https://media.giphy.com/example.gif">',
    '', null, undefined, 123,
  ])('rejects non-CDN or malformed URL %s', url => {
    expect(isAllowedGifUrl(url)).toBe(false);
  });
  it('drops invalid media before rendering and accepts legacy null or empty arrays', () => {
    const gif = { url: 'https://media1.giphy.com/example.gif', type: 'image/gif' };
    expect(allowedCommentGifs([gif, null, { url: 'https://evil.com/a.gif', type: 'image/gif' }, { ...gif, type: 'image' }])).toEqual([gif]);
    expect(allowedCommentGifs(null)).toEqual([]);
    expect(allowedCommentGifs([])).toEqual([]);
  });
});