/**
 * Configuration management for deepseek-tui.
 *
 * Sources (priority order):
 *   1. Environment variable DEEPSEEK_API_KEY
 *   2. Platform-specific config file (~/.deepseek-tui.json or %APPDATA%\deepseek-tui\config.json)
 */

import * as fs from "node:fs";
import * as path from "node:path";
import * as os from "node:os";

// ── Model definitions ────────────────────────────────────────────────

export interface ModelInfo {
  id: string;
  name: string;
  description: string;
  maxTokens: number;
}

export const AVAILABLE_MODELS: ModelInfo[] = [
  {
    id: "deepseek-chat",
    name: "DeepSeek-V3 (Chat)",
    description: "通用对话模型，速度快，性价比高",
    maxTokens: 65536,
  },
  {
    id: "deepseek-reasoner",
    name: "DeepSeek-R1 (Reasoner)",
    description: "推理增强模型，擅长复杂逻辑与数学",
    maxTokens: 65536,
  },
];

export const DEFAULT_MODEL = "deepseek-chat";
export const DEFAULT_BASE_URL = "https://api.deepseek.com";

// ── Config interface ─────────────────────────────────────────────────

export interface AppConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
  systemPrompt: string;
}

// ── Config resolution ───────────────────────────────────────────────

function configDir(): string {
  if (process.platform === "win32") {
    const appdata = process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming");
    return path.join(appdata, "deepseek-tui");
  }
  const xdg = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config");
  return path.join(xdg, "deepseek-tui");
}

function configPath(): string {
  return path.join(configDir(), "config.json");
}

function loadFileConfig(): Partial<AppConfig> {
  try {
    const raw = fs.readFileSync(configPath(), "utf-8");
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

export function saveFileConfig(cfg: Partial<AppConfig>): void {
  const dir = configDir();
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const existing = loadFileConfig();
  const merged = { ...existing, ...cfg };
  fs.writeFileSync(configPath(), JSON.stringify(merged, null, 2), "utf-8");
}

/**
 * Resolve final runtime config.
 * Priority: env vars > config file > defaults.
 */
export function resolveConfig(): AppConfig {
  const file = loadFileConfig();

  return {
    apiKey: process.env.DEEPSEEK_API_KEY || file.apiKey || "",
    baseUrl: process.env.DEEPSEEK_BASE_URL || file.baseUrl || DEFAULT_BASE_URL,
    model: process.env.DEEPSEEK_MODEL || file.model || DEFAULT_MODEL,
    systemPrompt:
      file.systemPrompt ||
      "You are a helpful assistant running inside a terminal. Keep replies concise and well-structured.",
  };
}
