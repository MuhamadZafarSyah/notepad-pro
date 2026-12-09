import type { Editor, JSONContent } from "@tiptap/react";
import { NodeSelection, TextSelection } from "@tiptap/pm/state";
import {
  fileNameFromPath,
  isAudioPath,
  isImagePath,
  isVideoPath,
} from "../../lib/tauriApi";

export type MediaNodeTypeName = "localImage" | "localVideo" | "localAudio" | "youtubeEmbed";

export function isMediaNodeName(name: string): name is MediaNodeTypeName {
  return (
    name === "localImage" ||
    name === "localVideo" ||
    name === "localAudio" ||
    name === "youtubeEmbed"
  );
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
    widthPct: null,
  };
  if (kind === "localVideo") {
    return { ...base, width: 560 };
  }
  if (kind === "localAudio") {
    return { ...base, width: 420 };
  }
  return { ...base, width: null };
}

export function buildMediaNodeSpec(
  filePath: string,
  kind: MediaNodeTypeName,
  mode: "reference" | "managed" = "reference"
): JSONContent {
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

/**
 * Converts legacy block-level media nodes (`localImage` at doc root, `mediaRow`, `columnList`)
 * into Word-style inline media nodes wrapped in paragraphs so all `.npro`/`.wpnote` files open cleanly.
 */
export function normalizeMediaDocJson(rawDoc: JSONContent): JSONContent {
  if (!rawDoc || !Array.isArray(rawDoc.content)) return rawDoc;

  const normalizeBlockList = (blocks: JSONContent[]): JSONContent[] => {
    const out: JSONContent[] = [];

    for (const node of blocks) {
      if (!node || !node.type) continue;

      if (isMediaNodeName(node.type)) {
        const align =
          typeof node.attrs?.align === "string" ? node.attrs.align : undefined;
        out.push({
          type: "paragraph",
          attrs: align ? { textAlign: align } : undefined,
          content: [node],
        });
        continue;
      }

      if (node.type === "mediaRow") {
        const inlineItems = (node.content ?? []).filter(
          (c) => c.type && isMediaNodeName(c.type)
        );
        if (inlineItems.length > 0) {
          const align =
            typeof node.attrs?.align === "string" ? node.attrs.align : undefined;
          const pct = Math.max(20, Math.floor(100 / inlineItems.length));
          out.push({
            type: "paragraph",
            attrs: align ? { textAlign: align } : undefined,
            content: inlineItems.map((item) => ({
              ...item,
              attrs: {
                ...(item.attrs ?? {}),
                widthPct: item.attrs?.widthPct ?? pct,
              },
            })),
          });
        }
        continue;
      }

      if (node.type === "columnList") {
        for (const col of node.content ?? []) {
          if (col.type === "column" && Array.isArray(col.content)) {
            out.push(...normalizeBlockList(col.content));
          }
        }
        continue;
      }

      if (Array.isArray(node.content)) {
        out.push({
          ...node,
          content: normalizeBlockList(node.content),
        });
      } else {
        out.push(node);
      }
    }

    return out;
  };

  const normalized = normalizeBlockList(rawDoc.content);
  return {
    ...rawDoc,
    content: normalized.length > 0 ? normalized : [{ type: "paragraph" }],
  };
}

/** Inserts inline media node(s) cleanly at the current cursor (or at `insertPos`). */
export function insertInlineMediaSpecs(
  editor: Editor,
  specs: JSONContent[],
  insertPos?: number
) {
  if (specs.length === 0) return;
  const { state, view } = editor;
  const { schema, doc } = state;

  const pmNodes = specs.map((spec) => schema.nodeFromJSON(spec));
  const rawPos =
    typeof insertPos === "number"
      ? Math.max(0, Math.min(doc.content.size, insertPos))
      : state.selection.to;

  const $pos = doc.resolve(rawPos);
  const tr = state.tr;

  if ($pos.parent.inlineContent) {
    tr.insert(rawPos, pmNodes);
    const afterPos = rawPos + pmNodes.reduce((sum, n) => sum + n.nodeSize, 0);
    tr.setSelection(TextSelection.create(tr.doc, afterPos));
  } else {
    const pType = schema.nodes.paragraph;
    if (!pType) return;
    const para = pType.create(null, pmNodes);
    tr.insert(rawPos, para);
    tr.setSelection(TextSelection.create(tr.doc, rawPos + para.nodeSize - 1));
  }

  view.dispatch(tr.scrollIntoView());
  editor.commands.focus();
}

/** Moves an existing inline media node cleanly to another inline position in the document. */
export function moveInlineMediaToPos(
  editor: Editor,
  fromPos: number,
  targetPos: number
) {
  const { state, view } = editor;
  const { doc, schema } = state;
  const sourceNode = doc.nodeAt(fromPos);
  if (!sourceNode || !isMediaNodeName(sourceNode.type.name)) return;

  const clampedTarget = Math.max(0, Math.min(doc.content.size, targetPos));
  if (clampedTarget >= fromPos && clampedTarget <= fromPos + sourceNode.nodeSize) {
    return;
  }

  const tr = state.tr;
  const copy = sourceNode.type.create(sourceNode.attrs);
  tr.delete(fromPos, fromPos + sourceNode.nodeSize);

  const mappedTarget = tr.mapping.map(clampedTarget);
  const $target = tr.doc.resolve(mappedTarget);

  if ($target.parent.inlineContent) {
    tr.insert(mappedTarget, copy);
    tr.setSelection(NodeSelection.create(tr.doc, mappedTarget));
  } else {
    const pType = schema.nodes.paragraph;
    if (!pType) return;
    const para = pType.create(null, [copy]);
    tr.insert(mappedTarget, para);
    tr.setSelection(NodeSelection.create(tr.doc, mappedTarget + 1));
  }

  view.dispatch(tr.scrollIntoView());
}
