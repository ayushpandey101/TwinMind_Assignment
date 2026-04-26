import { NextResponse } from "next/server";
import type { AppSettings, ChatMessage, Suggestion, TranscriptChunk } from "@/lib/types";
import { callGroqChat, readGroqError, requireApiKey } from "@/lib/server/groq";

type ChatRequest = {
  apiKey?: string;
  mode: "suggestion" | "chat";
  question: string;
  settings: AppSettings;
  transcript: TranscriptChunk[];
  chatHistory: ChatMessage[];
  suggestion?: Suggestion;
};

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as ChatRequest;
    const apiKey = requireApiKey(body.apiKey);
    const settings = body.settings;
    const transcript = Array.isArray(body.transcript) ? body.transcript : [];
    const selectedTranscript = transcript.slice(-settings.answerContextChunks);
    const chatHistory = (body.chatHistory ?? []).slice(-settings.chatHistoryMessages);
    const systemPrompt =
      body.mode === "suggestion" ? settings.detailAnswerPrompt : settings.chatPrompt;

    const response = await callGroqChat({
      apiKey,
      temperature: settings.chatTemperature,
      maxTokens: settings.chatMaxTokens,
      reasoningEffort: settings.reasoningEffort,
      stream: true,
      messages: [
        {
          role: "system",
          content: systemPrompt
        },
        {
          role: "user",
          content: buildContextMessage(selectedTranscript, body.suggestion)
        },
        ...chatHistory.map((message) => ({
          role: message.role,
          content: message.content
        })),
        {
          role: "user",
          content:
            body.mode === "suggestion"
              ? buildSuggestionClickMessage(body.question, body.suggestion)
              : body.question
        }
      ]
    });

    if (!response.ok || !response.body) {
      return NextResponse.json(
        { error: await readGroqError(response) },
        { status: response.status || 500 }
      );
    }

    return new Response(response.body, {
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive"
      }
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Chat request failed." },
      { status: 500 }
    );
  }
}

function buildContextMessage(transcript: TranscriptChunk[], suggestion?: Suggestion) {
  const transcriptText =
    transcript.length > 0
      ? transcript
          .map((chunk) => `[${new Date(chunk.createdAt).toLocaleTimeString()}] ${chunk.text}`)
          .join("\n")
      : "No transcript has been captured yet.";

  const suggestionText = suggestion
    ? `Clicked suggestion:
Kind: ${suggestion.kind}
Title: ${suggestion.title}
Preview: ${suggestion.preview}
Why now: ${suggestion.whyNow || "Not provided"}
Click intent: ${suggestion.clickIntent || "Expand the suggestion usefully"}`
    : "No suggestion was clicked for this request.";

  return `Meeting transcript context:
${transcriptText}

${suggestionText}`;
}

function buildSuggestionClickMessage(question: string, suggestion?: Suggestion) {
  return `The user clicked a live suggestion and wants a detailed, meeting-ready answer.

User-facing prompt: ${question}

Suggestion title: ${suggestion?.title ?? "Untitled suggestion"}
Suggestion preview: ${suggestion?.preview ?? "No preview provided"}`;
}
