import { ArrowUpRight } from "lucide-react";
import ContactCta from "@/components/landing/contact-cta";
import { GuillocheQuiet } from "@/components/landing/guilloche-art";
import { HypercertsMark } from "@/components/wordmark";

const GUARANTEES = [
  {
    num: "01",
    title: "You own your account",
    body: "Your profile and work live in an open repository you control. Certified runs a free account server backed by Hypercerts Foundation — and you can move to another server anytime.",
    link: { label: "About Hypercerts Foundation", href: "https://hypercerts.org/" },
  },
  {
    num: "02",
    title: "Open records, not a gatekeeper",
    body: "Anyone can publish work. Credibility comes from endorsements, evaluations, and funding receipts issued by organizations you already trust — anchored to their own accounts and verified domains.",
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
 * Mineral-teal Protocol & Foundation Dossier band: mirrors the deep
 * mineral-teal Certified plate on hypercerts.org Section 05, uniting our three
 * verifiable infrastructure guarantees with the institutional handoff to
 * hypercerts.org for funders and platforms.
 */
export default function OrganizationsStrip() {
  return (
    <section className="lp-band" aria-labelledby="lp-band-title">
      <div className="lp-band__seal">
        <GuillocheQuiet />
      </div>
      <div className="lp-section__inner lp-band__inner">
        <div className="lp-band__bridge">
          <div className="lp-band__copy">
            <span className="lp-eyebrow lp-band__eyebrow">
              <HypercertsMark size={14} className="lp-band__mark" />
              Hypercerts Foundation · Open infrastructure
            </span>
            <h2 id="lp-band-title" className="lp-h2 lp-band__title">
              Built so you don&apos;t have to trust us.
            </h2>
            <p className="lp-band__lede">
              &ldquo;Certified&rdquo; is the name of our accounts and workspace, not a certification
              scheme. Hypercerts is the open protocol underneath — maintained by the nonprofit
              Hypercerts Foundation. Funding work or building a platform? Explore case studies,
              diligence workflows, and integration guides on hypercerts.org.
            </p>
          </div>
          <div className="lp-band__actions">
            <a
              href="https://hypercerts.org/"
              target="_blank"
              rel="noopener noreferrer"
              className="lp-btn lp-band__cta"
            >
              Visit hypercerts.org
              <ArrowUpRight size={15} strokeWidth={1.75} aria-hidden />
              <span className="visually-hidden"> (opens in a new tab)</span>
            </a>
            <a
              href="https://docs.hypercerts.org/"
              target="_blank"
              rel="noopener noreferrer"
              className="lp-band__secondary"
            >
              Developer docs
              <ArrowUpRight size={14} strokeWidth={1.75} aria-hidden />
              <span className="visually-hidden"> (opens in a new tab)</span>
            </a>
            <ContactCta className="lp-band__secondary">
              Get in touch
              <ArrowUpRight size={14} strokeWidth={1.75} aria-hidden />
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
                <ArrowUpRight size={13} strokeWidth={1.75} aria-hidden />
                <span className="visually-hidden"> (opens in a new tab)</span>
              </a>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
