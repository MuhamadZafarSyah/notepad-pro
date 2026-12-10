import React, { useEffect, useRef } from "react";
import type { Editor } from "@tiptap/react";
import { isAiConfigured } from "../../lib/aiClient";
import {
  CheckSquare,
  Code2,
  EyeOff,
  Heading1,
  Heading2,
  Heading3,
  ImagePlus,
  List,
  ListOrdered,
  Music,
  Quote,
  Sparkles,
  Table as TableIcon,
  Type,
  Video,
  Youtube,
} from "lucide-react";

type SlashSection = "AI" | "Headings" | "Basic blocks" | "Media";

export interface SlashCommandItem {
  id: string;
  section: SlashSection;
  title: string;
  description: string;
  shortcut?: string;
  keywords: string[];
  icon: React.ReactNode;
  run: (editor: Editor, range: { from: number; to: number }) => void;
}

export function buildSlashCommands(handlers: {
  onInsertImage: () => Promise<void>;
  onInsertVideo: () => Promise<void>;
  onInsertAudio: () => Promise<void>;
  onInsertYoutube: () => void;
  onAskAi?: () => void;
}): SlashCommandItem[] {
  const aiItems: SlashCommandItem[] =
    handlers.onAskAi && isAiConfigured()
      ? [
          {
            id: "ai",
            section: "AI",
            title: "Ask AI",
            description: "Use AI on this paragraph",
            shortcut: "CTRL-J",
            keywords: ["ai", "ask", "gemini", "summarize", "ringkas", "translate", "terjemah"],
            icon: <Sparkles className="h-4 w-4" />,
            run: (ed, range) => {
              ed.chain().focus().deleteRange(range).run();
              handlers.onAskAi?.();
            },
          },
        ]
      : [];
  return [
    ...aiItems,
    {
      id: "h1",
      section: "Headings",
      title: "Heading 1",
      description: "Top-level heading",
      shortcut: "CTRL-ALT-1",
      keywords: ["h1", "heading 1", "judul", "title"],
      icon: <Heading1 className="h-4 w-4" />,
      run: (ed, range) =>
        ed.chain().focus().deleteRange(range).setHeading({ level: 1 }).run(),
    },
    {
      id: "h2",
      section: "Headings",
      title: "Heading 2",
      description: "Key section heading",
      shortcut: "CTRL-ALT-2",
      keywords: ["h2", "heading 2", "subjudul", "subtitle"],
      icon: <Heading2 className="h-4 w-4" />,
      run: (ed, range) =>
        ed.chain().focus().deleteRange(range).setHeading({ level: 2 }).run(),
    },
    {
      id: "h3",
      section: "Headings",
      title: "Heading 3",
      description: "Subsection and group heading",
      shortcut: "CTRL-ALT-3",
      keywords: ["h3", "heading 3", "subheading"],
      icon: <Heading3 className="h-4 w-4" />,
      run: (ed, range) =>
        ed.chain().focus().deleteRange(range).setHeading({ level: 3 }).run(),
    },
    {
      id: "paragraph",
      section: "Basic blocks",
      title: "Paragraph",
      description: "Plain body text",
      keywords: ["p", "paragraph", "text", "isi", "body"],
      icon: <Type className="h-4 w-4" />,
      run: (ed, range) =>
        ed.chain().focus().deleteRange(range).setParagraph().run(),
    },
    {
      id: "quote",
      section: "Basic blocks",
      title: "Quote",
      description: "Quote or excerpt",
      keywords: ["quote", "blockquote", "kutipan"],
      icon: <Quote className="h-4 w-4" />,
      run: (ed, range) =>
        ed.chain().focus().deleteRange(range).toggleBlockquote().run(),
    },
    {
      id: "orderedList",
      section: "Basic blocks",
      title: "Numbered List",
      description: "List with ordered items",
      shortcut: "CTRL-SHIFT-7",
      keywords: ["ol", "ordered", "numbered", "list", "angka"],
      icon: <ListOrdered className="h-4 w-4" />,
      run: (ed, range) =>
        ed.chain().focus().deleteRange(range).toggleOrderedList().run(),
    },
    {
      id: "bulletList",
      section: "Basic blocks",
      title: "Bullet List",
      description: "List with unordered items",
      shortcut: "CTRL-SHIFT-8",
      keywords: ["ul", "bullet", "list", "poin"],
      icon: <List className="h-4 w-4" />,
      run: (ed, range) =>
        ed.chain().focus().deleteRange(range).toggleBulletList().run(),
    },
    {
      id: "taskList",
      section: "Basic blocks",
      title: "Check List",
      description: "List with checkboxes",
      shortcut: "CTRL-SHIFT-9",
      keywords: ["check", "todo", "task", "checkbox", "centang"],
      icon: <CheckSquare className="h-4 w-4" />,
      run: (ed, range) =>
        ed.chain().focus().deleteRange(range).toggleTaskList().run(),
    },
    {
      id: "codeBlock",
      section: "Basic blocks",
      title: "Code Block",
      description: "Monospace code snippet",
      keywords: ["code", "pre", "kode", "snippet"],
      icon: <Code2 className="h-4 w-4" />,
      run: (ed, range) =>
        ed.chain().focus().deleteRange(range).toggleCodeBlock().run(),
    },
    {
      id: "password",
      section: "Basic blocks",
      title: "Password / Secret",
      description: "Inline blurred text (click to show/hide)",
      shortcut: "CTRL-SHIFT-H",
      keywords: ["password", "secret", "blur", "hide", "sandi", "rahasia"],
      icon: <EyeOff className="h-4 w-4" />,
      run: (ed, range) => {
        ed.chain()
          .focus()
          .deleteRange(range)
          .insertContent({
            type: "text",
            text: "password",
            marks: [{ type: "secret" }],
          })
          .setTextSelection({ from: range.from, to: range.from + 8 })
          .run();
      },
    },
    {
      id: "table",
      section: "Basic blocks",
      title: "Table",
      description: "Insert a 3×3 table",
      keywords: ["table", "tabel", "grid"],
      icon: <TableIcon className="h-4 w-4" />,
      run: (ed, range) =>
        ed
          .chain()
          .focus()
          .deleteRange(range)
          .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
          .run(),
    },
    {
      id: "image",
      section: "Media",
      title: "Image",
      description: "Embed image from computer",
      keywords: ["image", "img", "gambar", "foto", "picture"],
      icon: <ImagePlus className="h-4 w-4" />,
      run: (ed, range) => {
        ed.chain().focus().deleteRange(range).run();
        void handlers.onInsertImage();
      },
    },
    {
      id: "video",
      section: "Media",
      title: "Video",
      description: "Embed video from computer",
      keywords: ["video", "mp4", "film", "clip"],
      icon: <Video className="h-4 w-4" />,
      run: (ed, range) => {
        ed.chain().focus().deleteRange(range).run();
        void handlers.onInsertVideo();
      },
    },
    {
      id: "audio",
      section: "Media",
      title: "Audio",
      description: "Embed audio player from computer",
      keywords: ["audio", "mp3", "wav", "music", "sound", "lagu"],
      icon: <Music className="h-4 w-4" />,
      run: (ed, range) => {
        ed.chain().focus().deleteRange(range).run();
        void handlers.onInsertAudio();
      },
    },
    {
      id: "youtube",
      section: "Media",
      title: "YouTube",
      description: "Embed a YouTube video from URL",
      keywords: ["youtube", "yt", "video", "embed", "stream"],
      icon: <Youtube className="h-4 w-4" />,
      run: (ed, range) => {
        ed.chain().focus().deleteRange(range).run();
        handlers.onInsertYoutube();
      },
    },
  ];
}

