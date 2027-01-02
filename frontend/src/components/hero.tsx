import { Mascot } from "./mascot";
import Link from "next/link";
import type { HeroVisual as HeroVisualConfig, PublicLink } from "@/lib/api";
import { HeroVisual } from "./hero-visual";
import { ProfileContacts } from "./profile-contacts";

export type HeroContent = {
  brand: string;
  headline: string;
  support: string;
  ctaProjects: string;
  ctaArticles: string;
};

type Props = {
  locale: string;
  content: HeroContent;
  email?: string;
  links?: PublicLink[];
  visual?: HeroVisualConfig | null;
  visualAlt?: string;
};

export function Hero({
  locale,
  content,
  email = "",
  links = [],
  visual = null,
  visualAlt = "",
}: Props) {
  // The shipped CMS portrait is the frog. A replacement still uses the CMS visual controls.
  const frog = visual?.url?.includes("/0ba5aa61296c4f2394650672f78ccfdf.png");
  const signature = /^(Chan Yat Nam|Ken Chan)$/i.test(content.brand.trim());
  return (
    <section className="home-hero">
      <div
        className={
          frog
            ? "home-wrap home-hero-grid k-with-frog"
            : "home-wrap home-hero-grid"
        }
      >
        <div className="hero-copy">
          {signature && <div className="k-location">HONG KONG · UTC+8</div>}
          <h1 className="home-hero-name">
            {signature ? (
              <>
                Ken <i>Chan</i>
              </>
            ) : (
              content.brand
            )}
          </h1>
          {content.headline &&
          content.headline.trim() !== content.brand.trim() ? (
            <p className="home-hero-headline">{content.headline}</p>
          ) : null}
          {content.support ? (
            <p className="home-hero-support">{content.support}</p>
          ) : null}
          <ProfileContacts email={email} links={links} />
          <div className="hero-cta">
            <Link href={`/${locale}/projects`} className="btn-cta">
              {content.ctaProjects}
            </Link>
            <Link href={`/${locale}/articles`} className="btn-ghost">
              {content.ctaArticles}
            </Link>
          </div>
        </div>

        <div className="hero-visual">
          {frog ? (
            <Mascot locale={locale} />
          ) : (
            <HeroVisual visual={visual} alt={visualAlt} />
          )}
        </div>
      </div>
    </section>
  );
}
