// Landing page: the sign-up and Explore buttons.

import { ArrowRight } from "@hypercerts-org/ui-react/icons";
import { IntentLink } from "@/components/ui/intent-link";

/**
 * Pill CTAs matching hypercerts.org v2's shape language (rounded-full means
 * clickable): primary creates or signs into an account via POST /oauth/sign-in,
 * secondary opens Explore. `tone="dark"` renders white + outline-light pills on
 * dark gradient plates.
 */
export default function HeroCta({ tone = "light" }: { tone?: "light" | "dark" }) {
  const primary =
    tone === "dark" ? "lp-pill lp-pill--light lp-pill--lg" : "lp-pill lp-pill--solid lp-pill--lg";
  const secondary =
    tone === "dark"
      ? "lp-pill lp-pill--outline-light lp-pill--lg"
      : "lp-pill lp-pill--soft lp-pill--lg";

  return (
    <div className="lp-cta-row">
      <form method="post" action="/oauth/sign-in">
        <input type="hidden" name="returnTo" value="/workspace" />
        <button type="submit" className={primary}>
          <span>Create your account</span>
          <ArrowRight size={16} strokeWidth={1.65} className="lp-pill__arrow" aria-hidden />
        </button>
      </form>
      <IntentLink href="/explore" className={secondary}>
        <span>Explore the network</span>
        <ArrowRight size={16} strokeWidth={1.65} className="lp-pill__arrow" aria-hidden />
      </IntentLink>
    </div>
  );
}
