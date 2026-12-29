// Archival cover plate for projects without an uploaded cover image.
// Deterministically pairs 5 subtle paper palettes with 4 engraved geometric
// motifs so adjacent image-less cards feel curated and distinct.

const PALETTE_COUNT = 5;
const MOTIF_COUNT = 4;

/** FNV-1a 32-bit hash for deterministic SSR-safe palette & motif selection. */
export function hashSeed(seed: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** First displayable letter/digit from a project title, uppercased. */
function getCoverMonogram(title: string): string {
  const match = title.trim().match(/[\p{L}\p{N}]/u);
  return match ? match[0].toUpperCase() : "P";
}

function getCoverVariant(seed: string): { palette: number; motif: number } {
  const hash = hashSeed(seed || "certified");
  return {
    palette: hash % PALETTE_COUNT,
    motif: Math.floor(hash / PALETTE_COUNT) % MOTIF_COUNT,
  };
}

function CoverMotif({ motif }: { motif: number }) {
  switch (motif) {
    case 1:
      // Meridian arcs sweeping from bottom-right
      return (
        <svg
          className="project-cover-motif"
          viewBox="0 0 240 160"
          fill="none"
          stroke="currentColor"
          strokeWidth="0.85"
          aria-hidden
        >
          <circle cx="215" cy="145" r="46" />
          <circle cx="215" cy="145" r="76" />
          <circle cx="215" cy="145" r="106" />
          <circle cx="215" cy="145" r="136" />
          <path d="M 65 145 L 235 145 M 215 10 L 215 155" strokeDasharray="2 4" />
          <circle cx="139" cy="145" r="2.2" fill="currentColor" />
          <circle cx="215" cy="69" r="2.2" fill="currentColor" />
        </svg>
      );
    case 2:
      // Topographic contour waves
      return (
        <svg
          className="project-cover-motif project-cover-motif--wide"
          viewBox="0 0 320 180"
          fill="none"
          stroke="currentColor"
          strokeWidth="0.85"
          aria-hidden
        >
          <path d="M -10 135 C 60 95, 130 155, 210 110 C 260 82, 295 95, 330 70" />
          <path d="M -10 150 C 65 112, 135 170, 218 124 C 268 96, 300 110, 330 88" />
          <path d="M -10 118 C 55 78, 125 138, 202 94 C 254 64, 290 78, 330 52" />
          <path d="M 30 98 C 95 62, 150 116, 224 72 C 268 46, 298 56, 330 34" />
          <path d="M 85 74 C 145 44, 185 88, 250 48 C 282 28, 308 36, 330 18" />
        </svg>
      );
    case 3:
      // Orbital botanical seal
      return (
        <svg
          className="project-cover-motif"
          viewBox="0 0 200 200"
          fill="none"
          stroke="currentColor"
          strokeWidth="0.8"
          aria-hidden
        >
          <circle cx="100" cy="100" r="76" strokeDasharray="3 4" />
          <circle cx="100" cy="100" r="54" />
          <ellipse cx="100" cy="100" rx="82" ry="30" transform="rotate(0 100 100)" />
          <ellipse cx="100" cy="100" rx="82" ry="30" transform="rotate(60 100 100)" />
          <ellipse cx="100" cy="100" rx="82" ry="30" transform="rotate(120 100 100)" />
          <circle cx="100" cy="100" r="14" />
        </svg>
      );
    default:
      // Guilloché rosette (signature Certified motif)
      return (
        <svg
          className="project-cover-motif"
          viewBox="0 0 200 200"
          fill="none"
          stroke="currentColor"
          strokeWidth="0.85"
          aria-hidden
        >
          <circle cx="100" cy="100" r="30" />
          <circle cx="100" cy="100" r="48" />
          <circle cx="100" cy="100" r="66" />
          <circle cx="100" cy="100" r="84" />
          <ellipse cx="100" cy="100" rx="84" ry="36" transform="rotate(30 100 100)" />
          <ellipse cx="100" cy="100" rx="84" ry="36" transform="rotate(-30 100 100)" />
        </svg>
      );
  }
}

/** Deterministic archival cover plate shown when a project has no cover photo. */
export function ProjectCoverFallback({
  title,
  seed,
  label = "Certified project",
}: {
  title: string;
  /** Stable identifier (project AT-URI) used to pick a deterministic palette & motif. */
  seed: string;
  label?: string;
}) {
  const { palette, motif } = getCoverVariant(seed);
  const monogram = getCoverMonogram(title);

  return (
    <span className="project-cover-plate" data-palette={palette} aria-hidden>
      <CoverMotif motif={motif} />
      <span className="project-cover-monogram">{monogram}</span>
      <span className="project-cover-stamp">{label}</span>
    </span>
  );
}
