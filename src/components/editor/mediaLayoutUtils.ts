import type { Editor } from "@tiptap/react";
import type { Node as PmNode } from "@tiptap/pm/model";
import { NodeSelection } from "@tiptap/pm/state";
import { open as openFileDialog } from "@tauri-apps/plugin-dialog";
import {
  api,
  fileNameFromPath,
  isAudioPath,
  isImagePath,
  isVideoPath,
} from "../../lib/tauriApi";

import type { MediaLayoutMode } from "./mediaExtensions";

export type MediaNodeTypeName = "localImage" | "localVideo" | "localAudio";
export type DropSide = "left" | "right" | "above" | "below";

const LAYOUT_KEYS: Array<{
  id: MediaLayoutMode;
  label: string;
  shortLabel: string;
}> = [
  { id: "block", label: "Block / Inline row", shortLabel: "Block" },
  { id: "wrapLeft", label: "Wrap text right (Float Left)", shortLabel: "Wrap L" },
  { id: "wrapRight", label: "Wrap text left (Float Right)", shortLabel: "Wrap R" },
  { id: "float", label: "Free position (Drag X/Y)", shortLabel: "Free" },
];

export const MEDIA_LAYOUT_OPTIONS = LAYOUT_KEYS;

export interface MediaContextInfo {
  inRow: boolean;
  rowPos: number | null;
  indexInRow: number;
  rowCount: number;
  prevAdjacentMediaPos: number | null;
  nextAdjacentMediaPos: number | null;
}

export function isMediaNodeName(name: string): name is MediaNodeTypeName {
  return name === "localImage" || name === "localVideo" || name === "localAudio";
}

export function buildMediaNodeAttrs(
  filePath: string,
  kind: MediaNodeTypeName,
  mode: "reference" | "managed" = "reference"
): Record<string, unknown> {
  const base = {
    sourcePath: filePath,
    mode,
    name: fileNameFromPath(filePath),
    align: "left",
    rowFlex: null,
  };
  if (kind === "localVideo") {
    return { ...base, width: 560 };
  }
  if (kind === "localAudio") {
    return { ...base, width: 440 };
  }
  return { ...base, width: null };
}

export function buildMediaNodeSpec(
  filePath: string,
  kind: MediaNodeTypeName,
  mode: "reference" | "managed" = "reference"
) {
  return {
    type: kind,
    attrs: buildMediaNodeAttrs(filePath, kind, mode),
  };
}

export function mediaTypeFromPath(filePath: string): MediaNodeTypeName | null {
  if (isImagePath(filePath)) return "localImage";
  if (isVideoPath(filePath)) return "localVideo";
  if (isAudioPath(filePath)) return "localAudio";
  return null;
}

function isEmptyParagraph(node: PmNode | null): boolean {
  return !!node && node.type.name === "paragraph" && node.content.size === 0;
}

/**
 * Inspects a media node's position inside `doc` (either top-level block or inside a `mediaRow`).
 */
export function getMediaContext(editor: Editor, pos: number): MediaContextInfo {
  const { doc } = editor.state;
  if (pos < 0 || pos >= doc.content.size) {
    return {
      inRow: false,
      rowPos: null,
      indexInRow: -1,
      rowCount: 0,
      prevAdjacentMediaPos: null,
      nextAdjacentMediaPos: null,
    };
  }

  const $pos = doc.resolve(pos);
  const parent = $pos.parent;

  if (parent.type.name === "mediaRow") {
    return {
      inRow: true,
      rowPos: $pos.before(),
      indexInRow: $pos.index(),
      rowCount: parent.childCount,
      prevAdjacentMediaPos: null,
      nextAdjacentMediaPos: null,
    };
  }

  // Standalone top-level media node: look at immediate neighbor (skipping 1 empty spacer paragraph if present)
  const parentIndex = $pos.index();
  let prevAdjacentMediaPos: number | null = null;
  for (let i = parentIndex - 1; i >= Math.max(0, parentIndex - 2); i--) {
    const cand = parent.child(i);
    if (isMediaNodeName(cand.type.name) || cand.type.name === "mediaRow") {
      let offset = $pos.start();
      for (let k = 0; k < i; k++) offset += parent.child(k).nodeSize;
      prevAdjacentMediaPos = offset;
      break;
    }
    if (!isEmptyParagraph(cand)) break;
  }

  let nextAdjacentMediaPos: number | null = null;
  for (let i = parentIndex + 1; i <= Math.min(parent.childCount - 1, parentIndex + 2); i++) {
    const cand = parent.child(i);
    if (isMediaNodeName(cand.type.name) || cand.type.name === "mediaRow") {
      let offset = $pos.start();
      for (let k = 0; k < i; k++) offset += parent.child(k).nodeSize;
      nextAdjacentMediaPos = offset;
      break;
    }
    if (!isEmptyParagraph(cand)) break;
  }

  return {
    inRow: false,
    rowPos: null,
    indexInRow: -1,
    rowCount: 0,
    prevAdjacentMediaPos,
    nextAdjacentMediaPos,
  };
}

