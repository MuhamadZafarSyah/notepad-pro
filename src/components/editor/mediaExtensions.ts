import { Node, mergeAttributes } from "@tiptap/core";
import { ReactNodeViewRenderer } from "@tiptap/react";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { ImageBlockView } from "./ImageBlockView";
import { VideoBlockView } from "./VideoBlockView";
import { AudioBlockView } from "./AudioBlockView";
import { MediaRowView } from "./MediaRowView";
import { ColumnListView, ColumnView } from "./ColumnViews";

export type MediaAlign = "left" | "center" | "right";
export type MediaLayoutMode = "block" | "wrapLeft" | "wrapRight" | "float";

const mediaRowCleanupKey = new PluginKey("npMediaRowCleanup");
const columnListCleanupKey = new PluginKey("npColumnListCleanup");

export const ColumnNode = Node.create({
  name: "column",
  content: "block+",
  isolating: true,
  defining: true,

  addAttributes() {
    return {
      colFlex: { default: 1 },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="column"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes, { "data-type": "column" }), 0];
  },

  addNodeView() {
    return ReactNodeViewRenderer(ColumnView);
  },
});

export const ColumnListNode = Node.create({
  name: "columnList",
  group: "block",
  content: "column+",
  isolating: true,
  selectable: false,

  parseHTML() {
    return [{ tag: 'div[data-type="column-list"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes, { "data-type": "column-list" }), 0];
  },

  addNodeView() {
    return ReactNodeViewRenderer(ColumnListView);
  },

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: columnListCleanupKey,
        appendTransaction(transactions, _oldState, newState) {
          if (!transactions.some((tr) => tr.docChanged)) return null;

          const patches: Array<{ from: number; to: number; blocks: Array<typeof newState.doc> }> = [];
          newState.doc.descendants((node, pos) => {
            if (node.type.name === "columnList" && node.childCount <= 1) {
              const blocks: Array<typeof newState.doc> = [];
              if (node.childCount === 1) {
                const onlyCol = node.child(0);
                for (let i = 0; i < onlyCol.childCount; i++) {
                  blocks.push(onlyCol.child(i));
                }
              }
              patches.push({ from: pos, to: pos + node.nodeSize, blocks });
            }
            return node.type.name !== "columnList";
          });

          if (patches.length === 0) return null;
          const tr = newState.tr;
          for (let i = patches.length - 1; i >= 0; i--) {
            const p = patches[i];
            if (p.blocks.length > 0) {
              tr.replaceWith(p.from, p.to, p.blocks);
            } else {
              tr.delete(p.from, p.to);
            }
          }
          return tr;
        },
      }),
    ];
  },
});

export const MediaRowNode = Node.create({
  name: "mediaRow",
  group: "block",
  content: "mediaItem+",
  isolating: true,
  selectable: false,

  addAttributes() {
    return {
      align: { default: "left" as MediaAlign },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="media-row"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes, { "data-type": "media-row" }), 0];
  },

  addNodeView() {
    return ReactNodeViewRenderer(MediaRowView);
  },

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: mediaRowCleanupKey,
        appendTransaction(transactions, _oldState, newState) {
          if (!transactions.some((tr) => tr.docChanged)) return null;

          // Unwrap any mediaRow that dropped to 1 child (or delete if empty)
          const patches: Array<{ from: number; to: number; replacement: typeof newState.doc | null }> = [];
          newState.doc.descendants((node, pos) => {
            if (node.type.name === "mediaRow" && node.childCount <= 1) {
              patches.push({
                from: pos,
                to: pos + node.nodeSize,
                replacement: node.childCount === 1 ? node.child(0) : null,
              });
            }
            return node.type.name !== "mediaRow";
          });

          if (patches.length === 0) return null;
          const tr = newState.tr;
          for (let i = patches.length - 1; i >= 0; i--) {
            const p = patches[i];
            if (p.replacement) {
              const unwrapped = p.replacement.type.create({
                ...p.replacement.attrs,
                rowFlex: null,
              });
              tr.replaceWith(p.from, p.to, unwrapped);
            } else {
              tr.delete(p.from, p.to);
            }
          }
          return tr;
        },
      }),
    ];
  },
});

export const LocalImageNode = Node.create({
  name: "localImage",
  group: "block mediaItem",
  atom: true,
  draggable: true,

  addAttributes() {
    return {
      sourcePath: { default: "" },
      mode: { default: "reference" },
      width: { default: null },
      rowFlex: { default: null },
      name: { default: "" },
      align: { default: "left" as MediaAlign },
      layout: { default: "block" as MediaLayoutMode },
      floatX: { default: 0 },
      floatY: { default: 0 },
      behindText: { default: false },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="local-image"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes, { "data-type": "local-image" })];
  },

  addNodeView() {
    return ReactNodeViewRenderer(ImageBlockView);
  },
});

export const LocalVideoNode = Node.create({
  name: "localVideo",
  group: "block mediaItem",
  atom: true,
  draggable: true,

  addAttributes() {
    return {
      sourcePath: { default: "" },
      mode: { default: "reference" },
      width: { default: 560 },
      rowFlex: { default: null },
      name: { default: "" },
      align: { default: "left" as MediaAlign },
      layout: { default: "block" as MediaLayoutMode },
      floatX: { default: 0 },
      floatY: { default: 0 },
      behindText: { default: false },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="local-video"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes, { "data-type": "local-video" })];
  },

  addNodeView() {
    return ReactNodeViewRenderer(VideoBlockView);
  },
});

export const LocalAudioNode = Node.create({
  name: "localAudio",
  group: "block mediaItem",
  atom: true,
  draggable: true,

  addAttributes() {
    return {
      sourcePath: { default: "" },
      mode: { default: "reference" },
      width: { default: 440 },
      rowFlex: { default: null },
      name: { default: "" },
      align: { default: "left" as MediaAlign },
      layout: { default: "block" as MediaLayoutMode },
      floatX: { default: 0 },
      floatY: { default: 0 },
      behindText: { default: false },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="local-audio"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes, { "data-type": "local-audio" })];
  },

  addNodeView() {
    return ReactNodeViewRenderer(AudioBlockView);
  },
});
