import React, { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Download, RefreshCw, Search, Trash2, X } from "lucide-react";
import { useAppStore } from "../stores/useAppStore";
import { api } from "../lib/tauriApi";
import {
  checkForAppUpdate,
  downloadAndInstallUpdate,
  getAppVersion,
  type UpdateStatus,
} from "../lib/updater";
import type { FontStyleInfo, SystemFontFamily } from "../types/note";

const FONT_SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 22, 24, 26, 28, 36, 48, 72];

let cachedSystemFonts: SystemFontFamily[] | null = null;

export const SettingsModal: React.FC = () => {
  const {
    settingsOpen,
    setSettingsOpen,
    theme,
    fontFamily,
    fontWeight,
    fontStyle,
    fontSize,
    wordWrap,
    statusBarVisible,
    autoSaveOnSwitch,
    updateSettings,
    showToast,
  } = useAppStore();

  const [fonts, setFonts] = useState<SystemFontFamily[]>(cachedSystemFonts ?? []);
  const [fontLoading, setFontLoading] = useState(false);
  const [fontSearch, setFontSearch] = useState("");
  const [openDropdown, setOpenDropdown] = useState<"family" | "style" | "size" | null>(null);
  const [cleaning, setCleaning] = useState(false);
  const [appVersion, setAppVersion] = useState("1.0.0");
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus>({ state: "idle" });

  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!settingsOpen) return;
    void getAppVersion().then(setAppVersion);
    if (cachedSystemFonts && cachedSystemFonts.length > 0) {
      setFonts(cachedSystemFonts);
      return;
    }
    setFontLoading(true);
    api
      .listSystemFonts()
      .then((list) => {
        cachedSystemFonts = list;
        setFonts(list);
      })
      .catch((err) => {
        console.error("Failed to list system fonts:", err);
      })
      .finally(() => setFontLoading(false));
  }, [settingsOpen]);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setOpenDropdown(null);
      }
    };
    window.addEventListener("mousedown", onOutside);
    return () => window.removeEventListener("mousedown", onOutside);
  }, []);

  const filteredFonts = useMemo(() => {
    const q = fontSearch.trim().toLowerCase();
    if (!q) return fonts;
    return fonts.filter((f) => f.family.toLowerCase().includes(q));
  }, [fonts, fontSearch]);

  const currentFontObj = useMemo(
    () => fonts.find((f) => f.family.toLowerCase() === fontFamily.toLowerCase()),
    [fonts, fontFamily]
  );

  const availableStyles: FontStyleInfo[] = useMemo(() => {
    if (currentFontObj && currentFontObj.styles.length > 0) {
      return currentFontObj.styles;
    }
    return [
      { name: "Light", weight: 300, style: "normal" },
      { name: "Regular", weight: 400, style: "normal" },
      { name: "Italic", weight: 400, style: "italic" },
      { name: "Medium", weight: 500, style: "normal" },
      { name: "SemiBold", weight: 600, style: "normal" },
      { name: "Bold", weight: 700, style: "normal" },
      { name: "Bold Italic", weight: 700, style: "italic" },
    ];
  }, [currentFontObj]);

  const activeStyleObj =
    availableStyles.find((s) => s.weight === fontWeight && s.style === fontStyle) ??
    availableStyles.find((s) => s.weight === 400 && s.style === "normal") ??
    availableStyles[0];

  if (!settingsOpen) return null;

  const handleCleanup = async () => {
    setCleaning(true);
    try {
      const removed = await api.runMediaCleanup();
      showToast(`Cleaned up ${removed} unused pasted media file(s).`);
    } finally {
      setCleaning(false);
    }
  };

  const handleCheckUpdate = async () => {
    setUpdateStatus({ state: "checking" });
    try {
      const update = await checkForAppUpdate();
      if (update) {
        setUpdateStatus({ state: "available", update });
      } else {
        setUpdateStatus({ state: "up-to-date" });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setUpdateStatus({ state: "error", message: msg });
    }
  };

  const handleInstallUpdate = async () => {
    if (updateStatus.state !== "available") return;
    const { update } = updateStatus;
    setUpdateStatus({ state: "downloading", version: update.version, progress: 0 });
    try {
      await downloadAndInstallUpdate(update, (percent) => {
        if (percent >= 100) {
          setUpdateStatus({ state: "installing", version: update.version });
        } else {
          setUpdateStatus({ state: "downloading", version: update.version, progress: percent });
        }
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setUpdateStatus({ state: "error", message: msg });
    }
  };

  return (
    <div
      className="winpad-animate-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-[1px]"
      onClick={() => setSettingsOpen(false)}
    >
      <div
        ref={dropdownRef}
        className="winpad-animate-modal max-h-[88vh] w-[540px] overflow-y-auto rounded-xl border p-5 shadow-2xl"
        style={{
          backgroundColor: "var(--np-surface)",
          borderColor: "var(--np-border)",
          color: "var(--np-text)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-[16px] font-semibold">Settings</h2>
          <button
            type="button"
            onClick={() => setSettingsOpen(false)}
            className="rounded p-1 hover:bg-black/5 dark:hover:bg-white/10"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 text-[13px]">
          {/* App Theme */}
          <div
            className="flex items-center justify-between rounded-lg border px-4 py-3"
            style={{ backgroundColor: "var(--np-canvas)", borderColor: "var(--np-border)" }}
          >
            <div>
              <div className="font-medium">App theme</div>
              <div className="text-[11.5px]" style={{ color: "var(--np-muted)" }}>
                Choose Light, Dark, or follow Windows system setting
              </div>
            </div>
            <select
              value={theme}
              onChange={(e) =>
                updateSettings({ theme: e.target.value as "system" | "light" | "dark" })
              }
              className="rounded-md border px-2.5 py-1 text-[12.5px] outline-none"
              style={{
                backgroundColor: "var(--np-surface)",
                borderColor: "var(--np-border)",
              }}
            >
              <option value="system">Use system setting</option>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </select>
          </div>

          {/* Windows 11 Notepad Font Configuration Card */}
          <div
            className="rounded-lg border p-4"
            style={{ backgroundColor: "var(--np-canvas)", borderColor: "var(--np-border)" }}
          >
            <div className="mb-3 font-medium">Font</div>

            <div className="space-y-3">
              {/* Keluarga / Family */}
              <div className="relative flex items-center justify-between">
                <span className="text-[12.5px]" style={{ color: "var(--np-muted)" }}>
                  Keluarga (Family)
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setOpenDropdown(openDropdown === "family" ? null : "family")
                  }
                  className="flex w-[260px] items-center justify-between rounded-md border px-3 py-1.5 text-left text-[12.5px] hover:bg-black/5 dark:hover:bg-white/5"
                  style={{
                    backgroundColor: "var(--np-surface)",
                    borderColor: "var(--np-border)",
                  }}
                >
                  <span className="truncate" style={{ fontFamily: `"${fontFamily}", sans-serif` }}>
                    {fontLoading ? "Loading system fonts..." : fontFamily}
                  </span>
                  <ChevronDown className="ml-2 h-3.5 w-3.5 shrink-0 opacity-70" />
                </button>

                {openDropdown === "family" && (
                  <div
                    className="absolute top-full right-0 z-50 mt-1 flex max-h-64 w-[280px] flex-col rounded-xl border p-1.5 shadow-2xl"
                    style={{
                      backgroundColor: "var(--np-surface)",
                      borderColor: "var(--np-border)",
                    }}
                  >
                    <div
                      className="mb-1.5 flex items-center gap-1.5 rounded-md border px-2 py-1"
                      style={{
                        backgroundColor: "var(--np-canvas)",
                        borderColor: "var(--np-border)",
                      }}
                    >
                      <Search className="h-3.5 w-3.5 opacity-60" />
                      <input
                        autoFocus
                        type="text"
                        placeholder="Search installed fonts..."
                        value={fontSearch}
                        onChange={(e) => setFontSearch(e.target.value)}
                        className="w-full bg-transparent text-[12px] outline-none"
                      />
                    </div>
                    <div className="flex-1 space-y-0.5 overflow-y-auto">
                      {filteredFonts.map((f) => {
                        const isSelected =
                          f.family.toLowerCase() === fontFamily.toLowerCase();
                        return (
                          <button
                            key={f.family}
                            type="button"
                            onClick={() => {
                              const regular =
                                f.styles.find(
                                  (s) => s.weight === 400 && s.style === "normal"
                                ) ?? f.styles[0];
                              updateSettings({
                                fontFamily: f.family,
                                fontWeight: regular?.weight ?? 400,
                                fontStyle: regular?.style ?? "normal",
                              });
                              setOpenDropdown(null);
                            }}
                            className={`relative flex w-full items-center rounded-md px-3 py-1.5 text-left text-[13px] transition-colors ${
                              isSelected
                                ? "bg-black/7 dark:bg-white/10"
                                : "hover:bg-black/5 dark:hover:bg-white/6"
                            }`}
                            style={{ fontFamily: `"${f.family}", sans-serif` }}
                          >
                            {isSelected && (
                              <span
                                className="absolute top-1.5 bottom-1.5 left-1 w-[3px] rounded-full"
                                style={{ backgroundColor: "var(--np-accent)" }}
                              />
                            )}
                            <span className="truncate">{f.family}</span>
                          </button>
                        );
                      })}
                      {filteredFonts.length === 0 && (
                        <div className="px-3 py-2 text-[12px]" style={{ color: "var(--np-muted)" }}>
                          No matching fonts
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Gaya / Style */}
              <div className="relative flex items-center justify-between">
                <span className="text-[12.5px]" style={{ color: "var(--np-muted)" }}>
                  Gaya (Style)
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setOpenDropdown(openDropdown === "style" ? null : "style")
                  }
                  className="flex w-[260px] items-center justify-between rounded-md border px-3 py-1.5 text-left text-[12.5px] hover:bg-black/5 dark:hover:bg-white/5"
                  style={{
                    backgroundColor: "var(--np-surface)",
                    borderColor: "var(--np-border)",
                  }}
                >
                  <span className="truncate">{activeStyleObj?.name ?? "Regular"}</span>
                  <ChevronDown className="ml-2 h-3.5 w-3.5 shrink-0 opacity-70" />
                </button>

                {openDropdown === "style" && (
                  <div
                    className="absolute top-full right-0 z-50 mt-1 max-h-60 w-[260px] space-y-0.5 overflow-y-auto rounded-xl border p-1.5 shadow-2xl"
                    style={{
                      backgroundColor: "var(--np-surface)",
                      borderColor: "var(--np-border)",
                    }}
                  >
                    {availableStyles.map((st) => {
                      const isSelected =
                        st.weight === fontWeight && st.style === fontStyle;
                      return (
                        <button
                          key={`${st.name}-${st.weight}-${st.style}`}
                          type="button"
                          onClick={() => {
                            updateSettings({
                              fontWeight: st.weight,
                              fontStyle: st.style,
                            });
                            setOpenDropdown(null);
                          }}
                          className={`relative flex w-full items-center rounded-md px-3 py-1.5 text-left text-[13px] transition-colors ${
                            isSelected
                              ? "bg-black/7 dark:bg-white/10"
                              : "hover:bg-black/5 dark:hover:bg-white/6"
                          }`}
                        >
                          {isSelected && (
                            <span
                              className="absolute top-1.5 bottom-1.5 left-1 w-[3px] rounded-full"
                              style={{ backgroundColor: "var(--np-accent)" }}
                            />
                          )}
                          <span className="truncate">{st.name}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Ukuran / Size */}
              <div className="relative flex items-center justify-between">
                <span className="text-[12.5px]" style={{ color: "var(--np-muted)" }}>
                  Ukuran (Size)
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setOpenDropdown(openDropdown === "size" ? null : "size")
                  }
                  className="flex w-[260px] items-center justify-between rounded-md border px-3 py-1.5 text-left text-[12.5px] hover:bg-black/5 dark:hover:bg-white/5"
                  style={{
                    backgroundColor: "var(--np-surface)",
                    borderColor: "var(--np-border)",
                  }}
                >
                  <span>{fontSize}</span>
                  <ChevronDown className="ml-2 h-3.5 w-3.5 shrink-0 opacity-70" />
                </button>

                {openDropdown === "size" && (
                  <div
                    className="absolute top-full right-0 z-50 mt-1 max-h-56 w-[140px] space-y-0.5 overflow-y-auto rounded-xl border p-1.5 shadow-2xl"
                    style={{
                      backgroundColor: "var(--np-surface)",
                      borderColor: "var(--np-border)",
                    }}
                  >
                    {FONT_SIZES.map((sz) => {
                      const isSelected = sz === fontSize;
                      return (
                        <button
                          key={sz}
                          type="button"
                          onClick={() => {
                            updateSettings({ fontSize: sz });
                            setOpenDropdown(null);
                          }}
                          className={`relative flex w-full items-center rounded-md px-3 py-1.5 text-left text-[12.5px] ${
                            isSelected
                              ? "bg-black/7 dark:bg-white/10"
                              : "hover:bg-black/5 dark:hover:bg-white/6"
                          }`}
                        >
                          {isSelected && (
                            <span
                              className="absolute top-1.5 bottom-1.5 left-1 w-[3px] rounded-full"
                              style={{ backgroundColor: "var(--np-accent)" }}
                            />
                          )}
                          <span>{sz}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Live Font Preview */}
            <div
              className="mt-3 flex min-h-[60px] items-center justify-center rounded-md border px-3 py-2 text-center"
              style={{
                backgroundColor: "var(--np-surface)",
                borderColor: "var(--np-border)",
                fontFamily: `"${fontFamily}", sans-serif`,
                fontWeight,
                fontStyle,
                fontSize: `${fontSize}px`,
              }}
            >
              Suara ombak laut yang menenangkan jiwaku.
            </div>
          </div>

          {/* Toggles */}
          <div
            className="space-y-3 rounded-lg border px-4 py-3"
            style={{ backgroundColor: "var(--np-canvas)", borderColor: "var(--np-border)" }}
          >
            <div className="flex items-center justify-between">
              <span className="font-medium">Word wrap</span>
              <input
                type="checkbox"
                checked={wordWrap}
                onChange={(e) => updateSettings({ wordWrap: e.target.checked })}
                className="h-4 w-4 accent-[#0067c0]"
              />
            </div>

            <div className="flex items-center justify-between">
              <span className="font-medium">Show status bar</span>
              <input
                type="checkbox"
                checked={statusBarVisible}
                onChange={(e) => updateSettings({ statusBarVisible: e.target.checked })}
                className="h-4 w-4 accent-[#0067c0]"
              />
            </div>

            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="font-medium">Auto-save on tab switch & exit</div>
                <div className="text-[11.5px]" style={{ color: "var(--np-muted)" }}>
                  Automatically save notes when switching tabs or closing app
                </div>
              </div>
              <input
                type="checkbox"
                checked={autoSaveOnSwitch}
                onChange={(e) => updateSettings({ autoSaveOnSwitch: e.target.checked })}
                className="h-4 w-4 shrink-0 accent-[#0067c0]"
              />
            </div>
          </div>

          {/* Media Cleanup */}
          <div
            className="flex items-center justify-between rounded-lg border px-4 py-3"
            style={{ backgroundColor: "var(--np-canvas)", borderColor: "var(--np-border)" }}
          >
            <div>
              <div className="font-medium">Pasted media cleanup</div>
              <div className="text-[11.5px]" style={{ color: "var(--np-muted)" }}>
                Remove orphaned clipboard images no longer used in notes
              </div>
            </div>
            <button
              type="button"
              disabled={cleaning}
              onClick={handleCleanup}
              className="flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-[12px] hover:bg-black/5 dark:hover:bg-white/10"
              style={{ borderColor: "var(--np-border)" }}
            >
              <Trash2 className="h-3.5 w-3.5" />
              {cleaning ? "Cleaning..." : "Clean up"}
            </button>
          </div>

          {/* App Updates */}
          <div
            className="rounded-lg border px-4 py-3"
            style={{ backgroundColor: "var(--np-canvas)", borderColor: "var(--np-border)" }}
          >
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="font-medium">App updates (v{appVersion})</div>
                <div className="text-[11.5px]" style={{ color: "var(--np-muted)" }}>
                  {updateStatus.state === "idle" &&
                    "Check GitHub Releases for newer versions without reinstalling"}
                  {updateStatus.state === "checking" && "Checking for updates..."}
                  {updateStatus.state === "up-to-date" && "You are on the latest version."}
                  {updateStatus.state === "available" &&
                    `Version ${updateStatus.update.version} is available!`}
                  {updateStatus.state === "downloading" &&
                    `Downloading v${updateStatus.version}... ${updateStatus.progress}%`}
                  {updateStatus.state === "installing" &&
                    `Installing v${updateStatus.version} & restarting...`}
                  {updateStatus.state === "error" && (
                    <span className="text-red-500">
                      Update check failed: {updateStatus.message}
                    </span>
                  )}
                </div>
              </div>

              {updateStatus.state === "available" ? (
                <button
                  type="button"
                  onClick={handleInstallUpdate}
                  className="flex shrink-0 items-center gap-1.5 rounded-md px-3 py-1.5 text-[12px] font-medium text-white transition-opacity hover:opacity-90"
                  style={{ backgroundColor: "var(--np-accent)" }}
                >
                  <Download className="h-3.5 w-3.5" />
                  Install v{updateStatus.update.version}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={
                    updateStatus.state === "checking" ||
                    updateStatus.state === "downloading" ||
                    updateStatus.state === "installing"
                  }
                  onClick={handleCheckUpdate}
                  className="flex shrink-0 items-center gap-1.5 rounded-md border px-3 py-1.5 text-[12px] hover:bg-black/5 disabled:opacity-50 dark:hover:bg-white/10"
                  style={{ borderColor: "var(--np-border)" }}
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${
                      updateStatus.state === "checking" ? "animate-spin" : ""
                    }`}
                  />
                  Check for updates
                </button>
              )}
            </div>

            {updateStatus.state === "downloading" && (
              <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-black/10 dark:bg-white/10">
                <div
                  className="h-full transition-all duration-150"
                  style={{
                    width: `${updateStatus.progress}%`,
                    backgroundColor: "var(--np-accent)",
                  }}
                />
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
