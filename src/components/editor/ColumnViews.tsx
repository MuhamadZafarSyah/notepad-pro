import React, { useEffect, useRef, useState } from "react";
import { NodeViewContent, NodeViewWrapper, type NodeViewProps } from "@tiptap/react";
import type { Node as PmNode } from "@tiptap/pm/model";
import { Rows2 } from "lucide-react";

export const ColumnListView: React.FC = () => {
  return (
    <NodeViewWrapper data-column-list="true" className="my-2.5 w-full">
      <NodeViewContent className="np-column-list-content w-full" />
    </NodeViewWrapper>
  );
};

export const ColumnView: React.FC<NodeViewProps> = ({
  node,
  editor,
  getPos,
  updateAttributes,
}) => {
  const colFlex = Number(node.attrs.colFlex ?? 1) || 1;
  const [liveFlex, setLiveFlex] = useState<number | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  const pos = typeof getPos === "function" ? getPos() : undefined;
  let isLastColumn = true;
  let colCount = 1;
  let rowPos: number | null = null;

  if (typeof pos === "number") {
    const $pos = editor.state.doc.resolve(pos);
    if ($pos.parent.type.name === "columnList") {
      colCount = $pos.parent.childCount;
      isLastColumn = $pos.index() === colCount - 1;
      rowPos = $pos.before();
    }
  }

  const effectiveFlex = liveFlex ?? colFlex;

  useEffect(() => {
    const rendererEl = boxRef.current?.closest(".react-renderer") as HTMLElement | null;
    if (!rendererEl) return;
    rendererEl.style.flex = `${effectiveFlex} 1 200px`;
    rendererEl.style.minWidth = "0";
  }, [effectiveFlex]);

  const startSplitResize = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!editor.isEditable) return;
    e.preventDefault();
    e.stopPropagation();

    const startX = e.clientX;
    const rect = boxRef.current?.getBoundingClientRect();
    const startW = Math.max(120, rect?.width || 240);
    const baseFlex = colFlex;
    let finalFlex = baseFlex;

    const onMove = (moveEvt: MouseEvent) => {
      const dx = moveEvt.clientX - startX;
      const ratio = Math.max(0.45, Math.min(2.8, (startW + dx) / startW));
      finalFlex = Number((baseFlex * ratio).toFixed(2));
      setLiveFlex(finalFlex);
    };

    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      setLiveFlex(null);
      if (finalFlex !== baseFlex) {
        updateAttributes({ colFlex: finalFlex });
      }
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const handleUnstackColumns = () => {
    if (rowPos === null) return;
    const { state, view } = editor;
    const listNode = state.doc.nodeAt(rowPos);
    if (!listNode || listNode.type.name !== "columnList") return;

    const blocks: PmNode[] = [];
    for (let i = 0; i < listNode.childCount; i++) {
      const col = listNode.child(i);
      for (let j = 0; j < col.childCount; j++) {
        blocks.push(col.child(j));
      }
    }
    if (blocks.length === 0) return;
    const tr = state.tr.replaceWith(rowPos, rowPos + listNode.nodeSize, blocks);
    view.dispatch(tr.scrollIntoView());
  };

  return (
    <NodeViewWrapper
      ref={boxRef}
      data-column="true"
      className="group/col relative min-w-0 rounded-lg border border-transparent p-1 transition-colors hover:border-black/10 dark:hover:border-white/12"
    >
      {editor.isEditable && !isLastColumn && colCount > 1 && (
        <button
          type="button"
          title="Unstack columns into normal rows"
          onClick={handleUnstackColumns}
          className="no-print absolute -top-2.5 right-2 z-10 hidden items-center gap-1 rounded bg-black/70 px-1.5 py-0.5 text-[10.5px] text-white backdrop-blur-sm group-hover/col:flex"
        >
          <Rows2 className="h-3 w-3" />
          <span>Unstack</span>
        </button>
      )}

      <NodeViewContent className="np-column-content min-w-0" />

      {editor.isEditable && !isLastColumn && (
        <div
          onMouseDown={startSplitResize}
          title="Drag to resize column width"
          className="no-print absolute top-1 -right-2.5 bottom-1 z-20 flex w-2 cursor-col-resize items-center justify-center opacity-0 transition-opacity group-hover/col:opacity-100"
        >
          <div className="h-full w-0.5 rounded-full bg-[#0067c0]/65 dark:bg-[#4cc2ff]/65" />
        </div>
      )}
    </NodeViewWrapper>
  );
};
