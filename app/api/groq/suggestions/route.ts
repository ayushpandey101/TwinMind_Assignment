import { NextResponse } from "next/server";
import type { AppSettings, Suggestion, SuggestionBatch, TranscriptChunk } from "@/lib/types";
import {
  callGroqChat,
  parseGroqTextResponse,
  parseJsonObject,
  requireApiKey
} from "@/lib/server/groq";

type SuggestionRequest = {
  apiKey?: string;
  settings: AppSettings;
  transcript: TranscriptChunk[];
  previousBatches: SuggestionBatch[];
};

type RawSuggestion = {
  kind?: string;
  title?: string;
  preview?: string;
  whyNow?: string;
  clickIntent?: string;
};

const allowedKinds = new Set([
  "answer",
  "question",
  "talking_point",
  "fact_check",
  "clarification",
  "risk",
  "follow_up"
]);

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as SuggestionRequest;
    const apiKey = requireApiKey(body.apiKey);
    const settings = body.settings;
    const transcript = Array.isArray(body.transcript) ? body.transcript : [];
    const recentTranscript = transcript.slice(-settings.suggestionContextChunks);

    if (recentTranscript.length === 0) {
      return NextResponse.json(
        { error: "Record or add transcript first." },
        { status: 400 }
      );
    }

    const previousSuggestions = (body.previousBatches ?? [])
      .flatMap((batch) => batch.suggestions)
      .slice(0, 18)
      .map((suggestion) => `${suggestion.kind}: ${suggestion.title} - ${suggestion.preview}`)
      .join("\n");

    const response = await callGroqChat({
      apiKey,
      temperature: settings.suggestionTemperature,
      maxTokens: settings.suggestionMaxTokens,
      reasoningEffort: settings.reasoningEffort,
      responseFormat: { type: "json_object" },
      messages: [
        {
          role: "system",
          content: settings.liveSuggestionPrompt
        },
        {
          role: "user",
          content: buildSuggestionUserPrompt(recentTranscript, previousSuggestions)
        }
      ]
    });

    const content = await parseGroqTextResponse(response);
    const parsed = parseJsonObject(content) as { suggestions?: RawSuggestion[] };
    const suggestions = normalizeSuggestions(parsed.suggestions, recentTranscript);

    return NextResponse.json({ suggestions });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Suggestion refresh failed." },
      { status: 500 }
    );
  }
}

function buildSuggestionUserPrompt(
  transcript: TranscriptChunk[],
  previousSuggestions: string
) {
  const transcriptText = transcript
    .map((chunk) => `[${new Date(chunk.createdAt).toLocaleTimeString()}] ${chunk.text}`)
    .join("\n");

  return `Recent live transcript:
${transcriptText}

Previous suggestions to avoid repeating:
${previousSuggestions || "None yet."}

Return this JSON shape:
{
  "suggestions": [
    {
      "kind": "answer | question | talking_point | fact_check | clarification | risk | follow_up",
      "title": "short card title",
      "preview": "1-2 useful sentences",
      "whyNow": "why this matters at this point in the conversation",
      "clickIntent": "what a detailed answer should expand on"
    }
  ]
}`;
}

function normalizeSuggestions(
  rawSuggestions: RawSuggestion[] | undefined,
  transcript: TranscriptChunk[]
): Omit<Suggestion, "id">[] {
  const normalized: Omit<Suggestion, "id">[] = (rawSuggestions ?? [])
    .slice(0, 3)
    .map((raw) => ({
      kind: allowedKinds.has(raw.kind ?? "")
        ? (raw.kind as Suggestion["kind"])
        : "talking_point",
      title: compact(raw.title, "Useful next move", 80),
      preview: compact(
        raw.preview,
        "Pause on the latest point and turn it into a concrete next step or question.",
        280
      ),
      whyNow: compact(raw.whyNow, "", 220),
      clickIntent: compact(raw.clickIntent, "", 220)
    }));

  const latestText = transcript.at(-1)?.text ?? "the latest thread";
  const fallbacks: Omit<Suggestion, "id">[] = [
    {
      kind: "clarification",
      title: "Clarify the current ask",
      preview: `Ask what decision or output is needed from "${latestText.slice(0, 90)}${latestText.length > 90 ? "..." : ""}" so the discussion does not drift.`,
      whyNow: "The transcript has context but no clear next action.",
      clickIntent: "Offer crisp wording for a clarification question."
    },
    {
      kind: "question",
      title: "Ask for constraints",
      preview:
        "A useful next question is: what constraints matter most here: timeline, owner, quality bar, cost, or risk?",
      whyNow: "Constraints help turn open discussion into a decision.",
      clickIntent: "Expand into a short set of targeted follow-up questions."
    },
    {
      kind: "follow_up",
      title: "Capture owner and date",
      preview:
        "Before the topic changes, name the owner, the next artifact, and the date when the group should revisit it.",
      whyNow: "Live meetings lose value when action items remain implicit.",
      clickIntent: "Draft a concise action-item summary."
    }
  ];

  while (normalized.length < 3) {
    normalized.push(fallbacks[normalized.length]);
  }

  return normalized;
}

function compact(value: string | undefined, fallback: string, limit: number) {
  const clean = value?.replace(/\s+/g, " ").trim() || fallback;
  return clean.length > limit ? `${clean.slice(0, limit - 3).trim()}...` : clean;
}
