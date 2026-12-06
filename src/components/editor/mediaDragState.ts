import type { Editor } from "@tiptap/react";
import {
  isMediaNodeName,
  moveMediaToDocPos,
  moveMediaToTarget,
  pairBlockWithMediaColumn,
  type DropSide,
} from "./mediaLayoutUtils";

export type MediaDropTarget =
  | {
      kind: "media";
      targetPos: number;
      side: DropSide;
    }
  | {
      kind: "docColumn";
      targetPos: number;
      side: "left" | "right";
      rect: { left: number; top: number; height: number };
    }
  | {
      kind: "docLine";
      insertPos: number;
      rect: { left: number; top: number; width: number };
    };

export interface FloatSnapGuides {
  vGuideX: number | null;
  hGuideY: number | null;
}

type Listener = () => void;

const listeners = new Set<Listener>();
let currentDropTarget: MediaDropTarget | null = null;
let draggingFromPos: number | null = null;
let currentSnapGuides: FloatSnapGuides = { vGuideX: null, hGuideY: null };

function emit() {
  for (const fn of listeners) fn();
}

export function subscribeMediaDrag(fn: Listener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function getMediaDropTarget(): MediaDropTarget | null {
  return currentDropTarget;
}

export function getDraggingMediaPos(): number | null {
  return draggingFromPos;
}

export function getFloatSnapGuides(): FloatSnapGuides {
  return currentSnapGuides;
}

export function setFloatSnapGuides(next: FloatSnapGuides) {
  if (
    currentSnapGuides.vGuideX === next.vGuideX &&
    currentSnapGuides.hGuideY === next.hGuideY
  ) {
    return;
  }
  currentSnapGuides = next;
  emit();
}

export function setMediaDropTarget(next: MediaDropTarget | null) {
  const prev = currentDropTarget;
  const same =
    prev === next ||
    (prev?.kind === "media" &&
      next?.kind === "media" &&
      prev.targetPos === next.targetPos &&
      prev.side === next.side) ||
    (prev?.kind === "docColumn" &&
      next?.kind === "docColumn" &&
      prev.targetPos === next.targetPos &&
      prev.side === next.side) ||
    (prev?.kind === "docLine" &&
      next?.kind === "docLine" &&
      prev.insertPos === next.insertPos &&
      Math.abs(prev.rect.top - next.rect.top) < 1);
  if (same) return;
  currentDropTarget = next;
  emit();
}

/** Hit-tests client coordinates against `[data-media-pos]` cards and picks left/right/above/below edge. */
export function detectMediaDropAtPoint(
  clientX: number,
  clientY: number,
  excludePos?: number | null
): Extract<MediaDropTarget, { kind: "media" }> | null {
  const stack = document.elementsFromPoint(clientX, clientY);
  for (const el of stack) {
    if (!(el instanceof HTMLElement)) continue;
    const card = el.closest("[data-media-pos]") as HTMLElement | null;
    if (!card) continue;
    const rawPos = card.dataset.mediaPos;
    if (!rawPos) continue;
    const targetPos = Number(rawPos);
    if (!Number.isFinite(targetPos) || targetPos === excludePos) continue;

    const rect = card.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) continue;

    const relX = (clientX - rect.left) / rect.width;
    const relY = (clientY - rect.top) / rect.height;

    let side: DropSide;
    if (relY < 0.16) {
      side = "above";
    } else if (relY > 0.84) {
      side = "below";
    } else {
      side = relX < 0.5 ? "left" : "right";
    }
    return { kind: "media", targetPos, side };
  }
  return null;
}

/**
 * Detects a side-by-side media snap, a column snap beside text (`docColumn`),
 * or a horizontal block drop line (`docLine`) anywhere in the document.
 */
