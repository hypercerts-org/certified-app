// The "Get in touch" link to the Hypercerts Foundation's contact form.

import type { ReactNode } from "react";

/** Where organizations get in touch: the Hypercerts Foundation's contact form. */
const CONTACT_URL = "https://hypercerts.org/contact";

/**
 * "Get in touch": opens the Hypercerts Foundation's contact form in a new tab.
 * Styling comes from the caller (`lp-btn`, `lp-link`, `lp-faq__cta`, etc.).
 */
export default function ContactCta({
  className = "",
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <a href={CONTACT_URL} target="_blank" rel="noopener noreferrer" className={className}>
      {children}
      <span className="visually-hidden"> (opens in a new tab)</span>
    </a>
  );
}
