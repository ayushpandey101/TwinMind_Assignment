import { TEXT_MODEL } from "@/lib/defaults";

export type GroqMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

export type GroqChatOptions = {
  apiKey: string;
  messages: GroqMessage[];
  temperature: number;
  maxTokens: number;
  reasoningEffort?: "low" | "medium" | "high";
  responseFormat?: { type: "json_object" };
  stream?: boolean;
};

export function cleanApiKey(apiKey: unknown) {
  return typeof apiKey === "string" ? apiKey.trim() : "";
}

export function requireApiKey(apiKey: unknown) {
  const cleaned = cleanApiKey(apiKey);
  if (!cleaned) {
    throw new Error("Paste a Groq API key in Settings first.");
  }
  return cleaned;
}

export async function callGroqChat(options: GroqChatOptions) {
  const body: Record<string, unknown> = {
    model: TEXT_MODEL,
    messages: options.messages,
    temperature: options.temperature,
    max_completion_tokens: options.maxTokens,
    stream: options.stream ?? false
  };

  if (options.reasoningEffort) {
    body.reasoning_effort = options.reasoningEffort;
  }

  if (options.responseFormat) {
    body.response_format = options.responseFormat;
  }

  return fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${options.apiKey}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(body)
  });
}

export async function readGroqError(response: Response) {
  const fallback = `Groq request failed with ${response.status}`;

  try {
    const data = (await response.json()) as {
      error?: { message?: string };
      message?: string;
    };
    return data.error?.message || data.message || fallback;
  } catch {
    return fallback;
  }
}

export async function parseGroqTextResponse(response: Response) {
  if (!response.ok) {
    throw new Error(await readGroqError(response));
  }

  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };

  const content = data.choices?.[0]?.message?.content?.trim();
  if (!content) {
    throw new Error("Groq returned an empty response.");
  }

  return content;
}

export function parseJsonObject(content: string) {
  const trimmed = content.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const jsonText = fenced?.[1] ?? trimmed;
  return JSON.parse(jsonText) as unknown;
}
