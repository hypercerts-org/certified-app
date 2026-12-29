// The player for an embedded YouTube or Vimeo video, on record pages and in the
// rich text editor.

/** What the player may do. It can't send this page elsewhere, submit forms or start downloads. */
const SANDBOX =
  "allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox";

/** `url` must have passed `isAllowedEmbedHost`. */
export function VideoEmbed({ url, title }: { url: string; title: string }) {
  return (
    <iframe
      src={url}
      title={title}
      loading="lazy"
      sandbox={SANDBOX}
      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
      allowFullScreen
      referrerPolicy="origin"
    />
  );
}
