export type PreviewTileImage = HTMLImageElement | null;
const MAX_VIEWED_TILES = 63;

export const previewTileReferrerPolicy = (satellite: boolean): ReferrerPolicy =>
  satellite ? 'no-referrer' : 'strict-origin-when-cross-origin';

/** Keep decoded, viewed tiles in memory for the current release and record view. */
export function createPreviewTileCache() {
  const tiles = new Map<string, HTMLImageElement>();
  let scope: string | undefined;
  let generation = 0;
  function clear() {
    generation++;
    tiles.clear();
  }
  function useScope(next: string | undefined) {
    if (scope !== next) { clear(); scope = next; }
  }
  async function prepare(urls: readonly string[], satellite: boolean, signal: AbortSignal): Promise<PreviewTileImage[]> {
    const started = generation;
    const controller = new AbortController();
    const cancel = () => controller.abort();
    signal.addEventListener('abort', cancel, { once: true });
    if (signal.aborted) cancel();
    const timeout = setTimeout(cancel, 6_000);
    try {
      return await Promise.all(urls.map(async url => {
        if (controller.signal.aborted) return null;
        const cached = tiles.get(url);
        if (cached) { tiles.delete(url); tiles.set(url, cached); return cached; }
        const image = new Image();
        image.alt = '';
        image.referrerPolicy = previewTileReferrerPolicy(satellite);
        const discard = () => image.removeAttribute('src');
        controller.signal.addEventListener('abort', discard, { once: true });
        try {
          image.src = url;
          await image.decode();
          if (controller.signal.aborted) return null;
          if (scope && started === generation) {
            tiles.set(url, image);
            if (tiles.size > MAX_VIEWED_TILES) tiles.delete(tiles.keys().next().value!);
          }
          return image;
        } catch { return null; }
        finally { controller.signal.removeEventListener('abort', discard); }
      }));
    } finally {
      clearTimeout(timeout);
      signal.removeEventListener('abort', cancel);
    }
  }
  return { useScope, clear, prepare };
}
