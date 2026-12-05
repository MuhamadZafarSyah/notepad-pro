import React, { useEffect } from "react";
import { X, FolderOpen } from "lucide-react";
import { useAppStore } from "../stores/useAppStore";
import { api, toAssetUrl } from "../lib/tauriApi";

export const LightboxModal: React.FC = () => {
  const { lightboxSrc, setLightboxSrc } = useAppStore();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setLightboxSrc(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setLightboxSrc]);

  if (!lightboxSrc) return null;

  return (
    <div
      className="winpad-animate-backdrop fixed inset-0 z-50 flex flex-col items-center justify-center bg-black/85 p-6"
      onClick={() => setLightboxSrc(null)}
    >
      <div
        className="mb-3 flex w-full max-w-5xl items-center justify-between text-white"
        onClick={(e) => e.stopPropagation()}
      >
        <span className="truncate text-[13px] opacity-85">{lightboxSrc.name}</span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void api.revealInExplorer(lightboxSrc.src)}
            className="flex items-center gap-1.5 rounded bg-white/10 px-2.5 py-1 text-[12px] transition-colors hover:bg-white/20"
          >
            <FolderOpen className="h-3.5 w-3.5" />
            Reveal in Explorer
          </button>
          <button
            type="button"
            onClick={() => setLightboxSrc(null)}
            className="rounded bg-white/10 p-1.5 transition-colors hover:bg-white/20"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <img
        src={toAssetUrl(lightboxSrc.src)}
        alt={lightboxSrc.name}
        onClick={(e) => e.stopPropagation()}
        className="winpad-animate-modal max-h-[82vh] max-w-[90vw] rounded-lg object-contain shadow-2xl"
      />
    </div>
  );
};
