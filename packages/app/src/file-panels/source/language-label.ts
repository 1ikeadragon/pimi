const LANGUAGE_BY_EXTENSION: Record<string, string> = {
  ts: "TypeScript",
  tsx: "TypeScript React",
  js: "JavaScript",
  jsx: "JavaScript React",
  mjs: "JavaScript",
  cjs: "JavaScript",
  json: "JSON",
  md: "Markdown",
  mdx: "MDX",
  css: "CSS",
  scss: "SCSS",
  html: "HTML",
  py: "Python",
  rs: "Rust",
  go: "Go",
  java: "Java",
  kt: "Kotlin",
  swift: "Swift",
  rb: "Ruby",
  php: "PHP",
  c: "C",
  h: "C",
  cpp: "C++",
  cs: "C#",
  sh: "Shell Script",
  zsh: "Shell Script",
  yml: "YAML",
  yaml: "YAML",
  toml: "TOML",
  sql: "SQL",
  xml: "XML",
  vue: "Vue",
  svelte: "Svelte",
  lock: "Lockfile",
};

/** The language name VS Code's status bar would show for this file, or null for an unknown one. */
export function languageLabel(path: string): string | null {
  const name = path.split("/").at(-1) ?? path;
  const extension = name.includes(".") ? (name.split(".").at(-1) ?? "") : "";
  return LANGUAGE_BY_EXTENSION[extension.toLowerCase()] ?? (extension ? null : "Plain Text");
}
