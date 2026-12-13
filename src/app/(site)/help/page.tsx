import { Eyebrow, Heading, Text } from "@hypercerts-org/ui-react";
import { FeedbackButton } from "@/components/feedback-dialog";
import { ArrowUpRight, Plus } from "@/components/icons";
import { PageHeader } from "@/components/page-title";
import { pageMetadata } from "@/lib/seo";

export const ensureStatic = "prefetch";

export const metadata = pageMetadata({
  title: "Help & FAQ",
  description:
    "Answers about Certified personal and organization accounts, projects, funding receipts, badges, and connected apps.",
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
        question:
          "I already used Ma Earth, GainForest, Silvi, or Simocracy. Do I already have an account?",
        answer:
          "Yes. If you signed in on a connected app using your email, Google, Bluesky, or another Atmosphere account, your Certified account and records are already here. Select Sign in and use the exact same login so you don't create a duplicate account.",
      },
      {
        question: "What is Certified, and does it certify projects?",
        answer:
          'Certified gives individuals and organizations one portable account for projects, funding history, badges, and endorsements across connected apps. "Certified" is the name of the account and workspace, not a certification program: Certified does not grade or vouch for projects. It runs on Hypercerts, an open protocol maintained by the nonprofit Hypercerts Foundation.',
      },
      {
        question: "How does my Certified account work across connected apps?",
        answer:
          "Sign in to any connected app using the same email, Google account, or username. Your profile, organization details, and published projects carry across connected apps automatically, so you don't have to re-enter them, and edits you make stay in sync.",
      },
      {
        question: "Can I use my Certified account on Bluesky and the Atmosphere too?",
        answer:
          "Yes. Certified runs on AT Protocol, the open standard behind Bluesky and the Atmosphere, so your Certified account works on Bluesky and other Atmosphere apps. If you normally sign in with email or Google and another app asks for a password, you can create a password or reset your password in Settings. You can also sync your follow lists between Certified and Bluesky there.",
      },
      {
        question: "What does Certified cost?",
        answer:
          "Certified is free to use for both personal and organization accounts. It is operated by the nonprofit Hypercerts Foundation as open infrastructure for the ecosystem.",
      },
      {
        question: "Can our funding platform, directory, or tool connect to Certified?",
        answer:
          "Yes. Any app can support Certified account sign-in via AT Protocol OAuth and read or publish open Hypercerts records (such as projects, funding receipts, badges, evaluations, and measurements). See the documentation at docs.hypercerts.org or send us a message to get connected.",
      },
    ],
  },
  {
    id: "accounts-privacy",
    title: "Accounts, organizations, and privacy",
    items: [
      {
        question: "What is an organization account, and how do I create one and add teammates?",
        answer:
          "A personal account represents you as an individual, while an organization account represents a group such as a company, nonprofit, collective, or shared team. Sign in with your personal Certified account first, create an organization from the sidebar (New organization), and invite teammates under Members rather than sharing one login. Members can publish and endorse as the organization, Admins can also edit the profile and manage members, and Owners have full control.",
      },
      {
        question: "How do I switch which account I am acting as?",
        answer:
          "Use the account switcher at the top of the sidebar (or the avatar menu on mobile) to switch between your personal account and any organization you belong to. Likes, comments, reposts, follows, endorsements, badges, lists, and new projects are published under whichever account is currently active.",
      },
      {
        question: "Can I turn an existing personal account into an organization?",
        answer:
          "Yes. If you originally set up an account for an organization and want teammates to manage it with you, open Settings and select Convert next to Turn into an organization account, or open Profile and select Turn into an organization account.",
      },
      {
        question: "Can I change my username or use my own domain?",
        answer:
          "Yes. You can change your username anytime in Settings without changing your Permanent ID (the permanent identifier tied to your account) or losing your history. To use a domain you control, like @yourorg.org, select Custom domain next to Username and add a short verification record in your domain's DNS settings. A custom domain makes it easy for funders and partners to verify your account.",
      },
      {
        question: "Where is my data stored, and do I own it?",
        answer:
          "Your profile and published work are stored in an open data repository tied to your Permanent ID on your account server (Certified hosts a free server backed by the Hypercerts Foundation). Because records are open and portable, external tools can inspect who authored a claim directly, and you can move your Certified account to another server anytime without losing your identity or history.",
      },
      {
        question: "What is public on Certified, and can an organization stay unlisted?",
        answer:
          "Published profiles, projects, updates, badges, lists, and endorsements are public open records, and there are no private projects or private drafts, so only publish details you are comfortable sharing publicly. Your email address and sign-in details stay private. Organizations can set Visibility to Unlisted under Profile to stay out of Explore and search listings, while keeping their direct profile link and public records reachable.",
      },
    ],
  },
  {
    id: "projects",
    title: "Projects and publishing",
    items: [
      {
        question: "How do I publish a project or post an update?",
        answer:
          "Switch to the personal or organization account you want to publish as in the sidebar, open Projects, and select New project. Once a project is published, anyone with permission on that account can select Post update directly from the project page.",
      },
      {
        question: "How do funding receipts work, and what are Created vs. Funded projects?",
        answer:
          "Connected funding platforms like Ma Earth publish funding receipts showing the date, giver, recipient, linked project, amount, and transaction link when available. Under Projects, Created shows projects your account published, while Funded shows projects your account contributed funding to, viewable in Gallery, List, or Map view. From your personal account, filter by All, My organizations, or Personal; from an organization account, only that organization's projects are shown.",
      },
      {
        question: "Can I edit or delete what I published?",
        answer: "Yes. You can edit or delete your own projects, updates, and lists at any time.",
      },
    ],
  },
  {
    id: "recognition",
    title: "Feed, recognition, and lists",
    items: [
      {
        question: "How can I verify an account or evaluate a project's credibility?",
        answer:
          "Certified surfaces open provenance signals so you can judge for yourself: verified custom-domain usernames (like @yourorg.org), Permanent IDs, who issued each endorsement or badge, funding receipts recorded by partner platforms, and third-party evaluations, measurements, and reports on a project's timeline.",
      },
      {
        question: "How does the Feed decide what to show me?",
        answer:
          "Your Feed combines new projects, updates, and endorsements from accounts you follow and from accounts recommended by your trusted endorsers (people or organizations whose endorsements you choose to include). You can turn individual trusted endorsers on or off, or filter by Projects, Updates, and Endorsements anytime.",
      },
      {
        question: "What is the difference between a Like, a Repost, and an Endorsement?",
        answer:
          "Likes, comments, and reposts are quick ways to react to or share an individual post, project, update, or funding receipt. An Endorsement is a public statement on an account that you stand behind that person or organization, and it also powers discovery in Feeds. Manage received and given endorsements, plus endorsement lists, under Recognition > Endorsements.",
      },
      {
        question: "What are Badges?",
        answer:
          "Badges are reusable credentials for specific cohorts, grant rounds, memberships, or verifications, attachable to accounts or projects with optional notes, reference links, and expiry dates. Under Recognition > Badges, you can accept or reject badges you received, or create your own, choose who can award them (only your account, specific accounts, or anyone), award them, and track awaiting, accepted, and rejected responses.",
      },
      {
        question: "Can someone add an endorsement or badge to my profile without my permission?",
        answer:
          "Anyone can publish an endorsement or award a badge on the open network, but you control what appears on your Certified profile. Some badges may still appear before you respond, whereas rejecting a badge under Recognition > Badges definitely keeps it off your profile. You can also hide any received endorsement under Recognition > Endorsements (the original record remains in the issuer's own open repository).",
      },
      {
        question: "What are Lists?",
        answer:
          "Lists let you group Projects, Accounts, Endorsements, or Badges under Recognition > Lists to share on your profile, such as projects from a funding round, partner organizations, or recommended accounts.",
      },
    ],
  },
];

export default function HelpPage() {
  return (
    <div className="page faq-page">
      <PageHeader
        title="Help & FAQ"
        description="Answers to common questions about Certified accounts, organizations, projects, and connected apps."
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
              Send us a message or explore the documentation.
            </Text>
            <div className="faq-footer-links">
              <FeedbackButton
                className="faq-footer-button"
                icon={false}
                label="Send us a message"
                defaultKind="support"
              />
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
