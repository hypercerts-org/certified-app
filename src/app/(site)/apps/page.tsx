import { Heading, Text } from "@hypercerts-org/ui-react";
import { ArrowUpRight } from "lucide-react";
import Image from "next/image";
import { PageHeader } from "@/components/page-title";
import { APPS } from "@/lib/apps";
import { pageMetadata } from "@/lib/seo";

export const ensureStatic = "prefetch";

export const metadata = pageMetadata({
  title: "Apps",
  description: "Apps you can sign in to with your Certified account.",
  path: "/apps",
});

function domainOf(url: string): string {
  return new URL(url).hostname.replace(/^www\./, "");
}

export default function AppsPage() {
  return (
    <div className="page apps-page">
      <PageHeader title="Apps" description="Sign in to these apps with your Certified account." />
      <ul className="apps-showcase-grid">
        {APPS.map((app, index) => (
          <li key={app.name} className="apps-showcase-card">
            <a
              href={app.url}
              target="_blank"
              rel="noopener noreferrer"
              className="apps-showcase-link"
            >
              <div className="apps-showcase-media">
                <Image
                  src={app.preview}
                  alt={app.previewAlt}
                  fill
                  sizes="(max-width: 48rem) 100vw, 50vw"
                  priority={index < 2}
                  className="apps-showcase-preview"
                />
              </div>
              <div className="apps-showcase-body">
                <div className="apps-showcase-head">
                  <Image
                    src={app.logo}
                    alt=""
                    width={40}
                    height={40}
                    className="apps-showcase-logo"
                  />
                  <div className="apps-showcase-titles">
                    <Heading level={2} size="heading" className="apps-showcase-name">
                      {app.name}
                    </Heading>
                    <Text as="span" size="body-sm" tone="muted" className="apps-showcase-tagline">
                      {app.tagline}
                    </Text>
                  </div>
                </div>
                <Text size="body-sm" tone="muted" className="apps-showcase-desc">
                  {app.description}
                </Text>
                <div className="apps-showcase-foot">
                  <span className="apps-showcase-domain">{domainOf(app.url)}</span>
                  <span className="apps-showcase-cta">
                    Visit app
                    <ArrowUpRight size={15} className="apps-showcase-arrow" aria-hidden />
                  </span>
                </div>
              </div>
              <span className="visually-hidden"> (opens in a new tab)</span>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
