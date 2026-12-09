import React, { useRef, useState } from "react";
import { NodeViewWrapper, type NodeViewProps } from "@tiptap/react";
import { ExternalLink, GripVertical, Play, Trash2 } from "lucide-react";
import { api } from "../../lib/tauriApi";
import {
  buildYoutubeEmbedUrl,
  buildYoutubeThumbnailUrl,
  buildYoutubeWatchUrl,
} from "../../lib/youtube";
import { startPointerMediaDrag } from "./mediaDragState";
import {
  useCoalescedMediaResize,
  useInlineMediaLayoutSync,
  useIsDraggingSelf,
} from "./MediaCardControls";

export const YoutubeBlockView: React.FC<NodeViewProps> = ({
  node,
  updateAttributes,
  deleteNode,
  editor,
  getPos,
  selected,
}) => {
  const videoId = (node.attrs.videoId as string) || "";
  const url = (node.attrs.url as string) || (videoId ? buildYoutubeWatchUrl(videoId) : "");
  const width = (node.attrs.width as number | null) ?? 560;
  const widthPct = (node.attrs.widthPct as number | null) ?? null;

  const [playing, setPlaying] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  const pos = typeof getPos === "function" ? getPos() : undefined;
  const isDraggingSelf = useIsDraggingSelf(pos);

  const { effectiveWidth, effectiveWidthPct, livePercent, startResize } =
    useCoalescedMediaResize({
      boxRef,
      width,
      widthPct,
      defaultWidth: 560,
      defaultAspect: 16 / 9,
      minWidth: 220,
      updateAttributes,
    });

  useInlineMediaLayoutSync(boxRef, effectiveWidth, effectiveWidthPct);

  const selectThisNode = () => {
    if (typeof pos === "number") {
      editor.commands.setNodeSelection(pos);
    }
  };

  if (!videoId) {
    return (
      <NodeViewWrapper as="span" className="inline-block max-w-full align-middle select-none">
        <span
          className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-[12px]"
          style={{
            borderColor: "var(--np-border)",
            backgroundColor: "var(--np-surface)",
            color: "var(--np-muted)",
          }}
        >
          <span>Invalid YouTube video</span>
          {editor.isEditable && (
            <button
              type="button"
              onClick={deleteNode}
              className="rounded p-0.5 text-red-500 hover:bg-red-500/10"
              title="Remove"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </span>
      </NodeViewWrapper>
    );
  }

  return (
    <NodeViewWrapper
      as="span"
      className={`inline-block w-full align-middle select-none ${
        isDraggingSelf ? "opacity-45" : ""
      }`}
    >
      <div
        ref={boxRef}
        data-media-pos={typeof pos === "number" ? pos : undefined}
        onClick={selectThisNode}
        className={`group relative aspect-video w-full max-w-full overflow-hidden rounded-lg border bg-black shadow-sm transition-shadow ${
          selected ? "ring-2 ring-[#0067c0] dark:ring-[#4cc2ff]" : ""
        }`}
        style={{ borderColor: "var(--np-border)" }}
      >
        {playing ? (
          <iframe
            src={buildYoutubeEmbedUrl(videoId)}
            title={`YouTube video ${videoId}`}
            referrerPolicy="strict-origin-when-cross-origin"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            allowFullScreen
            className={`h-full w-full border-0 ${
              livePercent !== null ? "pointer-events-none" : ""
            }`}
          />
        ) : (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setPlaying(true);
            }}
            className="relative block h-full w-full cursor-pointer text-left"
            title="Play YouTube video"
          >
            <img
              src={buildYoutubeThumbnailUrl(videoId)}
              alt="YouTube thumbnail"
              draggable={false}
              className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
            />
            <div className="absolute inset-0 flex items-center justify-center bg-black/25 transition-colors group-hover:bg-black/35">
              <div className="flex h-12 w-16 items-center justify-center rounded-xl bg-[#ff0000]/95 text-white shadow-lg transition-transform group-hover:scale-105">
                <Play className="ml-0.5 h-6 w-6 fill-current" />
              </div>
            </div>
          </button>
        )}

        {/* Top-left drag handle + YouTube badge */}
        <div className="no-print absolute top-2 left-2 z-10 flex items-center gap-1.5">
          {editor.isEditable && typeof pos === "number" && (
            <button
              type="button"
              title="Drag to move YouTube embed"
              aria-label="Drag YouTube embed"
              onPointerDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                startPointerMediaDrag(e, editor, pos, `YouTube (${videoId})`);
              }}
              className="flex h-6 w-6 shrink-0 cursor-grab items-center justify-center rounded-md bg-black/65 text-white opacity-0 backdrop-blur-sm transition-opacity group-hover:opacity-100 active:cursor-grabbing"
            >
              <GripVertical className="h-3.5 w-3.5" />
            </button>
          )}
          <span className="rounded-md bg-black/60 px-2 py-0.5 font-mono text-[10.5px] text-white/90 opacity-0 backdrop-blur-sm transition-opacity group-hover:opacity-100">
            YouTube
          </span>
        </div>

        {/* Top-right Open External & Delete controls */}
        <div className="no-print absolute top-2 right-2 z-20 flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100">
          <button
            type="button"
            title="Open on YouTube"
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onClick={(e) => {
              e.stopPropagation();
              const targetUrl = url || buildYoutubeWatchUrl(videoId);
              void api.openExternalUrl(targetUrl).catch(() => {
                window.open(targetUrl, "_blank", "noopener,noreferrer");
              });
            }}
            className="flex h-6 items-center gap-1 rounded-md bg-black/65 px-2 text-[11px] text-white backdrop-blur-sm hover:bg-black/80"
          >
            <ExternalLink className="h-3 w-3" />
          </button>
          {editor.isEditable && (
            <button
              type="button"
              title="Remove YouTube embed"
              onMouseDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              onClick={(e) => {
                e.stopPropagation();
                deleteNode();
              }}
              className="flex h-6 w-6 items-center justify-center rounded-md bg-black/65 text-white backdrop-blur-sm hover:bg-red-600/90"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          )}
        </div>

        {livePercent !== null && (
          <div className="no-print pointer-events-none absolute bottom-2 left-2 z-20 rounded bg-black/75 px-1.5 py-0.5 font-mono text-[11px] font-medium text-white">
            {livePercent}%
          </div>
        )}

        {/* 4-side resize handles */}
        <div
          onMouseDown={(e) => startResize("top", e)}
          title="Drag to resize"
          className="absolute top-0 right-4 left-4 h-2 cursor-ns-resize opacity-0 transition-opacity group-hover:opacity-100"
        >
          <div className="mx-auto mt-0.5 h-1 w-10 rounded-full bg-white/75 shadow" />
        </div>
        <div
          onMouseDown={(e) => startResize("bottom", e)}
          title="Drag to resize"
          className="absolute right-4 bottom-0 left-4 h-2 cursor-ns-resize opacity-0 transition-opacity group-hover:opacity-100"
        >
          <div className="mx-auto mt-0.5 h-1 w-10 rounded-full bg-white/75 shadow" />
        </div>
        <div
          onMouseDown={(e) => startResize("left", e)}
          title="Drag to resize"
          className="absolute top-4 bottom-4 left-0 w-2 cursor-ew-resize opacity-0 transition-opacity group-hover:opacity-100"
        >
          <div className="mx-auto h-full w-1 rounded-full bg-white/75 shadow" />
        </div>
        <div
          onMouseDown={(e) => startResize("right", e)}
          title="Drag to resize"
          className="absolute top-4 right-0 bottom-4 w-2 cursor-ew-resize opacity-0 transition-opacity group-hover:opacity-100"
        >
          <div className="mx-auto h-full w-1 rounded-full bg-white/75 shadow" />
        </div>
      </div>
    </NodeViewWrapper>
  );
};