/** Inserts an array of media node specs, automatically pairing 2+ items side by side in a `mediaRow`. */
export function insertMediaSpecs(
  editor: Editor,
  specs: Array<{ type: MediaNodeTypeName; attrs: Record<string, unknown> }>
) {
  if (specs.length === 0) return;
  const contentBlock =
    specs.length === 1
      ? specs[0]
      : {
          type: "mediaRow",
          attrs: { align: "left" },
          content: specs,
        };

  editor
    .chain()
    .focus()
    .insertContent([contentBlock, { type: "paragraph" }])
    .run();
}

/** Places a new media node directly beside an existing media block (left or right). */
export function insertMediaBesideNode(
  editor: Editor,
  targetPos: number,
  newSpec: { type: MediaNodeTypeName; attrs: Record<string, unknown> },
  side: "left" | "right" = "right"
) {
  const { state, view } = editor;
  const { schema, doc } = state;
  const targetNode = doc.nodeAt(targetPos);
  if (!targetNode || !isMediaNodeName(targetNode.type.name)) return;

  const newPmNode = schema.nodeFromJSON(newSpec);
  const $target = doc.resolve(targetPos);
  const tr = state.tr;

  if ($target.parent.type.name === "mediaRow") {
    const insertAt = side === "left" ? targetPos : targetPos + targetNode.nodeSize;
    tr.insert(insertAt, newPmNode);
  } else {
    const mediaRowType = schema.nodes.mediaRow;
    if (!mediaRowType) return;
    const pair = side === "left" ? [newPmNode, targetNode] : [targetNode, newPmNode];
    const rowNode = mediaRowType.create({ align: targetNode.attrs.align || "left" }, pair);
    tr.replaceWith(targetPos, targetPos + targetNode.nodeSize, rowNode);
  }

  view.dispatch(tr.scrollIntoView());
}

/** Merges a standalone media node with an adjacent media block (or mediaRow) into a single side-by-side row. */
export function pairWithAdjacentMedia(
  editor: Editor,
  pos: number,
  direction: "prev" | "next"
) {
  const ctx = getMediaContext(editor, pos);
  if (ctx.inRow) return;
  const neighborPos =
    direction === "prev" ? ctx.prevAdjacentMediaPos : ctx.nextAdjacentMediaPos;
  if (neighborPos === null) return;

  moveMediaToTarget(editor, pos, neighborPos, direction === "prev" ? "right" : "left");
}

/** Reorders a media item left or right inside its `mediaRow`. */
export function moveMediaInRow(
  editor: Editor,
  pos: number,
  direction: "left" | "right"
) {
  const { state, view } = editor;
  const { doc } = state;
  const $pos = doc.resolve(pos);
  const parent = $pos.parent;
  if (parent.type.name !== "mediaRow") return;

  const idx = $pos.index();
  const swapIdx = direction === "left" ? idx - 1 : idx + 1;
  if (swapIdx < 0 || swapIdx >= parent.childCount) return;

  const rowStart = $pos.start();
  const children: PmNode[] = [];
  for (let i = 0; i < parent.childCount; i++) {
    children.push(parent.child(i));
  }
  const [moved] = children.splice(idx, 1);
  children.splice(swapIdx, 0, moved);

  const newRow = parent.type.create(parent.attrs, children);
  const rowPos = $pos.before();
  const tr = state.tr.replaceWith(rowPos, rowPos + parent.nodeSize, newRow);

  let newSelectedPos = rowStart;
  for (let i = 0; i < swapIdx; i++) {
    newSelectedPos += children[i].nodeSize;
  }
  tr.setSelection(NodeSelection.create(tr.doc, newSelectedPos));
  view.dispatch(tr.scrollIntoView());
}

