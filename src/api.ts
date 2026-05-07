/**
 * DeepSeek API client (OpenAI-compatible chat completions).
 *
 * Uses the built-in `fetch` (Node 18+) — no extra HTTP dependency.
 * Supports server-sent events (SSE) streaming.
 */

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface ChatCompletionRequest {
  model: string;
  messages: ChatMessage[];
  stream: boolean;
  temperature?: number;
  max_tokens?: number;
  top_p?: number;
}

interface StreamChunk {
  type: "content" | "finish" | "error";
  content?: string;
  finishReason?: string;
  error?: string;
}

/**
 * A simple SSE line parser.  Reads one line at a time and calls back
 * when a complete event (data: + empty line) is assembled.
 */
function parseSSEStream(
  body: ReadableStream<Uint8Array>,
  onChunk: (chunk: StreamChunk) => void,
  signal?: AbortSignal,
): Promise<void> {
  const decoder = new TextDecoder();
  const reader = body.getReader();

  return reader.read().then(function pump(result): Promise<void> {
    if (signal?.aborted || result.done) return Promise.resolve();

    const text = decoder.decode(result.value, { stream: true });
    const lines = text.split("\n");

    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed === "" || trimmed.startsWith(":")) continue;
      if (!trimmed.startsWith("data: ")) continue;

      const jsonStr = trimmed.slice(6); // strip "data: " prefix
      if (jsonStr === "[DONE]") {
        onChunk({ type: "finish", finishReason: "stop" });
        continue;
      }

      try {
        const parsed = JSON.parse(jsonStr);
        const choice = parsed.choices?.[0];
        if (!choice) continue;

        const delta = choice.delta;
        if (delta?.content) {
          onChunk({ type: "content", content: delta.content });
        }
        if (choice.finish_reason) {
          onChunk({ type: "finish", finishReason: choice.finish_reason });
        }
      } catch {
        // malformed JSON line — skip
      }
    }

    return reader.read().then(pump);
  });
}

// ── Public API ───────────────────────────────────────────────────────

export interface ApiOptions {
  apiKey: string;
  baseUrl: string;
  model: string;
  systemPrompt?: string;
  signal?: AbortSignal;
  temperature?: number;
  maxTokens?: number;
}

/**
 * Send a chat completion request (non-streaming).
 */
export async function chat(
  messages: ChatMessage[],
  opts: ApiOptions,
): Promise<string> {
  const url = `${opts.baseUrl}/v1/chat/completions`;

  const body: ChatCompletionRequest = {
    model: opts.model,
    messages: opts.systemPrompt
      ? [{ role: "system", content: opts.systemPrompt }, ...messages]
      : messages,
    stream: false,
    temperature: opts.temperature,
    max_tokens: opts.maxTokens,
  };

  const resp = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${opts.apiKey}`,
    },
    body: JSON.stringify(body),
    signal: opts.signal,
  });

  if (!resp.ok) {
    const errBody = await resp.text();
    throw new Error(`API error ${resp.status}: ${errBody}`);
  }

  const data = (await resp.json()) as {
    choices: { message: { content: string } }[];
  };

  return data.choices?.[0]?.message?.content ?? "";
}

/**
 * Stream a chat completion, yielding content chunks via an async iterator.
 */
export async function* chatStream(
  messages: ChatMessage[],
  opts: ApiOptions,
): AsyncGenerator<StreamChunk, void, undefined> {
  const url = `${opts.baseUrl}/v1/chat/completions`;

  const body: ChatCompletionRequest = {
    model: opts.model,
    messages: opts.systemPrompt
      ? [{ role: "system", content: opts.systemPrompt }, ...messages]
      : messages,
    stream: true,
    temperature: opts.temperature,
    max_tokens: opts.maxTokens,
  };

  const resp = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${opts.apiKey}`,
    },
    body: JSON.stringify(body),
    signal: opts.signal,
  });

  if (!resp.ok) {
    const errBody = await resp.text();
    throw new Error(`API error ${resp.status}: ${errBody}`);
  }

  if (!resp.body) {
    throw new Error("Response body is null");
  }

  // Bridge the pull-based SSE parser into an async generator.
  const pending: StreamChunk[] = [];
  let resolveNext:
    | ((value: IteratorResult<StreamChunk, void>) => void)
    | null = null;
  let done = false;
  let error: Error | null = null;

  const parserPromise = parseSSEStream(
    resp.body,
    (chunk) => {
      if (resolveNext) {
        resolveNext({ value: chunk, done: false });
        resolveNext = null;
      } else {
        pending.push(chunk);
      }
      if (chunk.type === "finish" || chunk.type === "error") {
        done = true;
      }
    },
    opts.signal,
  );

  parserPromise.catch((e) => {
    error = e;
    done = true;
    if (resolveNext) {
      resolveNext({ value: { type: "error", error: e.message }, done: false });
      resolveNext = null;
    }
  });

  while (!done || pending.length > 0) {
    if (pending.length > 0) {
      yield pending.shift()!;
      continue;
    }
    if (done) break;

    const result = await new Promise<IteratorResult<StreamChunk, void>>(
      (resolve) => {
        resolveNext = resolve;
      },
    );
    yield result.value as StreamChunk;
  }

  // Make sure parser finishes
  await parserPromise;

  if (error) throw error;
}
