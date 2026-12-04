import { Button } from "@hypercerts-org/ui-react";

/**
 * The landing page's two CTAs: primary creates (or signs into) an account via
 * Certified's email-first sign-in, and secondary opens Explore so visitors can
 * look around the network first.
 */
export default function HeroCta() {
  return (
    <div className="lp-hero__actions">
      <form method="post" action="/oauth/sign-in">
        <input type="hidden" name="returnTo" value="/workspace" />
        <Button type="submit" size="lg" className="lp-cta-btn">
          Create your account
        </Button>
      </form>
      <Button href="/explore" size="lg" variant="secondary" className="lp-cta-btn">
        Explore the network
      </Button>
    </div>
  );
}
