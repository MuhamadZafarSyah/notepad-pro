import React, { useEffect, useRef, useState } from "react";
import { NodeViewWrapper, type NodeViewProps } from "@tiptap/react";
import { open as openFileDialog } from "@tauri-apps/plugin-dialog";
import { AlertTriangle, FolderOpen, RefreshCw, Trash2 } from "lucide-react";
import { api, fileNameFromPath, toAssetUrl } from "../../lib/tauriApi";
import type { MediaAlign } from "./mediaExtensions";

const ALIGN_FLEX: Record<MediaAlign, string> = {
  left: "justify-start",
  center: "justify-center",
  right: "justify-end",
};

type ResizeEdge = "left" | "right" | "top" | "bottom";

export const VideoBlockView: React.FC<NodeViewProps> = ({
  node,
  updateAttributes,
  deleteNode,
  editor,
  getPos,
}) => {
  const sourcePath = (node.attrs.sourcePath as string) || "";
  const width = (node.attrs.width as number | null) ?? 560;
  const align = ((node.attrs.align as MediaAlign) || "left") as MediaAlign;

  const [missing, setMissing] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    if (!sourcePath) {
      setMissing(true);
      return;
    }
    api
      .allowAssetPath(sourcePath)
      .then((exists) => {
        if (active) setMissing(!exists);
      })
      .catch(() => {
        if (active) setMissing(false);
      });
    return () => {
      active = false;
    };
  }, [sourcePath]);

  const selectThisNode = () => {
    if (typeof getPos === "function") {
      const pos = getPos();
      if (typeof pos === "number") {
        editor.commands.setNodeSelection(pos);
      }
    }
  };

  const handleRelink = async () => {
    const picked = await openFileDialog({
      multiple: false,
      filters: [{ name: "Videos", extensions: ["mp4", "webm", "mov", "m4v", "ogg"] }],
    });
    if (typeof picked === "string") {
      await api.allowAssetPath(picked).catch(() => {});
      updateAttributes({
        sourcePath: picked,
        name: fileNameFromPath(picked),
      });
      setMissing(false);
    }
  };

  const startResize = (edge: ResizeEdge, e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const rect = boxRef.current?.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const startW = rect?.width || width;
    const startH = rect?.height || Math.round(startW * 0.5625);
    const aspect = startH > 0 ? startW / startH : 1.77;

    const onMove = (moveEvt: MouseEvent) => {
      const dx = moveEvt.clientX - startX;
      const dy = moveEvt.clientY - startY;
      let delta = 0;
      if (edge === "right") delta = dx;
      else if (edge === "left") delta = -dx;
      else if (edge === "bottom") delta = dy * aspect;
      else if (edge === "top") delta = -dy * aspect;

      const nextW = Math.max(180, Math.min(1100, Math.round(startW + delta)));
      updateAttributes({ width: nextW });
    };

    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  if (missing) {
    return (
      <NodeViewWrapper className={`my-2 flex w-full select-none ${ALIGN_FLEX[align]}`}>
        <div className="flex max-w-xl flex-1 items-center justify-between gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-[12.5px]">
          <div className="flex min-w-0 items-center gap-2.5">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-500" />
            <div className="min-w-0">
              <div className="font-medium">Video file not found</div>
              <div className="truncate text-[11px] opacity-75">{sourcePath}</div>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={handleRelink}
              className="flex items-center gap-1 rounded border border-current/25 px-2 py-1 text-[11.5px] hover:bg-black/5 dark:hover:bg-white/10"
            >
              <RefreshCw className="h-3 w-3" />
              Relink
            </button>
            <button
              type="button"
              onClick={deleteNode}
              className="rounded p-1 text-red-500 hover:bg-red-500/15"
              title="Remove block"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </NodeViewWrapper>
    );
  }

  return (
    <NodeViewWrapper className={`my-2 flex w-full select-none ${ALIGN_FLEX[align]}`}>
      <div
        ref={boxRef}
        onClick={selectThisNode}
        className="group relative max-w-full overflow-hidden rounded-lg"
        style={{ width: `${width}px` }}
      >
        <video
          src={toAssetUrl(sourcePath)}
          controls
          preload="metadata"
          onError={() => setMissing(true)}
          className="block max-h-[440px] w-full rounded-lg bg-black"
        />

        {/* Minimal icon-only hover controls */}
        <div className="no-print absolute top-2 right-2 hidden items-center gap-0.5 rounded-md bg-black/65 p-1 text-white backdrop-blur-sm group-hover:flex">
          <button
            type="button"
            title="Reveal in Explorer"
            onClick={(e) => {
              e.stopPropagation();
              void api.revealInExplorer(sourcePath);
            }}
            className="rounded p-1 hover:bg-white/20"
          >
            <FolderOpen className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="Remove video"
            onClick={(e) => {
              e.stopPropagation();
              deleteNode();
            }}
            className="rounded p-1 text-red-300 hover:bg-red-500/30"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* 4-side resize handles (top, bottom, left, right) */}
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
          className="absolute top-4 bottom-12 left-0 w-2 cursor-ew-resize opacity-0 transition-opacity group-hover:opacity-100"
        >
          <div className="mx-auto h-full w-1 rounded-full bg-white/75 shadow" />
        </div>
        <div
          onMouseDown={(e) => startResize("right", e)}
          title="Drag to resize"
          className="absolute top-4 right-0 bottom-12 w-2 cursor-ew-resize opacity-0 transition-opacity group-hover:opacity-100"
        >
          <div className="mx-auto h-full w-1 rounded-full bg-white/75 shadow" />
        </div>
      </div>
    </NodeViewWrapper>
  );
};
