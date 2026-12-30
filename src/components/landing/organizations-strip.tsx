// Landing page, section 06: what the infrastructure guarantees, with a link to
// hypercerts.org.

import { ArrowUpRight } from "@hypercerts-org/ui-react/icons";
import ContactCta from "@/components/landing/contact-cta";
import GradientField from "@/components/landing/gradient-field";
import { GuillocheQuiet } from "@/components/landing/guilloche-art";
import { HypercertsMark } from "@/components/layout/wordmark";

const GUARANTEES = [
  {
    num: "01",
    title: "You own your account",
    body: "Your profile and work live in an open repository you control. Certified runs a free account server backed by Hypercerts Foundation, and you can move to another server anytime.",
    link: { label: "About Hypercerts Foundation", href: "https://hypercerts.org/" },
  },
  {
    num: "02",
    title: "Open records, not a gatekeeper",
    body: "Anyone can publish work. Credibility comes from endorsements, evaluations, and funding receipts issued by organizations you already trust, anchored to their own accounts and verified domains.",
    link: { label: "Read the protocol docs", href: "https://docs.hypercerts.org/" },
  },
  {
    num: "03",
    title: "Open source end to end",
    body: "The app, API, organization accounts service, and open data schemas are all open source, so anyone can inspect how records, badges, and endorsements are indexed and displayed.",
    link: { label: "Inspect on GitHub", href: "https://github.com/hypercerts-org" },
  },
] as const;

/**
 * Section 06: Dark night + mineral-teal WebGL gradient plate carrying our
 * three verifiable infrastructure guarantees and institutional handoff to
 * hypercerts.org for funders and platforms.
 */
export default function OrganizationsStrip() {
  return (
    <section className="lp-frame lp-block" aria-labelledby="lp-band-title">
      <div className="lp-panel lp-grain lp-band">
        <GradientField preset="night" seed={29} speed={0.75} />
        <div className="lp-band__scrim" aria-hidden="true" />
        <div className="lp-band__seal">
          <GuillocheQuiet />
        </div>

        <div className="lp-panel-pad lp-band__inner">
          <div className="lp-band__bridge">
            <div className="lp-band__copy">
              <p className="lp-label lp-index lp-band__eyebrow">
                <span className="lp-index__num">06</span>
                <HypercertsMark size={13} className="lp-band__mark" />
                <span>Hypercerts Foundation · Open infrastructure</span>
              </p>
              <h2 id="lp-band-title" className="lp-display lp-band__title">
                Built so you don&apos;t have to trust us
              </h2>
              <p className="lp-lead lp-band__lede">
                &ldquo;Certified&rdquo; is the name of our accounts and workspace, not a
                certification scheme. Hypercerts is the open protocol underneath, maintained by the
                nonprofit Hypercerts Foundation. Funding work or building a platform? Explore case
                studies, diligence workflows, and integration guides on hypercerts.org.
              </p>
            </div>
            <div className="lp-band__actions">
              <a
                href="https://hypercerts.org/"
                target="_blank"
                rel="noopener noreferrer"
                className="lp-pill lp-pill--light lp-pill--md"
              >
                <span>Visit hypercerts.org</span>
                <ArrowUpRight size={15} strokeWidth={1.65} aria-hidden />
                <span className="visually-hidden"> (opens in a new tab)</span>
              </a>
              <a
                href="https://docs.hypercerts.org/"
                target="_blank"
                rel="noopener noreferrer"
                className="lp-pill lp-pill--outline-light lp-pill--md"
              >
                <span>Developer docs</span>
                <ArrowUpRight size={14} strokeWidth={1.65} aria-hidden />
                <span className="visually-hidden"> (opens in a new tab)</span>
              </a>
              <ContactCta className="lp-pill lp-pill--outline-light lp-pill--md">
                <span>Get in touch</span>
                <ArrowUpRight size={14} strokeWidth={1.65} aria-hidden />
              </ContactCta>
            </div>
          </div>

          <div className="lp-band__pillars">
            {GUARANTEES.map((g) => (
              <div key={g.num} className="lp-band__pillar">
                <span className="lp-band__num">{g.num}</span>
                <h3 className="lp-band__pillar-title">{g.title}</h3>
                <p className="lp-band__pillar-body">{g.body}</p>
                <a
                  href={g.link.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="lp-band__pillar-link"
                >
                  {g.link.label}
                  <ArrowUpRight size={13} strokeWidth={1.65} aria-hidden />
                  <span className="visually-hidden"> (opens in a new tab)</span>
                </a>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
