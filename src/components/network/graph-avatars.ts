// Canvas nodes have no DOM visibility of their own. Request only avatars being drawn.
export function createAvatarCache(redraw: () => void) {
  const images = new Map<string, HTMLImageElement>();
  const retried = new Set<string>();
  const timers = new Set<number>();
  // Eight per five seconds leaves room under the proxy's 120/min for other images.
  let remaining = 8;

  function later(ms: number, run: () => void) {
    const timer = window.setTimeout(() => {
      timers.delete(timer);
      run();
      redraw();
    }, ms);
    timers.add(timer);
  }

  return {
    get(url: string) {
      const cached = images.get(url);
      if (cached) return cached.complete && cached.naturalWidth > 0 ? cached : null;
      if (images.size >= 500) return null;
      const proxy = url.startsWith("/api/image?");
      if (proxy) {
        if (!remaining) return null;
        if (remaining === 8)
          later(5000, () => {
            remaining = 8;
          });
        remaining--;
      } else if (!/^https:\/\/cdn\.bsky\.app\/img\//i.test(url)) return null;

      const image = new Image();
      images.set(url, image);
      image.decoding = "async";
      image.referrerPolicy = "no-referrer";
      image.onload = redraw;
      // Image errors have no HTTP status. Give proxy failures one retry after
      // the rate-limit window, and only if the node is still visible.
      if (proxy && !retried.has(url)) {
        image.onerror = () => {
          retried.add(url);
          later(60_000, () => {
            images.delete(url);
          });
        };
      }
      image.src = url;
      return null;
    },
    clear() {
      for (const timer of timers) window.clearTimeout(timer);
      for (const image of images.values()) image.onload = image.onerror = null;
      images.clear();
      timers.clear();
      retried.clear();
      remaining = 8;
    },
  };
}
