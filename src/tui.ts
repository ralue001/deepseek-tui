/**
 * deepseek-tui — Terminal User Interface for DeepSeek models.
 *
 * A single-file TUI built on `blessed` that manages the full lifecycle:
 *   - Normal mode: chat input, streaming responses, scrollback
 *   - Model selector popup
 *   - Help popup
 *   - Conversation management
 */

import blessed from "blessed";
import type { ChatMessage } from "./api.js";
import { chatStream } from "./api.js";
import {
  type AppConfig,
  AVAILABLE_MODELS,
  saveFileConfig,
} from "./config.js";
import {
  type Conversation,
  createConversation,
  addMessage,
  countTokens,
  trimToBudget,
} from "./conversation.js";

// ── Types ────────────────────────────────────────────────────────────

type AppMode = "normal" | "model_select" | "help";

interface AppState {
  config: AppConfig;
  conversation: Conversation;
  mode: AppMode;
  inputBuffer: string;
  streaming: boolean;
  abortController: AbortController | null;
  streamingContent: string;
  scrollOffset: number;
  error: string | null;
}

// ── Colors ───────────────────────────────────────────────────────────

const C = {
  reset: "{/}",
  dim: "{#888}",
  user: "{#5af}",
  assistant: "{#5f5}",
  system: "{#fa5}",
  error: "{#f55}",
  accent: "{#5ff}",
  model: "{#ff5}",
  help: "{#aaa}",
};

const NL = "\n";

// ── Blessed screen setup ─────────────────────────────────────────────

function createScreen() {
  const screen = blessed.screen({
    smartCSR: true,
    title: "DeepSeek TUI",
    cursor: { shape: "underline", blink: true, artificial: false, color: "white" },
    fullUnicode: true,
    useBCE: true,
  });

  screen.key(["C-c", "escape"], () => {
    screen.destroy();
    process.exit(0);
  });

  return screen;
}

// ── UI components ────────────────────────────────────────────────────

function createStatusBar(): blessed.Widgets.BoxElement {
  return blessed.box({
    top: 0,
    left: 0,
    width: "100%",
    height: 1,
    tags: true,
    style: { fg: "black", bg: "cyan" },
  });
}

function createChatBox(): blessed.Widgets.BoxElement {
  return blessed.box({
    top: 1,
    left: 0,
    width: "100%",
    height: "100%-4",
    tags: true,
    scrollable: true,
    alwaysScroll: true,
    scrollbar: { ch: " ", track: { bg: "#333" }, style: { inverse: true } },
    mouse: true,
    keys: true,
    vi: true,
    padding: { left: 1, right: 1, top: 0, bottom: 1 },
  });
}

function createInputBox(): blessed.Widgets.TextboxElement {
  return blessed.textbox({
    bottom: 0,
    left: 0,
    width: "100%",
    height: 3,
    tags: true,
    inputOnFocus: true,
    border: { type: "line" },
    style: { fg: "white", border: { fg: "#5af" } },
    label: " Message ",
    keys: true,
    vi: true,
  });
}

// ── Help popup ───────────────────────────────────────────────────────

function createHelpPopup(): blessed.Widgets.BoxElement {
  const help = blessed.box({
    top: "center",
    left: "center",
    width: 50,
    height: 18,
    tags: true,
    border: { type: "line" },
    style: { border: { fg: "yellow" }, bg: "black" },
    label: " Help ",
    hidden: true,
    padding: { left: 1, right: 1, top: 1, bottom: 1 },
  });

  const helpLines = [
    C.accent + "DeepSeek TUI" + C.reset + " - Keyboard Shortcuts",
    "",
    C.model + "Chat" + C.reset,
    "  Enter        Send message",
    "  Shift+Enter  New line in input",
    "  Ctrl+M       Switch model",
    "  Ctrl+S       Save conversation",
    "  Ctrl+L       Clear display",
    "  Ctrl+E       Export conversation to file",
    "  PageUp/Down  Scroll chat history",
    "  Home/End     Jump to top/bottom",
    "",
    C.model + "Models" + C.reset,
    "  deepseek-chat     V3 (general-purpose)",
    "  deepseek-reasoner R1 (reasoning)",
    "",
    C.model + "Navigation" + C.reset,
    "  F1 / ?       This help",
    "  Esc / Ctrl+C Quit",
    "",
    "  " + C.dim + "Press any key to close" + C.reset,
  ];

  help.setContent(helpLines.join(NL));
  return help;
}

// ── Model selector popup ─────────────────────────────────────────────

