import React, { useEffect, useRef, useState } from "react";
import { NodeViewWrapper, type NodeViewProps } from "@tiptap/react";
import { open as openFileDialog } from "@tauri-apps/plugin-dialog";
import {
  AlertTriangle,
  FolderOpen,
  GripVertical,
  Pause,
  Play,
  RefreshCw,
  Trash2,
  Volume2,
  VolumeX,
} from "lucide-react";
import { api, fileNameFromPath, toAssetUrl } from "../../lib/tauriApi";
import { startPointerMediaDrag } from "./mediaDragState";
import {
  useCoalescedMediaResize,
  useInlineMediaLayoutSync,
  useIsDraggingSelf,
} from "./MediaCardControls";

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return "0:00";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s < 10 ? "0" : ""}${s}`;
}

export const AudioBlockView: React.FC<NodeViewProps> = ({
  node,
  updateAttributes,
  deleteNode,
  editor,
  getPos,
  selected,
}) => {
  const sourcePath = (node.attrs.sourcePath as string) || "";
  const width = (node.attrs.width as number | null) ?? 420;
  const widthPct = (node.attrs.widthPct as number | null) ?? null;
  const name = (node.attrs.name as string) || fileNameFromPath(sourcePath);

  const [missing, setMissing] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);

  const boxRef = useRef<HTMLDivElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);

  const pos = typeof getPos === "function" ? getPos() : undefined;
  const isDraggingSelf = useIsDraggingSelf(pos);

  const { effectiveWidth, effectiveWidthPct, livePercent, startResize } =
    useCoalescedMediaResize({
      boxRef,
      width,
      widthPct,
      defaultWidth: 420,
      defaultAspect: 6,
      minWidth: 220,
      updateAttributes,
    });

  useInlineMediaLayoutSync(boxRef, effectiveWidth, effectiveWidthPct);

  useEffect(() => {
    let active = true;
    if (!sourcePath) {
      setMissing(true);
      return;
    }
    api
      .allowAssetPath(sourcePath)
      .then((exists) => {
        if (active) setMissing(!exists);
      })
      .catch(() => {
        if (active) setMissing(false);
      });
    return () => {
      active = false;
    };
  }, [sourcePath]);

  const selectThisNode = () => {
    if (typeof pos === "number") {
      editor.commands.setNodeSelection(pos);
    }
  };

  const togglePlay = (e: React.MouseEvent) => {
    e.stopPropagation();
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) {
      void audio.play();
    } else {
      audio.pause();
    }
  };

  const toggleMute = (e: React.MouseEvent) => {
    e.stopPropagation();
    const audio = audioRef.current;
    if (!audio) return;
    audio.muted = !audio.muted;
    setMuted(audio.muted);
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = Number(e.target.value);
    if (audioRef.current) {
      audioRef.current.currentTime = val;
    }
    setCurrentTime(val);
  };

  const handleRelink = async () => {
    const picked = await openFileDialog({
      multiple: false,
      filters: [
        {
          name: "Audio",
          extensions: ["mp3", "wav", "m4a", "aac", "flac", "opus", "weba", "ogg"],
        },
      ],
    });
    if (typeof picked === "string") {
      await api.allowAssetPath(picked).catch(() => {});
      updateAttributes({
        sourcePath: picked,
        name: fileNameFromPath(picked),
      });
      setMissing(false);
    }
  };

  if (missing) {
    return (
      <NodeViewWrapper as="span" className="inline-block max-w-full align-middle select-none">
        <div
          ref={boxRef}
          className="flex max-w-xl items-center justify-between gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-[12.5px]"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-500" />
            <div className="min-w-0">
              <div className="font-medium">Audio file not found</div>
              <div className="truncate text-[11px] opacity-75">{sourcePath}</div>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={handleRelink}
              className="flex items-center gap-1 rounded border border-current/25 px-2 py-1 text-[11.5px] hover:bg-black/5 dark:hover:bg-white/10"
            >
              <RefreshCw className="h-3 w-3" />
              Relink
            </button>
            <button
              type="button"
              onClick={deleteNode}
              className="rounded p-1 text-red-500 hover:bg-red-500/15"
              title="Remove audio"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </NodeViewWrapper>
    );
  }

  return (
    <NodeViewWrapper
      as="span"
      className={`inline-block w-full align-middle select-none ${
        isDraggingSelf ? "opacity-45" : ""
      }`}
    >
      <div
        ref={boxRef}
        data-media-pos={typeof pos === "number" ? pos : undefined}
        onClick={selectThisNode}
        className={`group relative flex w-full max-w-full items-center gap-2 rounded-full border px-2.5 py-1.5 transition-colors ${
          selected ? "ring-2 ring-[#0067c0] dark:ring-[#4cc2ff]" : ""
        }`}
        style={{
          backgroundColor: "var(--np-surface)",
          borderColor: "var(--np-border)",
        }}
      >
        <audio
          ref={audioRef}
          src={toAssetUrl(sourcePath)}
          preload="metadata"
          onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
          onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime || 0)}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => setPlaying(false)}
          onError={() => setMissing(true)}
          className="hidden"
        />

        {editor.isEditable && typeof pos === "number" && (
          <button
            type="button"
            title="Drag to move audio"
            aria-label="Drag audio"
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              startPointerMediaDrag(e, editor, pos, name);
            }}
            className="no-print -ml-1 flex h-6 w-4 shrink-0 cursor-grab items-center justify-center rounded opacity-45 hover:bg-black/5 hover:opacity-100 active:cursor-grabbing dark:hover:bg-white/10"
          >
            <GripVertical className="h-3.5 w-3.5" />
          </button>
        )}

        {/* Play / Pause pill */}
        <button
          type="button"
          onClick={togglePlay}
          title={playing ? "Pause" : "Play"}
          className="no-print flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-white transition-opacity hover:opacity-90"
          style={{ backgroundColor: "var(--np-accent)" }}
        >
          {playing ? (
            <Pause className="h-3.5 w-3.5 fill-current" />
          ) : (
            <Play className="ml-0.5 h-3.5 w-3.5 fill-current" />
          )}
        </button>

        {/* Track info + slim seek bar */}
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="truncate font-medium opacity-90">{name}</span>
            <span className="shrink-0 tabular-nums opacity-60">
              {livePercent !== null
                ? `${livePercent}%`
                : `${formatTime(currentTime)} / ${formatTime(duration)}`}
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={duration || 0}
            step={0.1}
            value={currentTime}
            onClick={(e) => e.stopPropagation()}
            onChange={handleSeek}
            className="no-print h-1 w-full cursor-pointer accent-[#0067c0] dark:accent-[#4cc2ff]"
          />
        </div>

        {/* Mute + Reveal + Remove */}
        <div className="no-print flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            title={muted ? "Unmute" : "Mute"}
            onClick={toggleMute}
            className="rounded-full p-1 opacity-70 hover:bg-black/5 hover:opacity-100 dark:hover:bg-white/10"
          >
            {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            title="Reveal in Explorer"
            onClick={(e) => {
              e.stopPropagation();
              void api.revealInExplorer(sourcePath);
            }}
            className="hidden rounded-full p-1 opacity-70 hover:bg-black/5 hover:opacity-100 group-hover:block dark:hover:bg-white/10"
          >
            <FolderOpen className="h-3.5 w-3.5" />
          </button>
          {editor.isEditable && (
            <button
              type="button"
              title="Remove audio"
              onClick={(e) => {
                e.stopPropagation();
                deleteNode();
              }}
              className="hidden rounded-full p-1 text-red-500 hover:bg-red-500/15 group-hover:block"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* Left & Right resize handles */}
        <div
          onMouseDown={(e) => startResize("left", e)}
          title="Drag to resize"
          className="no-print absolute top-2 bottom-2 left-0 w-1.5 cursor-ew-resize opacity-0 transition-opacity group-hover:opacity-100"
        />
        <div
          onMouseDown={(e) => startResize("right", e)}
          title="Drag to resize"
          className="no-print absolute top-2 right-0 bottom-2 w-1.5 cursor-ew-resize opacity-0 transition-opacity group-hover:opacity-100"
        />
      </div>
    </NodeViewWrapper>
  );
};
