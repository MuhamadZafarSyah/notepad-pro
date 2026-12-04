import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Folder,
  FolderPlus,
  GripVertical,
  Pin,
  Plus,
  Search,
  Trash2,
  FileText,
  Film,
  Edit2,
} from "lucide-react";
import { useAppStore } from "../stores/useAppStore";
import { docJsonHasMedia } from "../lib/tauriApi";
import type { Note } from "../types/note";

function sortPinnedFirst(list: Note[]): Note[] {
  return [...list].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return b.updatedAt.localeCompare(a.updatedAt);
  });
}

type DragPayload =
  | { kind: "note"; id: string; label: string }
  | { kind: "group"; id: string; label: string };

export const SidebarGroups: React.FC = () => {
  const {
    sidebarOpen,
    groups,
    notes,
    activeTabId,
    createGroup,
    renameGroup,
    deleteGroup,
    reorderGroups,
    createNewTab,
    openNoteInTab,
    assignNoteGroup,
    togglePinNote,
    deleteNotePermanently,
    renameNoteTitle,
  } = useAppStore();

  const [search, setSearch] = useState("");
  const [newGroupName, setNewGroupName] = useState("");
  const [addingGroup, setAddingGroup] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [editingGroupText, setEditingGroupText] = useState("");
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editingNoteText, setEditingNoteText] = useState("");

  // Pointer-based drag & drop state (works reliably in Tauri WebView2 even with dragDropEnabled: true)
  const [activeDrag, setActiveDrag] = useState<{
    payload: DragPayload;
    x: number;
    y: number;
  } | null>(null);
  const [hoverDropId, setHoverDropId] = useState<string | null>(null);
  const activeDragRef = useRef<{
    payload: DragPayload;
    x: number;
    y: number;
  } | null>(null);
  const dragPendingRef = useRef<{
    payload: DragPayload;
    startX: number;
    startY: number;
  } | null>(null);
  const suppressNextClickRef = useRef(false);

  const filteredNotes = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return notes;
    return notes.filter(
      (n) =>
        n.title.toLowerCase().includes(q) ||
        n.plainPreview.toLowerCase().includes(q)
    );
  }, [notes, search]);

  useEffect(() => {
    const findDropTargetAt = (x: number, y: number, kind: "note" | "group"): string | null => {
      const els = document.elementsFromPoint(x, y);
      for (const el of els) {
        const dropEl = (el as HTMLElement).closest?.("[data-drop-group]") as HTMLElement | null;
        if (dropEl) {
          const val = dropEl.dataset.dropGroup ?? null;
          if (val) {
            if (kind === "group" && val === "__ungrouped__") continue;
            return val;
          }
        }
      }
      return null;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (dragPendingRef.current && !activeDragRef.current) {
        const dx = e.clientX - dragPendingRef.current.startX;
        const dy = e.clientY - dragPendingRef.current.startY;
        if (Math.hypot(dx, dy) >= 5) {
          const started = dragPendingRef.current;
          suppressNextClickRef.current = true;
          const nextDrag = {
            payload: started.payload,
            x: e.clientX,
            y: e.clientY,
          };
          activeDragRef.current = nextDrag;
          setActiveDrag(nextDrag);
          setHoverDropId(findDropTargetAt(e.clientX, e.clientY, started.payload.kind));
        }
        return;
      }

      if (activeDragRef.current) {
        const nextDrag = {
          ...activeDragRef.current,
          x: e.clientX,
          y: e.clientY,
        };
        activeDragRef.current = nextDrag;
        setActiveDrag(nextDrag);
        setHoverDropId(
          findDropTargetAt(e.clientX, e.clientY, nextDrag.payload.kind)
        );
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      const currentDrag = activeDragRef.current;
      if (currentDrag) {
        const targetId = findDropTargetAt(e.clientX, e.clientY, currentDrag.payload.kind);
        if (currentDrag.payload.kind === "note" && targetId) {
          const nextGroupId = targetId === "__ungrouped__" ? null : targetId;
          void assignNoteGroup(currentDrag.payload.id, nextGroupId);
        } else if (
          currentDrag.payload.kind === "group" &&
          targetId &&
          targetId !== "__ungrouped__" &&
          targetId !== currentDrag.payload.id
        ) {
          void reorderGroups(currentDrag.payload.id, targetId);
        }
        window.setTimeout(() => {
          suppressNextClickRef.current = false;
        }, 40);
      }

      dragPendingRef.current = null;
      activeDragRef.current = null;
      setActiveDrag(null);
      setHoverDropId(null);
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
    };
  }, [assignNoteGroup, reorderGroups]);

  if (!sidebarOpen) return null;

  const ungroupedNotes = sortPinnedFirst(filteredNotes.filter((n) => !n.groupId));

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newGroupName.trim()) return;
    await createGroup(newGroupName.trim());
    setNewGroupName("");
    setAddingGroup(false);
  };

  const startPendingDrag = (e: React.PointerEvent, payload: DragPayload) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target.closest("button") || target.closest("input")) return;
    dragPendingRef.current = {
      payload,
      startX: e.clientX,
      startY: e.clientY,
    };
  };

  const renderNoteRow = (note: Note) => {
    const isActive = note.id === activeTabId;
    const hasMedia = docJsonHasMedia(note.contentJson);
    const isEditing = editingNoteId === note.id;
    const isBeingDragged =
      activeDrag?.payload.kind === "note" && activeDrag.payload.id === note.id;

    return (
      <div
        key={note.id}
        onPointerDown={(e) => {
          if (!isEditing) {
            startPendingDrag(e, {
              kind: "note",
              id: note.id,
              label: note.title || "Untitled",
            });
          }
        }}
        onClick={() => {
          if (suppressNextClickRef.current) return;
          openNoteInTab(note.id);
        }}
        className={`group flex cursor-pointer items-center justify-between gap-1.5 rounded-md px-2 py-1.5 text-[12.5px] transition-colors ${
          isBeingDragged ? "opacity-40" : ""
        } ${
          isActive
            ? "bg-[#0067c0]/12 font-medium text-[#0067c0] dark:bg-[#4cc2ff]/15 dark:text-[#4cc2ff]"
            : "hover:bg-black/5 dark:hover:bg-white/5"
        }`}
      >
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          {hasMedia ? (
            <Film className="h-3.5 w-3.5 shrink-0 opacity-75" />
          ) : (
            <FileText className="h-3.5 w-3.5 shrink-0 opacity-65" />
          )}

          {isEditing ? (
            <input
              autoFocus
              value={editingNoteText}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => setEditingNoteText(e.target.value)}
              onBlur={() => {
                void renameNoteTitle(note.id, editingNoteText);
                setEditingNoteId(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  void renameNoteTitle(note.id, editingNoteText);
                  setEditingNoteId(null);
                } else if (e.key === "Escape") {
                  setEditingNoteId(null);
                }
              }}
              className="w-full rounded border px-1 py-0.5 text-[12px] outline-none"
              style={{
                backgroundColor: "var(--np-canvas)",
                borderColor: "var(--np-accent)",
                color: "var(--np-text)",
              }}
            />
          ) : (
            <span
              className="truncate"
              onDoubleClick={(e) => {
                e.stopPropagation();
                setEditingNoteId(note.id);
                setEditingNoteText(note.title);
              }}
            >
              {note.title || "Untitled"}
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            title="Rename note"
            onClick={(e) => {
              e.stopPropagation();
              setEditingNoteId(note.id);
              setEditingNoteText(note.title);
            }}
            className="hidden rounded p-0.5 opacity-80 hover:bg-black/10 group-hover:block dark:hover:bg-white/15"
          >
            <Edit2 className="h-3 w-3" />
          </button>

          <button
            type="button"
            title={note.pinned ? "Unpin" : "Pin to top of group"}
            onClick={(e) => {
              e.stopPropagation();
              void togglePinNote(note.id);
            }}
            className={`rounded p-0.5 transition-opacity hover:bg-black/10 dark:hover:bg-white/15 ${
              note.pinned
                ? "opacity-100 text-[#0067c0] dark:text-[#4cc2ff]"
                : "opacity-0 group-hover:opacity-80"
            }`}
          >
            <Pin className={`h-3 w-3 ${note.pinned ? "fill-current" : ""}`} />
          </button>

          <button
            type="button"
            title="Delete note"
            onClick={(e) => {
              e.stopPropagation();
              void deleteNotePermanently(note.id);
            }}
            className="hidden rounded p-0.5 text-red-500 hover:bg-red-500/15 group-hover:block"
          >
            <Trash2 className="h-3 w-3" />
          </button>
        </div>
      </div>
    );
  };

  return (
    <aside
      className="no-print flex h-full w-[205px] shrink-0 flex-col border-r select-none sm:w-[245px]"
      style={{
        backgroundColor: "var(--np-chrome)",
        borderColor: "var(--np-border)",
        color: "var(--np-text)",
      }}
    >
      {/* Header + New Group */}
      <div className="flex items-center justify-between px-3 pt-2.5 pb-1.5">
        <span
          className="text-[11px] font-semibold tracking-wider uppercase"
          style={{ color: "var(--np-muted)" }}
        >
          Files & Groups
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setAddingGroup((v) => !v)}
            title="New Group"
            className="rounded p-1 hover:bg-black/5 dark:hover:bg-white/10"
          >
            <FolderPlus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => void createNewTab()}
            title="New Note (Ctrl+T)"
            className="rounded p-1 hover:bg-black/5 dark:hover:bg-white/10"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Search */}
      <div className="px-2.5 pb-2">
        <div
          className="flex items-center gap-1.5 rounded-md border px-2 py-1"
          style={{
            backgroundColor: "var(--np-canvas)",
            borderColor: "var(--np-border)",
          }}
        >
          <Search className="h-3.5 w-3.5 shrink-0" style={{ color: "var(--np-muted)" }} />
          <input
            type="text"
            placeholder="Search notes..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full bg-transparent text-[12px] outline-none"
            style={{ color: "var(--np-text)" }}
          />
        </div>
      </div>

      {/* Inline Add Group Input */}
      {addingGroup && (
        <form onSubmit={handleCreateGroup} className="px-2.5 pb-2">
          <input
            autoFocus
            type="text"
            placeholder="Group name..."
            value={newGroupName}
            onChange={(e) => setNewGroupName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setAddingGroup(false);
            }}
            className="w-full rounded-md border px-2 py-1 text-[12px] outline-none"
            style={{
              backgroundColor: "var(--np-canvas)",
              borderColor: "var(--np-accent)",
              color: "var(--np-text)",
            }}
          />
        </form>
      )}

      {/* Groups & Notes Tree */}
      <div className="flex-1 space-y-2.5 overflow-y-auto px-2 pb-3">
        {groups.map((group) => {
          const groupNotes = sortPinnedFirst(
            filteredNotes.filter((n) => n.groupId === group.id)
          );
          const isCollapsed = !!collapsedGroups[group.id];
          const isEditingThis = editingGroupId === group.id;
          const isDropTarget = hoverDropId === group.id;

          return (
            <div
              key={group.id}
              data-drop-group={group.id}
              className={`rounded-md transition-colors ${
                isDropTarget
                  ? "bg-[#0067c0]/12 ring-1 ring-[#0067c0]/60 dark:bg-[#4cc2ff]/12 dark:ring-[#4cc2ff]/60"
                  : ""
              }`}
            >
              <div
                onPointerDown={(e) => {
                  const target = e.target as HTMLElement;
                  if (target.closest("[data-group-grip]") && !isEditingThis) {
                    e.stopPropagation();
                    dragPendingRef.current = {
                      payload: { kind: "group", id: group.id, label: group.name },
                      startX: e.clientX,
                      startY: e.clientY,
                    };
                  }
                }}
                className="group flex items-center justify-between rounded px-1 py-1 hover:bg-black/5 dark:hover:bg-white/5"
              >
                <div className="flex min-w-0 flex-1 items-center gap-1">
                  <span
                    data-group-grip
                    title="Drag to reorder group"
                    className="flex h-4 w-3.5 shrink-0 cursor-grab items-center justify-center opacity-0 transition-opacity group-hover:opacity-55"
                  >
                    <GripVertical className="h-3 w-3" />
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setCollapsedGroups((c) => ({ ...c, [group.id]: !c[group.id] }))
                    }
                    className="flex min-w-0 flex-1 items-center gap-1 text-left text-[12px] font-medium"
                  >
                    {isCollapsed ? (
                      <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-70" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-70" />
                    )}
                    <Folder className="h-3.5 w-3.5 shrink-0 text-[#0067c0] dark:text-[#4cc2ff]" />
                    {isEditingThis ? (
                      <input
                        autoFocus
                        value={editingGroupText}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => setEditingGroupText(e.target.value)}
                        onBlur={() => {
                          if (editingGroupText.trim()) {
                            void renameGroup(group.id, editingGroupText);
                          }
                          setEditingGroupId(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && editingGroupText.trim()) {
                            void renameGroup(group.id, editingGroupText);
                            setEditingGroupId(null);
                          } else if (e.key === "Escape") {
                            setEditingGroupId(null);
                          }
                        }}
                        className="w-full rounded border px-1 text-[12px] outline-none"
                        style={{
                          backgroundColor: "var(--np-canvas)",
                          borderColor: "var(--np-accent)",
                        }}
                      />
                    ) : (
                      <span className="truncate">{group.name}</span>
                    )}
                    <span className="ml-1 text-[10.5px]" style={{ color: "var(--np-muted)" }}>
                      ({groupNotes.length})
                    </span>
                  </button>
                </div>

                <div className="hidden items-center gap-0.5 group-hover:flex">
                  <button
                    type="button"
                    title="New note in group"
                    onClick={() => void createNewTab(group.id)}
                    className="rounded p-0.5 hover:bg-black/10 dark:hover:bg-white/15"
                  >
                    <Plus className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    title="Rename group"
                    onClick={() => {
                      setEditingGroupId(group.id);
                      setEditingGroupText(group.name);
                    }}
                    className="rounded p-0.5 hover:bg-black/10 dark:hover:bg-white/15"
                  >
                    <Edit2 className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    title="Delete group"
                    onClick={() => void deleteGroup(group.id)}
                    className="rounded p-0.5 text-red-500 hover:bg-red-500/15"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              </div>

              {!isCollapsed && (
                <div className="mt-0.5 space-y-0.5 pl-4">
                  {groupNotes.length === 0 ? (
                    <div
                      className="px-2 py-1 text-[11px] italic"
                      style={{ color: "var(--np-muted)" }}
                    >
                      Drag notes here
                    </div>
                  ) : (
                    groupNotes.map(renderNoteRow)
                  )}
                </div>
              )}
            </div>
          );
        })}

        {/* Ungrouped */}
        <div
          data-drop-group="__ungrouped__"
          className={`min-h-[48px] rounded-md p-1 transition-colors ${
            hoverDropId === "__ungrouped__"
              ? "bg-black/8 ring-1 ring-black/20 dark:bg-white/10 dark:ring-white/25"
              : ""
          }`}
        >
          <div className="mb-1 px-1 text-[11px] font-medium" style={{ color: "var(--np-muted)" }}>
            {groups.length > 0 ? "Ungrouped Notes" : "All Notes"}
          </div>
          <div className="space-y-0.5">{ungroupedNotes.map(renderNoteRow)}</div>
        </div>
      </div>

      {/* Floating drag ghost */}
      {activeDrag && (
        <div
          className="pointer-events-none fixed z-50 flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[12px] font-medium shadow-xl"
          style={{
            top: activeDrag.y + 10,
            left: activeDrag.x + 12,
            backgroundColor: "var(--np-surface)",
            borderColor: "var(--np-accent)",
            color: "var(--np-text)",
          }}
        >
          {activeDrag.payload.kind === "group" ? (
            <Folder className="h-3.5 w-3.5 text-[#0067c0] dark:text-[#4cc2ff]" />
          ) : (
            <FileText className="h-3.5 w-3.5 opacity-80" />
          )}
          <span className="max-w-[160px] truncate">{activeDrag.payload.label}</span>
        </div>
      )}
    </aside>
  );
};
