import { TopNav } from "@/components/TopNav";
import { ListingDetailClient } from "@/components/marketplace/ListingDetailClient";

export const dynamic = "force-dynamic";

export default async function MarketplaceDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <TopNav />
      <ListingDetailClient listingId={id} />
    </div>
  );
}
