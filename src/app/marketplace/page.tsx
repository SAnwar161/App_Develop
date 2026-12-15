import { Suspense } from "react";
import { TopNav } from "@/components/TopNav";
import { GalleryClient } from "@/components/gallery/GalleryClient";

export const dynamic = "force-dynamic";

export default function MarketplacePage() {
  return (
    <div className="flex min-h-screen flex-col">
      <TopNav />
      <Suspense fallback={null}>
        <GalleryClient />
      </Suspense>
    </div>
  );
}
