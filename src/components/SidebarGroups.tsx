import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronRight,
  FolderPlus,
  GripVertical,
  Pin,
  Plus,
  Search,
  Trash2,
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
    sidebarHoverPeek,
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

  const [hoverPeek, setHoverPeek] = useState(false);
  const hoverPeekRef = useRef(hoverPeek);
  hoverPeekRef.current = hoverPeek;
  const [search, setSearch] = useState("");
  const [newGroupName, setNewGroupName] = useState("");
  const [addingGroup, setAddingGroup] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [editingGroupText, setEditingGroupText] = useState("");
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editingNoteText, setEditingNoteText] = useState("");

  const [activeDrag, setActiveDrag] = useState<{
    payload: DragPayload;
    x: number;
    y: number;
  } | null>(null);
  const [hoverDropId, setHoverDropId] = useState<string | null>(null);

  const sidebarRef = useRef<HTMLElement>(null);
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

  const isVisible = sidebarOpen || (sidebarHoverPeek && hoverPeek);
  const isFloatingPeek = !sidebarOpen && sidebarHoverPeek && hoverPeek;

  useEffect(() => {
    if (sidebarOpen || !sidebarHoverPeek) {
      setHoverPeek(false);
    }
  }, [sidebarOpen, sidebarHoverPeek]);

  const scheduleClosePeek = () => {
    if (sidebarOpen || activeDragRef.current) return;
    if (
      sidebarRef.current &&
      document.activeElement &&
      document.activeElement.tagName === "INPUT" &&
      sidebarRef.current.contains(document.activeElement)
    ) {
      return;
    }
    setHoverPeek(false);
  };

  // Reliable left-edge hover detection all the way to x = 0, with instant close outside sidebar
  useEffect(() => {
    if (sidebarOpen || !sidebarHoverPeek) return;

    const onWindowMouseMove = (e: MouseEvent) => {
      const container = sidebarRef.current?.parentElement;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const inVerticalBounds = e.clientY >= rect.top && e.clientY <= rect.bottom;

      if (inVerticalBounds && e.clientX <= rect.left + 14) {
        setHoverPeek(true);
      } else if (hoverPeekRef.current && sidebarRef.current) {
        const asideRect = sidebarRef.current.getBoundingClientRect();
        const outsideSidebar =
          e.clientX > asideRect.right ||
          e.clientX < asideRect.left ||
          e.clientY < asideRect.top ||
          e.clientY > asideRect.bottom;
        if (outsideSidebar) {
          scheduleClosePeek();
        }
      }
    };

    const onDocMouseLeave = () => {
      scheduleClosePeek();
    };

    window.addEventListener("mousemove", onWindowMouseMove);
    document.addEventListener("mouseleave", onDocMouseLeave);
    return () => {
      window.removeEventListener("mousemove", onWindowMouseMove);
      document.removeEventListener("mouseleave", onDocMouseLeave);
    };
  }, [sidebarOpen, sidebarHoverPeek]);

  const filteredNotes = useMemo(() => {
    const persistent = notes.filter((n) => !n.readOnly);
    const q = search.trim().toLowerCase();
    if (!q) return persistent;
    return persistent.filter(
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
        className={`group relative flex cursor-pointer items-center justify-between gap-1.5 rounded-md px-2.5 py-1.5 text-[12.5px] transition-all duration-150 ${
          isBeingDragged ? "opacity-40" : ""
        } ${
          isActive
            ? "bg-black/7 font-medium dark:bg-white/10"
            : "opacity-80 hover:translate-x-[1.5px] hover:bg-black/4 hover:opacity-100 dark:hover:bg-white/6"
        }`}
      >
        <span
          className={`absolute top-1.5 bottom-1.5 left-0.5 w-[2.5px] rounded-full transition-all duration-200 ${
            isActive && isVisible ? "scale-y-100 opacity-100" : "scale-y-0 opacity-0"
          }`}
          style={{ backgroundColor: "var(--np-accent)" }}
        />

        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          {hasMedia && <Film className="h-3 w-3 shrink-0 opacity-50" />}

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
              className="w-full rounded bg-black/5 px-1.5 py-0.5 text-[12px] outline-none dark:bg-white/10"
              style={{ color: "var(--np-text)" }}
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
            title="Rename"
            onClick={(e) => {
              e.stopPropagation();
              setEditingNoteId(note.id);
              setEditingNoteText(note.title);
            }}
            className="hidden rounded p-0.5 opacity-60 hover:bg-black/10 hover:opacity-100 group-hover:block dark:hover:bg-white/15"
          >
            <Edit2 className="h-3 w-3" />
          </button>

          <button
            type="button"
            title={note.pinned ? "Unpin" : "Pin"}
            onClick={(e) => {
              e.stopPropagation();
              void togglePinNote(note.id);
            }}
            className={`rounded p-0.5 transition-opacity hover:bg-black/10 dark:hover:bg-white/15 ${
              note.pinned
                ? "opacity-90"
                : "opacity-0 group-hover:opacity-60 hover:!opacity-100"
            }`}
            style={note.pinned ? { color: "var(--np-accent)" } : undefined}
          >
            <Pin className={`h-3 w-3 ${note.pinned ? "fill-current" : ""}`} />
          </button>

          <button
            type="button"
            title="Delete"
            onClick={(e) => {
              e.stopPropagation();
              void deleteNotePermanently(note.id);
            }}
            className="hidden rounded p-0.5 opacity-60 hover:bg-red-500/15 hover:text-red-500 hover:opacity-100 group-hover:block"
          >
            <Trash2 className="h-3 w-3" />
          </button>
        </div>
      </div>
    );
  };

  return (
    <>
      {/* Animated layout spacer when sidebar is pinned open */}
      <div
        className={`no-print shrink-0 transition-[width] duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          sidebarOpen ? "w-[220px] sm:w-[235px]" : "w-0"
        }`}
      />

      {/* Full-height left-edge hover trigger right at x = 0 when sidebar is collapsed */}
      {!sidebarOpen && sidebarHoverPeek && (
        <div
          onMouseEnter={() => {
            setHoverPeek(true);
          }}
          onMouseMove={() => {
            if (!hoverPeek) {
              setHoverPeek(true);
            }
          }}
          className={`no-print absolute top-0 bottom-0 left-0 z-30 w-[16px] ${
            hoverPeek ? "pointer-events-none" : "pointer-events-auto"
          }`}
        />
      )}

      <aside
        ref={sidebarRef}
        aria-hidden={!isVisible}
        onMouseLeave={scheduleClosePeek}
        className={`no-print absolute top-0 bottom-0 left-0 z-40 flex h-full w-[220px] shrink-0 flex-col overflow-hidden border-r select-none transition-[opacity,transform,visibility,box-shadow] duration-180 ease-[cubic-bezier(0.22,1,0.36,1)] sm:w-[235px] ${
          isVisible
            ? "visible pointer-events-auto translate-x-0 opacity-100"
            : "invisible pointer-events-none -translate-x-2.5 opacity-0"
        } ${isFloatingPeek ? "shadow-2xl" : ""}`}
        style={{
          backgroundColor: "var(--np-chrome)",
          borderColor: "var(--np-border)",
          color: "var(--np-text)",
        }}
      >
          {/* Minimal header */}
          <div className="flex items-center justify-between px-3 pt-2.5 pb-1.5">
            <span className="text-[12px] font-medium opacity-70">Notes</span>
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={() => setAddingGroup((v) => !v)}
                title="New Group"
                className="rounded p-1 opacity-70 hover:bg-black/5 hover:opacity-100 dark:hover:bg-white/10"
              >
                <FolderPlus className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => void createNewTab()}
                title="New Note (Ctrl+T)"
                className="rounded p-1 opacity-70 hover:bg-black/5 hover:opacity-100 dark:hover:bg-white/10"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Soft borderless search */}
          <div className="px-2.5 pb-2">
            <div className="flex items-center gap-1.5 rounded-md bg-black/5 px-2.5 py-1 dark:bg-white/6">
              <Search className="h-3.5 w-3.5 shrink-0 opacity-45" />
              <input
                type="text"
                placeholder="Search..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onBlur={scheduleClosePeek}
                className="w-full bg-transparent text-[12px] outline-none placeholder:opacity-55"
                style={{ color: "var(--np-text)" }}
              />
            </div>
          </div>

          {/* Inline Add Group Input */}
          {addingGroup && (
            <form onSubmit={handleCreateGroup} className="winpad-animate-pop px-2.5 pb-2">
              <input
                autoFocus
                type="text"
                placeholder="Group name..."
                value={newGroupName}
                onChange={(e) => setNewGroupName(e.target.value)}
                onBlur={() => {
                  if (!newGroupName.trim()) setAddingGroup(false);
                  scheduleClosePeek();
                }}
                onKeyDown={(e) => {
                  if (e.key === "Escape") setAddingGroup(false);
                }}
                className="w-full rounded-md bg-black/5 px-2.5 py-1 text-[12px] outline-none ring-1 ring-[#0067c0]/50 dark:bg-white/8 dark:ring-[#4cc2ff]/50"
                style={{ color: "var(--np-text)" }}
              />
            </form>
          )}

          {/* Groups & Notes */}
          <div className="flex-1 space-y-2 overflow-y-auto px-2 pb-3">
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
                    isDropTarget ? "bg-black/6 dark:bg-white/8" : ""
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
                    className="group flex items-center justify-between rounded px-1 py-1 hover:bg-black/4 dark:hover:bg-white/5"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-1">
                      <span
                        data-group-grip
                        title="Drag to reorder"
                        className="flex h-4 w-3 shrink-0 cursor-grab items-center justify-center opacity-0 transition-opacity group-hover:opacity-45"
                      >
                        <GripVertical className="h-3 w-3" />
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setCollapsedGroups((c) => ({ ...c, [group.id]: !c[group.id] }))
                        }
                        className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-[11.5px] font-medium opacity-65 transition-opacity hover:opacity-100"
                      >
                        <ChevronRight
                          className={`h-3 w-3 shrink-0 transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                            isCollapsed ? "rotate-0" : "rotate-90"
                          }`}
                        />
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
                              scheduleClosePeek();
                            }}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" && editingGroupText.trim()) {
                                void renameGroup(group.id, editingGroupText);
                                setEditingGroupId(null);
                              } else if (e.key === "Escape") {
                                setEditingGroupId(null);
                              }
                            }}
                            className="w-full rounded bg-black/5 px-1 text-[11.5px] outline-none dark:bg-white/10"
                          />
                        ) : (
                          <span className="truncate">{group.name}</span>
                        )}
                      </button>
                    </div>

                    <div className="hidden items-center gap-0.5 group-hover:flex">
                      <button
                        type="button"
                        title="New note in group"
                        onClick={() => void createNewTab(group.id)}
                        className="rounded p-0.5 opacity-65 hover:bg-black/10 hover:opacity-100 dark:hover:bg-white/15"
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
                        className="rounded p-0.5 opacity-65 hover:bg-black/10 hover:opacity-100 dark:hover:bg-white/15"
                      >
                        <Edit2 className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        title="Delete group"
                        onClick={() => void deleteGroup(group.id)}
                        className="rounded p-0.5 opacity-65 hover:bg-red-500/15 hover:text-red-500 hover:opacity-100"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>

                  <div className="winpad-collapse" data-collapsed={isCollapsed}>
                    <div>
                      <div className="space-y-0.5 pt-0.5 pl-3">
                        {groupNotes.map(renderNoteRow)}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}

            {/* Ungrouped / All Notes */}
            <div
              data-drop-group="__ungrouped__"
              className={`min-h-[40px] rounded-md transition-colors ${
                hoverDropId === "__ungrouped__" ? "bg-black/5 dark:bg-white/5" : ""
              }`}
            >
              {groups.length > 0 && (
                <div className="mb-1 px-2 text-[11px] font-medium opacity-45">
                  Other
                </div>
              )}
              <div className="space-y-0.5">{ungroupedNotes.map(renderNoteRow)}</div>
            </div>
          </div>

          {/* Floating drag ghost */}
          {activeDrag && (
            <div
              className="pointer-events-none fixed z-50 rounded-md border px-2.5 py-1 text-[12px] font-medium shadow-lg"
              style={{
                top: activeDrag.y + 10,
                left: activeDrag.x + 12,
                backgroundColor: "var(--np-surface)",
                borderColor: "var(--np-border)",
                color: "var(--np-text)",
              }}
            >
              <span className="max-w-[160px] truncate">{activeDrag.payload.label}</span>
            </div>
          )}
        </aside>
    </>
  );
};
