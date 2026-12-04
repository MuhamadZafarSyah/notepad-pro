import { check, type Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import { getVersion } from "@tauri-apps/api/app";

export type UpdateStatus =
  | { state: "idle" }
  | { state: "checking" }
  | { state: "up-to-date" }
  | { state: "available"; update: Update }
  | { state: "downloading"; version: string; progress: number }
  | { state: "installing"; version: string }
  | { state: "error"; message: string };

export async function getAppVersion(): Promise<string> {
  try {
    return await getVersion();
  } catch {
    return "1.0.0";
  }
}

export async function checkForAppUpdate(): Promise<Update | null> {
  return await check();
}

export async function downloadAndInstallUpdate(
  update: Update,
  onProgress: (percent: number) => void
): Promise<void> {
  let downloaded = 0;
  let total = 0;

  await update.downloadAndInstall((event) => {
    if (event.event === "Started") {
      total = event.data.contentLength ?? 0;
      downloaded = 0;
      onProgress(0);
    } else if (event.event === "Progress") {
      downloaded += event.data.chunkLength;
      if (total > 0) {
        onProgress(Math.min(100, Math.round((downloaded / total) * 100)));
      }
    } else if (event.event === "Finished") {
      onProgress(100);
    }
  });

  await relaunch();
}
