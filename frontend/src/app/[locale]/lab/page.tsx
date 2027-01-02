import { labels } from "./media/labels";
import Link from "next/link";
import { copy, language, type Props } from "./copy";
import NightCover from "./terrain/night-cover";
import { pageMetadata } from "@/lib/seo";

export async function generateMetadata({ params }: Props) {
  const locale = language((await params).locale);
  return pageMetadata({
    locale,
    path: "/lab",
    title: "K.Lab",
    description: copy[locale].intro,
  });
}
export default async function Lab({ params }: Props) {
  const locale = language((await params).locale),
    t = copy[locale];
  return (
    <>
      <div className="kl-hero">
        <div>
          <small>KEN CHAN　/　LAB</small>
          <h1>
            K<span>.</span>Lab
          </h1>
          <p>{t.intro}</p>
        </div>
        <NightCover href={`/${locale}/lab/terrain?v=3&palette=2`} t={t} />
      </div>
      {(
        [
          ["terrain", "3D Terrain", t.terrain],
          ["json", "JSON Formatter", t.json],
          ["shader", "Shader Studio", t.shader],
        ] as const
      ).map(([slug, name, label], i) => (
        <Link
          prefetch={false}
          className="kl-row"
          key={slug}
          href={`/${locale}/lab/${slug}`}
        >
          <small>0{i + 1}</small>
          <strong>{name}</strong>
          <span>{label}</span>
          <b aria-hidden>↗</b>
        </Link>
      ))}
      <a className="kl-row" href={`/${locale}/lab/media`}>
        <small>04</small>
        <strong>Media Downloader</strong>
        <span>{labels[locale].name}</span>
        <b aria-hidden>↗</b>
      </a>
    </>
  );
}
