import { Fragment } from "react";
import ContactCta from "@/components/landing/contact-cta";

// Also feeds the FAQPage JSON-LD in src/app/welcome/page.tsx.
export const FAQ_ITEMS = [
  {
    question: "Is this like 'Sign in with Google'?",
    answer:
      "The convenience is the same: one account that works across apps. The difference is who holds it. A Google account lives at Google; your Certified account belongs to you, with your record and supporters attached, and no company can lock you out of it.",
  },
  {
    question: "What if I already have an account on a partner app?",
    answer:
      "On supported apps you can connect Certified to the account you already have. From then on, the work you do there is saved to your record. It doesn't matter where you first signed up: it's the same account, and it works everywhere.",
  },
  {
    question: "What is AT Protocol?",
    answer:
      "An open, decentralized network for building social applications. Identities are user-owned: your account and data belong to you, work across apps, and can move between providers. Bluesky runs on it, and so does Certified.",
  },
  {
    question: "Can I use my Bluesky account?",
    answer:
      "Yes. Certified is built on AT Protocol, the same open network behind Bluesky, so you can sign in with any AT Protocol account, including your Bluesky handle. A Certified account is just one home among many in that ecosystem.",
  },
  {
    question: "What does it cost?",
    answer:
      "Nothing. Accounts are free for people and organizations. Funders and platforms can integrate with the open network directly, without asking us and without paying.\n\nWe're happy to support any integration. Only hands-on help is a paid service: get in touch.",
  },
  {
    question: "Is Certified only for environmental work?",
    answer:
      "No. Our founding community works in ecological regeneration — that's why many early profiles are land and climate projects — but accounts, records, and endorsements work the same way for any impact domain: open-source software, journalism, science, community events, and more.",
  },
  {
    question: "What happens if Certified disappears?",
    answer:
      "Your account lives on open standards and open-source software, operated by the Hypercerts Foundation. You can move it to another provider at any time, and everything you've published stays verifiable. The network doesn't depend on one organization's survival.",
  },
];

/** "get in touch" in an answer becomes the contact link. */
function withContactLinks(text: string) {
  const parts = text.split("get in touch");
  return parts.map((part, i) => (
    <Fragment key={i}>
      {i > 0 && <ContactCta className="lp-faq__cta">get in touch</ContactCta>}
      {part}
    </Fragment>
  ));
}

export default function FaqSection() {
  return (
    <section id="faq" className="lp-section" aria-labelledby="lp-faq-title">
      <div className="lp-section__inner">
        <header className="lp-section__header lp-section__header--centerblock">
          <span className="lp-eyebrow">Common questions</span>
          <h2 id="lp-faq-title" className="lp-h2">
            Frequently asked questions
          </h2>
        </header>
        <div className="lp-faq">
          {FAQ_ITEMS.map((item) => (
            <details key={item.question} className="lp-faq__item">
              <summary className="lp-faq__btn">
                <h3 className="lp-faq__q">{item.question}</h3>
                <svg
                  className="lp-faq__icon"
                  width="18"
                  height="18"
                  viewBox="0 0 18 18"
                  fill="none"
                  aria-hidden="true"
                >
                  <line x1="2" y1="9" x2="16" y2="9" stroke="currentColor" strokeWidth="1.5" />
                  <line
                    className="lp-faq__icon-v"
                    x1="9"
                    y1="2"
                    x2="9"
                    y2="16"
                    stroke="currentColor"
                    strokeWidth="1.5"
                  />
                </svg>
              </summary>
              <div className="lp-faq__answer-inner">
                {item.answer.split("\n\n").map((paragraph) => (
                  <p key={paragraph}>{withContactLinks(paragraph)}</p>
                ))}
              </div>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
