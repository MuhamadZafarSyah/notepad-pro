import { Mark, mergeAttributes } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

interface SecretRange {
  from: number;
  to: number;
}

export const secretRevealKey = new PluginKey<SecretRange[]>("secretReveal");

export function findSecretRangeAtPos(
  doc: Parameters<typeof DecorationSet.create>[0],
  pos: number,
  markName: string
): SecretRange | null {
  const safePos = Math.max(0, Math.min(pos, doc.content.size));
  const $pos = doc.resolve(safePos);
  const parent = $pos.parent;
  if (!parent.isTextblock) return null;

  const blockStart = $pos.start();
  let offset = 0;
  let activeRange: SecretRange | null = null;

  for (let i = 0; i < parent.childCount; i++) {
    const child = parent.child(i);
    const childFrom = blockStart + offset;
    const childTo = childFrom + child.nodeSize;
    offset += child.nodeSize;

    const hasMark = child.marks.some((m) => m.type.name === markName);
    if (hasMark) {
      if (activeRange && activeRange.to === childFrom) {
        activeRange.to = childTo;
      } else {
        activeRange = { from: childFrom, to: childTo };
      }
    } else {
      if (activeRange && safePos >= activeRange.from && safePos <= activeRange.to) {
        return activeRange;
      }
      activeRange = null;
    }
  }

  if (activeRange && safePos >= activeRange.from && safePos <= activeRange.to) {
    return activeRange;
  }

  return null;
}

export const SecretMark = Mark.create({
  name: "secret",
  inclusive: false,

  parseHTML() {
    return [
      {
        tag: 'span[data-secret="true"]',
      },
      {
        tag: "span.winpad-secret",
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      "span",
      mergeAttributes(HTMLAttributes, {
        "data-secret": "true",
        "data-revealed": "false",
        class: "winpad-secret",
        title: "Click to show / hide",
      }),
      0,
    ];
  },

  addKeyboardShortcuts() {
    return {
      "Mod-Shift-h": () => this.editor.commands.toggleMark(this.name),
    };
  },

  addProseMirrorPlugins() {
    const markName = this.name;

    return [
      new Plugin<SecretRange[]>({
        key: secretRevealKey,
        state: {
          init: () => [],
          apply(tr, prev) {
            let next = tr.docChanged
              ? prev
                  .map((r) => ({
                    from: tr.mapping.map(r.from, 1),
                    to: tr.mapping.map(r.to, -1),
                  }))
                  .filter((r) => r.to > r.from)
              : prev;

            const meta = tr.getMeta(secretRevealKey) as
              | { toggleRange?: SecretRange; revealRange?: SecretRange; clearAll?: boolean }
              | undefined;
            if (meta?.clearAll) {
              return [];
            }
            if (meta?.revealRange) {
              const target = meta.revealRange;
              const exists = next.some(
                (r) => r.from < target.to && r.to > target.from
              );
              if (!exists) {
                next = [...next, target];
              }
            }
            if (meta?.toggleRange) {
              const target = meta.toggleRange;
              const exists = next.some(
                (r) => r.from < target.to && r.to > target.from
              );
              if (exists) {
                next = next.filter(
                  (r) => !(r.from < target.to && r.to > target.from)
                );
              } else {
                next = [...next, target];
              }
            }
            return next;
          },
        },
        props: {
          decorations(state) {
            const revealed = secretRevealKey.getState(state) ?? [];
            if (revealed.length === 0) return DecorationSet.empty;
            const decos = revealed
              .filter((r) => r.to > r.from && r.to <= state.doc.content.size)
              .map((r) =>
                Decoration.inline(r.from, r.to, {
                  class: "winpad-secret-revealed",
                  "data-revealed": "true",
                })
              );
            return DecorationSet.create(state.doc, decos);
          },
          handleDOMEvents: {
            keydown(view, event) {
              if (event.key === "Escape") {
                const current = secretRevealKey.getState(view.state) ?? [];
                if (current.length > 0) {
                  view.dispatch(
                    view.state.tr.setMeta(secretRevealKey, { clearAll: true })
                  );
                  return true;
                }
              }
              return false;
            },
            click(view, event) {
              const target = event.target as HTMLElement | null;
              const secretEl = target?.closest?.('[data-secret="true"]');
              const currentRevealed = secretRevealKey.getState(view.state) ?? [];

              if (!secretEl) {
                if (currentRevealed.length > 0) {
                  view.dispatch(
                    view.state.tr.setMeta(secretRevealKey, { clearAll: true })
                  );
                }
                return false;
              }

              // Do not toggle if the user just dragged to select text
              const domSel = window.getSelection();
              if (domSel && !domSel.isCollapsed && domSel.toString().length > 0) {
                return false;
              }

              const coords = view.posAtCoords({
                left: event.clientX,
                top: event.clientY,
              });
              if (!coords) return false;

              const range =
                findSecretRangeAtPos(view.state.doc, coords.pos, markName) ??
                findSecretRangeAtPos(view.state.doc, coords.pos + 1, markName) ??
                findSecretRangeAtPos(view.state.doc, coords.pos - 1, markName);

              if (!range) return false;

              const alreadyRevealed = currentRevealed.some(
                (r) => r.from < range.to && r.to > range.from
              );
              // Keep revealed while user clicks inside to edit/type; only reveal if currently blurred
              if (!alreadyRevealed) {
                view.dispatch(
                  view.state.tr.setMeta(secretRevealKey, { revealRange: range })
                );
              }
              return false;
            },
          },
        },
      }),
    ];
  },
});