/** Removes a media item from a `mediaRow` and places it on its own line below the row. */
export function detachMediaFromRow(editor: Editor, pos: number) {
  const { state, view } = editor;
  const { doc } = state;
  const $pos = doc.resolve(pos);
  const parent = $pos.parent;
  if (parent.type.name !== "mediaRow") return;

  const node = doc.nodeAt(pos);
  if (!node) return;

  const rowPos = $pos.before();
  const rowEnd = rowPos + parent.nodeSize;
  const tr = state.tr;

  // Insert detached node after the row, then delete from row (or unwrap if only 1 left)
  const remaining: PmNode[] = [];
  for (let i = 0; i < parent.childCount; i++) {
    if (i !== $pos.index()) {
      remaining.push(parent.child(i));
    }
  }

  const standaloneNode = node.type.create({ ...node.attrs, rowFlex: null });
  const replacement: PmNode[] = [];
  if (remaining.length === 1) {
    const only = remaining[0];
    replacement.push(only.type.create({ ...only.attrs, rowFlex: null }));
  } else if (remaining.length > 1) {
    replacement.push(parent.type.create(parent.attrs, remaining));
  }
  replacement.push(standaloneNode);

  tr.replaceWith(rowPos, rowEnd, replacement);
  const insertedPos = rowPos + replacement[0].nodeSize;
  tr.setSelection(NodeSelection.create(tr.doc, insertedPos));
  view.dispatch(tr.scrollIntoView());
}

/**
 * Moves an existing media node (`fromPos`) next to (`left`/`right`) or stacked (`above`/`below`)
 * another media node (`targetPos`). Works whether either node is standalone or inside a `mediaRow`.
 */
export function moveMediaToTarget(
  editor: Editor,
  fromPos: number,
  targetPos: number,
  side: DropSide
) {
  const { state, view } = editor;
  const { doc, schema } = state;
  if (fromPos === targetPos) return;

  const sourceNode = doc.nodeAt(fromPos);
  const targetNode = doc.nodeAt(targetPos);
  if (!sourceNode || !isMediaNodeName(sourceNode.type.name)) return;
  if (!targetNode) return;

  // Support dropping onto a `mediaRow` directly by snapping to first/last child
  let resolvedTargetPos = targetPos;
  let resolvedTargetNode = targetNode;
  if (targetNode.type.name === "mediaRow" && targetNode.childCount > 0) {
    if (side === "left") {
      resolvedTargetPos = targetPos + 1;
      resolvedTargetNode = targetNode.child(0);
    } else {
      let off = targetPos + 1;
      for (let i = 0; i < targetNode.childCount - 1; i++) {
        off += targetNode.child(i).nodeSize;
      }
      resolvedTargetPos = off;
      resolvedTargetNode = targetNode.child(targetNode.childCount - 1);
    }
  }

  if (!isMediaNodeName(resolvedTargetNode.type.name)) return;
  if (fromPos === resolvedTargetPos) return;

  const tr = state.tr;
  const movedNode =
    side === "above" || side === "below"
      ? sourceNode.type.create({
          ...sourceNode.attrs,
          rowFlex: null,
          layout: sourceNode.attrs.layout || "block",
        })
      : sourceNode.type.create({
          ...sourceNode.attrs,
          layout: "block",
          floatX: 0,
          floatY: 0,
        });

  // 1. Delete source node cleanly (and unwrap source row if needed via appendTransaction or direct replacement)
  const mappedTarget = tr.doc.resolve(resolvedTargetPos);
  const targetMarker = resolvedTargetPos;

  tr.delete(fromPos, fromPos + sourceNode.nodeSize);
  const newTargetPos = tr.mapping.map(targetMarker);
  const afterDeleteTarget = tr.doc.nodeAt(newTargetPos);
  if (!afterDeleteTarget) return;

  const $target = tr.doc.resolve(newTargetPos);
  const isHorizontal = side === "left" || side === "right";

  if (isHorizontal) {
    if ($target.parent.type.name === "mediaRow") {
      const insertAt =
        side === "left" ? newTargetPos : newTargetPos + afterDeleteTarget.nodeSize;
      tr.insert(insertAt, movedNode);
      tr.setSelection(NodeSelection.create(tr.doc, insertAt));
    } else {
      const mediaRowType = schema.nodes.mediaRow;
      if (!mediaRowType) return;
      const pair =
        side === "left"
          ? [movedNode, afterDeleteTarget]
          : [afterDeleteTarget, movedNode];
      const row = mediaRowType.create(
        { align: afterDeleteTarget.attrs.align || "left" },
        pair
      );
      tr.replaceWith(newTargetPos, newTargetPos + afterDeleteTarget.nodeSize, row);
      const selectedOffset =
        side === "left" ? newTargetPos + 1 : newTargetPos + 1 + afterDeleteTarget.nodeSize;
      tr.setSelection(NodeSelection.create(tr.doc, selectedOffset));
    }
  } else {
    // Vertical stack (`above` / `below`): always insert as top-level block outside any mediaRow
    const insertBlockAt =
      $target.parent.type.name === "mediaRow"
        ? side === "above"
          ? $target.before()
          : $target.after()
        : side === "above"
        ? newTargetPos
        : newTargetPos + afterDeleteTarget.nodeSize;

    // Avoid self-op if moving right next to old position
    void mappedTarget;
    tr.insert(insertBlockAt, movedNode);
    tr.setSelection(NodeSelection.create(tr.doc, insertBlockAt));
  }

  view.dispatch(tr.scrollIntoView());
}

