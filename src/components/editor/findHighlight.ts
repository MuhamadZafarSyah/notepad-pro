import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";

export interface FindPluginState {
  query: string;
  activeIndex: number;
}

export const findHighlightKey = new PluginKey<FindPluginState>("winpadFindHighlight");

export function findAllMatches(
  doc: ProseMirrorNode,
  query: string
): Array<{ from: number; to: number }> {
  if (!query) return [];
  const results: Array<{ from: number; to: number }> = [];
  const qLower = query.toLowerCase();

  doc.descendants((node, pos) => {
    if (node.isText && node.text) {
      const textLower = node.text.toLowerCase();
      let idx = textLower.indexOf(qLower);
      while (idx !== -1) {
        results.push({ from: pos + idx, to: pos + idx + query.length });
        idx = textLower.indexOf(qLower, idx + query.length);
      }
    }
  });

  return results;
}

export const FindHighlightExtension = Extension.create({
  name: "winpadFindHighlight",

  addProseMirrorPlugins() {
    return [
      new Plugin<FindPluginState>({
        key: findHighlightKey,
        state: {
          init: () => ({ query: "", activeIndex: 0 }),
          apply(tr, prev) {
            const meta = tr.getMeta(findHighlightKey) as
              | Partial<FindPluginState>
              | undefined;
            if (meta) {
              return {
                query: meta.query ?? prev.query,
                activeIndex: meta.activeIndex ?? prev.activeIndex,
              };
            }
            return prev;
          },
        },
        props: {
          decorations(state) {
            const pluginState = findHighlightKey.getState(state);
            if (!pluginState?.query) return DecorationSet.empty;

            const matches = findAllMatches(state.doc, pluginState.query);
            if (matches.length === 0) return DecorationSet.empty;

            const decos = matches.map((m, i) =>
              Decoration.inline(m.from, m.to, {
                class:
                  i === pluginState.activeIndex
                    ? "winpad-find-match-active"
                    : "winpad-find-match",
              })
            );
            return DecorationSet.create(state.doc, decos);
          },
        },
      }),
    ];
  },
});
