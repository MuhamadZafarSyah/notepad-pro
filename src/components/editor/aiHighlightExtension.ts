import { Extension } from "@tiptap/core";
import { Plugin, PluginKey, type EditorState, type Transaction } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

export interface AiRange {
  from: number;
  to: number;
}

type Meta = { range: AiRange } | { clear: true };

export const aiHighlightKey = new PluginKey<AiRange | null>("npAiHighlight");

/**
 * Keeps the text the AI panel works on highlighted while focus is in the panel, and maps the
 * range through edits so the answer is applied at the right place.
 */
export const AiHighlightExtension = Extension.create({
  name: "npAiHighlight",

  addProseMirrorPlugins() {
    return [
      new Plugin<AiRange | null>({
        key: aiHighlightKey,
        state: {
          init: () => null,
          apply(tr, value) {
            const meta = tr.getMeta(aiHighlightKey) as Meta | undefined;
            if (meta) return "clear" in meta ? null : meta.range;
            if (!value || !tr.docChanged) return value;
            const from = tr.mapping.map(value.from, 1);
            const to = tr.mapping.map(value.to, -1);
            return to > from ? { from, to } : null;
          },
        },
        props: {
          decorations(state) {
            const range = aiHighlightKey.getState(state);
            if (!range) return null;
            return DecorationSet.create(state.doc, [
              Decoration.inline(range.from, range.to, { class: "np-ai-target" }),
            ]);
          },
        },
      }),
    ];
  },
});

export function getAiRange(state: EditorState): AiRange | null {
  return aiHighlightKey.getState(state) ?? null;
}

export function setAiRange(tr: Transaction, range: AiRange | null): Transaction {
  return tr.setMeta(aiHighlightKey, range ? { range } : { clear: true }).setMeta("addToHistory", false);
}