/** Opens a multi-type file picker and inserts selected media file(s) right next to `targetPos`. */
export async function pickAndInsertMediaBeside(
  editor: Editor,
  targetPos: number,
  side: "left" | "right" = "right"
) {
  const picked = await openFileDialog({
    multiple: true,
    filters: [
      {
        name: "Images, Video & Audio",
        extensions: [
          "png",
          "jpg",
          "jpeg",
          "webp",
          "gif",
          "bmp",
          "svg",
          "mp4",
          "webm",
          "mov",
          "m4v",
          "ogg",
          "mp3",
          "wav",
          "m4a",
          "aac",
          "flac",
          "opus",
          "weba",
        ],
      },
    ],
  });
  if (!picked) return;

  const list = Array.isArray(picked) ? picked : [picked];
  let anchorPos = targetPos;
  for (const filePath of list) {
    const kind = mediaTypeFromPath(filePath);
    if (!kind) continue;
    await api.allowAssetPath(filePath).catch(() => {});
    insertMediaBesideNode(editor, anchorPos, buildMediaNodeSpec(filePath, kind), side);
    if (side === "right") {
      // Advance anchor so multiple files stay in natural left-to-right order
      const targetNode = editor.state.doc.nodeAt(anchorPos);
      if (targetNode?.type.name === "mediaRow") {
        anchorPos += 1 + targetNode.child(0).nodeSize;
      } else if (targetNode) {
        anchorPos += 1 + targetNode.nodeSize;
      }
    }
  }
}

/** Moves an existing media node to any top-level block boundary in `doc` (between paragraphs, headings, etc.). */
export function moveMediaToDocPos(
  editor: Editor,
  fromPos: number,
  insertPos: number
) {
  const { state, view } = editor;
  const { doc } = state;
  const sourceNode = doc.nodeAt(fromPos);
  if (!sourceNode || !isMediaNodeName(sourceNode.type.name)) return;

  const clampedInsert = Math.max(0, Math.min(doc.content.size, insertPos));
  // Skip true no-ops when standalone node is already at that exact boundary
  const $from = doc.resolve(fromPos);
  if (
    $from.parent.type.name !== "mediaRow" &&
    (clampedInsert === fromPos || clampedInsert === fromPos + sourceNode.nodeSize)
  ) {
    return;
  }

  const movedNode = sourceNode.type.create({
    ...sourceNode.attrs,
    rowFlex: null,
    floatX: 0,
    floatY: 0,
  });

  const tr = state.tr;
  tr.delete(fromPos, fromPos + sourceNode.nodeSize);
  const mappedInsert = tr.mapping.map(clampedInsert);
  tr.insert(mappedInsert, movedNode);
  tr.setSelection(NodeSelection.create(tr.doc, mappedInsert));
  view.dispatch(tr.scrollIntoView());
}

/** Inserts new media specs at a specific top-level document boundary (used when dragging OS files over text). */
export function insertMediaSpecsAt(
  editor: Editor,
  specs: Array<{ type: MediaNodeTypeName; attrs: Record<string, unknown> }>,
  insertPos: number
) {
  if (specs.length === 0) return;
  const { state, view } = editor;
  const { schema, doc } = state;
  const clamped = Math.max(0, Math.min(doc.content.size, insertPos));

  const blockSpec =
    specs.length === 1
      ? specs[0]
      : {
          type: "mediaRow",
          attrs: { align: "left" },
          content: specs,
        };

  const pmNode = schema.nodeFromJSON(blockSpec);
  const tr = state.tr.insert(clamped, pmNode);
  view.dispatch(tr.scrollIntoView());
}

