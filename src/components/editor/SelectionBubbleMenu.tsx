import React, { useState } from "react";
import { BubbleMenu, type Editor } from "@tiptap/react";
import { NodeSelection } from "@tiptap/pm/state";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ChevronDown,
  Code,
  Eye,
  EyeOff,
  IndentDecrease,
  IndentIncrease,
  Link2,
  Plus,
  RemoveFormatting,
  Sparkles,
  Trash2,
  Type,
} from "lucide-react";
import { isAiConfigured } from "../../lib/aiClient";
import { getAiRange } from "./aiHighlightExtension";

interface SelectionBubbleMenuProps {
  editor: Editor | null;
  onAskAi?: () => void;
  /** Hide while the AI panel is open on the selection. */
  suppressed?: boolean;
}

const TEXT_COLORS = [
  { label: "Default", value: "" },
  { label: "Gray", value: "#787774" },
  { label: "Red", value: "#e03e3e" },
  { label: "Orange", value: "#d9730d" },
  { label: "Green", value: "#0f7b6c" },
  { label: "Blue", value: "#0b6e99" },
  { label: "Purple", value: "#6940a5" },
];

const HIGHLIGHT_COLORS = [
  { label: "None", value: "" },
  { label: "Yellow", value: "rgba(250, 204, 21, 0.35)" },
  { label: "Green", value: "rgba(34, 197, 94, 0.25)" },
  { label: "Blue", value: "rgba(59, 130, 246, 0.25)" },
  { label: "Pink", value: "rgba(236, 72, 153, 0.25)" },
  { label: "Purple", value: "rgba(168, 85, 247, 0.25)" },
];

