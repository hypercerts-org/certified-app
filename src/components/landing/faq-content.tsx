// Landing page: the frequently asked questions.

import { Fragment } from "react";
import ContactCta from "@/components/landing/contact-cta";
import LpArrow from "@/components/landing/lp-arrow";
import { IntentLink } from "@/components/ui/intent-link";

// Also feeds the FAQPage JSON-LD in src/app/welcome/page.tsx.
export const FAQ_ITEMS = [
  {
    question: "I already used Ma Earth, GainForest, or Simocracy. Do I already have an account?",
    answer:
      "Yes. If you signed in on a connected app using your email, Google, or Bluesky, your account and records are already here. Click Sign in and use the exact same login so you don't create a duplicate account.",
  },
  {
    question: "Does Certified certify projects, and how is it related to Hypercerts?",
    answer:
      'Certified does not certify, grade, or vouch for projects itself. "Certified" is the name of our portable accounts and workspace, not a certification scheme. Hypercerts is the open protocol underneath, maintained by the nonprofit Hypercerts Foundation. Trust comes from funders, evaluators, and peers who issue badges and endorsements under their own accounts.',
  },
  {
    question: "Can my team manage a shared organization account?",
    answer:
      "Yes. You can create a shared organization account under Organizations in your workspace with Owner, Admin, and Member roles, so your organization's profile, projects, and endorsements stay intact as team members change.",
  },
  {
    question: "How does Certified handle fake accounts or self-dealing?",
    answer:
      "Every record, funding receipt, and badge is attributed to its author's permanent account ID and can be anchored to a verified web domain (such as @yourorg.org). Funders and apps filter by the issuers and organizations they trust rather than raw counts, and badge creators control who is allowed to award their badges so unauthorized awards are ignored.",
  },
  {
    question: "Can I use my Bluesky or existing Atmosphere account?",
    answer:
      "Yes. Certified runs on AT Protocol, the open standard behind Bluesky. You can create a new account with email or Google, or sign in directly with a Bluesky account or an account on any other AT Protocol server. Your records stay in your own account's repository.",
  },
  {
    question: "What is public vs. private?",
    answer:
      "Published profiles, projects, badges, and endorsements are stored as public, open records so any funder or app can inspect them. Organizations can set their visibility to unlisted to stay out of Certified's directory (their direct page and public records remain reachable). Your email address and sign-in credentials stay private on your account server.",
  },
  {
    question: "What does it cost, and what happens if Certified disappears?",
    answer:
      "Personal and organization accounts are free, and funders or platforms can integrate directly through our developer docs at no cost and without asking permission. If you want hands-on integration support from our team, get in touch.\n\nEverything you publish lives in an open repository tied to your permanent account ID, running on open-source software stewarded by the nonprofit Hypercerts Foundation. If Certified ever shut down, you could move your account to another server without losing your history, and other apps could keep reading your records.",
  },
];

/** Replaces inline tokens ("get in touch", "developer docs") with real links. */
function renderAnswerParagraph(text: string) {
  const parts = text.split(/(get in touch|developer docs)/g);
  return parts.map((part, i) => {
    if (part === "get in touch") {
      return (
        <ContactCta key={i} className="lp-faq__cta">
          get in touch
        </ContactCta>
      );
    }
    if (part === "developer docs") {
      return (
        <a
          key={i}
          href="https://docs.hypercerts.org/"
          target="_blank"
          rel="noopener noreferrer"
          className="lp-faq__cta"
        >
          developer docs
          <span className="visually-hidden"> (opens in a new tab)</span>
        </a>
      );
    }
    return <Fragment key={i}>{part}</Fragment>;
  });
}

export default function FaqSection() {
  return (
    <section id="faq" className="lp-frame lp-block" aria-labelledby="lp-faq-title">
      <div className="lp-panel lp-panel-pad">
        <div className="lp-split">
          <header className="lp-split__head">
            <p className="lp-label lp-index">
              <span className="lp-index__num">07</span>
              <span>Common questions</span>
            </p>
            <h2 id="lp-faq-title" className="lp-title">
              Frequently asked questions
            </h2>
            <p className="lp-split__lead">
              How accounts, connected apps, shared organizations, and open records work in practice.
            </p>
            <IntentLink href="/help" className="lp-pill lp-pill--soft lp-pill--sm">
              Visit Help &amp; FAQ <LpArrow />
            </IntentLink>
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
                    <p key={paragraph}>{renderAnswerParagraph(paragraph)}</p>
                  ))}
                </div>
              </details>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
