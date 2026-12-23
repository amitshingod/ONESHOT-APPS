import { Capacitor } from "@capacitor/core";
import { App as CapApp } from "@capacitor/app";
import { Directory, Filesystem } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";
import { StatusBar, Style } from "@capacitor/status-bar";
import { resolveApiUrl } from "./api";

export function isNativeAndroid(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";
  } catch {
    return false;
  }
}

export async function initializeNativeShell(
  onBackButton: () => boolean,
  onAppStateChange?: (isActive: boolean) => void
): Promise<() => void> {
  if (!isNativeAndroid()) {
    return () => {};
  }

  try {
    await StatusBar.setStyle({ style: Style.Dark });
    await StatusBar.setBackgroundColor({ color: "#050505" });
  } catch {
    // ignore if unsupported in WebView
  }

  const backHandle = await CapApp.addListener("backButton", ({ canGoBack }) => {
    const handled = onBackButton();
    if (!handled && !canGoBack) {
      void CapApp.minimizeApp();
    }
  });

  const stateHandle = await CapApp.addListener("appStateChange", ({ isActive }) => {
    onAppStateChange?.(isActive);
  });

  return () => {
    void backHandle.remove();
    void stateHandle.remove();
  };
}

export async function ensureAndroidStoragePermissions(): Promise<boolean> {
  if (!isNativeAndroid()) return true;
  try {
    const status = await Filesystem.checkPermissions();
    if (status.publicStorage === "granted") return true;
    const req = await Filesystem.requestPermissions();
    return req.publicStorage === "granted" || req.publicStorage === "prompt";
  } catch {
    return true;
  }
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = String(reader.result || "");
      const idx = res.indexOf(",");
      resolve(idx >= 0 ? res.slice(idx + 1) : res);
    };
    reader.onerror = () => reject(new Error("Failed to encode file bytes for storage."));
    reader.readAsDataURL(blob);
  });
}

export async function downloadAudioArtifact(
  urlOrBlob: string | Blob,
  filename: string
): Promise<{ savedPath?: string; method: "browser" | "capacitor" }> {
  let blob: Blob;
  if (typeof urlOrBlob === "string") {
    const res = await fetch(resolveApiUrl(urlOrBlob));
    if (!res.ok) {
      throw new Error(`Download failed (${res.status}).`);
    }
    blob = await res.blob();
  } else {
    blob = urlOrBlob;
  }

  if (isNativeAndroid()) {
    await ensureAndroidStoragePermissions();
    const base64Data = await blobToBase64(blob);
    const safeName = filename.replace(/[^a-zA-Z0-9._-]+/g, "_");
    const targetPath = `AI_Audio_Studio/${safeName}`;

    try {
      await Filesystem.mkdir({
        path: "AI_Audio_Studio",
        directory: Directory.Documents,
        recursive: true,
      });
    } catch {
      // directory already exists
    }

    const writeRes = await Filesystem.writeFile({
      path: targetPath,
      data: base64Data,
      directory: Directory.Documents,
    });

    try {
      await Share.share({
        title: safeName,
        url: writeRes.uri,
        dialogTitle: "Save or Share Exported Audio",
      });
    } catch {
      // user closed share sheet; file is already saved to Documents/AI_Audio_Studio
    }
    return { savedPath: writeRes.uri, method: "capacitor" };
  }

  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 10000);
  return { method: "browser" };
}
