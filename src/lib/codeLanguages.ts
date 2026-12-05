import { common, createLowlight } from "lowlight";
import powershell from "highlight.js/lib/languages/powershell";
import dockerfile from "highlight.js/lib/languages/dockerfile";
import dos from "highlight.js/lib/languages/dos";
import dart from "highlight.js/lib/languages/dart";
import elixir from "highlight.js/lib/languages/elixir";
import scala from "highlight.js/lib/languages/scala";
import haskell from "highlight.js/lib/languages/haskell";
import protobuf from "highlight.js/lib/languages/protobuf";
import cmake from "highlight.js/lib/languages/cmake";
import nginx from "highlight.js/lib/languages/nginx";
import nix from "highlight.js/lib/languages/nix";

export const lowlight = createLowlight(common);

lowlight.register({
  powershell,
  dockerfile,
  dos,
  dart,
  elixir,
  scala,
  haskell,
  protobuf,
  cmake,
  nginx,
  nix,
});

lowlight.registerAlias({
  typescript: ["mts", "cts"],
  javascript: ["mjs", "cjs"],
  xml: ["vue", "svelte", "astro", "xaml", "csproj", "xsl", "plist"],
  ini: ["env", "conf", "cfg", "properties", "gitignore", "editorconfig"],
  graphql: ["prisma", "gql"],
  json: ["jsonc", "json5"],
  markdown: ["mdx"],
});

export interface CodeLanguageOption {
  value: string;
  label: string;
}

export const CODE_LANGUAGE_OPTIONS: CodeLanguageOption[] = [
  { value: "plaintext", label: "Plain Text" },
  { value: "tsx", label: "TSX" },
  { value: "typescript", label: "TypeScript" },
  { value: "jsx", label: "JSX" },
  { value: "javascript", label: "JavaScript" },
  { value: "json", label: "JSON" },
  { value: "html", label: "HTML" },
  { value: "css", label: "CSS" },
  { value: "scss", label: "SCSS" },
  { value: "less", label: "Less" },
  { value: "python", label: "Python" },
  { value: "rust", label: "Rust" },
  { value: "go", label: "Go" },
  { value: "java", label: "Java" },
  { value: "kotlin", label: "Kotlin" },
  { value: "c", label: "C" },
  { value: "cpp", label: "C++" },
  { value: "csharp", label: "C#" },
  { value: "php", label: "PHP" },
  { value: "ruby", label: "Ruby" },
  { value: "swift", label: "Swift" },
  { value: "dart", label: "Dart" },
  { value: "lua", label: "Lua" },
  { value: "r", label: "R" },
  { value: "perl", label: "Perl" },
  { value: "elixir", label: "Elixir" },
  { value: "scala", label: "Scala" },
  { value: "haskell", label: "Haskell" },
  { value: "sql", label: "SQL" },
  { value: "graphql", label: "GraphQL / Prisma" },
  { value: "yaml", label: "YAML" },
  { value: "toml", label: "TOML" },
  { value: "ini", label: "INI / Env" },
  { value: "xml", label: "XML" },
  { value: "markdown", label: "Markdown" },
  { value: "bash", label: "Bash / Shell" },
  { value: "powershell", label: "PowerShell" },
  { value: "dos", label: "Batch / CMD" },
  { value: "dockerfile", label: "Dockerfile" },
  { value: "makefile", label: "Makefile" },
  { value: "cmake", label: "CMake" },
  { value: "protobuf", label: "Protobuf" },
  { value: "diff", label: "Diff" },
  { value: "nginx", label: "Nginx" },
  { value: "nix", label: "Nix" },
];

export const CODE_FILE_EXTENSIONS: string[] = [
  "ts",
  "tsx",
  "mts",
  "cts",
  "js",
  "jsx",
  "mjs",
  "cjs",
  "json",
  "jsonc",
  "json5",
  "html",
  "htm",
  "xhtml",
  "vue",
  "svelte",
  "astro",
  "css",
  "scss",
  "sass",
  "less",
  "xml",
  "xaml",
  "csproj",
  "plist",
  "py",
  "pyw",
  "pyi",
  "rs",
  "go",
  "java",
  "kt",
  "kts",
  "c",
  "h",
  "cpp",
  "cc",
  "cxx",
  "hpp",
  "hh",
  "hxx",
  "cs",
  "php",
  "phtml",
  "rb",
  "rake",
  "gemspec",
  "swift",
  "dart",
  "lua",
  "r",
  "pl",
  "pm",
  "ex",
  "exs",
  "scala",
  "sc",
  "hs",
  "sh",
  "bash",
  "zsh",
  "fish",
  "ps1",
  "psm1",
  "psd1",
  "bat",
  "cmd",
  "sql",
  "graphql",
  "gql",
  "prisma",
  "proto",
  "yaml",
  "yml",
  "toml",
  "ini",
  "cfg",
  "conf",
  "env",
  "properties",
  "diff",
  "patch",
  "cmake",
  "wasm",
  "wat",
  "vb",
  "mm",
  "m",
  "ino",
  "mdx",
];

