import { PageFrame } from "@/components/page-frame";
import { pageMetadata } from "@/lib/seo";
import { language, copy, type Props } from "../copy";
import Formatter from "./editor";
const title = "JSON Formatter";
export async function generateMetadata({ params }: Props) {
  const locale = language((await params).locale);
  return pageMetadata({
    locale,
    title,
    description: copy[locale].json,
    path: "/lab/json",
  });
}
export default async function Tool({ params }: Props) {
  const locale = language((await params).locale);
  return (
    <PageFrame
      title={title}
      back={{ href: "/" + locale + "/lab", label: "K.Lab" }}
    >
      <Formatter t={copy[locale]} />
    </PageFrame>
  );
}
