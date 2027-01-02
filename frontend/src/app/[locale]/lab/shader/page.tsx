import { PageFrame } from "@/components/page-frame";
import { pageMetadata } from "@/lib/seo";
import { language, copy, type Props } from "../copy";
import Studio from "./editor";
const title = "Shader Studio";
export async function generateMetadata({ params }: Props) {
  const locale = language((await params).locale);
  return pageMetadata({
    locale,
    title,
    description: copy[locale].shader,
    path: "/lab/shader",
  });
}
export default async function Tool({ params }: Props) {
  const locale = language((await params).locale);
  return (
    <PageFrame
      title={title}
      back={{ href: "/" + locale + "/lab", label: "K.Lab" }}
    >
      <Studio t={copy[locale]} />
    </PageFrame>
  );
}