export const SelectionBubbleMenu: React.FC<SelectionBubbleMenuProps> = ({ editor, onAskAi, suppressed = false }) => {
  const [subMenu, setSubMenu] = useState<"block" | "color" | "link" | null>(null);
  const [linkInput, setLinkInput] = useState("");

  if (!editor) return null;

  const getCurrentBlockLabel = () => {
    if (editor.isActive("heading", { level: 1 })) return "Heading 1";
    if (editor.isActive("heading", { level: 2 })) return "Heading 2";
    if (editor.isActive("heading", { level: 3 })) return "Heading 3";
    if (editor.isActive("bulletList")) return "Bullet List";
    if (editor.isActive("orderedList")) return "Numbered List";
    if (editor.isActive("taskList")) return "Check List";
    if (editor.isActive("blockquote")) return "Quote";
    return "Paragraph";
  };

  const btnClass = (active = false) =>
    `flex h-7 items-center justify-center rounded-md px-1.5 text-[12.5px] transition-colors ${
      active
        ? "bg-[#1a1a1a] text-white dark:bg-white dark:text-[#1a1a1a]"
        : "hover:bg-black/8 dark:hover:bg-white/12"
    }`;

  const inList =
    editor.isActive("bulletList") ||
    editor.isActive("orderedList") ||
    editor.isActive("taskList");

  const listItemType = editor.isActive("taskList") ? "taskItem" : "listItem";

  const applyLink = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = linkInput.trim();
    if (!trimmed) {
      editor.chain().focus().extendMarkRange("link").unsetLink().run();
    } else {
      const normalized =
        /^https?:\/\//i.test(trimmed) || /^mailto:/i.test(trimmed)
          ? trimmed
          : `https://${trimmed}`;
      editor.chain().focus().extendMarkRange("link").setLink({ href: normalized }).run();
    }
    setSubMenu(null);
  };

  return (
    <BubbleMenu
      editor={editor}
      tippyOptions={{
        duration: 120,
        placement: "top",
        maxWidth: "none",
        // Tippy defaults to 9999, which floats the menu over Settings and other modals (z-50).
        // Stay below the sidebar (z-40) as well.
        zIndex: 30,
        // Keep the menu inside the editor area instead of sliding under the sidebar.
        onShow: (instance) => {
          const boundary = editor.view.dom.closest(".winpad-canvas-scroll");
          if (!boundary) return;
          instance.setProps({
            popperOptions: {
              modifiers: [{ name: "preventOverflow", options: { boundary, padding: 8 } }],
            },
          });
        },
        onHide: () => setSubMenu(null),
      }}
      shouldShow={({ editor: ed, state }) => {
        if (!ed.isEditable) return false;
        if (state.selection.empty) return false;
        if (state.selection instanceof NodeSelection) return false;
        if (state.selection.$from.parent.type.name === "codeBlock") return false;
        // The AI panel is open on this selection.
        if (getAiRange(state)) return false;
        return true;
      }}
    >
      <div
        onMouseDown={(e) => {
          // Keep text selection alive when clicking toolbar buttons (unless focusing link input)
          if ((e.target as HTMLElement).tagName !== "INPUT") {
            e.preventDefault();
          }
        }}
        className={`winpad-animate-pop relative items-center gap-0.5 rounded-xl border px-1.5 py-1 shadow-2xl select-none ${
          suppressed ? "hidden" : "flex"
        }`}
        style={{
          backgroundColor: "var(--np-surface)",
          borderColor: "var(--np-border)",
          color: "var(--np-text)",
        }}
      >
        {onAskAi && isAiConfigured() && (
          <>
            <button
              type="button"
              title="Ask AI about the selection (Ctrl+J)"
              onClick={() => {
                setSubMenu(null);
                onAskAi();
              }}
              className="flex h-7 items-center gap-1 rounded-md px-2 text-[12px] font-semibold transition-colors hover:bg-black/6 dark:hover:bg-white/10"
              style={{ color: "var(--np-accent)" }}
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>AI</span>
            </button>
            <span className="mx-0.5 h-4 w-px bg-current opacity-15" />
          </>
        )}

        {/* Block Type Switcher */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setSubMenu(subMenu === "block" ? null : "block")}
            className="flex h-7 items-center gap-1 rounded-md px-2 text-[12px] font-medium hover:bg-black/6 dark:hover:bg-white/10"
          >
            <Type className="h-3.5 w-3.5 opacity-75" />
            <span>{getCurrentBlockLabel()}</span>
            <ChevronDown className="h-3 w-3 opacity-70" />
          </button>

          {subMenu === "block" && (
            <div
              className="absolute top-full left-0 z-50 mt-1.5 w-44 rounded-xl border p-1 shadow-2xl"
              style={{
                backgroundColor: "var(--np-surface)",
                borderColor: "var(--np-border)",
              }}
            >
              {[
                {
                  label: "Paragraph",
                  active: !editor.isActive("heading") && !inList && !editor.isActive("blockquote"),
                  run: () => editor.chain().focus().setParagraph().run(),
                },
                {
                  label: "Heading 1",
                  active: editor.isActive("heading", { level: 1 }),
                  run: () => editor.chain().focus().setHeading({ level: 1 }).run(),
                },
                {
                  label: "Heading 2",
                  active: editor.isActive("heading", { level: 2 }),
                  run: () => editor.chain().focus().setHeading({ level: 2 }).run(),
                },
                {
                  label: "Heading 3",
                  active: editor.isActive("heading", { level: 3 }),
                  run: () => editor.chain().focus().setHeading({ level: 3 }).run(),
                },
                {
                  label: "Bullet List",
                  active: editor.isActive("bulletList"),
                  run: () => editor.chain().focus().toggleBulletList().run(),
                },
                {
                  label: "Numbered List",
                  active: editor.isActive("orderedList"),
                  run: () => editor.chain().focus().toggleOrderedList().run(),
                },
                {
                  label: "Check List",
                  active: editor.isActive("taskList"),
                  run: () => editor.chain().focus().toggleTaskList().run(),
                },
                {
                  label: "Quote",
                  active: editor.isActive("blockquote"),
                  run: () => editor.chain().focus().toggleBlockquote().run(),
                },
              ].map((opt) => (
                <button
                  key={opt.label}
                  type="button"
                  onClick={() => {
                    opt.run();
                    setSubMenu(null);
                  }}
                  className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-[12px] ${
                    opt.active
                      ? "bg-black/8 font-medium dark:bg-white/12"
                      : "hover:bg-black/5 dark:hover:bg-white/8"
                  }`}
                >
                  <span>{opt.label}</span>
                  {opt.active && <span className="text-[11px]">✓</span>}
                </button>
              ))}
            </div>
          )}
        </div>

        <span className="mx-0.5 h-4 w-px bg-current opacity-15" />

        {/* B / I / U / S / Code */}
        <button
          type="button"
          title="Bold (Ctrl+B)"
          onClick={() => editor.chain().focus().toggleBold().run()}
          className={`${btnClass(editor.isActive("bold"))} w-7 font-bold`}
        >
          B
        </button>
        <button
          type="button"
          title="Italic (Ctrl+I)"
          onClick={() => editor.chain().focus().toggleItalic().run()}
          className={`${btnClass(editor.isActive("italic"))} w-7 font-serif italic`}
        >
          I
        </button>
        <button
          type="button"
          title="Underline (Ctrl+U)"
          onClick={() => editor.chain().focus().toggleUnderline().run()}
          className={`${btnClass(editor.isActive("underline"))} w-7 underline`}
        >
          U
        </button>
        <button
          type="button"
          title="Strikethrough"
          onClick={() => editor.chain().focus().toggleStrike().run()}
          className={`${btnClass(editor.isActive("strike"))} w-7 line-through`}
        >
          S
        </button>
        <button
          type="button"
          title="Inline Code"
          onClick={() => editor.chain().focus().toggleCode().run()}
          className={`${btnClass(editor.isActive("code"))} w-7`}
        >
          <Code className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title={editor.isActive("secret") ? "Unblur Password (Ctrl+Shift+H)" : "Blur / Hide Password (Ctrl+Shift+H)"}
          onClick={() => editor.chain().focus().toggleMark("secret").run()}
          className={`${btnClass(editor.isActive("secret"))} w-7`}
        >
          {editor.isActive("secret") ? (
            <Eye className="h-3.5 w-3.5" />
          ) : (
            <EyeOff className="h-3.5 w-3.5" />
          )}
        </button>

        <span className="mx-0.5 h-4 w-px bg-current opacity-15" />

        {/* Alignment */}
        <button
          type="button"
          title="Align Left"
          onClick={() => editor.chain().focus().setTextAlign("left").run()}
          className={`${btnClass(editor.isActive({ textAlign: "left" }))} w-7`}
        >
          <AlignLeft className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title="Align Center"
          onClick={() => editor.chain().focus().setTextAlign("center").run()}
          className={`${btnClass(editor.isActive({ textAlign: "center" }))} w-7`}
        >
          <AlignCenter className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title="Align Right"
          onClick={() => editor.chain().focus().setTextAlign("right").run()}
          className={`${btnClass(editor.isActive({ textAlign: "right" }))} w-7`}
        >
          <AlignRight className="h-3.5 w-3.5" />
        </button>

        <span className="mx-0.5 h-4 w-px bg-current opacity-15" />

        {/* Text & Highlight Color */}
        <div className="relative">
          <button
            type="button"
            title="Text & Highlight color"
            onClick={() => setSubMenu(subMenu === "color" ? null : "color")}
            className={`${btnClass(subMenu === "color")} w-7 font-semibold`}
          >
            <span
              className="rounded border border-current/25 px-1 text-[11.5px] leading-tight"
              style={{
                color: (editor.getAttributes("textStyle").color as string) || "inherit",
              }}
            >
              A
            </span>
          </button>

          {subMenu === "color" && (
            <div
              className="absolute top-full right-0 z-50 mt-1.5 w-48 rounded-xl border p-2 shadow-2xl"
              style={{
                backgroundColor: "var(--np-surface)",
                borderColor: "var(--np-border)",
              }}
            >
              <div className="mb-1 text-[10.5px] font-medium" style={{ color: "var(--np-muted)" }}>
                Text Color
              </div>
              <div className="mb-2 flex flex-wrap gap-1.5">
                {TEXT_COLORS.map((c) => (
                  <button
                    key={c.label}
                    type="button"
                    title={c.label}
                    onClick={() => {
                      if (!c.value) editor.chain().focus().unsetColor().run();
                      else editor.chain().focus().setColor(c.value).run();
                      setSubMenu(null);
                    }}
                    className="flex h-6 w-6 items-center justify-center rounded-md border text-[11px] font-bold hover:scale-105"
                    style={{
                      borderColor: "var(--np-border)",
                      color: c.value || "var(--np-text)",
                    }}
                  >
                    A
                  </button>
                ))}
              </div>

              <div className="mb-1 text-[10.5px] font-medium" style={{ color: "var(--np-muted)" }}>
                Highlight
              </div>
              <div className="flex flex-wrap gap-1.5">
                {HIGHLIGHT_COLORS.map((h) => (
                  <button
                    key={h.label}
                    type="button"
                    title={h.label}
                    onClick={() => {
                      if (!h.value) editor.chain().focus().unsetHighlight().run();
                      else editor.chain().focus().setHighlight({ color: h.value }).run();
                      setSubMenu(null);
                    }}
                    className="h-6 w-6 rounded-md border hover:scale-105"
                    style={{
                      borderColor: "var(--np-border)",
                      backgroundColor: h.value || "transparent",
                    }}
                  />
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Indent / Outdent for Lists */}
        {inList && (
          <>
            <button
              type="button"
              title="Indent"
              disabled={!editor.can().sinkListItem(listItemType)}
              onClick={() => editor.chain().focus().sinkListItem(listItemType).run()}
              className={`${btnClass(false)} w-7 disabled:opacity-35`}
            >
              <IndentIncrease className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title="Outdent"
              disabled={!editor.can().liftListItem(listItemType)}
              onClick={() => editor.chain().focus().liftListItem(listItemType).run()}
              className={`${btnClass(false)} w-7 disabled:opacity-35`}
            >
              <IndentDecrease className="h-3.5 w-3.5" />
            </button>
          </>
        )}

        {/* Link */}
        <div className="relative">
          <button
            type="button"
            title="Link"
            onClick={() => {
              if (subMenu === "link") {
                setSubMenu(null);
              } else {
                setLinkInput((editor.getAttributes("link").href as string) || "");
                setSubMenu("link");
              }
            }}
            className={`${btnClass(editor.isActive("link") || subMenu === "link")} w-7`}
          >
            <Link2 className="h-3.5 w-3.5" />
          </button>

          {subMenu === "link" && (
            <form
              onSubmit={applyLink}
              className="absolute top-full right-0 z-50 mt-1.5 flex w-72 max-w-[calc(100vw-32px)] items-center gap-1.5 rounded-xl border p-2 shadow-2xl"
              style={{
                backgroundColor: "var(--np-surface)",
                borderColor: "var(--np-border)",
              }}
            >
              <input
                autoFocus
                type="text"
                placeholder="https://..."
                value={linkInput}
                onChange={(e) => setLinkInput(e.target.value)}
                className="min-w-0 flex-1 rounded border px-2 py-1 text-[12px] outline-none"
                style={{
                  backgroundColor: "var(--np-canvas)",
                  borderColor: "var(--np-border)",
                }}
              />
              <button
                type="submit"
                className="shrink-0 rounded px-2.5 py-1 text-[12px] font-medium"
                style={{
                  backgroundColor: "var(--np-accent)",
                  color: "var(--np-accent-fg)",
                }}
              >
                Apply
              </button>
            </form>
          )}
        </div>

        {/* Clear Formatting */}
        <button
          type="button"
          title="Clear formatting"
          onClick={() => editor.chain().focus().unsetAllMarks().run()}
          className={`${btnClass(false)} w-7`}
        >
          <RemoveFormatting className="h-3.5 w-3.5" />
        </button>

        {editor.isActive("table") && (
          <>
            <span className="mx-0.5 h-4 w-px bg-current opacity-15" />
            <button
              type="button"
              title="Add row below"
              onClick={() => editor.chain().focus().addRowAfter().run()}
              className={`${btnClass(false)} gap-0.5 px-1.5 text-[11px]`}
            >
              <Plus className="h-3 w-3" />
              Row
            </button>
            <button
              type="button"
              title="Add column right"
              onClick={() => editor.chain().focus().addColumnAfter().run()}
              className={`${btnClass(false)} gap-0.5 px-1.5 text-[11px]`}
            >
              <Plus className="h-3 w-3" />
              Col
            </button>
            <button
              type="button"
              title="Delete table"
              onClick={() => editor.chain().focus().deleteTable().run()}
              className="flex h-7 w-7 items-center justify-center rounded-md text-red-500 transition-colors hover:bg-red-500/15"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </>
        )}
      </div>
    </BubbleMenu>
  );
};
