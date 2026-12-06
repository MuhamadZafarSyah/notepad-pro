import React, { useEffect, useState } from "react";
import type { Editor } from "@tiptap/react";
import {
  ArrowLeft,
  ArrowRight,
  Columns2,
  FolderOpen,
  GripVertical,
  Maximize2,
  Move,
  Plus,
  Rows2,
  Trash2,
} from "lucide-react";
import { api } from "../../lib/tauriApi";
import type { MediaLayoutMode } from "./mediaExtensions";
import {
  detachMediaFromRow,
  getMediaContext,
  MEDIA_LAYOUT_OPTIONS,
  moveMediaInRow,
  pairWithAdjacentMedia,
  pickAndInsertMediaBeside,
  resetMediaFloatPosition,
  setMediaBehindText,
  setMediaLayoutMode,
  type DropSide,
} from "./mediaLayoutUtils";
import {
  getDraggingMediaPos,
  getMediaDropTarget,
  startPointerMediaDrag,
  subscribeMediaDrag,
} from "./mediaDragState";

export type ResizeEdge = "left" | "right" | "top" | "bottom";

/** Smooth 60fps resize preview that commits a single ProseMirror Undo transaction on mouseup. */
export function useCoalescedMediaResize(options: {
  boxRef: React.RefObject<HTMLElement | null>;
  inRow: boolean;
  width: number | null;
  defaultWidth: number;
  defaultAspect: number;
  minWidth: number;
  maxWidth: number;
  rowFlex: number | null;
  updateAttributes: (attrs: Record<string, unknown>) => void;
}) {
  const {
    boxRef,
    inRow,
    width,
    defaultWidth,
    defaultAspect,
    minWidth,
    maxWidth,
    rowFlex,
    updateAttributes,
  } = options;

  const [preview, setPreview] = useState<{
    width?: number;
    rowFlex?: number;
  } | null>(null);

  const startResize = (edge: ResizeEdge, e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const rect = boxRef.current?.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const startW = rect?.width || width || defaultWidth;
    const startH = rect?.height || Math.round(startW / defaultAspect);
    const startFlex = rowFlex && rowFlex > 0 ? rowFlex : 1;
    const aspect = startH > 0 ? startW / startH : defaultAspect;

    let finalPatch: { width?: number; rowFlex?: number } | null = null;

    const onMove = (moveEvt: MouseEvent) => {
      const dx = moveEvt.clientX - startX;
      const dy = moveEvt.clientY - startY;
      let delta = 0;
      if (edge === "right") delta = dx;
      else if (edge === "left") delta = -dx;
      else if (edge === "bottom") delta = dy * aspect;
      else if (edge === "top") delta = -dy * aspect;

      if (inRow) {
        const ratio = Math.max(
          0.45,
          Math.min(3.0, (startW + delta) / Math.max(120, startW))
        );
        finalPatch = { rowFlex: Number((startFlex * ratio).toFixed(2)) };
      } else {
        const nextW = Math.max(minWidth, Math.min(maxWidth, Math.round(startW + delta)));
        finalPatch = { width: nextW };
      }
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
    effectiveRowFlex: preview?.rowFlex ?? rowFlex,
    startResize,
  };
}

/** Syncs parent `.react-renderer` CSS when media sits in a `mediaRow`, wraps around text, or floats freely. */
export function useMediaNodeLayoutSync(
  boxRef: React.RefObject<HTMLElement | null>,
  options: {
    inRow: boolean;
    rowFlex: number | null;
    layout: MediaLayoutMode;
    width: number | null;
    behindText?: boolean;
  }
) {
  const { inRow, rowFlex, layout, width, behindText = false } = options;

  useEffect(() => {
    const rendererEl = boxRef.current?.closest(".react-renderer") as HTMLElement | null;
    if (!rendererEl) return;

    rendererEl.style.flex = "";
    rendererEl.style.minWidth = "";
    rendererEl.style.float = "";
    rendererEl.style.margin = "";
    rendererEl.style.maxWidth = "";
    rendererEl.style.width = "";
    rendererEl.style.position = "";
    rendererEl.style.height = "";
    rendererEl.style.overflow = "";
    rendererEl.style.zIndex = "";
    rendererEl.style.opacity = "";

    if (inRow) {
      const grow = rowFlex && rowFlex > 0 ? rowFlex : 1;
      rendererEl.style.flex = `${grow} 1 200px`;
      rendererEl.style.minWidth = "0";
    } else if (layout === "wrapLeft") {
      rendererEl.style.float = "left";
      rendererEl.style.margin = "4px 16px 10px 0";
      rendererEl.style.maxWidth = "65%";
      rendererEl.style.width = width ? `${width}px` : "320px";
    } else if (layout === "wrapRight") {
      rendererEl.style.float = "right";
      rendererEl.style.margin = "4px 0 10px 16px";
      rendererEl.style.maxWidth = "65%";
      rendererEl.style.width = width ? `${width}px` : "320px";
    } else if (layout === "float") {
      rendererEl.style.position = "relative";
      rendererEl.style.height = "0px";
      rendererEl.style.overflow = "visible";
      rendererEl.style.zIndex = behindText ? "0" : "20";
      if (behindText) {
        rendererEl.style.opacity = "0.75";
      }
    }
  }, [boxRef, inRow, rowFlex, layout, width, behindText]);
}

/** Subscribes to active drag-drop target state for highlighting snap zones on media cards. */
export function useMediaDropIndicator(pos: number | undefined): {
  dropSide: DropSide | null;
  isDraggingSelf: boolean;
} {
  const [state, setState] = useState(() => ({
    target: getMediaDropTarget(),
    draggingPos: getDraggingMediaPos(),
  }));

  useEffect(() => {
    return subscribeMediaDrag(() => {
      setState({
        target: getMediaDropTarget(),
        draggingPos: getDraggingMediaPos(),
      });
    });
  }, []);

  const dropSide =
    typeof pos === "number" &&
    state.target?.kind === "media" &&
    state.target.targetPos === pos
      ? state.target.side
      : null;
  const isDraggingSelf = typeof pos === "number" && state.draggingPos === pos;

  return { dropSide, isDraggingSelf };
}

export const MediaDropOverlay: React.FC<{ side: DropSide | null }> = ({ side }) => {
  if (!side) return null;
  const barPos =
    side === "left"
      ? "top-1 bottom-1 left-0 w-1"
      : side === "right"
      ? "top-1 right-0 bottom-1 w-1"
      : side === "above"
      ? "top-0 right-1 left-1 h-1"
      : "right-1 bottom-0 left-1 h-1";

  return (
    <>
      <div className="pointer-events-none absolute inset-0 z-20 rounded-xl ring-2 ring-[#0067c0]/40 dark:ring-[#4cc2ff]/45" />
      <div
        className={`pointer-events-none absolute z-30 rounded-full shadow-sm ${barPos}`}
        style={{ backgroundColor: "var(--np-accent)" }}
      />
    </>
  );
};

interface MediaDragBadgeProps {
  editor: Editor;
  pos: number | undefined;
  label: string;
  caption?: string;
  cardRef?: React.RefObject<HTMLElement | null>;
  layout?: MediaLayoutMode;
  floatX?: number;
  floatY?: number;
  onFloatPreview?: (x: number, y: number) => void;
  onFloatCommit?: (x: number, y: number) => void;
}

export const MediaDragBadge: React.FC<MediaDragBadgeProps> = ({
  editor,
  pos,
  label,
  caption,
  cardRef,
  layout = "block",
  floatX = 0,
  floatY = 0,
  onFloatPreview,
  onFloatCommit,
}) => {
  const editable = editor.isEditable;
  return (
    <div className="no-print absolute top-2 left-2 z-10 flex max-w-[70%] items-center gap-1.5">
      {editable && typeof pos === "number" && (
        <button
          type="button"
          title={
            layout === "float"
              ? "Drag anywhere on canvas"
              : "Drag anywhere in note or beside another block"
          }
          aria-label="Drag media to reposition"
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            startPointerMediaDrag(e, {
              editor,
              fromPos: pos,
              label,
              cardEl: cardRef?.current,
              isFreeFloat: layout === "float",
              startFloatX: floatX,
              startFloatY: floatY,
              onFloatPreview,
              onFloatCommit,
            });
          }}
          className="flex h-6 w-6 shrink-0 cursor-grab items-center justify-center rounded-md bg-black/65 text-white opacity-0 backdrop-blur-sm transition-opacity group-hover:opacity-100 active:cursor-grabbing"
        >
          {layout === "float" ? (
            <Move className="h-3.5 w-3.5" />
          ) : (
            <GripVertical className="h-3.5 w-3.5" />
          )}
        </button>
      )}
      {caption && (
        <span className="truncate rounded-md bg-black/55 px-2 py-0.5 font-mono text-[11px] text-white/90 backdrop-blur-sm">
          {caption}
        </span>
      )}
    </div>
  );
};

