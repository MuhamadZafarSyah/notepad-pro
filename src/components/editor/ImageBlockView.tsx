import React, { useEffect, useRef, useState } from "react";
import { NodeViewWrapper, type NodeViewProps } from "@tiptap/react";
import { open as openFileDialog } from "@tauri-apps/plugin-dialog";
import { AlertTriangle, RefreshCw, Trash2 } from "lucide-react";
import { api, fileNameFromPath, toAssetUrl } from "../../lib/tauriApi";
import { useAppStore } from "../../stores/useAppStore";
import { startPointerMediaDrag } from "./mediaDragState";
import {
  MediaHoverToolbar,
  useCoalescedMediaResize,
  useInlineMediaLayoutSync,
  useIsDraggingSelf,
} from "./MediaCardControls";

export const ImageBlockView: React.FC<NodeViewProps> = ({
  node,
  updateAttributes,
  deleteNode,
  editor,
  getPos,
  selected,
}) => {
  const sourcePath = (node.attrs.sourcePath as string) || "";
  const width = (node.attrs.width as number | null) ?? null;
  const widthPct = (node.attrs.widthPct as number | null) ?? null;
  const name = (node.attrs.name as string) || fileNameFromPath(sourcePath);

  const setLightboxSrc = useAppStore((s) => s.setLightboxSrc);
  const [missing, setMissing] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  const pos = typeof getPos === "function" ? getPos() : undefined;
  const isDraggingSelf = useIsDraggingSelf(pos);

  const { effectiveWidth, effectiveWidthPct, livePercent, startResize } =
    useCoalescedMediaResize({
      boxRef,
      width,
      widthPct,
      defaultWidth: 360,
      defaultAspect: 1.5,
      minWidth: 80,
      updateAttributes,
    });

  useInlineMediaLayoutSync(boxRef, effectiveWidth, effectiveWidthPct);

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
    if (typeof pos === "number") {
      editor.commands.setNodeSelection(pos);
    }
  };

  const handleRelink = async () => {
    const picked = await openFileDialog({
      multiple: false,
      filters: [
        { name: "Images", extensions: ["png", "jpg", "jpeg", "webp", "gif", "bmp", "svg"] },
      ],
    });
    if (typeof picked === "string") {
      await api.allowAssetPath(picked).catch(() => {});
      updateAttributes({
        sourcePath: picked,
        name: fileNameFromPath(picked),
        mode: "reference",
      });
      setMissing(false);
    }
  };

  if (missing) {
    return (
      <NodeViewWrapper as="span" className="inline-block max-w-full align-middle select-none">
        <div
          ref={boxRef}
          className="flex max-w-xl items-center justify-between gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-[12.5px]"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-500" />
            <div className="min-w-0">
              <div className="font-medium">Image file not found</div>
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
              title="Remove image"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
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
        className={`group relative overflow-hidden rounded-lg border transition-shadow ${
          effectiveWidthPct || effectiveWidth ? "w-full" : "inline-block max-w-full"
        } ${selected ? "ring-2 ring-[#0067c0] dark:ring-[#4cc2ff]" : ""}`}
        style={{ borderColor: "var(--np-border)" }}
      >
        <img
          src={toAssetUrl(sourcePath)}
          alt={name}
          onPointerDown={(e) => {
            if (!editor.isEditable || typeof pos !== "number") return;
            e.preventDefault();
            startPointerMediaDrag(e, editor, pos, name);
          }}
          onDoubleClick={() => setLightboxSrc({ src: sourcePath, name })}
          onError={() => setMissing(true)}
          draggable={false}
          className={`block max-h-[520px] max-w-full object-contain ${
            editor.isEditable ? "cursor-grab active:cursor-grabbing" : ""
          } ${effectiveWidthPct || effectiveWidth ? "w-full" : ""}`}
        />

        {livePercent !== null && (
          <div className="no-print pointer-events-none absolute bottom-2 left-2 z-20 rounded bg-black/75 px-1.5 py-0.5 font-mono text-[11px] font-medium text-white">
            {livePercent}%
          </div>
        )}

        <MediaHoverToolbar
          editor={editor}
          sourcePath={sourcePath}
          label="image"
          onExpand={() => setLightboxSrc({ src: sourcePath, name })}
          onDelete={deleteNode}
        />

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
