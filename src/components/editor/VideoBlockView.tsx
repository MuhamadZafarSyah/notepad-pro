import React, { useEffect, useRef, useState } from "react";
import { NodeViewWrapper, type NodeViewProps } from "@tiptap/react";
import { open as openFileDialog } from "@tauri-apps/plugin-dialog";
import { AlertTriangle, RefreshCw, Trash2 } from "lucide-react";
import { api, fileNameFromPath, toAssetUrl } from "../../lib/tauriApi";
import type { MediaAlign, MediaLayoutMode } from "./mediaExtensions";
import { getMediaContext } from "./mediaLayoutUtils";
import {
  MediaDragBadge,
  MediaDropOverlay,
  MediaHoverToolbar,
  useCoalescedMediaResize,
  useMediaDropIndicator,
  useMediaNodeLayoutSync,
} from "./MediaCardControls";

const ALIGN_FLEX: Record<MediaAlign, string> = {
  left: "justify-start",
  center: "justify-center",
  right: "justify-end",
};

export const VideoBlockView: React.FC<NodeViewProps> = ({
  node,
  updateAttributes,
  deleteNode,
  editor,
  getPos,
  selected,
}) => {
  const sourcePath = (node.attrs.sourcePath as string) || "";
  const width = (node.attrs.width as number | null) ?? 560;
  const rowFlex = (node.attrs.rowFlex as number | null) ?? null;
  const name = (node.attrs.name as string) || fileNameFromPath(sourcePath);
  const align = ((node.attrs.align as MediaAlign) || "left") as MediaAlign;
  const layout = ((node.attrs.layout as MediaLayoutMode) || "block") as MediaLayoutMode;
  const floatX = Number(node.attrs.floatX ?? 0);
  const floatY = Number(node.attrs.floatY ?? 0);
  const behindText = !!node.attrs.behindText;

  const [missing, setMissing] = useState(false);
  const [floatPreview, setFloatPreview] = useState<{ x: number; y: number } | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  const pos = typeof getPos === "function" ? getPos() : undefined;
  const inRow = typeof pos === "number" ? getMediaContext(editor, pos).inRow : false;

  const { effectiveWidth, effectiveRowFlex, startResize } = useCoalescedMediaResize({
    boxRef,
    inRow,
    width,
    defaultWidth: 560,
    defaultAspect: 16 / 9,
    minWidth: 180,
    maxWidth: 1100,
    rowFlex,
    updateAttributes,
  });

  useMediaNodeLayoutSync(boxRef, {
    inRow,
    rowFlex: effectiveRowFlex,
    layout,
    width: effectiveWidth,
    behindText,
  });
  const { dropSide, isDraggingSelf } = useMediaDropIndicator(pos);
  const isWrap = !inRow && (layout === "wrapLeft" || layout === "wrapRight");
  const isFreeFloat = !inRow && layout === "float";
  const activeFloatX = floatPreview ? floatPreview.x : floatX;
  const activeFloatY = floatPreview ? floatPreview.y : floatY;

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
    <NodeViewWrapper
      className={
        inRow || isWrap || isFreeFloat
          ? `flex w-full select-none ${isDraggingSelf ? "opacity-45" : ""}`
          : `my-2 flex w-full select-none ${ALIGN_FLEX[align]} ${isDraggingSelf ? "opacity-45" : ""}`
      }
    >
      <div
        ref={boxRef}
        data-media-pos={typeof pos === "number" ? pos : undefined}
        onClick={selectThisNode}
        className={`group relative max-w-full overflow-hidden rounded-xl border ${
          inRow || isWrap ? "w-full" : ""
        } ${isFreeFloat ? "max-w-[calc(100vw-48px)] shadow-xl" : ""} ${
          selected ? "ring-2 ring-[#0067c0] dark:ring-[#4cc2ff]" : ""
        }`}
        style={{
          width:
            inRow || isWrap
              ? "100%"
              : isFreeFloat
              ? `${effectiveWidth || 340}px`
              : `${effectiveWidth || 560}px`,
          position: isFreeFloat ? "relative" : undefined,
          left: isFreeFloat ? `${activeFloatX}px` : undefined,
          top: isFreeFloat ? `${activeFloatY}px` : undefined,
          borderColor: "var(--np-border)",
        }}
      >
        <video
          src={toAssetUrl(sourcePath)}
          controls
          preload="metadata"
          onError={() => setMissing(true)}
          className={`block w-full rounded-xl bg-black ${
            inRow ? "max-h-[400px]" : "max-h-[440px]"
          }`}
        />

        <MediaDropOverlay side={dropSide} />
        <MediaDragBadge
          editor={editor}
          pos={pos}
          label={name}
          caption={name}
          cardRef={boxRef}
          layout={layout}
          floatX={floatX}
          floatY={floatY}
          onFloatPreview={(x, y) => setFloatPreview({ x, y })}
          onFloatCommit={(x, y) => {
            setFloatPreview(null);
            updateAttributes({ floatX: x, floatY: y });
          }}
        />
        <MediaHoverToolbar
          editor={editor}
          pos={pos}
          sourcePath={sourcePath}
          label="video"
          layout={inRow ? "block" : layout}
          behindText={behindText}
          renderedWidth={boxRef.current?.getBoundingClientRect().width}
          onDelete={deleteNode}
        />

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
