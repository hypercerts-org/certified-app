"use client";

// When even the root layout fails: the site's chrome and providers are gone,
// so this page brings its own <html> and self-contained styling.
export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "grid",
          placeItems: "center",
          padding: "1.5rem",
          background: "#fafaf8",
          color: "#18181b",
          fontFamily: "system-ui, -apple-system, sans-serif",
        }}
      >
        <div
          style={{
            maxWidth: "30rem",
            width: "100%",
            padding: "2rem",
            borderRadius: "6px",
            border: "1px solid rgba(24, 24, 27, 0.1)",
            background: "#ffffff",
          }}
        >
          <p
            style={{
              margin: "0 0 0.5rem",
              fontSize: "0.75rem",
              letterSpacing: "0.08em",
              textTransform: "uppercase",
              color: "#71717a",
            }}
          >
            Temporary hiccup
          </p>
          <h1 style={{ margin: "0 0 0.75rem", fontSize: "1.5rem", lineHeight: 1.2 }}>
            We couldn&apos;t load Certified right now
          </h1>
          <p
            style={{
              margin: "0 0 1.5rem",
              fontSize: "0.9375rem",
              lineHeight: 1.6,
              color: "#52525b",
            }}
          >
            Nothing was lost. This is usually a brief connection issue. Try reloading in a moment.
          </p>
          <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap" }}>
            <button
              type="button"
              onClick={() => retry()}
              style={{
                padding: "0.5rem 1rem",
                borderRadius: "4px",
                border: "none",
                background: "#18181b",
                color: "#ffffff",
                fontSize: "0.875rem",
                fontWeight: 500,
                cursor: "pointer",
              }}
            >
              Try again
            </button>
            <a
              href="/"
              style={{
                padding: "0.5rem 1rem",
                borderRadius: "4px",
                border: "1px solid rgba(24, 24, 27, 0.16)",
                color: "#18181b",
                fontSize: "0.875rem",
                textDecoration: "none",
              }}
            >
              Go home
            </a>
          </div>
        </div>
      </body>
    </html>
  );
}
