import { PageFrame } from "@/components/page-frame";
import { pageMetadata } from "@/lib/seo";
import { language, type Props } from "../copy";
import Downloader from "./downloader";
import { labels } from "./labels";
const title = "Media Downloader";
export async function generateMetadata({ params }: Props) {
  const locale = language((await params).locale);
  return pageMetadata({
    locale,
    title,
    description: labels[locale].name,
    path: "/lab/media",
  });
}
export default async function Tool({ params }: Props) {
  const locale = language((await params).locale);
  return (
    <PageFrame
      title={title}
      back={{ href: "/" + locale + "/lab", label: "K.Lab" }}
    >
      <Downloader locale={locale} t={labels[locale]} />
    </PageFrame>
  );
}
