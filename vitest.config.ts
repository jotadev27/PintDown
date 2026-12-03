import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    // The project lives on a non-APFS volume: macOS writes AppleDouble "._*" twins of every file.
    exclude: ["**/node_modules/**", "**/._*"],
    environment: "node",
  },
});
