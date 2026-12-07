import React, { useEffect, useState } from "react";
import type { Editor } from "@tiptap/react";
import { FolderOpen, Maximize2, Trash2 } from "lucide-react";
import { api } from "../../lib/tauriApi";
import { getDraggingMediaPos, subscribeMediaDrag } from "./mediaDragState";

export type ResizeEdge = "left" | "right" | "top" | "bottom";

const SNAP_PERCENTS = [25, 33, 50, 75, 100];

function snapPercent(rawPct: number): number {
  const clamped = Math.max(15, Math.min(100, Math.round(rawPct)));
  for (const target of SNAP_PERCENTS) {
    if (Math.abs(clamped - target) <= 2) return target;
  }
  return clamped;
}

/**
 * Syncs the parent TipTap `.react-renderer` `<span>` so inline media flows like MS Word:
 * resizing two images to <= 50% automatically puts them side by side with a clean 6px gap.
 */
export function useInlineMediaLayoutSync(
  boxRef: React.RefObject<HTMLElement | null>,
  width: number | null,
  widthPct: number | null
) {
  useEffect(() => {
    const rendererEl = boxRef.current?.closest(".react-renderer") as HTMLElement | null;
    if (!rendererEl) return;

    rendererEl.style.display = "inline-block";
    rendererEl.style.verticalAlign = "middle";
    rendererEl.style.maxWidth = "100%";
    rendererEl.style.margin = "4px 6px 4px 0";

    if (widthPct && widthPct > 0) {
      rendererEl.style.width = `calc(${widthPct}% - 6px)`;
    } else if (width && width > 0) {
      rendererEl.style.width = `${width}px`;
    } else {
      rendererEl.style.width = "auto";
    }
  }, [boxRef, width, widthPct]);
}

/** Smooth 60fps resize using container percentage (`widthPct`) and 1 single Undo commit on mouseup. */
export function useCoalescedMediaResize(options: {
  boxRef: React.RefObject<HTMLElement | null>;
  width: number | null;
  widthPct: number | null;
  defaultWidth: number;
  defaultAspect: number;
  minWidth: number;
  updateAttributes: (attrs: Record<string, unknown>) => void;
}) {
  const {
    boxRef,
    width,
    widthPct,
    defaultWidth,
    defaultAspect,
    minWidth,
    updateAttributes,
  } = options;

  const [preview, setPreview] = useState<{
    width: number;
    widthPct: number;
  } | null>(null);

  const startResize = (edge: ResizeEdge, e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();

    const editorEl = boxRef.current?.closest(".winpad-editor") as HTMLElement | null;
    const editorStyle = editorEl ? window.getComputedStyle(editorEl) : null;
    const padX = editorStyle
      ? parseFloat(editorStyle.paddingLeft || "0") +
        parseFloat(editorStyle.paddingRight || "0")
      : 0;
    const containerWidth = Math.max(
      260,
      (editorEl?.clientWidth ?? 800) - padX
    );

    const rect = boxRef.current?.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const startW = rect?.width || width || defaultWidth;
    const startH = rect?.height || Math.round(startW / defaultAspect);
    const aspect = startH > 0 ? startW / startH : defaultAspect;

    let finalPatch: { width: number; widthPct: number } | null = null;

    const onMove = (moveEvt: MouseEvent) => {
      const dx = moveEvt.clientX - startX;
      const dy = moveEvt.clientY - startY;
      let delta = 0;
      if (edge === "right") delta = dx;
      else if (edge === "left") delta = -dx;
      else if (edge === "bottom") delta = dy * aspect;
      else if (edge === "top") delta = -dy * aspect;

      const nextW = Math.max(
        minWidth,
        Math.min(containerWidth, Math.round(startW + delta))
      );
      const rawPct = (nextW / containerWidth) * 100;
      const pct = snapPercent(rawPct);
      const snappedPx = Math.max(
        minWidth,
        Math.round((pct / 100) * containerWidth)
      );

      finalPatch = { width: snappedPx, widthPct: pct };
      setPreview(finalPatch);
    };

    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      setPreview(null);
      if (finalPatch) {
        updateAttributes(finalPatch);
      }
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  return {
    effectiveWidth: preview?.width ?? width,
    effectiveWidthPct: preview?.widthPct ?? widthPct,
    livePercent: preview?.widthPct ?? null,
    startResize,
  };
}

export function useIsDraggingSelf(pos: number | undefined): boolean {
  const [draggingPos, setDraggingPos] = useState<number | null>(() =>
    getDraggingMediaPos()
  );

  useEffect(() => {
    return subscribeMediaDrag(() => setDraggingPos(getDraggingMediaPos()));
  }, []);

  return typeof pos === "number" && draggingPos === pos;
}

interface MediaHoverActionsProps {
  editor: Editor;
  sourcePath: string;
  label: string;
  toolbarClassName?: string;
  onExpand?: () => void;
  onDelete: () => void;
}

export const MediaHoverToolbar: React.FC<MediaHoverActionsProps> = ({
  editor,
  sourcePath,
  label,
  toolbarClassName = "top-2 right-2",
  onExpand,
  onDelete,
}) => {
  const editable = editor.isEditable;

  return (
    <div
      className={`no-print absolute z-20 hidden items-center gap-0.5 rounded-md bg-black/70 p-1 text-white backdrop-blur-sm group-hover:flex ${toolbarClassName}`}
    >
      {onExpand && (
        <button
          type="button"
          title="Expand preview"
          onClick={(e) => {
            e.stopPropagation();
            onExpand();
          }}
          className="rounded p-1 hover:bg-white/20"
        >
          <Maximize2 className="h-3.5 w-3.5" />
        </button>
      )}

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

      {editable && (
        <button
          type="button"
          title={`Remove ${label}`}
          onClick={(e) => {
            e.stopPropagation();
            onDelete();
          }}
          className="rounded p-1 text-red-300 hover:bg-red-500/30"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
};
