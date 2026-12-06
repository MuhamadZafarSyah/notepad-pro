import React from "react";
import { NodeViewContent, NodeViewWrapper } from "@tiptap/react";
import type { MediaAlign } from "./mediaExtensions";

const ROW_ALIGN_CLASS: Record<MediaAlign, string> = {
  left: "justify-start",
  center: "justify-center",
  right: "justify-end",
};

export const MediaRowView: React.FC<{
  node: { attrs: Record<string, unknown> };
}> = ({ node }) => {
  const align = ((node.attrs.align as MediaAlign) || "left") as MediaAlign;

  return (
    <NodeViewWrapper
      data-media-row="true"
      className={`my-2.5 flex w-full select-none ${ROW_ALIGN_CLASS[align]}`}
    >
      <NodeViewContent className="np-media-row-content w-full" />
    </NodeViewWrapper>
  );
};
