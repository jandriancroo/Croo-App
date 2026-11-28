export interface CommentGif {
  url: string;
  type: 'image/gif';
}

/** Giphy CDN URLs only; never interpret comment media as HTML. */
export function isAllowedGifUrl(value: unknown): value is string {
  if (typeof value !== 'string' || /[\s\\]/.test(value) ||
    !/^https:\/\/(i|media\d*)\.giphy\.com(?::443)?(?:[/?#]|$)/i.test(value)) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !url.port &&
      (url.hostname === 'i.giphy.com' || /^media\d*\.giphy\.com$/.test(url.hostname));
  } catch {
    return false;
  }
}

export function allowedCommentGifs(media: unknown): CommentGif[] {
  if (!Array.isArray(media)) return [];
  return media.filter((item): item is CommentGif =>
    item !== null && typeof item === 'object' && item.type === 'image/gif' && isAllowedGifUrl(item.url),
  );
}