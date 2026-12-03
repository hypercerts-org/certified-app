import { Heading, Text } from "@hypercerts-org/ui-react";
import { ArrowUpRight, ChevronDown } from "lucide-react";
import { FeedbackButton } from "@/components/feedback-dialog";
import { IntentLink } from "@/components/intent-link";
import { LinkPending } from "@/components/link-pending";
import { PageHeader } from "@/components/page-title";
import { pageMetadata } from "@/lib/seo";

export const ensureStatic = "prefetch";

export const metadata = pageMetadata({
  title: "FAQ",
  description:
    "Common questions about Certified accounts, projects, groups, endorsements, and AT Protocol.",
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
        question: "What is Certified?",
        answer:
          "Certified is an open network for impact organizations, projects, and supporters built on AT Protocol and Hypercerts. You publish your profile, projects, updates, and endorsements once, and they travel with you across every app on the network.",
      },
      {
        question: "How do I use my Certified account across other apps?",
        answer:
          "Your Certified account is a standard AT Protocol account. You can sign in directly to ecosystem apps like Ma Earth, GainForest, Silvi, and Simocracy with your Certified handle, without creating separate profiles or re-entering your organization details.",
      },
      {
        question: "Can I use my Certified handle on Bluesky too?",
        answer:
          "Yes. Your Certified handle works anywhere AT Protocol sign-in is supported, including Bluesky. If an app asks for a password or app password, you can create an app password or reset your password in Settings, and you can also sync your follow lists between Certified and Bluesky there.",
      },
      {
        question: "Where is my data stored, and do I own it?",
        answer:
          "Your records live in your own AT Protocol repository on your Personal Data Server (PDS), identified by your Permanent ID (DID). Certified indexes public records so they are fast to browse and search, and you can always export or move your repository without losing your identity or history.",
      },
    ],
  },
  {
    id: "projects-groups",
    title: "Projects and groups",
    items: [
      {
        question: "What is a group, and how is it different from a personal account?",
        answer:
          "A personal account represents you as an individual. A group represents an organization, collective, or shared initiative with its own profile, handle, and projects, managed together by members with Owner, Admin, or Member roles under Members (where admins and owners can also view the Activity log).",
      },
      {
        question: "Can I turn an existing personal account into a group?",
        answer:
          "Yes. If you originally set up an account for an organization and want multiple team members to manage it, open Settings and choose Turn into a group.",
      },
      {
        question: "How do I publish a project or post an update?",
        answer:
          "Switch to the account or group you want to publish as in the sidebar, open Projects, and select New project. Once a project is published, anyone with permission on that account can select Post an update directly from the project page.",
      },
      {
        question: "Why do funded projects appear under my Projects view?",
        answer:
          "When funding platforms like Ma Earth publish verified funding receipts that link to your account, Certified connects them to the projects you supported so you can view both Created and Funded projects in Gallery, List, or Map view. When acting as your personal account, you can filter across all your projects, your groups, or personal projects; when acting as a group, only that group's projects are shown.",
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
          "Likes, comments, and reposts are lightweight social feedback on individual posts, projects, updates, and funding receipts. An Endorsement is a signed public record on an account stating that you vouch for that person or organization across the network — you can manage received and given endorsements, plus endorsement lists, under Recognition.",
      },
      {
        question: "What are Badges?",
        answer:
          "Badges are signed recognitions issued by organizations or programs (for example, completing a funding round or joining a cohort). Under Recognition > Badges, you can accept or reject badges you received, create your own badges, award them to accounts, projects, or activities, and track awaiting, accepted, and rejected responses.",
      },
      {
        question: "How do I switch which account I am acting as?",
        answer:
          "Use the account switcher at the top of the sidebar (or the avatar menu on mobile) to switch between your personal account and any group you belong to. Likes, comments, reposts, follows, endorsements, badges, and new projects are published under whichever account is currently active.",
      },
    ],
  },
];

export default function HelpPage() {
  return (
    <div className="page faq-page">
      <PageHeader
        title="Frequently asked questions"
        description="Answers about Certified accounts, projects, groups, and how the network works."
      />

      <div className="faq-sections">
        {FAQ_SECTIONS.map((section) => (
          <section key={section.id} className="faq-section" aria-labelledby={`faq-${section.id}`}>
            <Heading level={2} size="heading" id={`faq-${section.id}`}>
              {section.title}
            </Heading>
            <div className="faq-list">
              {section.items.map((item) => (
                <details key={item.question} className="faq-item">
                  <summary className="faq-question">
                    <span>{item.question}</span>
                    <ChevronDown size={16} className="faq-chevron" aria-hidden />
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

      <section className="faq-footer" aria-label="More resources">
        <Heading level={2} size="heading">
          Still need help?
        </Heading>
        <Text size="body-sm" tone="muted">
          Explore the protocol documentation, browse ecosystem apps, or send us feedback directly.
        </Text>
        <div className="faq-footer-links">
          <FeedbackButton className="faq-footer-button" icon={false} />
          <IntentLink href="/apps" className="faq-footer-link">
            Browse ecosystem apps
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
        </div>
      </section>
    </div>
  );
}
