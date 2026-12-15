"use client";

import { useState } from "react";
import { FolderUp } from "lucide-react";
import { ImportLocalAppModal } from "@/components/dashboard/ImportLocalAppModal";

interface ImportLocalAppButtonProps {
  label?: string;
  defaultPublishToMarketplace?: boolean;
  onImported?: () => void;
}

export function ImportLocalAppButton({
  label = "Import from Computer",
  defaultPublishToMarketplace = false,
  onImported,
}: ImportLocalAppButtonProps) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-500/40 bg-indigo-500/15 px-3.5 py-2 text-xs font-semibold text-indigo-100 transition hover:bg-indigo-500/25 hover:text-white"
        title="Admin: Import a local Next.js / web app folder or .zip from your computer"
      >
        <FolderUp className="h-4 w-4 text-indigo-300" />
        {label}
      </button>

      <ImportLocalAppModal
        open={open}
        onClose={() => setOpen(false)}
        defaultPublishToMarketplace={defaultPublishToMarketplace}
        onImported={() => {
          onImported?.();
        }}
      />
    </>
  );
}
