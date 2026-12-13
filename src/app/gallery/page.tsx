import { TopNav } from "@/components/TopNav";
import { GalleryClient } from "@/components/gallery/GalleryClient";

export const dynamic = "force-dynamic";

export default function GalleryPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <TopNav />
      <GalleryClient />
    </div>
  );
}
