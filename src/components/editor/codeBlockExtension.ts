import CodeBlockLowlight, {
  type CodeBlockLowlightOptions,
} from "@tiptap/extension-code-block-lowlight";
import { Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";

export interface WinPadCodeBlockStorage {
  codeFileMode: boolean;
  codeLanguage: string | null;
}

const CODE_FILE_GUARD_KEY = new PluginKey("winpadCodeFileGuard");

export const WinPadCodeBlock = CodeBlockLowlight.extend<
  CodeBlockLowlightOptions,
  WinPadCodeBlockStorage
>({
  addStorage() {
    return {
      codeFileMode: false,
      codeLanguage: null,
    };
  },

  addKeyboardShortcuts() {
    const parentShortcuts = this.parent?.() ?? {};

    return {
      ...parentShortcuts,

      Tab: () => {
        if (!this.editor.isActive(this.name)) return false;
        const { state, view } = this.editor;
        const { selection } = state;
        const { $from, from, to } = selection;

        if (selection.empty) {
          view.dispatch(state.tr.insertText("  ", from, to));
          return true;
        }

        const blockStart = $from.start();
        const blockEnd = $from.end();
        const clampedTo = Math.min(to, blockEnd);
        const blockText = $from.parent.textContent;
        const relFrom = Math.max(0, from - blockStart);
        const relTo = Math.max(relFrom, clampedTo - blockStart);

        const lineStartRel = blockText.lastIndexOf("\n", Math.max(0, relFrom - 1)) + 1;
        const selectedSlice = blockText.slice(lineStartRel, relTo);
        const lines = selectedSlice.split("\n");
        const indented = lines.map((line) => `  ${line}`).join("\n");

        const tr = state.tr.insertText(
          indented,
          blockStart + lineStartRel,
          blockStart + relTo
        );
        const newFrom =
          from === blockStart + lineStartRel ? blockStart + lineStartRel : from + 2;
        const newTo = blockStart + lineStartRel + indented.length;
        tr.setSelection(TextSelection.create(tr.doc, newFrom, newTo));
        view.dispatch(tr);
        return true;
      },

      "Shift-Tab": () => {
        if (!this.editor.isActive(this.name)) return false;
        const { state, view } = this.editor;
        const { selection } = state;
        const { $from, from, to } = selection;

        const blockStart = $from.start();
        const blockEnd = $from.end();
        const clampedTo = Math.min(to, blockEnd);
        const blockText = $from.parent.textContent;
        const relFrom = Math.max(0, from - blockStart);
        const relTo = Math.max(relFrom, clampedTo - blockStart);

        const lineStartRel = blockText.lastIndexOf("\n", Math.max(0, relFrom - 1)) + 1;
        const selectedSlice = blockText.slice(lineStartRel, relTo);
        const lines = selectedSlice.split("\n");
        let firstLineRemoved = 0;
        const outdented = lines
          .map((line, idx) => {
            let removed = 0;
            let next = line;
            if (line.startsWith("\t")) {
              next = line.slice(1);
              removed = 1;
            } else if (line.startsWith("  ")) {
              next = line.slice(2);
              removed = 2;
            } else if (line.startsWith(" ")) {
              next = line.slice(1);
              removed = 1;
            }
            if (idx === 0) firstLineRemoved = removed;
            return next;
          })
          .join("\n");

        if (outdented === selectedSlice) return true;

        const tr = state.tr.insertText(
          outdented,
          blockStart + lineStartRel,
          blockStart + relTo
        );
        if (selection.empty) {
          const targetPos = Math.max(blockStart + lineStartRel, from - firstLineRemoved);
          tr.setSelection(TextSelection.create(tr.doc, targetPos));
        } else {
          const newFrom = Math.max(blockStart + lineStartRel, from - firstLineRemoved);
          const newTo = Math.max(newFrom, blockStart + lineStartRel + outdented.length);
          tr.setSelection(TextSelection.create(tr.doc, newFrom, newTo));
        }
        view.dispatch(tr);
        return true;
      },

      Enter: () => {
        if (!this.editor.isActive(this.name)) return false;
        if (!this.storage.codeFileMode) {
          return parentShortcuts.Enter ? parentShortcuts.Enter({ editor: this.editor }) : false;
        }
        const { state, view } = this.editor;
        const { $from, from, to } = state.selection;
        const textBefore = $from.parent.textBetween(0, $from.parentOffset, "\n", "\n");
        const lastNewline = textBefore.lastIndexOf("\n");
        const currentLine = lastNewline >= 0 ? textBefore.slice(lastNewline + 1) : textBefore;
        const indentMatch = currentLine.match(/^[ \t]+/);
        const indent = indentMatch ? indentMatch[0] : "";
        view.dispatch(state.tr.insertText(`\n${indent}`, from, to));
        return true;
      },

      ArrowDown: () => {
        if (this.storage.codeFileMode) return false;
        return parentShortcuts.ArrowDown
          ? parentShortcuts.ArrowDown({ editor: this.editor })
          : false;
      },

      "Mod-Enter": () => {
        if (this.storage.codeFileMode) return true;
        return parentShortcuts["Mod-Enter"]
          ? parentShortcuts["Mod-Enter"]({ editor: this.editor })
          : false;
      },

      "Shift-Enter": () => {
        if (!this.storage.codeFileMode || !this.editor.isActive(this.name)) {
          return parentShortcuts["Shift-Enter"]
            ? parentShortcuts["Shift-Enter"]({ editor: this.editor })
            : false;
        }
        const { state, view } = this.editor;
        const { $from, from, to } = state.selection;
        const textBefore = $from.parent.textBetween(0, $from.parentOffset, "\n", "\n");
        const lastNewline = textBefore.lastIndexOf("\n");
        const currentLine = lastNewline >= 0 ? textBefore.slice(lastNewline + 1) : textBefore;
        const indentMatch = currentLine.match(/^[ \t]+/);
        const indent = indentMatch ? indentMatch[0] : "";
        view.dispatch(state.tr.insertText(`\n${indent}`, from, to));
        return true;
      },
    };
  },

  addProseMirrorPlugins() {
    const parentPlugins = this.parent?.() ?? [];
    const nodeName = this.name;
    const storage = this.storage;

    const guardPlugin = new Plugin({
      key: CODE_FILE_GUARD_KEY,
      appendTransaction: (transactions, _oldState, newState) => {
        if (!storage.codeFileMode) return null;
        if (!transactions.some((tr) => tr.docChanged)) return null;

        const { doc, schema } = newState;
        const isSingleCodeBlock =
          doc.childCount === 1 && doc.firstChild?.type.name === nodeName;

        if (isSingleCodeBlock) return null;

        const codeBlockType = schema.nodes[nodeName];
        if (!codeBlockType) return null;

        const plain = doc.textBetween(0, doc.content.size, "\n", "");
        const textNode = plain ? schema.text(plain) : null;
        const replacement = codeBlockType.create(
          { language: storage.codeLanguage || "plaintext" },
          textNode ? [textNode] : undefined
        );

        const tr = newState.tr.replaceWith(0, doc.content.size, replacement);
        const endPos = Math.max(1, tr.doc.content.size - 1);
        tr.setSelection(TextSelection.create(tr.doc, endPos));
        return tr;
      },
    });

    return [...parentPlugins, guardPlugin];
  },
});
