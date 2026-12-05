import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";

interface BlockFocusPluginState {
  focusedPos: number | null;
  focusedKey: string | null;
  morphClass: string | null;
  morphId: number;
}

const blockFocusKey = new PluginKey<BlockFocusPluginState>("winpadBlockFocus");

function getBlockSignature(node: ProseMirrorNode | null | undefined): string | null {
  if (!node) return null;
  if (node.type.name === "heading") {
    return `heading-${String(node.attrs.level ?? 1)}`;
  }
  return node.type.name;
}

function getBlockScaleWeight(sig: string | null): number {
  switch (sig) {
    case "heading-1":
      return 6;
    case "heading-2":
      return 5;
    case "heading-3":
      return 4;
    case "heading-4":
      return 3;
    case "heading-5":
      return 2;
    case "heading-6":
      return 1;
    case "blockquote":
    case "codeBlock":
      return 1;
    default:
      return 0;
  }
}

export const BlockFocusExtension = Extension.create({
  name: "winpadBlockFocus",

  addStorage() {
    return {
      enabled: true,
    };
  },

  addProseMirrorPlugins() {
    const storage = this.storage as { enabled: boolean };

    return [
      new Plugin<BlockFocusPluginState>({
        key: blockFocusKey,
        state: {
          init: () => ({
            focusedPos: null,
            focusedKey: null,
            morphClass: null,
            morphId: 0,
          }),
          apply: (tr, prev, _oldState, newState) => {
            if (!storage.enabled) {
              return {
                focusedPos: null,
                focusedKey: null,
                morphClass: null,
                morphId: prev.morphId,
              };
            }

            const { $from } = newState.selection;
            if ($from.depth < 1) {
              return {
                focusedPos: null,
                focusedKey: null,
                morphClass: null,
                morphId: prev.morphId,
              };
            }

            const pos = $from.before(1);
            const node = newState.doc.nodeAt(pos);
            const sig = getBlockSignature(node);

            const sameBlock =
              prev.focusedPos === pos &&
              _oldState.doc.childCount === newState.doc.childCount;
            const typeChanged =
              tr.docChanged &&
              sameBlock &&
              prev.focusedKey !== null &&
              sig !== null &&
              prev.focusedKey !== sig;

            if (typeChanged) {
              const prevWeight = getBlockScaleWeight(prev.focusedKey);
              const nextWeight = getBlockScaleWeight(sig);
              const nextId = prev.morphId + 1;
              const parity = nextId % 2 === 0 ? "a" : "b";
              const morphClass =
                nextWeight >= prevWeight
                  ? `winpad-block-morph-up-${parity}`
                  : `winpad-block-morph-down-${parity}`;
              return {
                focusedPos: pos,
                focusedKey: sig,
                morphClass,
                morphId: nextId,
              };
            }

            return {
              focusedPos: pos,
              focusedKey: sig,
              morphClass: sameBlock ? prev.morphClass : null,
              morphId: prev.morphId,
            };
          },
        },
        props: {
          decorations: (state) => {
            if (!storage.enabled) return DecorationSet.empty;
            const pluginState = blockFocusKey.getState(state);
            if (pluginState?.focusedPos === null || pluginState?.focusedPos === undefined) {
              return DecorationSet.empty;
            }
            const node = state.doc.nodeAt(pluginState.focusedPos);
            if (!node) return DecorationSet.empty;

            const classes = ["winpad-block-focused"];
            if (pluginState.morphClass) {
              classes.push(pluginState.morphClass);
            }

            return DecorationSet.create(state.doc, [
              Decoration.node(
                pluginState.focusedPos,
                pluginState.focusedPos + node.nodeSize,
                {
                  class: classes.join(" "),
                  "data-morph-id": String(pluginState.morphId),
                }
              ),
            ]);
          },
        },
      }),
    ];
  },
});