export function detectEditorDropTarget(
  editor: Editor,
  clientX: number,
  clientY: number,
  excludePos?: number | null
): MediaDropTarget | null {
  const mediaHit = detectMediaDropAtPoint(clientX, clientY, excludePos);
  if (mediaHit) return mediaHit;

  const editorDom = editor.view.dom as HTMLElement | null;
  if (!editorDom) return null;
  const editorRect = editorDom.getBoundingClientRect();
  if (
    clientX < editorRect.left - 32 ||
    clientX > editorRect.right + 32 ||
    clientY < editorRect.top - 24
  ) {
    return null;
  }

  const coords = editor.view.posAtCoords({ left: clientX, top: clientY });
  if (coords) {
    const $pos = editor.state.doc.resolve(coords.pos);
    if ($pos.depth >= 1) {
      const topNode = $pos.node(1);
      // Support dropping cleanly into an existing columnList column
      if (topNode.type.name === "columnList" && $pos.depth >= 3) {
        const innerPos = $pos.before(3);
        const innerEnd = $pos.after(3);
        const innerDom = editor.view.nodeDOM(innerPos);
        if (innerDom instanceof HTMLElement) {
          const rect = innerDom.getBoundingClientRect();
          const topHalf = clientY < rect.top + rect.height / 2;
          return {
            kind: "docLine",
            insertPos: topHalf ? innerPos : innerEnd,
            rect: {
              left: rect.left,
              top: topHalf ? rect.top - 2 : rect.bottom + 2,
              width: rect.width,
            },
          };
        }
      }

      const blockPos = $pos.before(1);
      const blockEnd = $pos.after(1);
      const blockNode = editor.state.doc.nodeAt(blockPos);
      const blockDom = editor.view.nodeDOM(blockPos);

      if (blockDom instanceof HTMLElement && blockNode) {
        const rect = blockDom.getBoundingClientRect();
        const relX = rect.width > 0 ? (clientX - rect.left) / rect.width : 0.5;
        const relY = rect.height > 0 ? (clientY - rect.top) / rect.height : 0.5;

        const isColumnPairable =
          topNode.type.name !== "columnList" &&
          topNode.type.name !== "mediaRow" &&
          !isMediaNodeName(blockNode.type.name);

        if (
          isColumnPairable &&
          relY >= 0.14 &&
          relY <= 0.86 &&
          (relX < 0.14 || relX > 0.86)
        ) {
          const side: "left" | "right" = relX < 0.5 ? "left" : "right";
          return {
            kind: "docColumn",
            targetPos: blockPos,
            side,
            rect: {
              left: side === "left" ? rect.left : rect.right - 2,
              top: rect.top,
              height: Math.max(24, rect.height),
            },
          };
        }

        const topHalf = clientY < rect.top + rect.height / 2;
        return {
          kind: "docLine",
          insertPos: topHalf ? blockPos : blockEnd,
          rect: {
            left: editorRect.left,
            top: topHalf ? rect.top - 2 : rect.bottom + 2,
            width: editorRect.width,
          },
        };
      }

      return {
        kind: "docLine",
        insertPos: blockEnd,
        rect: {
          left: editorRect.left,
          top: clientY,
          width: editorRect.width,
        },
      };
    }
  }

  const lastChildPos = Math.max(0, editor.state.doc.content.size);
  const lastDom = editorDom.lastElementChild as HTMLElement | null;
  const lineTop = lastDom
    ? lastDom.getBoundingClientRect().bottom + 4
    : editorRect.top + 8;

  return {
    kind: "docLine",
    insertPos: lastChildPos,
    rect: {
      left: editorRect.left,
      top: Math.min(editorRect.bottom, lineTop),
      width: editorRect.width,
    },
  };
}

/**
 * Starts a pointer-driven media drag session.
 * - For `block` / `wrapLeft` / `wrapRight`: drags anywhere in the document (between blocks, beside text columns, or media rows).
 * - For `float` (Free X/Y): slides freely with magnetic snap alignment guides (`0` & horizontal center).
 */