export function filterSlashCommands(
  items: SlashCommandItem[],
  query: string
): SlashCommandItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return items;
  return items.filter(
    (item) =>
      item.title.toLowerCase().includes(q) ||
      item.description.toLowerCase().includes(q) ||
      item.keywords.some((k) => k.includes(q))
  );
}

interface SlashCommandMenuProps {
  open: boolean;
  coords: { left: number; top: number; bottom: number };
  items: SlashCommandItem[];
  selectedIndex: number;
  onHoverIndex: (idx: number) => void;
  onSelect: (item: SlashCommandItem) => void;
}

export const SlashCommandMenu: React.FC<SlashCommandMenuProps> = ({
  open,
  coords,
  items,
  selectedIndex,
  onHoverIndex,
  onSelect,
}) => {
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open || !listRef.current) return;
    const activeEl = listRef.current.querySelector(
      `[data-slash-idx="${selectedIndex}"]`
    ) as HTMLElement | null;
    activeEl?.scrollIntoView({ block: "nearest" });
  }, [open, selectedIndex]);

  if (!open || items.length === 0) return null;

  const menuHeight = 330;
  const openAbove = coords.bottom + menuHeight > window.innerHeight - 24;
  const topPos = openAbove
    ? Math.max(12, coords.top - Math.min(menuHeight, items.length * 46 + 48))
    : coords.bottom + 6;
  const leftPos = Math.min(Math.max(12, coords.left), window.innerWidth - 332);

  const sections: SlashSection[] = [
    "AI",
    "Headings",
    "Basic blocks",
    "Media",
  ];

  let flatIdx = -1;

  return (
    <div
      ref={listRef}
      onMouseDown={(e) => e.preventDefault()}
      className="winpad-animate-pop fixed z-50 max-h-[330px] w-[316px] overflow-y-auto rounded-xl border p-1.5 shadow-2xl select-none"
      style={{
        top: topPos,
        left: leftPos,
        backgroundColor: "var(--np-surface)",
        borderColor: "var(--np-border)",
        color: "var(--np-text)",
      }}
    >
      {items.length === 0 ? (
        <div className="px-3 py-2.5 text-[12.5px]" style={{ color: "var(--np-muted)" }}>
          No matching blocks
        </div>
      ) : (
        sections.map((sec) => {
          const secItems = items.filter((i) => i.section === sec);
          if (secItems.length === 0) return null;

          return (
            <div key={sec} className="mb-1 last:mb-0">
              <div
                className="px-2.5 py-1 text-[11px] font-medium"
                style={{ color: "var(--np-muted)" }}
              >
                {sec}
              </div>
              <div className="space-y-0.5">
                {secItems.map((item) => {
                  flatIdx += 1;
                  const idx = flatIdx;
                  const isActive = idx === selectedIndex;

                  return (
                    <button
                      key={item.id}
                      type="button"
                      data-slash-idx={idx}
                      onMouseEnter={() => onHoverIndex(idx)}
                      onClick={() => onSelect(item)}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left transition-colors ${
                        isActive
                          ? "bg-black/8 dark:bg-white/12"
                          : "hover:bg-black/5 dark:hover:bg-white/6"
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-black/5 dark:bg-white/8">
                          {item.icon}
                        </div>
                        <div className="min-w-0">
                          <div className="truncate text-[13px] font-medium leading-tight">
                            {item.title}
                          </div>
                          <div
                            className="truncate text-[11px] leading-tight"
                            style={{ color: "var(--np-muted)" }}
                          >
                            {item.description}
                          </div>
                        </div>
                      </div>

                      {item.shortcut && (
                        <span
                          className="shrink-0 rounded bg-black/5 px-1.5 py-0.5 text-[9.5px] font-medium dark:bg-white/10"
                          style={{ color: "var(--np-muted)" }}
                        >
                          {item.shortcut}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })
      )}
    </div>
  );
};