interface MediaHoverActionsProps {
  editor: Editor;
  pos: number | undefined;
  sourcePath: string;
  label: string;
  layout: MediaLayoutMode;
  behindText?: boolean;
  renderedWidth?: number;
  toolbarClassName?: string;
  onExpand?: () => void;
  onDelete: () => void;
}

export const MediaHoverToolbar: React.FC<MediaHoverActionsProps> = ({
  editor,
  pos,
  sourcePath,
  label,
  layout,
  behindText = false,
  renderedWidth,
  toolbarClassName = "top-2 right-2",
  onExpand,
  onDelete,
}) => {
  const [layoutOpen, setLayoutOpen] = useState(false);
  const editable = editor.isEditable;
  const ctx =
    typeof pos === "number"
      ? getMediaContext(editor, pos)
      : {
          inRow: false,
          rowPos: null,
          indexInRow: -1,
          rowCount: 0,
          prevAdjacentMediaPos: null,
          nextAdjacentMediaPos: null,
        };

  const canPairAdjacent =
    !ctx.inRow &&
    layout === "block" &&
    (ctx.prevAdjacentMediaPos !== null || ctx.nextAdjacentMediaPos !== null);

  return (
    <div
      onMouseLeave={() => setLayoutOpen(false)}
      className={`no-print absolute z-20 flex items-center gap-0.5 rounded-md bg-black/75 p-1 text-white backdrop-blur-sm transition-opacity ${
        layoutOpen ? "flex opacity-100" : "hidden group-hover:flex"
      } ${toolbarClassName}`}
    >
      {editable && typeof pos === "number" && (
        <>
          {ctx.inRow && ctx.indexInRow > 0 && (
            <button
              type="button"
              title="Move left"
              onClick={(e) => {
                e.stopPropagation();
                moveMediaInRow(editor, pos, "left");
              }}
              className="rounded p-1 hover:bg-white/20"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
            </button>
          )}
          {ctx.inRow && ctx.indexInRow < ctx.rowCount - 1 && (
            <button
              type="button"
              title="Move right"
              onClick={(e) => {
                e.stopPropagation();
                moveMediaInRow(editor, pos, "right");
              }}
              className="rounded p-1 hover:bg-white/20"
            >
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
          {ctx.inRow && (
            <button
              type="button"
              title="Stack on separate line"
              onClick={(e) => {
                e.stopPropagation();
                detachMediaFromRow(editor, pos);
              }}
              className="rounded p-1 hover:bg-white/20"
            >
              <Rows2 className="h-3.5 w-3.5" />
            </button>
          )}
          {canPairAdjacent && (
            <button
              type="button"
              title="Place side-by-side with adjacent media"
              onClick={(e) => {
                e.stopPropagation();
                pairWithAdjacentMedia(
                  editor,
                  pos,
                  ctx.prevAdjacentMediaPos !== null ? "prev" : "next"
                );
              }}
              className="rounded p-1 hover:bg-white/20"
            >
              <Columns2 className="h-3.5 w-3.5" />
            </button>
          )}

          {/* .docx-style Wrap & Position popover */}
          <div className="relative">
            <button
              type="button"
              title="Position & text wrapping"
              onClick={(e) => {
                e.stopPropagation();
                setLayoutOpen((o) => !o);
              }}
              className={`rounded px-1.5 py-1 text-[11px] font-medium hover:bg-white/20 ${
                layout !== "block" ? "bg-white/20 text-[#7dd3fc]" : ""
              }`}
            >
              {layout === "wrapLeft"
                ? "Wrap L"
                : layout === "wrapRight"
                ? "Wrap R"
                : layout === "float"
                ? "Free"
                : "Wrap"}
            </button>

            {layoutOpen && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute top-full right-0 z-30 mt-1 w-48 rounded-lg border p-1 text-[11.5px] shadow-xl"
                style={{
                  backgroundColor: "var(--np-surface)",
                  borderColor: "var(--np-border)",
                  color: "var(--np-text)",
                }}
              >
                {MEDIA_LAYOUT_OPTIONS.map((opt) => {
                  const active = layout === opt.id && !ctx.inRow;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setLayoutOpen(false);
                        setMediaLayoutMode(editor, pos, opt.id, renderedWidth);
                      }}
                      className={`flex w-full items-center justify-between rounded px-2.5 py-1.5 text-left ${
                        active
                          ? "bg-black/10 font-medium dark:bg-white/15"
                          : "hover:bg-black/5 dark:hover:bg-white/10"
                      }`}
                    >
                      <span>{opt.label}</span>
                      {active && <span>✓</span>}
                    </button>
                  );
                })}
                {layout === "float" && !ctx.inRow && (
                  <div
                    className="mt-1 space-y-0.5 border-t pt-1"
                    style={{ borderColor: "var(--np-border)" }}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setLayoutOpen(false);
                        setMediaBehindText(editor, pos, !behindText);
                      }}
                      className="flex w-full items-center justify-between rounded px-2.5 py-1.5 text-left hover:bg-black/5 dark:hover:bg-white/10"
                    >
                      <span>{behindText ? "Bring in front of text" : "Send behind text"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setLayoutOpen(false);
                        resetMediaFloatPosition(editor, pos);
                      }}
                      className="flex w-full items-center justify-between rounded px-2.5 py-1.5 text-left hover:bg-black/5 dark:hover:bg-white/10"
                    >
                      <span>Reset position</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            title={`Add media beside ${label}`}
            onClick={(e) => {
              e.stopPropagation();
              void pickAndInsertMediaBeside(editor, pos, "right");
            }}
            className="rounded p-1 hover:bg-white/20"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </>
      )}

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
