import { Eyebrow, Heading, Text } from "@hypercerts-org/ui-react";
import { ArrowUpRight, Plus } from "lucide-react";
import { FeedbackButton } from "@/components/feedback-dialog";
import { IntentLink } from "@/components/intent-link";
import { LinkPending } from "@/components/link-pending";
import { PageHeader } from "@/components/page-title";
import { pageMetadata } from "@/lib/seo";

export const ensureStatic = "prefetch";

export const metadata = pageMetadata({
  title: "Help & FAQ",
  description:
    "Plain-language answers about Certified personal and organization accounts, projects, funding receipts, badges, and connected apps.",
  path: "/help",
});

type FaqItem = {
  question: string;
  answer: string;
};

type FaqSection = {
  id: string;
  title: string;
  items: readonly FaqItem[];
};

const FAQ_SECTIONS: readonly FaqSection[] = [
  {
    id: "basics",
    title: "Getting started",
    items: [
      {
        question: "I already used Ma Earth, GainForest, or Silvi — do I already have an account?",
        answer:
          "Yes. If you signed in on a connected app using your email, Google, or Bluesky, your account and records are already here. Click Sign in and use the exact same login — you won't create a duplicate account.",
      },
      {
        question: "What is Certified, and does it certify projects?",
        answer:
          'Certified gives individuals and organizations a single portable account for their projects, funding history, badges, and endorsements — synced across connected apps like Ma Earth, GainForest, and Silvi. "Certified" is the name of our accounts and workspace, not a certification scheme: Certified does not grade or vouch for projects itself. Hypercerts is the open protocol underneath, maintained by the nonprofit Hypercerts Foundation.',
      },
      {
        question: "How do I use my Certified account across connected apps?",
        answer:
          "You can sign in directly to connected apps like Ma Earth, GainForest, Silvi, and Simocracy with the same email, Google account, or handle — without creating separate profiles or re-entering your organization details.",
      },
      {
        question: "Can I use my Certified handle on Bluesky too?",
        answer:
          "Yes. Certified runs on AT Protocol, the open standard behind Bluesky. Your handle works anywhere AT Protocol sign-in is supported, including Bluesky. If another app asks for a password, you can create an app password or reset your password in Settings, where you can also sync your follow lists between Certified and Bluesky.",
      },
      {
        question: "Where is my data stored, and do I own it?",
        answer:
          "Your profile and published work live in an open repository tied to your Permanent ID on your account server (Certified runs a free server backed by Hypercerts Foundation). Certified indexes public work so it is fast to browse and search, and you can move your account to another server anytime without losing your identity or history.",
      },
    ],
  },
  {
    id: "projects-organizations",
    title: "Projects and organizations",
    items: [
      {
        question:
          "What is an organization account, and how is it different from a personal account?",
        answer:
          "A personal account represents you as an individual. An organization account represents a nonprofit, collective, or shared team with its own profile, handle, and projects, managed together by teammates with Owner, Admin, or Member roles under Members (where admins and owners can also view the Activity log).",
      },
      {
        question: "Can I turn an existing personal account into an organization?",
        answer:
          "Yes. If you originally set up an account for an organization and want multiple teammates to manage it, open Settings and choose Turn into an organization.",
      },
      {
        question: "How do I publish a project or post an update?",
        answer:
          "Switch to the personal or organization account you want to publish as in the sidebar, open Projects, and select New project. Once a project is published, anyone with permission on that account can select Post an update directly from the project page.",
      },
      {
        question: "Why do funded projects appear under my Projects view?",
        answer:
          "When funding platforms like Ma Earth publish funding receipts that link to your account, Certified connects them to the projects you supported so you can view both Created and Funded projects in Gallery, List, or Map view. When acting as your personal account, you can filter across all your projects, your organizations, or personal projects; when acting as an organization, only that organization's projects are shown.",
      },
    ],
  },
  {
    id: "network-trust",
    title: "Feed, endorsements, and badges",
    items: [
      {
        question: "How does the Feed decide what to show me?",
        answer:
          "Your Feed combines new projects, updates, and endorsements from accounts you follow and accounts endorsed by your selected trusted endorsers. You can toggle individual trusted endorsers or filter by Projects, Updates, and Endorsements at any time.",
      },
      {
        question: "What is the difference between a Like, a Repost, and an Endorsement?",
        answer:
          "Likes, comments, and reposts are lightweight social feedback on individual posts, projects, updates, and funding receipts. An Endorsement is a public endorsement on an account stating that you stand behind that person or organization across the network — you can manage received and given endorsements, plus endorsement lists, under Recognition.",
      },
      {
        question: "What are Badges?",
        answer:
          "Badges are program recognitions issued by organizations, funders, or evaluators (for example, completing a funding round or joining a cohort). Under Recognition > Badges, you can accept or reject badges you received, create your own badges, award them to accounts, projects, or activities, and track awaiting, accepted, and rejected responses.",
      },
      {
        question: "How do I switch which account I am acting as?",
        answer:
          "Use the account switcher at the top of the sidebar (or the avatar menu on mobile) to switch between your personal account and any organization you belong to. Likes, comments, reposts, follows, endorsements, badges, and new projects are published under whichever account is currently active.",
      },
    ],
  },
];