function createModelSelector(): blessed.Widgets.ListElement {
  const items = AVAILABLE_MODELS.map(
    (m) => " " + m.name + "  " + C.dim + m.description + C.reset,
  );

  const list = blessed.list({
    top: "center",
    left: "center",
    width: 60,
    height: Math.min(items.length + 4, 12),
    tags: true,
    border: { type: "line" },
    style: {
      selected: { bg: "cyan", fg: "black" },
      border: { fg: "cyan" },
    },
    label: " Select Model ",
    hidden: true,
    keys: true,
    vi: true,
    items,
    mouse: true,
  });

  return list;
}

// ── Scroll helpers ───────────────────────────────────────────────────

function scrollToBottom(chatBox: blessed.Widgets.BoxElement): void {
  chatBox.setScrollPerc(100);
  chatBox.screen.render();
}

function scrollUp(chatBox: blessed.Widgets.BoxElement): void {
  const scroll = chatBox.getScroll();
  chatBox.setScroll(scroll - 3);
  chatBox.screen.render();
}

function scrollDown(chatBox: blessed.Widgets.BoxElement): void {
  const scroll = chatBox.getScroll();
  chatBox.setScroll(scroll + 3);
  chatBox.screen.render();
}

// ── Render helpers ───────────────────────────────────────────────────

function formatMessage(role: string, content: string): string {
  const lines = content.split(NL);
  const out: string[] = [];

  switch (role) {
    case "user":
      out.push(C.user + "\u25b8 You" + C.reset);
      break;
    case "assistant":
      out.push(C.assistant + "\u25b8 DS" + C.reset);
      break;
    case "system":
      out.push(C.system + "\u25b8 System" + C.reset);
      break;
    default:
      out.push(C.dim + "\u25b8 " + role + C.reset);
  }

  for (const line of lines) {
    out.push("  " + line);
  }

  return out.join(NL);
}

function renderChat(
  chatBox: blessed.Widgets.BoxElement,
  state: AppState,
): void {
  const parts: string[] = [];

  if (state.conversation.title !== "New conversation") {
    parts.push(C.dim + "\u2550\u2550 " + state.conversation.title + " \u2550\u2550" + C.reset);
    parts.push("");
  }

  const sysMsg = state.conversation.messages.find((m) => m.role === "system");
  if (sysMsg) {
    parts.push(formatMessage("system", sysMsg.content));
    parts.push("");
  }

  const regularMsgs = state.conversation.messages.filter(
    (m) => m.role !== "system",
  );
  for (const msg of regularMsgs) {
    parts.push(formatMessage(msg.role, msg.content));
    parts.push("");
  }

  if (state.streaming && state.streamingContent) {
    parts.push(C.assistant + "\u25b8 DS" + C.reset);
    parts.push("  " + state.streamingContent + C.dim + "\u2588" + C.reset);
  }

  if (state.error) {
    parts.push(C.error + "\u26a0 " + state.error + C.reset);
  }

  chatBox.setContent(parts.join(NL));
  scrollToBottom(chatBox);
}

function renderStatus(
  statusBar: blessed.Widgets.BoxElement,
  state: AppState,
): void {
  const model = state.config.model;
  const modelName =
    AVAILABLE_MODELS.find((m) => m.id === model)?.name ?? model;
  const tokens = countTokens(state.conversation.messages);
  const status = state.streaming
    ? C.accent + "\u25c9 streaming" + C.reset
    : C.dim + "\u25cb idle" + C.reset;

  statusBar.setContent(
    " " + C.model + modelName + C.reset + "  |  " +
      C.dim + "tokens: ~" + tokens + C.reset + "  |  " +
      status + "  |  " +
      C.help + "F1 help" + C.reset + "  " + C.dim + "Esc quit" + C.reset,
  );
}

// ── Streaming state machine ──────────────────────────────────────────

async function sendMessage(state: AppState): Promise<void> {
  const content = state.inputBuffer.trim();
  if (!content || state.streaming) return;

  state.inputBuffer = "";
  state.error = null;

  addMessage(state.conversation, "user", content);

  state.streaming = true;
  state.streamingContent = "";
  state.abortController = new AbortController();

  const apiMessages: ChatMessage[] = state.conversation.messages;

  const modelInfo = AVAILABLE_MODELS.find((m) => m.id === state.config.model);
  if (modelInfo) {
    trimToBudget(state.conversation, Math.floor(modelInfo.maxTokens * 0.8));
  }

  try {
    const stream = chatStream(apiMessages, {
      apiKey: state.config.apiKey,
      baseUrl: state.config.baseUrl,
      model: state.config.model,
      systemPrompt: undefined,
      signal: state.abortController.signal,
    });

    let fullResponse = "";

    for await (const chunk of stream) {
      if (chunk.type === "content" && chunk.content) {
        fullResponse += chunk.content;
        state.streamingContent = fullResponse;
      } else if (chunk.type === "finish") {
        break;
      } else if (chunk.type === "error") {
        throw new Error(chunk.error ?? "Unknown stream error");
      }
    }

    addMessage(state.conversation, "assistant", fullResponse);
  } catch (err: unknown) {
    if ((err as Error).name === "AbortError") {
      if (state.streamingContent) {
        addMessage(
          state.conversation,
          "assistant",
          state.streamingContent + NL + NL + "[stream cancelled]",
        );
      }
    } else {
      state.error = (err as Error).message;
    }
  } finally {
    state.streaming = false;
    state.streamingContent = "";
    state.abortController = null;
  }
}

