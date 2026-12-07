import type { Editor } from "@tiptap/react";
import { moveInlineMediaToPos } from "./mediaLayoutUtils";

export interface InlineDropCaret {
  insertPos: number;
  rect: { left: number; top: number; height: number };
}

type Listener = () => void;

const listeners = new Set<Listener>();
let currentDropCaret: InlineDropCaret | null = null;
let draggingFromPos: number | null = null;

function emit() {
  for (const fn of listeners) fn();
}

export function subscribeMediaDrag(fn: Listener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function getInlineDropCaret(): InlineDropCaret | null {
  return currentDropCaret;
}

export function getDraggingMediaPos(): number | null {
  return draggingFromPos;
}

export function setInlineDropCaret(next: InlineDropCaret | null) {
  const prev = currentDropCaret;
  if (
    prev === next ||
    (prev &&
      next &&
      prev.insertPos === next.insertPos &&
      Math.abs(prev.rect.top - next.rect.top) < 1 &&
      Math.abs(prev.rect.left - next.rect.left) < 1)
  ) {
    return;
  }
  currentDropCaret = next;
  emit();
}

/** Finds the exact inline caret position inside the editor (or to the left/right of another media item). */
export function detectInlineDropCaret(
  editor: Editor,
  clientX: number,
  clientY: number,
  excludePos?: number | null
): InlineDropCaret | null {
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

  // If cursor is directly over a media card, snap to its left or right side
  const stack = document.elementsFromPoint(clientX, clientY);
  for (const el of stack) {
    if (!(el instanceof HTMLElement)) continue;
    const card = el.closest("[data-media-pos]") as HTMLElement | null;
    if (!card?.dataset.mediaPos) continue;
    const targetPos = Number(card.dataset.mediaPos);
    if (!Number.isFinite(targetPos) || targetPos === excludePos) continue;

    const targetNode = editor.state.doc.nodeAt(targetPos);
    if (!targetNode) continue;

    const rect = card.getBoundingClientRect();
    const isLeft = clientX < rect.left + rect.width / 2;
    return {
      insertPos: isLeft ? targetPos : targetPos + targetNode.nodeSize,
      rect: {
        left: isLeft ? rect.left - 2 : rect.right + 2,
        top: rect.top,
        height: Math.max(24, rect.height),
      },
    };
  }

  // Otherwise map cursor coordinates directly to ProseMirror inline caret
  const coords = editor.view.posAtCoords({ left: clientX, top: clientY });
  if (coords) {
    try {
      const caretCoords = editor.view.coordsAtPos(coords.pos);
      return {
        insertPos: coords.pos,
        rect: {
          left: caretCoords.left,
          top: caretCoords.top,
          height: Math.max(18, caretCoords.bottom - caretCoords.top),
        },
      };
    } catch {
      return {
        insertPos: coords.pos,
        rect: { left: clientX, top: clientY - 10, height: 22 },
      };
    }
  }

  // Fallback to end of document
  const endPos = Math.max(0, editor.state.doc.content.size - 1);
  try {
    const caretCoords = editor.view.coordsAtPos(endPos);
    return {
      insertPos: endPos,
      rect: {
        left: caretCoords.left,
        top: caretCoords.top,
        height: Math.max(18, caretCoords.bottom - caretCoords.top),
      },
    };
  } catch {
    return null;
  }
}

/** Word-style pointer drag to move an inline media item anywhere in text or beside another image. */
export function startPointerMediaDrag(
  e: React.PointerEvent,
  editor: Editor,
  fromPos: number,
  label: string
) {
  if (e.button !== 0 || !editor.isEditable) return;

  const startX = e.clientX;
  const startY = e.clientY;
  let active = false;
  let ghost: HTMLDivElement | null = null;

  const ensureGhost = (x: number, y: number) => {
    if (ghost) return;
    ghost = document.createElement("div");
    ghost.textContent = label || "Media";
    ghost.style.cssText =
      "position:fixed;z-index:9999;pointer-events:none;padding:4px 10px;border-radius:6px;font-size:12px;font-weight:500;background:var(--np-accent);color:#fff;box-shadow:0 8px 20px rgba(0,0,0,0.28);max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;";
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
    setInlineDropCaret(null);
  };

  const onMove = (moveEvt: PointerEvent) => {
    const dist = Math.hypot(moveEvt.clientX - startX, moveEvt.clientY - startY);
    if (!active) {
      if (dist < 5) return;
      active = true;
      draggingFromPos = fromPos;
      emit();
    }
    ensureGhost(moveEvt.clientX, moveEvt.clientY);
    if (ghost) {
      ghost.style.left = `${moveEvt.clientX + 12}px`;
      ghost.style.top = `${moveEvt.clientY + 12}px`;
    }
    setInlineDropCaret(
      detectInlineDropCaret(editor, moveEvt.clientX, moveEvt.clientY, fromPos)
    );
  };

  const onUp = (upEvt: PointerEvent) => {
    const target = active
      ? detectInlineDropCaret(editor, upEvt.clientX, upEvt.clientY, fromPos)
      : null;
    cleanup();
    if (target) {
      moveInlineMediaToPos(editor, fromPos, target.insertPos);
    }
  };

  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onUp);
}
