import { listen } from "@tauri-apps/api/event";
import { api } from "./tauriApi";
import type { AiStreamEvent, LocalAiStatus } from "../types/note";

export type AiPresetId =
  | "custom"
  | "fix_grammar"
  | "summarize"
  | "shorter"
  | "longer"
  | "translate_en"
  | "translate_id"
  | "continue";

export interface AiPreset {
  id: AiPresetId;
  label: string;
  instruction: string;
  requiresSelection?: boolean;
}

export const AI_PRESETS: AiPreset[] = [
  {
    id: "fix_grammar",
    label: "Fix spelling & grammar",
    instruction:
      "Fix spelling, punctuation, and grammar in the text below. Keep the original language and tone. Return ONLY the corrected text with no extra commentary.",
    requiresSelection: true,
  },
  {
    id: "summarize",
    label: "Summarize",
    instruction:
      "Summarize the text below clearly and concisely in the same language. Return ONLY the summary.",
    requiresSelection: true,
  },
  {
    id: "shorter",
    label: "Make shorter",
    instruction:
      "Rewrite the text below to be shorter and more concise while keeping the core meaning and language. Return ONLY the rewritten text.",
    requiresSelection: true,
  },
  {
    id: "longer",
    label: "Make longer",
    instruction:
      "Expand and elaborate on the text below with helpful detail in the same language. Return ONLY the expanded text.",
    requiresSelection: true,
  },
  {
    id: "translate_en",
    label: "Translate to English",
    instruction:
      "Translate the text below into natural English. Return ONLY the translation.",
    requiresSelection: true,
  },
  {
    id: "translate_id",
    label: "Translate to Indonesian",
    instruction:
      "Terjemahkan teks berikut ke dalam Bahasa Indonesia yang natural dan rapi. Kembalikan HANYA hasil terjemahannya.",
    requiresSelection: true,
  },
  {
    id: "continue",
    label: "Continue writing",
    instruction:
      "Continue writing naturally from the context below in the same language and style. Return ONLY the continuation.",
  },
];

interface BrowserLanguageModelApi {
  availability?: () => Promise<string>;
  create: (opts?: { systemPrompt?: string }) => Promise<{
    promptStreaming?: (text: string) => AsyncIterable<string>;
    prompt: (text: string) => Promise<string>;
    destroy?: () => void;
  }>;
}

function getBrowserLanguageModel(): BrowserLanguageModelApi | null {
  const win = window as unknown as {
    LanguageModel?: BrowserLanguageModelApi;
    ai?: { languageModel?: BrowserLanguageModelApi };
  };
  return win.LanguageModel ?? win.ai?.languageModel ?? null;
}

export async function detectBestLocalAi(customEndpoint?: string): Promise<LocalAiStatus> {
  // 1. Check localhost runtimes via Rust (Ollama, Foundry Local, LM Studio)
  const rustStatus = await api.detectLocalAi(customEndpoint);
  if (rustStatus.running && rustStatus.models.length > 0) {
    return rustStatus;
  }

  // 2. Fallback: check WebView2 / Edge built-in LanguageModel API if available
  const lm = getBrowserLanguageModel();
  if (lm) {
    try {
      const avail = lm.availability ? await lm.availability() : "readily";
      if (avail === "readily" || avail === "available") {
        return {
          provider: "webview",
          endpoint: "browser://language-model",
          running: true,
          installedCli: null,
          models: ["Built-in Phi (WebView2)"],
        };
      }
    } catch {
      // ignore if unsupported
    }
  }

  return rustStatus;
}

export interface RunAiStreamOptions {
  status: LocalAiStatus;
  model: string;
  instruction: string;
  selectedText: string;
  onToken: (fullText: string) => void;
}

export function startAiStream(opts: RunAiStreamOptions): {
  promise: Promise<string>;
  cancel: () => void;
} {
  const requestId = crypto.randomUUID();
  let cancelled = false;
  let accumulated = "";

  const systemPrompt =
    "You are a concise, helpful writing assistant embedded inside a desktop notepad. Output clean plain text or simple markdown directly without preambles like 'Here is the result:'.";
  const userPrompt = opts.selectedText.trim()
    ? `${opts.instruction}\n\n---\n${opts.selectedText}`
    : opts.instruction;

  if (opts.status.provider === "webview") {
    const lm = getBrowserLanguageModel();
    const promise = (async () => {
      if (!lm) throw new Error("Browser LanguageModel API unavailable");
      const session = await lm.create({ systemPrompt });
      try {
        if (session.promptStreaming) {
          for await (const chunk of session.promptStreaming(userPrompt)) {
            if (cancelled) break;
            // Some implementations yield delta, others full string
            accumulated = chunk.startsWith(accumulated) ? chunk : accumulated + chunk;
            opts.onToken(accumulated);
          }
        } else {
          accumulated = await session.prompt(userPrompt);
          opts.onToken(accumulated);
        }
        return accumulated;
      } finally {
        session.destroy?.();
      }
    })();

    return {
      promise,
      cancel: () => {
        cancelled = true;
      },
    };
  }

  const promise = (async () => {
    const unlisten = await listen<AiStreamEvent>("ai-stream", (ev) => {
      if (ev.payload.requestId !== requestId || cancelled) return;
      if (ev.payload.delta) {
        accumulated += ev.payload.delta;
        opts.onToken(accumulated);
      }
    });

    try {
      const full = await api.aiChatStream({
        requestId,
        endpoint: opts.status.endpoint,
        provider: opts.status.provider,
        model: opts.model,
        systemPrompt,
        userPrompt,
      });
      if (!accumulated && full) {
        accumulated = full;
        opts.onToken(accumulated);
      }
      return accumulated;
    } finally {
      unlisten();
    }
  })();

  return {
    promise,
    cancel: () => {
      cancelled = true;
      void api.cancelAiStream(requestId).catch(() => {});
    },
  };
}