export default function HelpPage() {
  return (
    <div className="page faq-page">
      <PageHeader
        title="Help & FAQ"
        description="Plain-language answers about Certified accounts, organizations, projects, and connected apps."
      />

      <div className="faq-layout">
        <div className="faq-sections">
          {FAQ_SECTIONS.map((section) => (
            <section
              key={section.id}
              id={section.id}
              className="faq-section"
              aria-labelledby={`faq-${section.id}`}
            >
              <Heading level={2} size="heading" id={`faq-${section.id}`}>
                {section.title}
              </Heading>
              <div className="faq-list">
                {section.items.map((item) => (
                  <details key={item.question} className="faq-item">
                    <summary className="faq-question">
                      <span>{item.question}</span>
                      <Plus size={16} strokeWidth={1.75} className="faq-chevron" aria-hidden />
                    </summary>
                    <div className="faq-answer">
                      <Text size="body-sm" tone="muted">
                        {item.answer}
                      </Text>
                    </div>
                  </details>
                ))}
              </div>
            </section>
          ))}
        </div>

        <aside className="faq-rail" aria-label="Help navigation and resources">
          <nav className="faq-toc" aria-label="On this page">
            <Eyebrow>On this page</Eyebrow>
            <ul className="faq-toc-list">
              {FAQ_SECTIONS.map((section) => (
                <li key={section.id}>
                  <a href={`#${section.id}`} className="faq-toc-link">
                    {section.title}
                  </a>
                </li>
              ))}
            </ul>
          </nav>

          <section className="faq-footer" aria-label="More resources">
            <Heading level={2} size="heading">
              Still need help?
            </Heading>
            <Text size="body-sm" tone="muted">
              Explore the protocol documentation, browse connected apps, or send us feedback
              directly.
            </Text>
            <div className="faq-footer-links">
              <FeedbackButton className="faq-footer-button" icon={false} />
              <IntentLink href="/apps" className="faq-footer-link">
                Browse connected apps
                <LinkPending />
              </IntentLink>
              <a
                href="https://docs.hypercerts.org"
                target="_blank"
                rel="noopener noreferrer"
                className="faq-footer-link"
              >
                Documentation
                <ArrowUpRight size={14} aria-hidden />
                <span className="visually-hidden"> (opens in a new tab)</span>
              </a>
              <a
                href="https://hypercerts.org"
                target="_blank"
                rel="noopener noreferrer"
                className="faq-footer-link"
              >
                Hypercerts Foundation
                <ArrowUpRight size={14} aria-hidden />
                <span className="visually-hidden"> (opens in a new tab)</span>
              </a>
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
