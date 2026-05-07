/**
 * Conversation history manager.
 *
 * Maintains an ordered list of ChatMessage objects and provides helpers
 * for token estimation, trimming, and import/export.
 */

import type { ChatMessage } from "./api.js";

export interface Conversation {
  id: string;
  title: string;
  messages: ChatMessage[];
  createdAt: string;
  updatedAt: string;
}

// ── Token estimation ─────────────────────────────────────────────────
// Rough heuristic: ~4 chars per token for CJK, ~4 chars for English.
// This is intentionally simple; DeepSeek's tokenizer is not public.

function estimateTokens(text: string): number {
  let tokens = 0;
  for (const ch of text) {
    // CJK characters tend to be 1-2 tokens each
    if (/[\u4e00-\u9fff\u3400-\u4dbf]/.test(ch)) {
      tokens += 2;
    } else {
      tokens += 0.25; // ~4 chars per token for ASCII
    }
  }
  return Math.ceil(tokens);
}

export function countTokens(messages: ChatMessage[]): number {
  let total = 0;
  for (const msg of messages) {
    total += estimateTokens(msg.content);
    total += 4; // role overhead
  }
  return total;
}

// ── Conversation factory ─────────────────────────────────────────────

let counter = 0;

export function createConversation(systemPrompt?: string): Conversation {
  counter++;
  const id = `conv_${Date.now()}_${counter}`;
  const messages: ChatMessage[] = [];
  if (systemPrompt) {
    messages.push({ role: "system", content: systemPrompt });
  }
  return {
    id,
    title: "New conversation",
    messages,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

export function addMessage(conv: Conversation, role: "user" | "assistant", content: string): void {
  conv.messages.push({ role, content });
  conv.updatedAt = new Date().toISOString();

  // Auto-title from first user message
  if (conv.title === "New conversation" && role === "user") {
    const trimmed = content.trim().slice(0, 40);
    conv.title = trimmed.length < content.length ? trimmed + "…" : trimmed;
  }
}

/**
 * Trim oldest non-system messages to fit within approximate token budget.
 */
export function trimToBudget(conv: Conversation, maxTokens: number): void {
  const systemMsgs = conv.messages.filter((m) => m.role === "system");
  const otherMsgs = conv.messages.filter((m) => m.role !== "system");

  while (countTokens(conv.messages) > maxTokens && otherMsgs.length > 0) {
    otherMsgs.shift();
    conv.messages = [...systemMsgs, ...otherMsgs];
  }
}

// ── Serialization ────────────────────────────────────────────────────

export function serializeConversation(conv: Conversation): string {
  return JSON.stringify(conv, null, 2);
}

export function deserializeConversation(json: string): Conversation {
  return JSON.parse(json) as Conversation;
}
