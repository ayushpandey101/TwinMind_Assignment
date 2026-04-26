export type SuggestionKind =
  | "answer"
  | "question"
  | "talking_point"
  | "fact_check"
  | "clarification"
  | "risk"
  | "follow_up";

export type TranscriptChunk = {
  id: string;
  text: string;
  createdAt: string;
  durationSeconds?: number;
};

export type Suggestion = {
  id: string;
  kind: SuggestionKind;
  title: string;
  preview: string;
  whyNow?: string;
  clickIntent?: string;
};

export type SuggestionBatch = {
  id: string;
  createdAt: string;
  sourceTranscriptIds: string[];
  suggestions: Suggestion[];
};

export type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
  suggestionId?: string;
  suggestionTitle?: string;
};

export type AppSettings = {
  refreshIntervalSeconds: number;
  suggestionContextChunks: number;
  answerContextChunks: number;
  chatHistoryMessages: number;
  suggestionTemperature: number;
  chatTemperature: number;
  suggestionMaxTokens: number;
  chatMaxTokens: number;
  reasoningEffort: "low" | "medium" | "high";
  transcriptionPrompt: string;
  liveSuggestionPrompt: string;
  detailAnswerPrompt: string;
  chatPrompt: string;
};
