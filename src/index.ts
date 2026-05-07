#!/usr/bin/env node
/**
 * deepseek-tui — Entry point.
 *
 * Usage:
 *   deepseek-tui                    # uses env vars / config file
 *   deepseek-tui --model deepseek-reasoner
 *   deepseek-tui --api-key sk-xxx
 *
 * Environment:
 *   DEEPSEEK_API_KEY    API key
 *   DEEPSEEK_BASE_URL   Custom base URL (default: https://api.deepseek.com)
 *   DEEPSEEK_MODEL      Default model (default: deepseek-chat)
 */

import { resolveConfig, saveFileConfig, AVAILABLE_MODELS } from "./config.js";
import { startTui } from "./tui.js";

function parseArgs(): Record<string, string> {
  const args = process.argv.slice(2);
  const result: Record<string, string> = {};

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg.startsWith("--")) {
      const key = arg.slice(2);
      const value = args[i + 1];
      if (value && !value.startsWith("--")) {
        result[key] = value;
        i++;
      } else {
        result[key] = "true";
      }
    } else if (arg.startsWith("-")) {
      result[arg.slice(1)] = args[i + 1] ?? "true";
      i++;
    }
  }

  return result;
}

function main(): void {
  const cliArgs = parseArgs();

  // Handle help flag
  if (cliArgs["help"] || cliArgs["h"]) {
    console.log(
      "deepseek-tui — Terminal UI for DeepSeek V4 models\n" +
        "\n" +
        "Usage: deepseek-tui [options]\n" +
        "\n" +
        "Options:\n" +
        "  --api-key <key>   DeepSeek API key\n" +
        "  --model <model>   Model to use (default: deepseek-chat)\n" +
        "  --base-url <url>  API base URL (default: https://api.deepseek.com)\n" +
        "  -h, --help        Show this help\n" +
        "\n" +
        "Available models:\n" +
        AVAILABLE_MODELS.map((m) => `  ${m.id.padEnd(20)} ${m.description}`).join("\n") +
        "\n" +
        "\n" +
        "Configure via environment:\n" +
        "  DEEPSEEK_API_KEY   API key\n" +
        "  DEEPSEEK_BASE_URL  Base URL\n" +
        "  DEEPSEEK_MODEL     Default model\n" +
        "\n" +
        "Config file: ~/.config/deepseek-tui/config.json (Linux/macOS)\n" +
        "             %APPDATA%\\deepseek-tui\\config.json (Windows)\n",
    );
    process.exit(0);
  }

  // Resolve base config
  const config = resolveConfig();

  // CLI overrides
  if (cliArgs["api-key"]) {
    config.apiKey = cliArgs["api-key"];
  }
  if (cliArgs["model"]) {
    const valid = AVAILABLE_MODELS.some((m) => m.id === cliArgs["model"]);
    if (!valid) {
      console.error(
        `Unknown model: ${cliArgs["model"]}\n` +
          `Available: ${AVAILABLE_MODELS.map((m) => m.id).join(", ")}`,
      );
      process.exit(1);
    }
    config.model = cliArgs["model"];
  }
  if (cliArgs["base-url"]) {
    config.baseUrl = cliArgs["base-url"];
  }

  // Save for next run (but don't persist API keys from CLI args)
  saveFileConfig({
    model: config.model,
    baseUrl: config.baseUrl,
  });

  // Validate API key
  if (!config.apiKey) {
    console.error(
      "No API key configured.\n" +
        "  Set DEEPSEEK_API_KEY environment variable, or\n" +
        "  Run: deepseek-tui --api-key sk-xxx",
    );
    process.exit(1);
  }

  // Start TUI
  startTui(config);
}

main();