const EXT_TO_LANG: Record<string, string> = {
  tsx: "tsx",
  ts: "typescript",
  mts: "typescript",
  cts: "typescript",
  jsx: "jsx",
  js: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  json: "json",
  jsonc: "json",
  json5: "json",
  html: "html",
  htm: "html",
  xhtml: "html",
  vue: "html",
  svelte: "html",
  astro: "html",
  xml: "xml",
  svg: "xml",
  plist: "xml",
  csproj: "xml",
  xaml: "xml",
  xsl: "xml",
  css: "css",
  scss: "scss",
  sass: "scss",
  less: "less",
  py: "python",
  pyw: "python",
  pyi: "python",
  rs: "rust",
  go: "go",
  java: "java",
  kt: "kotlin",
  kts: "kotlin",
  c: "c",
  h: "c",
  cpp: "cpp",
  cc: "cpp",
  cxx: "cpp",
  hpp: "cpp",
  hh: "cpp",
  hxx: "cpp",
  cs: "csharp",
  php: "php",
  phtml: "php",
  rb: "ruby",
  rake: "ruby",
  gemspec: "ruby",
  swift: "swift",
  dart: "dart",
  lua: "lua",
  r: "r",
  pl: "perl",
  pm: "perl",
  ex: "elixir",
  exs: "elixir",
  scala: "scala",
  sc: "scala",
  hs: "haskell",
  sh: "bash",
  bash: "bash",
  zsh: "bash",
  fish: "bash",
  ps1: "powershell",
  psm1: "powershell",
  psd1: "powershell",
  bat: "dos",
  cmd: "dos",
  sql: "sql",
  graphql: "graphql",
  gql: "graphql",
  prisma: "graphql",
  proto: "protobuf",
  yaml: "yaml",
  yml: "yaml",
  toml: "toml",
  ini: "ini",
  cfg: "ini",
  conf: "ini",
  env: "ini",
  properties: "ini",
  gitignore: "ini",
  editorconfig: "ini",
  diff: "diff",
  patch: "diff",
  cmake: "cmake",
  wasm: "wasm",
  wat: "wasm",
  vb: "vbnet",
  mm: "objectivec",
  m: "objectivec",
  ino: "arduino",
  md: "markdown",
  markdown: "markdown",
  mdx: "markdown",
  dockerfile: "dockerfile",
  makefile: "makefile",
};

const SPECIAL_FILENAME_TO_LANG: Record<string, string> = {
  dockerfile: "dockerfile",
  makefile: "makefile",
  gnumakefile: "makefile",
  "cmakelists.txt": "cmake",
  ".env": "ini",
  ".gitignore": "ini",
  ".gitattributes": "ini",
  ".dockerignore": "ini",
  ".npmignore": "ini",
  ".prettierignore": "ini",
  ".eslintignore": "ini",
  ".editorconfig": "ini",
  ".bashrc": "bash",
  ".zshrc": "bash",
  ".bash_profile": "bash",
  ".profile": "bash",
  ".prettierrc": "json",
  ".eslintrc": "json",
  ".babelrc": "json",
  "tsconfig.json": "json",
  "jsconfig.json": "json",
};

export function detectLanguageFromFileName(fileNameOrPath: string): string | null {
  const normalized = fileNameOrPath.replace(/\\/g, "/");
  const baseName = (normalized.split("/").pop() ?? normalized).toLowerCase();

  if (SPECIAL_FILENAME_TO_LANG[baseName]) {
    return SPECIAL_FILENAME_TO_LANG[baseName];
  }
  if (baseName.endsWith(".dockerfile")) return "dockerfile";
  if (baseName.startsWith(".env.")) return "ini";

  const dotIdx = baseName.lastIndexOf(".");
  if (dotIdx >= 0) {
    const ext = baseName.slice(dotIdx + 1);
    return EXT_TO_LANG[ext] ?? null;
  }
  return null;
}

export function detectLanguageFromFormat(format: string): string | null {
  const lower = format.trim().toLowerCase();
  if (
    !lower ||
    lower === "npro" ||
    lower === "wpnote" ||
    lower === "txt" ||
    lower === "log" ||
    lower === "csv"
  ) {
    return null;
  }
  if (EXT_TO_LANG[lower]) return EXT_TO_LANG[lower];
  if (lowlight.registered(lower)) return lower;
  return null;
}

export function isCodeFormat(format: string): boolean {
  return detectLanguageFromFormat(format) !== null;
}

export function formatLanguageLabel(lang: string | null | undefined): string {
  if (!lang) return "Auto";
  const match = CODE_LANGUAGE_OPTIONS.find((opt) => opt.value === lang);
  if (match) return match.label;
  return lang.toUpperCase();
}

export function convertPlainTextToCodeBlockJson(plainText: string, language: string): string {
  const normalized = plainText.replace(/\r\n/g, "\n");
  return JSON.stringify({
    type: "doc",
    content: [
      normalized
        ? {
            type: "codeBlock",
            attrs: { language },
            content: [{ type: "text", text: normalized }],
          }
        : {
            type: "codeBlock",
            attrs: { language },
          },
    ],
  });
}
