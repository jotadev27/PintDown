// Applies a saved theme choice before first paint. External file: the CSP forbids inline scripts.
try {
  const theme = localStorage.getItem("pintdown-theme");
  if (theme === "light" || theme === "dark") document.documentElement.dataset.theme = theme;
} catch {
  // Storage blocked: follow the system theme.
}