/** Switches a media item's `.docx`-style wrap/position layout mode, detaching from a `mediaRow` if needed. */
export function setMediaLayoutMode(
  editor: Editor,
  pos: number,
  nextMode: MediaLayoutMode,
  renderedWidth?: number
) {
  const { state, view } = editor;
  const { doc } = state;
  const node = doc.nodeAt(pos);
  if (!node || !isMediaNodeName(node.type.name)) return;

  const $pos = doc.resolve(pos);
  const inRow = $pos.parent.type.name === "mediaRow";

  const currentW = node.attrs.width as number | null;
  const needsCompactWidth =
    nextMode !== "block" && (!currentW || currentW > 460);
  const targetWidth = needsCompactWidth
    ? Math.min(340, Math.max(200, Math.round(renderedWidth || 320)))
    : currentW;

  const nextAttrs: Record<string, unknown> = {
    ...node.attrs,
    layout: nextMode,
    width: targetWidth,
  };
  if (nextMode !== "float") {
    nextAttrs.floatX = 0;
    nextAttrs.floatY = 0;
    nextAttrs.behindText = false;
  }

  if (inRow && nextMode !== "block") {
    // Detach out of mediaRow and place right after row with the new layout mode
    const row = $pos.parent;
    const rowPos = $pos.before();
    const rowEnd = rowPos + row.nodeSize;
    const remaining: PmNode[] = [];
    for (let i = 0; i < row.childCount; i++) {
      if (i !== $pos.index()) remaining.push(row.child(i));
    }

    const detached = node.type.create({ ...nextAttrs, rowFlex: null });
    const replacement: PmNode[] = [];
    if (remaining.length === 1) {
      const only = remaining[0];
      replacement.push(only.type.create({ ...only.attrs, rowFlex: null }));
    } else if (remaining.length > 1) {
      replacement.push(row.type.create(row.attrs, remaining));
    }
    replacement.push(detached);

    const tr = state.tr.replaceWith(rowPos, rowEnd, replacement);
    const insertedAt = rowPos + replacement[0].nodeSize;
    tr.setSelection(NodeSelection.create(tr.doc, insertedAt));
    view.dispatch(tr.scrollIntoView());
    return;
  }

  const tr = state.tr.setNodeMarkup(pos, undefined, nextAttrs);
  tr.setSelection(NodeSelection.create(tr.doc, pos));
  view.dispatch(tr);
}

/** Toggles whether a Free-Float media card sits behind or in front of text. */
export function setMediaBehindText(editor: Editor, pos: number, behindText: boolean) {
  const node = editor.state.doc.nodeAt(pos);
  if (!node || !isMediaNodeName(node.type.name)) return;
  const tr = editor.state.tr.setNodeMarkup(pos, undefined, {
    ...node.attrs,
    behindText,
  });
  tr.setSelection(NodeSelection.create(tr.doc, pos));
  editor.view.dispatch(tr);
}

/** Resets Free-Float X/Y offsets back to `(0, 0)`. */
export function resetMediaFloatPosition(editor: Editor, pos: number) {
  const node = editor.state.doc.nodeAt(pos);
  if (!node || !isMediaNodeName(node.type.name)) return;
  const tr = editor.state.tr.setNodeMarkup(pos, undefined, {
    ...node.attrs,
    floatX: 0,
    floatY: 0,
  });
  tr.setSelection(NodeSelection.create(tr.doc, pos));
  editor.view.dispatch(tr);
}

/** Inserts an empty 2-column `columnList` block (for `/2col` / `/columns` slash command). */
export function insertTwoColumns(
  editor: Editor,
  range?: { from: number; to: number }
) {
  const colPayload = {
    type: "columnList",
    content: [
      { type: "column", attrs: { colFlex: 1 }, content: [{ type: "paragraph" }] },
      { type: "column", attrs: { colFlex: 1 }, content: [{ type: "paragraph" }] },
    ],
  };

  if (range) {
    editor
      .chain()
      .focus()
      .deleteRange(range)
      .insertContent([colPayload, { type: "paragraph" }])
      .run();
  } else {
    editor
      .chain()
      .focus()
      .insertContent([colPayload, { type: "paragraph" }])
      .run();
  }
}

/**
 * Pairs an existing media node (`fromPos`) beside a non-media block (`targetBlockPos`)
 * inside a `columnList` (`column 1` & `column 2`), enabling text/checklists/code beside media.
 */
