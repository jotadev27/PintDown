import { describe, expect, it } from "vitest";
import { detectPlatform, pasteKeys } from "../../src/web/lib/platform.ts";

const UA = {
  mac: "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Safari/605.1.15",
  windows:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Safari/537.36",
  linux: "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0",
  chromeos:
    "Mozilla/5.0 (X11; CrOS x86_64 16181.61.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Safari/537.36",
  android:
    "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Mobile Safari/537.36",
  iphone:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148",
} as const;

describe("detectPlatform", () => {
  it.each([
    [UA.mac, "mac"],
    [UA.windows, "windows"],
    [UA.linux, "linux"],
    [UA.chromeos, "chromeos"],
    [UA.android, "android"], // says "Linux" too: Android must win
    [UA.iphone, "ios"], // says "Mac OS X" too: iPhone must win
    ["", "other"],
  ] as const)("reads %s as %s", (ua, platform) => {
    expect(detectPlatform(ua)).toBe(platform);
  });

  it("treats a touch 'Mac' as an iPad", () => {
    expect(detectPlatform(UA.mac, undefined, 5)).toBe("ios");
  });

  it("prefers Client Hints when the browser sends them", () => {
    expect(detectPlatform(UA.linux, "Windows")).toBe("windows");
    expect(detectPlatform(UA.windows, "macOS")).toBe("mac");
    expect(detectPlatform(UA.windows, "Chrome OS")).toBe("chromeos");
    expect(detectPlatform(UA.mac, "Unknown")).toBe("mac"); // unknown hint falls back to the UA
  });
});

describe("pasteKeys", () => {
  it("shows the OS shortcut, and none on phones", () => {
    expect(pasteKeys("mac")).toEqual(["⌘V"]);
    expect(pasteKeys("windows")).toEqual(["Ctrl", "V"]);
    expect(pasteKeys("linux")).toEqual(["Ctrl", "V"]);
    expect(pasteKeys("chromeos")).toEqual(["Ctrl", "V"]);
    expect(pasteKeys("ios")).toBeNull();
    expect(pasteKeys("android")).toBeNull();
  });
});
