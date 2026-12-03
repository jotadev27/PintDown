import { Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";
import { ICON } from "../components/icon.ts";

type Theme = "light" | "dark";
const STORAGE_KEY = "pintdown-theme"; // also read by public/theme-init.js before first paint
const systemDark = () => window.matchMedia("(prefers-color-scheme: dark)");

function currentTheme(): Theme {
  const set = document.documentElement.dataset.theme;
  if (set === "light" || set === "dark") return set;
  return systemDark().matches ? "dark" : "light";
}

export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>(currentTheme);

  // Follow system changes until the user picks a theme.
  useEffect(() => {
    const query = systemDark();
    const onChange = () => setTheme(currentTheme());
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);

  const next: Theme = theme === "dark" ? "light" : "dark";
  const toggle = () => {
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Storage blocked: the choice lasts until reload.
    }
    setTheme(next);
  };

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={`Switch to ${next} theme`}
      title={`Switch to ${next} theme`}
      className="step inline-flex size-11 items-center justify-center rounded-control text-muted hover:bg-surface hover:text-ink"
    >
      {theme === "dark" ? <Sun {...ICON} className="size-5" /> : <Moon {...ICON} className="size-5" />}
    </button>
  );
}
