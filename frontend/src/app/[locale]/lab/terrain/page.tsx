import { sceneFrom } from "./model";
import { PageFrame } from "@/components/page-frame";
import { pageMetadata } from "@/lib/seo";
import { language, copy, type Props } from "../copy";
import Terrain from "./editor";
const title = "3D Terrain";
export async function generateMetadata({ params }: Props) {
  const locale = language((await params).locale);
  return pageMetadata({
    locale,
    title,
    description: copy[locale].terrain,
    path: "/lab/terrain",
  });
}
export default async function Tool({
  params,
  searchParams,
}: Props & {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const locale = language((await params).locale);
  return (
    <PageFrame
      title={title}
      back={{ href: "/" + locale + "/lab", label: "K.Lab" }}
    >
      <Terrain initial={sceneFrom(await searchParams)} t={copy[locale]} />
    </PageFrame>
  );
}
