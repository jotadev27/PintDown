// Which paste shortcut to show. Detection only picks hint text; nothing depends on it otherwise.

export type Platform = "mac" | "windows" | "linux" | "chromeos" | "ios" | "android" | "other";

/** Pure, for tests: prefers the User-Agent Client Hints platform, falls back to the UA string. */
export function detectPlatform(userAgent: string, hintPlatform?: string, maxTouchPoints = 0): Platform {
  const hint = (hintPlatform ?? "").toLowerCase();
  if (hint) {
    if (hint === "macos") return "mac";
    if (hint === "windows") return "windows";
    if (hint === "android") return "android";
    if (hint === "chrome os" || hint === "chromeos") return "chromeos";
    if (hint === "ios") return "ios";
    if (hint === "linux") return "linux";
  }
  const ua = userAgent;
  if (/iPhone|iPad|iPod/.test(ua)) return "ios";
  // iPadOS reports itself as a Mac; a Mac with touch points is an iPad.
  if (/Macintosh|Mac OS X/.test(ua)) return maxTouchPoints > 1 ? "ios" : "mac";
  if (/Android/.test(ua)) return "android";
  if (/Windows/.test(ua)) return "windows";
  if (/CrOS/.test(ua)) return "chromeos";
  if (/Linux|X11/.test(ua)) return "linux";
  return "other";
}

interface UserAgentData {
  readonly platform?: string;
}

export function currentPlatform(): Platform {
  const uaData = (navigator as Navigator & { userAgentData?: UserAgentData }).userAgentData;
  return detectPlatform(navigator.userAgent, uaData?.platform, navigator.maxTouchPoints);
}

/** Keys to show for "paste", or null on touch devices (no keyboard shortcut to teach). */
export function pasteKeys(platform: Platform): readonly string[] | null {
  if (platform === "mac") return ["⌘V"]; // macOS shows the shortcut as one key cap
  if (platform === "ios" || platform === "android") return null;
  return ["Ctrl", "V"];
}
