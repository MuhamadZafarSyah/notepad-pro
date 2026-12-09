import { Node, mergeAttributes } from "@tiptap/core";
import { ReactNodeViewRenderer } from "@tiptap/react";
import { ImageBlockView } from "./ImageBlockView";
import { VideoBlockView } from "./VideoBlockView";
import { AudioBlockView } from "./AudioBlockView";
import { YoutubeBlockView } from "./YoutubeBlockView";

export type MediaAlign = "left" | "center" | "right";

export const LocalImageNode = Node.create({
  name: "localImage",
  group: "inline",
  inline: true,
  atom: true,
  draggable: true,

  addAttributes() {
    return {
      sourcePath: { default: "" },
      mode: { default: "reference" },
      width: { default: null },
      widthPct: { default: null },
      name: { default: "" },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-type="local-image"], div[data-type="local-image"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["span", mergeAttributes(HTMLAttributes, { "data-type": "local-image" })];
  },

  addNodeView() {
    return ReactNodeViewRenderer(ImageBlockView, { as: "span" });
  },
});

export const LocalVideoNode = Node.create({
  name: "localVideo",
  group: "inline",
  inline: true,
  atom: true,
  draggable: true,

  addAttributes() {
    return {
      sourcePath: { default: "" },
      mode: { default: "reference" },
      width: { default: 560 },
      widthPct: { default: null },
      name: { default: "" },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-type="local-video"], div[data-type="local-video"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["span", mergeAttributes(HTMLAttributes, { "data-type": "local-video" })];
  },

  addNodeView() {
    return ReactNodeViewRenderer(VideoBlockView, { as: "span" });
  },
});

export const LocalAudioNode = Node.create({
  name: "localAudio",
  group: "inline",
  inline: true,
  atom: true,
  draggable: true,

  addAttributes() {
    return {
      sourcePath: { default: "" },
      mode: { default: "reference" },
      width: { default: 420 },
      widthPct: { default: null },
      name: { default: "" },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-type="local-audio"], div[data-type="local-audio"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["span", mergeAttributes(HTMLAttributes, { "data-type": "local-audio" })];
  },

  addNodeView() {
    return ReactNodeViewRenderer(AudioBlockView, { as: "span" });
  },
});

export const YoutubeEmbedNode = Node.create({
  name: "youtubeEmbed",
  group: "inline",
  inline: true,
  atom: true,
  draggable: true,

  addAttributes() {
    return {
      videoId: { default: "" },
      url: { default: "" },
      width: { default: 560 },
      widthPct: { default: null },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-type="youtube-embed"], div[data-type="youtube-embed"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["span", mergeAttributes(HTMLAttributes, { "data-type": "youtube-embed" })];
  },

  addNodeView() {
    return ReactNodeViewRenderer(YoutubeBlockView, { as: "span" });
  },
});