export function startPointerMediaDrag(
  e: React.PointerEvent,
  options: {
    editor: Editor;
    fromPos: number;
    label: string;
    cardEl?: HTMLElement | null;
    isFreeFloat?: boolean;
    startFloatX?: number;
    startFloatY?: number;
    onFloatPreview?: (x: number, y: number) => void;
    onFloatCommit?: (x: number, y: number) => void;
  }
) {
  if (e.button !== 0) return;
  const {
    editor,
    fromPos,
    label,
    cardEl,
    isFreeFloat = false,
    startFloatX = 0,
    startFloatY = 0,
    onFloatPreview,
    onFloatCommit,
  } = options;
  if (!editor.isEditable) return;

  const startX = e.clientX;
  const startY = e.clientY;
  let active = false;
  let ghost: HTMLDivElement | null = null;
  let latestSnappedX = startFloatX;
  let latestSnappedY = startFloatY;

  const editorDom = editor.view.dom as HTMLElement | null;
  const editorRect = editorDom?.getBoundingClientRect() ?? null;
  const cardRect = cardEl?.getBoundingClientRect() ?? null;
  const originLeft = cardRect ? cardRect.left - startFloatX : 0;
  const originTop = cardRect ? cardRect.top - startFloatY : 0;

  const computeFloatWithSnap = (rawX: number, rawY: number) => {
    let x = Math.max(-160, Math.round(rawX));
    let y = Math.max(-240, Math.round(rawY));
    let vGuideX: number | null = null;
    let hGuideY: number | null = null;

    if (Math.abs(x) <= 10 && cardRect) {
      x = 0;
      vGuideX = originLeft;
    } else if (editorRect && cardRect) {
      const editorCenter = editorRect.left + editorRect.width / 2;
      const cardCenter = originLeft + x + cardRect.width / 2;
      if (Math.abs(cardCenter - editorCenter) <= 10) {
        x = Math.round(editorCenter - cardRect.width / 2 - originLeft);
        vGuideX = editorCenter;
      }
    }

    if (Math.abs(y) <= 10 && cardRect) {
      y = 0;
      hGuideY = originTop;
    }

    return { x, y, vGuideX, hGuideY };
  };

  const ensureGhost = (x: number, y: number) => {
    if (ghost || isFreeFloat) return;
    ghost = document.createElement("div");
    ghost.textContent = label || "Media";
    ghost.style.cssText =
      "position:fixed;z-index:9999;pointer-events:none;padding:4px 10px;border-radius:6px;font-size:12px;font-weight:500;background:var(--np-accent);color:#fff;box-shadow:0 8px 20px rgba(0,0,0,0.28);max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;";
    ghost.style.left = `${x + 12}px`;
    ghost.style.top = `${y + 12}px`;
    document.body.appendChild(ghost);
  };

  const cleanup = () => {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onUp);
    if (ghost) {
      ghost.remove();
      ghost = null;
    }
    draggingFromPos = null;
    setMediaDropTarget(null);
    setFloatSnapGuides({ vGuideX: null, hGuideY: null });
  };

  const onMove = (moveEvt: PointerEvent) => {
    const dx = moveEvt.clientX - startX;
    const dy = moveEvt.clientY - startY;
    if (!active) {
      if (Math.hypot(dx, dy) < 5) return;
      active = true;
      draggingFromPos = fromPos;
      emit();
    }

    if (isFreeFloat) {
      const snapped = computeFloatWithSnap(startFloatX + dx, startFloatY + dy);
      latestSnappedX = snapped.x;
      latestSnappedY = snapped.y;
      setFloatSnapGuides({ vGuideX: snapped.vGuideX, hGuideY: snapped.hGuideY });
      onFloatPreview?.(snapped.x, snapped.y);
      return;
    }

    ensureGhost(moveEvt.clientX, moveEvt.clientY);
    if (ghost) {
      ghost.style.left = `${moveEvt.clientX + 12}px`;
      ghost.style.top = `${moveEvt.clientY + 12}px`;
    }
    const target = detectEditorDropTarget(
      editor,
      moveEvt.clientX,
      moveEvt.clientY,
      fromPos
    );
    setMediaDropTarget(target);
  };

  const onUp = (upEvt: PointerEvent) => {
    if (active && isFreeFloat) {
      const finalX = latestSnappedX;
      const finalY = latestSnappedY;
      cleanup();
      onFloatCommit?.(finalX, finalY);
      return;
    }

    const target = active
      ? detectEditorDropTarget(editor, upEvt.clientX, upEvt.clientY, fromPos)
      : null;
    cleanup();
    if (!target) return;

    if (target.kind === "media") {
      moveMediaToTarget(editor, fromPos, target.targetPos, target.side);
    } else if (target.kind === "docColumn") {
      pairBlockWithMediaColumn(editor, fromPos, target.targetPos, target.side);
    } else {
      moveMediaToDocPos(editor, fromPos, target.insertPos);
    }
  };

  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onUp);
}
