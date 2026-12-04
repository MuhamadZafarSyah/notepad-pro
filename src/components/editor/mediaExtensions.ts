import { Node, mergeAttributes } from "@tiptap/core";
import { ReactNodeViewRenderer } from "@tiptap/react";
import { ImageBlockView } from "./ImageBlockView";
import { VideoBlockView } from "./VideoBlockView";

export type MediaAlign = "left" | "center" | "right";

export const LocalImageNode = Node.create({
  name: "localImage",
  group: "block",
  atom: true,
  draggable: true,

  addAttributes() {
    return {
      sourcePath: { default: "" },
      mode: { default: "reference" },
      width: { default: null },
      name: { default: "" },
      align: { default: "left" as MediaAlign },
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
  group: "block",
  atom: true,
  draggable: true,

  addAttributes() {
    return {
      sourcePath: { default: "" },
      mode: { default: "reference" },
      width: { default: 560 },
      name: { default: "" },
      align: { default: "left" as MediaAlign },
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
