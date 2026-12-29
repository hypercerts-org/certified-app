// /privacy: the privacy policy.

import { PageHeader } from "@/components/ui/page-title";
import { buildPageMetadata } from "@/server/seo/metadata";

export const ensureStatic = "prefetch";

export const metadata = buildPageMetadata({
  title: "Privacy Policy",
  description:
    "Privacy Policy for Certified, the identity platform operated by the Hypercerts Foundation. Covers data processing, GDPR compliance, cookies, and your rights.",
  path: "/privacy",
});

export default function PrivacyPage() {
  return (
    <article className="page legal-page">
      <PageHeader
        title="Privacy Policy"
        description="Last updated: December 15, 2026"
        compactOnPhone
      />

      <nav aria-label="Contents" className="legal-toc">
        <ol>
          <li>
            <a href="#introduction" className="legal-link">
              1. Introduction
            </a>
          </li>
          <li>
            <a href="#data-controller" className="legal-link">
              2. Data controller
            </a>
          </li>
          <li>
            <a href="#personal-data-we-process" className="legal-link">
              3. Personal data we process
            </a>
          </li>
          <li>
            <a href="#how-we-use-personal-data" className="legal-link">
              4. How we use personal data
            </a>
          </li>
          <li>
            <a href="#legal-basis-for-processing" className="legal-link">
              5. Legal basis for processing
            </a>
          </li>
          <li>
            <a href="#data-storage-and-infrastructure" className="legal-link">
              6. Data storage and infrastructure
            </a>
          </li>
          <li>
            <a href="#federated-network-architecture" className="legal-link">
              7. Federated network architecture
            </a>
          </li>
          <li>
            <a href="#data-sharing" className="legal-link">
              8. Data sharing
            </a>
          </li>
          <li>
            <a href="#cookies-and-tracking-technologies" className="legal-link">
              9. Cookies and tracking technologies
            </a>
          </li>
          <li>
            <a href="#data-retention" className="legal-link">
              10. Data retention
            </a>
          </li>
          <li>
            <a href="#security" className="legal-link">
              11. Security
            </a>
          </li>
          <li>
            <a href="#childrens-data" className="legal-link">
              12. Children&apos;s data
            </a>
          </li>
          <li>
            <a href="#your-rights" className="legal-link">
              13. Your rights
            </a>
          </li>
          <li>
            <a href="#international-users" className="legal-link">
              14. International users
            </a>
          </li>
          <li>
            <a href="#changes-to-this-policy" className="legal-link">
              15. Changes to this policy
            </a>
          </li>
          <li>
            <a href="#contact" className="legal-link">
              16. Contact
            </a>
          </li>
        </ol>
      </nav>

      <div className="legal-prose">
        <section>
          <h2 id="introduction">1. Introduction</h2>
          <p>
            This Privacy Policy explains how the Hypercerts Foundation (&ldquo;Hypercerts
            Foundation&rdquo;, &ldquo;we&rdquo;, &ldquo;our&rdquo;, or &ldquo;us&rdquo;) processes
            personal data in connection with the Certified services.
          </p>
          <p>Certified consists of:</p>
          <ul>
            <li>
              <strong>certified.app</strong> – a web application used to create and manage AT
              Protocol identities, browse public records and configure related services
            </li>
            <li>
              <strong>certified.one</strong> – infrastructure operating AT Protocol Personal Data
              Servers (PDS)
            </li>
          </ul>
          <p>
            The Hypercerts Foundation operates these services as identity and data hosting
            infrastructure for the AT Protocol ecosystem.
          </p>
          <p>This Privacy Policy explains:</p>
          <ul>
            <li>what personal data we process</li>
            <li>how we use that data</li>
            <li>how data is stored and shared</li>
            <li>your rights under applicable data protection laws</li>
          </ul>
        </section>

        <section>
          <h2 id="data-controller">2. Data controller</h2>
          <p>
            For the purposes of the EU General Data Protection Regulation (GDPR), the data
            controller is:
          </p>
          <p>
            <strong>Hypercerts Foundation</strong>
            <br />
            1209 Orange St.
            <br />
            Wilmington, DE 19801
            <br />
            United States
          </p>
          <p>
            Phone: +1 302 658 7581
            <br />
            Contact:{" "}
            <a href="mailto:legal@hypercerts.org" className="legal-link">
              legal@hypercerts.org
            </a>
          </p>

          <h3>EU representative</h3>
          <p>
            In accordance with Article 27 of the GDPR, the Hypercerts Foundation has designated the
            following representative in the European Union:
          </p>
          <p>
            Holke Brammer
            <br />
            Holzmarktstraße 25
            <br />
            10243 Berlin
            <br />
            Germany
          </p>
          <p>
            <a href="mailto:legal@hypercerts.org" className="legal-link">
              legal@hypercerts.org
            </a>
          </p>
        </section>

        <section>
          <h2 id="personal-data-we-process">3. Personal data we process</h2>
          <p>The personal data processed by Certified depends on how you use the services.</p>

          <h3>Account information</h3>
          <p>When you create or manage an account using certified.app, we may process:</p>
          <ul>
            <li>email address</li>
            <li>account identifiers</li>
            <li>authentication information</li>
            <li>configuration settings for your AT Protocol identity</li>
          </ul>

          <h3>Signing in with Google</h3>
          <p>
            Signing in with Google is optional. You can always sign in with a one-time code sent to
            your email address instead. If you choose to sign in with Google, Google shares the
            following with us:
          </p>
          <ul>
            <li>your email address, and whether Google has verified it</li>
            <li>your name and profile picture</li>
            <li>an identifier for your Google account</li>
          </ul>
          <p>
            We use your verified email address to sign you in to the Certified account for that
            address, or to create one if none exists. We do not receive your Google password.
          </p>

          <h3>Data stored on Personal Data Servers</h3>
          <p>
            certified.one operates Personal Data Servers that store records associated with AT
            Protocol identities.
          </p>
          <p>These records may include:</p>
          <ul>
            <li>profile information</li>
            <li>user-generated content</li>
            <li>references to external resources</li>
            <li>metadata associated with AT Protocol records</li>
          </ul>
          <p>
            This data is stored at the direction of users and may contain personal data depending on
            how the user uses the service.
          </p>

          <h3>Technical and operational data</h3>
          <p>To operate the services, we may process:</p>
          <ul>
            <li>IP addresses</li>
            <li>system logs</li>
            <li>device or browser information</li>
            <li>timestamps of service interactions</li>
            <li>sign-in history and audit logs</li>
            <li>page views, including the profile URLs you visit</li>
            <li>some actions you take, such as signing in or following someone (see Section 9)</li>
            <li>security and abuse-prevention signals</li>
          </ul>
          <p>
            System logs and security-related operational data are kept for up to 90 days (see
            Section 10), to detect abuse, investigate incidents, and maintain service reliability.
          </p>
        </section>

        <section>
          <h2 id="how-we-use-personal-data">4. How we use personal data</h2>
          <p>We process personal data where necessary for the operation of the services.</p>
          <p>This may include processing necessary to:</p>
          <ul>
            <li>operate and maintain certified.app and certified.one</li>
            <li>authenticate users and manage accounts</li>
            <li>
              send service-related notifications such as authentication, account, and security
              communications
            </li>
            <li>operate AT Protocol Personal Data Servers</li>
            <li>run feeds, indexes and labels over public profiles and records</li>
            <li>ensure the stability and security of the infrastructure</li>
            <li>detect and prevent abuse or malicious activity</li>
            <li>understand how the services are used, so we can improve them</li>
            <li>comply with legal obligations</li>
          </ul>
        </section>

        <section>
          <h2 id="legal-basis-for-processing">5. Legal basis for processing</h2>
          <p>Where the GDPR applies, personal data is processed on the following legal bases:</p>

          <h3>Contractual necessity</h3>
          <p>
            Processing necessary to provide the services requested by the user. You need an email
            address to create an account.
          </p>

          <h3>Legitimate interests</h3>
          <p>Processing necessary to:</p>
          <ul>
            <li>maintain service security</li>
            <li>prevent abuse</li>
            <li>operate and improve infrastructure</li>
            <li>ensure reliable system performance</li>
            <li>understand how the services are used</li>
            <li>
              answer your messages, monitor email delivery and label public profiles and records
            </li>
          </ul>

          <h3>Legal obligations</h3>
          <p>Processing required to comply with applicable laws or regulatory requirements.</p>

          <h3>Consent</h3>
          <p>
            Where applicable, certain processing may be based on your consent. Where consent is the
            legal basis, you have the right to withdraw consent at any time. Withdrawal of consent
            does not affect the lawfulness of processing carried out before the withdrawal.
          </p>
        </section>

        <section>
          <h2 id="data-storage-and-infrastructure">6. Data storage and infrastructure</h2>
          <p>
            The infrastructure supporting certified.app and certified.one Personal Data Servers is
            currently hosted on cloud infrastructure located within the{" "}
            <strong>European Union</strong>.
          </p>
          <p>
            Some operational service providers process limited data outside the European Union. For
            example, transactional email delivery is handled by a US-based provider (see Section 8),
            and certain corporate operations of our hosting providers may take place in the United
            States. Transfers to providers acting on our behalf are protected by Standard
            Contractual Clauses (SCCs) approved by the European Commission, in accordance with
            Article 46 GDPR. Ask us for a copy.
          </p>
        </section>

        <section>
          <h2 id="federated-network-architecture">7. Federated network architecture</h2>
          <p>
            Certified operates within the <strong>AT Protocol</strong>, a federated network
            architecture.
          </p>
          <p>
            When users publish records through their Personal Data Server, those records may be:
          </p>
          <ul>
            <li>replicated</li>
            <li>cached</li>
            <li>indexed</li>
            <li>displayed</li>
          </ul>
          <p>by independent servers or applications participating in the network.</p>
          <p>
            Once data is shared through the federated network, the Hypercerts Foundation cannot
            control how third-party services process or store that information. The legal status of
            those operators under data protection law depends on their specific activities; in many
            cases they will themselves be <strong>data controllers</strong> for their own
            processing.
          </p>
          <p>
            We also run our own indexes, feeds and labelers over public records, as described in
            Section 4.
          </p>
        </section>

        <section>
          <h2 id="data-sharing">8. Data sharing</h2>
          <p>We do not sell personal data.</p>
          <p>Personal data may be shared only in limited circumstances, including:</p>
          <ul>
            <li>
              with service providers that support the operation of the services and process data on
              our behalf, including:
              <ul>
                <li>Vercel Inc. (web application hosting)</li>
                <li>
                  Railway Corporation (application and database hosting infrastructure, and hosting
                  of our web analytics)
                </li>
                <li>Upstash, Inc. (session and authentication data storage)</li>
                <li>Databricks, Inc. (Neon database hosting)</li>
                <li>Cloudflare, Inc. (network and security services)</li>
                <li>
                  Plus Five Five, Inc. (d/b/a Resend) (transactional email delivery for account,
                  security, and operational notifications)
                </li>
              </ul>
            </li>
            <li>with map, search, wallet and embedded video or image providers</li>
            <li>with third-party services that users choose to connect to their accounts</li>
            <li>
              with Google LLC, if you choose to sign in with Google. Google then learns that you are
              signing in to Certified. Google processes this as an independent controller under its
              own{" "}
              <a
                href="https://policies.google.com/privacy"
                target="_blank"
                rel="noopener noreferrer"
                className="legal-link"
              >
                privacy policy
              </a>
              .
            </li>
            <li>where required by law or legal process</li>
            <li>where necessary to protect the security or integrity of the services</li>
          </ul>
        </section>

        <section>
          <h2 id="cookies-and-tracking-technologies">9. Cookies and tracking technologies</h2>
          <p>
            certified.app sets only cookies that are strictly necessary for the operation of the
            service, such as session management and authentication.
          </p>
          <p>
            We do not use advertising cookies, third-party tracking pixels, or analytics cookies
            that track individual users across websites.
          </p>
          <p>
            We use Plausible Analytics, open-source software that we run ourselves, to understand
            how certified.app is used. It counts page views and collects the page address (including
            the profile URLs you visit), the referrer, the browser, operating system and device
            type, and an approximate location (country, region or city) derived from the IP address.
            It also records clicks on links to other websites, file downloads, and that a form was
            sent (not what it contained).
          </p>
          <p>
            Plausible also records some actions in the app, such as signing in, creating a project,
            following someone or sending feedback. It records each action with the page it happened
            on, which can be a profile page, and a few general details, such as whether it was done
            for yourself or for an organization. It does not record your account ID, your email
            address or anything you wrote.
          </p>
          <p>
            Plausible does not use cookies and stores no IP addresses and no identifier in your
            browser. To count unique visitors, it hashes the IP address and user agent together with
            a random value that changes every 24 hours and is then deleted, so a visitor can&apos;t
            be recognized from one day to the next or across websites.
          </p>
          <p>
            The legal basis for this processing is our legitimate interest under Article 6(1)(f)
            GDPR in understanding usage of the service to maintain, secure, and improve it. You have
            the right to object to this processing on grounds relating to your particular situation
            (see Section 13).
          </p>
          <p>
            We run Plausible on servers in the European Union, rented from Railway Corporation
            (United States), with the safeguards described in Section 6.
          </p>
          <p>
            If our use of cookies or analytics changes in the future, we will update this policy and
            provide appropriate notice and controls.
          </p>
        </section>

        <section>
          <h2 id="data-retention">10. Data retention</h2>
          <div className="legal-table-wrap">
            <table className="legal-table">
              <thead>
                <tr>
                  <th scope="col">Data</th>
                  <th scope="col">How long</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Account data, records and files</td>
                  <td>Until the account holding them is deleted</td>
                </tr>
                <tr>
                  <td>Logs, security data and backups</td>
                  <td>Up to 90 days</td>
                </tr>
                <tr>
                  <td>Sign-in history and audit logs</td>
                  <td>12 months (sign-in history: after last use)</td>
                </tr>
                <tr>
                  <td>Emails and messages you send us, and our replies</td>
                  <td>As long as needed to deal with your request</td>
                </tr>
                <tr>
                  <td>Web analytics: page views, including profile URLs, and actions</td>
                  <td>
                    Until we delete them. They contain no IP addresses, and the random values behind
                    the visitor counts are deleted after 24 hours.
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p>
            To delete your account, email{" "}
            <a href="mailto:support@hypercerts.org" className="legal-link">
              support@hypercerts.org
            </a>
            . We delete your account data, records and files within one month of confirming your
            request, or tell you why not. Other data in this table, including backups, ends on the
            schedule above. A legal duty or claim can extend these periods. Your account ID, past
            and current usernames and server addresses stay permanently public at plc.directory.
            Your account ID and username also stay in our network records.
          </p>
        </section>

        <section>
          <h2 id="security">11. Security</h2>
          <p>
            We implement reasonable technical and organizational measures to protect the security of
            the services and the data stored on them.
          </p>
          <p>
            However, no system can guarantee complete security. Users are responsible for protecting
            their account credentials and cryptographic keys associated with their AT Protocol
            identities.
          </p>
        </section>

        <section>
          <h2 id="childrens-data">12. Children&apos;s data</h2>
          <p>
            The services are not directed at individuals under the age of 16. The Hypercerts
            Foundation does not knowingly collect personal data from individuals under 16 years of
            age, or under the minimum age required to consent to data processing under applicable
            law in the user&apos;s jurisdiction.
          </p>
          <p>
            If we become aware that personal data has been collected from an individual under the
            applicable minimum age without appropriate authorization, we will take steps to delete
            that data.
          </p>
        </section>

        <section>
          <h2 id="your-rights">13. Your rights</h2>
          <p>
            Where applicable under data protection laws such as the GDPR, individuals may have the
            right to:
          </p>
          <ul>
            <li>access their personal data</li>
            <li>request correction of inaccurate data</li>
            <li>request deletion of personal data</li>
            <li>restrict or object to certain types of processing</li>
            <li>request portability of data they have provided</li>
            <li>withdraw consent, where processing is based on consent</li>
            <li>lodge a complaint with a data protection supervisory authority</li>
          </ul>
          <p>
            You may lodge a complaint with the supervisory authority in the EU Member State of your
            habitual residence, place of work, or the place of the alleged infringement. Where our
            EU representative is established (Berlin, Germany), the competent authority is the
            Berliner Beauftragte für Datenschutz und Informationsfreiheit (BlnBDI),{" "}
            <a
              href="https://www.datenschutz-berlin.de"
              target="_blank"
              rel="noopener noreferrer"
              className="legal-link"
            >
              https://www.datenschutz-berlin.de
            </a>
            .
          </p>
          <p>Requests may be submitted to:</p>
          <p>
            <a href="mailto:legal@hypercerts.org" className="legal-link">
              legal@hypercerts.org
            </a>
          </p>
          <p>
            We will respond to requests within one month, or inform you if an extension is necessary
            in accordance with applicable law.
          </p>
          <p>You can object at any time to processing based on our legitimate interests.</p>
        </section>

        <section>
          <h2 id="international-users">14. International users</h2>
          <p>
            Certified is operated from infrastructure located primarily within the European Union
            but may be accessed globally.
          </p>
          <p>
            If you access the services from outside the European Union, your data may be processed
            in jurisdictions outside your country of residence, subject to the safeguards described
            in Section 6.
          </p>
        </section>

        <section>
          <h2 id="changes-to-this-policy">15. Changes to this policy</h2>
          <p>We may update this Privacy Policy from time to time.</p>
          <p>
            When changes are material, we will provide notice through certified.app or other
            appropriate communication channels.
          </p>
          <p>
            The most recent version of this policy will always be available on the Certified
            website.
          </p>
        </section>

        <section>
          <h2 id="contact">16. Contact</h2>
          <p>
            For privacy inquiries, data protection requests, or questions about this policy,
            contact:
          </p>
          <p>
            <strong>Hypercerts Foundation</strong>
            <br />
            1209 Orange St.
            <br />
            Wilmington, DE 19801
            <br />
            United States
          </p>
          <p>
            Phone: +1 302 658 7581
            <br />
            Email:{" "}
            <a href="mailto:legal@hypercerts.org" className="legal-link">
              legal@hypercerts.org
            </a>
          </p>
        </section>
      </div>
    </article>
  );
}
