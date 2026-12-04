import React, { useCallback, useEffect, useRef, useState } from "react";
import type { Editor } from "@tiptap/react";
import {
  ArrowDownToLine,
  Check,
  Loader2,
  RotateCcw,
  Send,
  Settings,
  Sparkles,
  Square,
  X,
} from "lucide-react";
import { AI_PRESETS, startAiStream, type AiPresetId } from "../../lib/aiService";
import { useAppStore } from "../../stores/useAppStore";

export interface AiRequestContext {
  open: boolean;
  coords: { left: number; top: number; bottom: number };
  range: { from: number; to: number };
  selectedText: string;
  initialPreset?: AiPresetId;
}

interface AiPromptBarProps {
  editor: Editor | null;
  request: AiRequestContext | null;
  onClose: () => void;
}

export const AiPromptBar: React.FC<AiPromptBarProps> = ({
  editor,
  request,
  onClose,
}) => {
  const { aiStatus, aiModel, refreshAiStatus, setSettingsOpen } = useAppStore();

  const [promptInput, setPromptInput] = useState("");
  const [output, setOutput] = useState("");
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastInstruction, setLastInstruction] = useState("");

  const cancelRef = useRef<(() => void) | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const runPrompt = useCallback(
    async (instruction: string, contextText: string) => {
      setError(null);
      setOutput("");
      setLastInstruction(instruction);

      let status = aiStatus;
      if (!status || !status.running || status.models.length === 0) {
        status = await refreshAiStatus();
      }

      if (!status.running || status.models.length === 0) {
        setError(
          status.installedCli
            ? "Local AI service is not running or has no model downloaded yet."
            : "No local AI runtime found on this PC yet."
        );
        return;
      }

      const chosenModel = status.models.includes(aiModel)
        ? aiModel
        : status.models[0];

      setGenerating(true);
      const { promise, cancel } = startAiStream({
        status,
        model: chosenModel,
        instruction,
        selectedText: contextText,
        onToken: (text) => setOutput(text),
      });
      cancelRef.current = cancel;

      try {
        await promise;
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setGenerating(false);
        cancelRef.current = null;
      }
    },
    [aiModel, aiStatus, refreshAiStatus]
  );

  // Reset & auto-trigger preset when request opens
  useEffect(() => {
    if (!request?.open) {
      cancelRef.current?.();
      setPromptInput("");
      setOutput("");
      setError(null);
      setGenerating(false);
      return;
    }

    if (request.initialPreset && request.initialPreset !== "custom") {
      const preset = AI_PRESETS.find((p) => p.id === request.initialPreset);
      if (preset) {
        setPromptInput(preset.label);
        void runPrompt(preset.instruction, request.selectedText);
        return;
      }
    }

    requestAnimationFrame(() => inputRef.current?.focus());
  }, [request]);

  if (!request?.open) return null;

  const hasSelection = request.selectedText.trim().length > 0;
  const activeModelName =
    aiStatus?.running && aiStatus.models.length > 0
      ? aiStatus.models.includes(aiModel)
        ? aiModel
        : aiStatus.models[0]
      : null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = promptInput.trim();
    if (!trimmed || generating) return;
    void runPrompt(trimmed, request.selectedText);
  };

  const handleReplace = () => {
    if (!editor || !output.trim()) return;
    editor
      .chain()
      .focus()
      .insertContentAt(request.range, output.trim())
      .run();
    onClose();
  };

  const handleInsertBelow = () => {
    if (!editor || !output.trim()) return;
    const insertPos = request.range.to;
    editor
      .chain()
      .focus()
      .insertContentAt(insertPos, [
        { type: "paragraph", content: [{ type: "text", text: output.trim() }] },
      ])
      .run();
    onClose();
  };

  const cardWidth = 430;
  const leftPos = Math.min(Math.max(16, request.coords.left), window.innerWidth - cardWidth - 16);
  const openAbove = request.coords.bottom + 260 > window.innerHeight - 20;
  const topPos = openAbove
    ? Math.max(52, request.coords.top - 220)
    : Math.min(request.coords.bottom + 8, window.innerHeight - 220);

  return (
    <div
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      className="no-print fixed z-50 w-[430px] max-w-[calc(100vw-32px)] rounded-xl border p-3 shadow-2xl select-none"
      style={{
        top: topPos,
        left: leftPos,
        backgroundColor: "var(--np-surface)",
        borderColor: "var(--np-border)",
        color: "var(--np-text)",
      }}
    >
      {/* Header */}
      <div className="mb-2 flex items-center justify-between text-[11.5px]">
        <div className="flex items-center gap-1.5 font-medium">
          <Sparkles className="h-3.5 w-3.5 text-[#0067c0] dark:text-[#4cc2ff]" />
          <span>Local AI</span>
          {activeModelName && (
            <span className="rounded bg-black/6 px-1.5 py-0.5 text-[10.5px] opacity-70 dark:bg-white/10">
              {activeModelName}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={() => {
            cancelRef.current?.();
            onClose();
          }}
          className="rounded p-0.5 opacity-70 hover:bg-black/5 hover:opacity-100 dark:hover:bg-white/10"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Prompt Input */}
      <form
        onSubmit={handleSubmit}
        className="flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5"
        style={{
          backgroundColor: "var(--np-canvas)",
          borderColor: "var(--np-border)",
        }}
      >
        <input
          ref={inputRef}
          type="text"
          placeholder={
            hasSelection
              ? "Ask AI to edit or explain selected text..."
              : "Ask AI to write anything..."
          }
          value={promptInput}
          onChange={(e) => setPromptInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              cancelRef.current?.();
              onClose();
            }
          }}
          className="flex-1 bg-transparent text-[12.5px] outline-none"
        />

        {generating ? (
          <button
            type="button"
            title="Stop generating"
            onClick={() => cancelRef.current?.()}
            className="flex h-6 w-6 items-center justify-center rounded bg-red-500/15 text-red-500 hover:bg-red-500/25"
          >
            <Square className="h-3 w-3 fill-current" />
          </button>
        ) : (
          <button
            type="submit"
            disabled={!promptInput.trim()}
            title="Run AI"
            className="flex h-6 w-6 items-center justify-center rounded text-white disabled:opacity-40"
            style={{ backgroundColor: "var(--np-accent)" }}
          >
            <Send className="h-3 w-3" />
          </button>
        )}
      </form>

      {/* Quick preset chips when idle */}
      {!output && !generating && !error && (
        <div className="mt-2 flex flex-wrap gap-1">
          {AI_PRESETS.filter((p) => !p.requiresSelection || hasSelection).map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => {
                setPromptInput(preset.label);
                void runPrompt(preset.instruction, request.selectedText);
              }}
              className="rounded-md border px-2 py-0.5 text-[11px] opacity-85 hover:bg-black/5 hover:opacity-100 dark:hover:bg-white/8"
              style={{ borderColor: "var(--np-border)" }}
            >
              {preset.label}
            </button>
          ))}
        </div>
      )}

      {/* Streaming / Output Preview */}
      {(generating || output) && (
        <div
          className="mt-2.5 max-h-48 overflow-y-auto rounded-lg border p-2.5 text-[12.5px] leading-relaxed whitespace-pre-wrap select-text"
          style={{
            backgroundColor: "var(--np-canvas)",
            borderColor: "var(--np-border)",
          }}
        >
          {output || (
            <span className="flex items-center gap-1.5 opacity-65">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Thinking locally...
            </span>
          )}
        </div>
      )}

      {/* Error / Setup Prompt */}
      {error && (
        <div className="mt-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 text-[12px]">
          <div className="opacity-90">{error}</div>
          <button
            type="button"
            onClick={() => {
              onClose();
              setSettingsOpen(true);
            }}
            className="mt-2 flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11.5px] font-medium text-white"
            style={{ backgroundColor: "var(--np-accent)" }}
          >
            <Settings className="h-3 w-3" />
            Setup Local AI in Settings
          </button>
        </div>
      )}

      {/* Accept / Insert / Retry Actions */}
      {output && !generating && (
        <div className="mt-2.5 flex items-center justify-between gap-2 text-[12px]">
          <div className="flex items-center gap-1.5">
            {hasSelection && (
              <button
                type="button"
                onClick={handleReplace}
                className="flex items-center gap-1 rounded-md px-2.5 py-1 font-medium text-white hover:opacity-90"
                style={{ backgroundColor: "var(--np-accent)" }}
              >
                <Check className="h-3.5 w-3.5" />
                Replace
              </button>
            )}
            <button
              type="button"
              onClick={handleInsertBelow}
              className="flex items-center gap-1 rounded-md border px-2.5 py-1 hover:bg-black/5 dark:hover:bg-white/10"
              style={{ borderColor: "var(--np-border)" }}
            >
              <ArrowDownToLine className="h-3.5 w-3.5" />
              {hasSelection ? "Insert below" : "Insert"}
            </button>
          </div>

          <button
            type="button"
            onClick={() => void runPrompt(lastInstruction, request.selectedText)}
            className="flex items-center gap-1 rounded-md px-2 py-1 opacity-75 hover:bg-black/5 hover:opacity-100 dark:hover:bg-white/10"
          >
            <RotateCcw className="h-3 w-3" />
            Retry
          </button>
        </div>
      )}
    </div>
  );
};