// ── Event wiring ─────────────────────────────────────────────────────

function wireEvents(
  screen: blessed.Widgets.Screen,
  statusBar: blessed.Widgets.BoxElement,
  chatBox: blessed.Widgets.BoxElement,
  inputBox: blessed.Widgets.TextboxElement,
  helpPopup: blessed.Widgets.BoxElement,
  modelSelector: blessed.Widgets.ListElement,
  state: AppState,
): void {
  inputBox.on("submit", () => {
    if (state.mode !== "normal") return;

    state.inputBuffer = inputBox.getValue();
    inputBox.clearValue();
    inputBox.focus();
    renderChat(chatBox, state);
    renderStatus(statusBar, state);

    sendMessage(state).then(() => {
      renderChat(chatBox, state);
      renderStatus(statusBar, state);
    });
  });

  inputBox.on("keypress", () => {
    // Tracked on submit
  });

  chatBox.key(["up", "k"], () => {
    scrollUp(chatBox);
  });

  chatBox.key(["down", "j"], () => {
    scrollDown(chatBox);
  });

  screen.key(["C-m"], () => {
    if (state.streaming) return;

    if (state.mode === "model_select") {
      state.mode = "normal";
      modelSelector.hide();
      screen.render();
      inputBox.focus();
    } else {
      state.mode = "model_select";
      const idx = AVAILABLE_MODELS.findIndex(
        (m) => m.id === state.config.model,
      );
      modelSelector.select(idx >= 0 ? idx : 0);
      modelSelector.show();
      modelSelector.focus();
      screen.render();
    }
  });

  screen.key(["f1", "?"], () => {
    if (state.streaming) return;

    if (state.mode === "help") {
      state.mode = "normal";
      helpPopup.hide();
      screen.render();
      inputBox.focus();
    } else {
      state.mode = "help";
      helpPopup.show();
      screen.render();
    }
  });

  screen.key(["C-l"], () => {
    chatBox.setContent("");
    screen.render();
  });

  screen.key(["C-s"], () => {
    if (state.streaming) return;
    // Future: save conversation
  });

  modelSelector.on("select", (_item: string, index: number) => {
    const selected = AVAILABLE_MODELS[index];
    if (selected) {
      state.config.model = selected.id;
      saveFileConfig({ model: selected.id });
    }
    state.mode = "normal";
    modelSelector.hide();
    renderStatus(statusBar, state);
    screen.render();
    inputBox.focus();
  });

  modelSelector.key(["escape", "C-c"], () => {
    state.mode = "normal";
    modelSelector.hide();
    screen.render();
    inputBox.focus();
  });

  helpPopup.key(["escape", "C-c", "f1", "?", "enter", "space"], () => {
    state.mode = "normal";
    helpPopup.hide();
    screen.render();
    inputBox.focus();
  });

  chatBox.on("mouse", () => {
    screen.render();
  });
}

// ── Main entry ───────────────────────────────────────────────────────

export function startTui(config: AppConfig): void {
  const screen = createScreen();
  const statusBar = createStatusBar();
  const chatBox = createChatBox();
  const inputBox = createInputBox();
  const helpPopup = createHelpPopup();
  const modelSelector = createModelSelector();

  screen.append(statusBar);
  screen.append(chatBox);
  screen.append(inputBox);
  screen.append(helpPopup);
  screen.append(modelSelector);

  const state: AppState = {
    config,
    conversation: createConversation(config.systemPrompt),
    mode: "normal",
    inputBuffer: "",
    streaming: false,
    abortController: null,
    streamingContent: "",
    scrollOffset: 0,
    error: null,
  };

  wireEvents(screen, statusBar, chatBox, inputBox, helpPopup, modelSelector, state);

  renderChat(chatBox, state);
  renderStatus(statusBar, state);

  inputBox.focus();

  const renderInterval = setInterval(() => {
    if (state.streaming) {
      renderChat(chatBox, state);
      renderStatus(statusBar, state);
    }
  }, 50);

  screen.on("destroy", () => {
    clearInterval(renderInterval);
    if (state.abortController) {
      state.abortController.abort();
    }
  });

  screen.render();
}