export function pairBlockWithMediaColumn(
  editor: Editor,
  fromPos: number,
  targetBlockPos: number,
  side: "left" | "right"
) {
  const { state, view } = editor;
  const { doc, schema } = state;
  const sourceNode = doc.nodeAt(fromPos);
  const targetBlock = doc.nodeAt(targetBlockPos);
  if (!sourceNode || !isMediaNodeName(sourceNode.type.name) || !targetBlock) return;
  if (fromPos === targetBlockPos) return;

  const columnType = schema.nodes.column;
  const columnListType = schema.nodes.columnList;
  if (!columnType || !columnListType) return;

  const cleanMedia = sourceNode.type.create({
    ...sourceNode.attrs,
    rowFlex: null,
    layout: "block",
    floatX: 0,
    floatY: 0,
    behindText: false,
  });

  const tr = state.tr;
  const marker = targetBlockPos;
  tr.delete(fromPos, fromPos + sourceNode.nodeSize);

  const mappedTargetPos = tr.mapping.map(marker);
  const afterDeleteTarget = tr.doc.nodeAt(mappedTargetPos);
  if (!afterDeleteTarget) return;

  const mediaCol = columnType.create({ colFlex: 1 }, [cleanMedia]);
  const textCol = columnType.create({ colFlex: 1 }, [afterDeleteTarget]);
  const cols = side === "left" ? [mediaCol, textCol] : [textCol, mediaCol];
  const rowList = columnListType.create(null, cols);

  tr.replaceWith(mappedTargetPos, mappedTargetPos + afterDeleteTarget.nodeSize, rowList);
  const mediaSelectedPos =
    side === "left"
      ? mappedTargetPos + 2
      : mappedTargetPos + 1 + textCol.nodeSize + 1;
  tr.setSelection(NodeSelection.create(tr.doc, mediaSelectedPos));
  view.dispatch(tr.scrollIntoView());
}

/** Inserts OS-dropped media specs beside a text block inside a new 2-column `columnList`. */
export function insertMediaSpecsInColumn(
  editor: Editor,
  specs: Array<{ type: MediaNodeTypeName; attrs: Record<string, unknown> }>,
  targetBlockPos: number,
  side: "left" | "right"
) {
  if (specs.length === 0) return;
  const { state, view } = editor;
  const { doc, schema } = state;
  const targetBlock = doc.nodeAt(targetBlockPos);
  if (!targetBlock) return;

  const columnType = schema.nodes.column;
  const columnListType = schema.nodes.columnList;
  if (!columnType || !columnListType) return;

  const mediaBlock =
    specs.length === 1
      ? schema.nodeFromJSON(specs[0])
      : schema.nodeFromJSON({
          type: "mediaRow",
          attrs: { align: "left" },
          content: specs,
        });

  const mediaCol = columnType.create({ colFlex: 1 }, [mediaBlock]);
  const textCol = columnType.create({ colFlex: 1 }, [targetBlock]);
  const cols = side === "left" ? [mediaCol, textCol] : [textCol, mediaCol];
  const rowList = columnListType.create(null, cols);

  const tr = state.tr.replaceWith(
    targetBlockPos,
    targetBlockPos + targetBlock.nodeSize,
    rowList
  );
  view.dispatch(tr.scrollIntoView());
}

/** Moves a standalone media block up or down by one sibling block via keyboard shortcut. */
export function moveMediaStepVertical(
  editor: Editor,
  pos: number,
  direction: "up" | "down"
) {
  const { state, view } = editor;
  const { doc } = state;
  const node = doc.nodeAt(pos);
  if (!node || !isMediaNodeName(node.type.name)) return;

  const $pos = doc.resolve(pos);
  const parent = $pos.parent;
  if (parent.type.name === "mediaRow") return;

  const idx = $pos.index();
  const targetIdx = direction === "up" ? idx - 1 : idx + 1;
  if (targetIdx < 0 || targetIdx >= parent.childCount) return;

  const sibling = parent.child(targetIdx);
  const tr = state.tr;

  if (direction === "up") {
    const prevPos = pos - sibling.nodeSize;
    tr.delete(pos, pos + node.nodeSize);
    tr.insert(prevPos, node);
    tr.setSelection(NodeSelection.create(tr.doc, prevPos));
  } else {
    const insertAfter = pos + sibling.nodeSize;
    tr.delete(pos, pos + node.nodeSize);
    tr.insert(insertAfter, node);
    tr.setSelection(NodeSelection.create(tr.doc, insertAfter));
  }
  view.dispatch(tr.scrollIntoView());
}
