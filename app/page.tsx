"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { SettingsDialog } from "@/components/SettingsDialog";
import { DEFAULT_SETTINGS, TEXT_MODEL, TRANSCRIPTION_MODEL } from "@/lib/defaults";
import type { AppSettings, ChatMessage, Suggestion, SuggestionBatch, TranscriptChunk } from "@/lib/types";

const MIN_AUDIO_BYTES = 1200;

export default function Home() {
  const [apiKey, setApiKey] = useState("");
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [draftApiKey, setDraftApiKey] = useState("");
  const [draftSettings, setDraftSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [isGeneratingSuggestions, setIsGeneratingSuggestions] = useState(false);
  const [isChatStreaming, setIsChatStreaming] = useState(false);
  const [status, setStatus] = useState("Paste a Groq API key, then start the mic.");
  const [transcript, setTranscript] = useState<TranscriptChunk[]>([]);
  const [suggestionBatches, setSuggestionBatches] = useState<SuggestionBatch[]>([]);
  const [chat, setChat] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState("");

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const manualFlushRef = useRef<(() => void) | null>(null);
  const transcriptRef = useRef(transcript);
  const batchesRef = useRef(suggestionBatches);
  const chatRef = useRef(chat);
  const settingsRef = useRef(settings);
  const apiKeyRef = useRef(apiKey);
  const isGeneratingRef = useRef(false);
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    transcriptRef.current = transcript;
    transcriptEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [transcript]);

  useEffect(() => {
    batchesRef.current = suggestionBatches;
  }, [suggestionBatches]);

  useEffect(() => {
    chatRef.current = chat;
    chatEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [chat]);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    apiKeyRef.current = apiKey;
  }, [apiKey]);

  useEffect(() => {
    if (!apiKey) {
      setIsSettingsOpen(true);
    }

    return () => {
      stopTracks();
    };
  }, [apiKey]);

  const latestBatch = suggestionBatches[0];
  const totalSuggestions = useMemo(
    () => suggestionBatches.reduce((count, batch) => count + batch.suggestions.length, 0),
    [suggestionBatches]
  );

  function openSettings() {
    setDraftApiKey(apiKey ? "" : "");
    setDraftSettings(settings);
    setIsSettingsOpen(true);
  }

  function saveSettings() {
    if (draftApiKey.trim()) {
      setApiKey(draftApiKey.trim());
      setStatus("Groq key set for this browser session.");
    }

    setSettings(sanitizeSettings(draftSettings));
    setIsSettingsOpen(false);
  }

  async function startRecording() {
    if (!apiKeyRef.current) {
      setStatus("Paste a Groq API key in Settings first.");
      setIsSettingsOpen(true);
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      setStatus("This browser does not expose microphone capture.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        }
      });
      const mimeType = pickAudioMimeType();
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      streamRef.current = stream;
      recorderRef.current = recorder;

      recorder.ondataavailable = (event) => {
        const resolveManualFlush = manualFlushRef.current;
        manualFlushRef.current = null;

        void handleAudioChunk(event.data, !resolveManualFlush).finally(() => {
          resolveManualFlush?.();
        });
      };

      recorder.onstop = () => {
        setIsRecording(false);
      };

      recorder.start(settingsRef.current.refreshIntervalSeconds * 1000);
      setIsRecording(true);
      setStatus("Listening. Transcript and suggestions refresh as new chunks arrive.");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Could not start microphone.");
    }
  }

  function stopRecording() {
    const recorder = recorderRef.current;

    if (recorder && recorder.state !== "inactive") {
      recorder.stop();
    }

    stopTracks();
    setStatus("Mic stopped. You can still refresh suggestions or ask the chat.");
  }

  function stopTracks() {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    recorderRef.current = null;
  }

  async function handleAudioChunk(blob: Blob, autoSuggest: boolean) {
    if (blob.size < MIN_AUDIO_BYTES) {
      if (autoSuggest) {
        await generateSuggestions();
      }
      return;
    }

    setIsTranscribing(true);
    setStatus("Transcribing the latest audio chunk...");

    try {
      const formData = new FormData();
      formData.append("apiKey", apiKeyRef.current);
      formData.append("prompt", settingsRef.current.transcriptionPrompt);
      formData.append("audio", blob, `meeting-${Date.now()}.webm`);

      const response = await fetch("/api/groq/transcribe", {
        method: "POST",
        body: formData
      });
      const data = (await response.json()) as { text?: string; error?: string; createdAt?: string };

      if (!response.ok) {
        throw new Error(data.error || "Transcription failed.");
      }

      const text = data.text?.trim();
      if (text) {
        const chunk: TranscriptChunk = {
          id: crypto.randomUUID(),
          text,
          createdAt: data.createdAt || new Date().toISOString(),
          durationSeconds: settingsRef.current.refreshIntervalSeconds
        };
        setTranscript((current) => [...current, chunk]);
        setStatus("Transcript updated. Refreshing suggestions...");

        if (autoSuggest) {
          await generateSuggestions([...transcriptRef.current, chunk]);
        }
      } else {
        setStatus("No speech detected in that chunk.");
        if (autoSuggest) {
          await generateSuggestions();
        }
      }
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Transcription failed.");
    } finally {
      setIsTranscribing(false);
    }
  }

  async function handleManualRefresh() {
    if (isRecording && recorderRef.current?.state === "recording") {
      setStatus("Flushing the current audio chunk...");
      await new Promise<void>((resolve) => {
        manualFlushRef.current = resolve;
        recorderRef.current?.requestData();
      });
    }

    await generateSuggestions();
  }

  async function generateSuggestions(transcriptOverride?: TranscriptChunk[]) {
    const sourceTranscript = transcriptOverride ?? transcriptRef.current;

    if (sourceTranscript.length === 0) {
      setStatus("Transcript is empty. Start the mic or wait for speech first.");
      return;
    }

    if (!apiKeyRef.current) {
      setStatus("Paste a Groq API key in Settings first.");
      setIsSettingsOpen(true);
      return;
    }

    if (isGeneratingRef.current) {
      return;
    }

    isGeneratingRef.current = true;
    setIsGeneratingSuggestions(true);
    setStatus("Generating three live suggestions...");

    try {
      const response = await fetch("/api/groq/suggestions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          apiKey: apiKeyRef.current,
          settings: settingsRef.current,
          transcript: sourceTranscript,
          previousBatches: batchesRef.current.slice(0, 6)
        })
      });
      const data = (await response.json()) as {
        suggestions?: Omit<Suggestion, "id">[];
        error?: string;
      };

      if (!response.ok) {
        throw new Error(data.error || "Suggestion refresh failed.");
      }

      const batch: SuggestionBatch = {
        id: crypto.randomUUID(),
        createdAt: new Date().toISOString(),
        sourceTranscriptIds: sourceTranscript
          .slice(-settingsRef.current.suggestionContextChunks)
          .map((chunk) => chunk.id),
        suggestions: (data.suggestions ?? []).slice(0, 3).map((suggestion) => ({
          ...suggestion,
          id: crypto.randomUUID()
        }))
      };

      setSuggestionBatches((current) => [batch, ...current]);
      setStatus("Suggestions refreshed.");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Suggestion refresh failed.");
    } finally {
      isGeneratingRef.current = false;
      setIsGeneratingSuggestions(false);
    }
  }

  async function handleSuggestionClick(suggestion: Suggestion) {
    const userMessage: ChatMessage = {
      id: crypto.randomUUID(),
      role: "user",
      content: `Expand this suggestion: ${suggestion.title}`,
      createdAt: new Date().toISOString(),
      suggestionId: suggestion.id,
      suggestionTitle: suggestion.title
    };

    await streamAssistantResponse({
      mode: "suggestion",
      question: userMessage.content,
      suggestion,
      userMessage
    });
  }

  async function submitChat(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const question = chatInput.trim();

    if (!question || isChatStreaming) {
      return;
    }

    setChatInput("");

    const userMessage: ChatMessage = {
      id: crypto.randomUUID(),
      role: "user",
      content: question,
      createdAt: new Date().toISOString()
    };

    await streamAssistantResponse({
      mode: "chat",
      question,
      userMessage
    });
  }

  async function streamAssistantResponse({
    mode,
    question,
    suggestion,
    userMessage
  }: {
    mode: "suggestion" | "chat";
    question: string;
    suggestion?: Suggestion;
    userMessage: ChatMessage;
  }) {
    if (!apiKeyRef.current) {
      setStatus("Paste a Groq API key in Settings first.");
      setIsSettingsOpen(true);
      return;
    }

    const assistantMessage: ChatMessage = {
      id: crypto.randomUUID(),
      role: "assistant",
      content: "",
      createdAt: new Date().toISOString(),
      suggestionId: suggestion?.id,
      suggestionTitle: suggestion?.title
    };

    const requestHistory = [...chatRef.current, userMessage];
    setChat((current) => [...current, userMessage, assistantMessage]);
    setIsChatStreaming(true);
    setStatus("Streaming chat answer...");

    try {
      const response = await fetch("/api/groq/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          apiKey: apiKeyRef.current,
          mode,
          question,
          suggestion,
          settings: settingsRef.current,
          transcript: transcriptRef.current,
          chatHistory: requestHistory
        })
      });

      if (!response.ok || !response.body) {
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || "Chat request failed.");
      }

      await readGroqStream(response.body, (delta) => {
        setChat((current) =>
          current.map((message) =>
            message.id === assistantMessage.id
              ? { ...message, content: message.content + delta }
              : message
          )
        );
      });

      setStatus("Chat answer complete.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Chat request failed.";
      setStatus(message);
      setChat((current) =>
        current.map((chatMessage) =>
          chatMessage.id === assistantMessage.id
            ? { ...chatMessage, content: `Error: ${message}` }
            : chatMessage
        )
      );
    } finally {
      setIsChatStreaming(false);
    }
  }

  function exportSession() {
    const payload = {
      exportedAt: new Date().toISOString(),
      models: {
        transcription: TRANSCRIPTION_MODEL,
        suggestionsAndChat: TEXT_MODEL
      },
      settings: {
        ...settings,
        apiKey: "redacted"
      },
      transcript,
      suggestionBatches,
      chat
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json"
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `twinmind-session-${Date.now()}.json`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand-block">
          <p className="eyebrow">TwinMind assignment</p>
          <h1>Live Suggestions</h1>
        </div>
        <div className="session-meta" aria-live="polite">
          <span className={`status-dot ${isRecording ? "is-live" : ""}`} />
          <span>{status}</span>
        </div>
        <div className="topbar-actions">
          <button className="secondary-button" type="button" onClick={openSettings}>
            Settings
          </button>
          <button className="secondary-button" type="button" onClick={exportSession}>
            Export
          </button>
        </div>
      </header>

      <section className="workspace-grid" aria-label="Live meeting workspace">
        <section className="workspace-panel transcript-panel">
          <PanelHeader
            title="Transcript"
            kicker={`${transcript.length} chunks`}
            action={
              <button
                className={isRecording ? "danger-button" : "primary-button"}
                type="button"
                onClick={isRecording ? stopRecording : startRecording}
              >
                {isRecording ? "Stop mic" : "Start mic"}
              </button>
            }
          />

          <div className="audio-strip">
            <div>
              <strong>{isRecording ? "Recording" : "Mic idle"}</strong>
              <span>
                {isTranscribing
                  ? "Transcribing now"
                  : `Chunks every ${settings.refreshIntervalSeconds}s`}
              </span>
            </div>
            <button
              className="ghost-button"
              disabled={isTranscribing || isGeneratingSuggestions}
              type="button"
              onClick={handleManualRefresh}
            >
              Refresh now
            </button>
          </div>

          <div className="scroll-area transcript-list">
            {transcript.length === 0 ? (
              <EmptyState
                title="No transcript yet"
                body="Start the mic and speak for a few seconds. The app sends audio chunks to Groq Whisper and appends text here."
              />
            ) : (
              transcript.map((chunk) => (
                <article className="transcript-chunk" key={chunk.id}>
                  <time>{formatTime(chunk.createdAt)}</time>
                  <p>{chunk.text}</p>
                </article>
              ))
            )}
            <div ref={transcriptEndRef} />
          </div>
        </section>

        <section className="workspace-panel suggestions-panel">
          <PanelHeader
            title="Live suggestions"
            kicker={`${totalSuggestions} cards`}
            action={
              <button
                className="primary-button"
                disabled={isGeneratingSuggestions || isTranscribing}
                type="button"
                onClick={handleManualRefresh}
              >
                {isGeneratingSuggestions ? "Refreshing" : "Refresh"}
              </button>
            }
          />

          <div className="scroll-area batch-list">
            {!latestBatch ? (
              <EmptyState
                title="Suggestions appear here"
                body="Each refresh creates exactly three fresh cards from the recent transcript. Older batches stay below the latest one."
              />
            ) : (
              suggestionBatches.map((batch, index) => (
                <section className="suggestion-batch" key={batch.id}>
                  <div className="batch-heading">
                    <span>{index === 0 ? "Latest batch" : "Earlier batch"}</span>
                    <time>{formatTime(batch.createdAt)}</time>
                  </div>
                  <div className="suggestion-stack">
                    {batch.suggestions.map((suggestion) => (
                      <button
                        className="suggestion-card"
                        key={suggestion.id}
                        type="button"
                        onClick={() => handleSuggestionClick(suggestion)}
                      >
                        <span className="kind-label">{formatKind(suggestion.kind)}</span>
                        <strong>{suggestion.title}</strong>
                        <span>{suggestion.preview}</span>
                      </button>
                    ))}
                  </div>
                </section>
              ))
            )}
          </div>
        </section>

        <section className="workspace-panel chat-panel">
          <PanelHeader title="Chat" kicker={`${chat.length} messages`} />

          <div className="scroll-area chat-list">
            {chat.length === 0 ? (
              <EmptyState
                title="Click a suggestion or ask directly"
                body="The chat uses the session transcript and keeps one continuous thread until the page reloads."
              />
            ) : (
              chat.map((message) => (
                <article className={`chat-message ${message.role}`} key={message.id}>
                  <div className="message-meta">
                    <span>{message.role === "user" ? "You" : "TwinMind"}</span>
                    <time>{formatTime(message.createdAt)}</time>
                  </div>
                  {message.suggestionTitle ? (
                    <span className="linked-suggestion">{message.suggestionTitle}</span>
                  ) : null}
                  <p>{message.content || "..."}</p>
                </article>
              ))
            )}
            <div ref={chatEndRef} />
          </div>

          <form className="chat-form" onSubmit={submitChat}>
            <textarea
              placeholder="Ask about the meeting..."
              rows={2}
              value={chatInput}
              onChange={(event) => setChatInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  event.currentTarget.form?.requestSubmit();
                }
              }}
            />
            <button className="primary-button" disabled={isChatStreaming} type="submit">
              Send
            </button>
          </form>
        </section>
      </section>

      <SettingsDialog
        apiKey={apiKey}
        draftApiKey={draftApiKey}
        draftSettings={draftSettings}
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        onDraftApiKeyChange={setDraftApiKey}
        onDraftSettingsChange={setDraftSettings}
        onSave={saveSettings}
      />
    </main>
  );
}

function PanelHeader({
  title,
  kicker,
  action
}: {
  title: string;
  kicker: string;
  action?: React.ReactNode;
}) {
  return (
    <header className="panel-header">
      <div>
        <p className="eyebrow">{kicker}</p>
        <h2>{title}</h2>
      </div>
      {action}
    </header>
  );
}

function EmptyState({ title, body }: { title: string; body: string }) {
  return (
    <div className="empty-state">
      <strong>{title}</strong>
      <p>{body}</p>
    </div>
  );
}

async function readGroqStream(
  body: ReadableStream<Uint8Array>,
  onDelta: (delta: string) => void
) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.startsWith("data:")) {
        continue;
      }

      const payload = line.slice(5).trim();
      if (payload === "[DONE]") {
        return;
      }

      try {
        const parsed = JSON.parse(payload) as {
          choices?: Array<{ delta?: { content?: string }; message?: { content?: string } }>;
        };
        const delta =
          parsed.choices?.[0]?.delta?.content ?? parsed.choices?.[0]?.message?.content ?? "";

        if (delta) {
          onDelta(delta);
        }
      } catch {
        continue;
      }
    }
  }
}

function pickAudioMimeType() {
  const options = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
  return options.find((option) => MediaRecorder.isTypeSupported(option)) ?? "";
}

function sanitizeSettings(settings: AppSettings): AppSettings {
  return {
    ...settings,
    refreshIntervalSeconds: clamp(settings.refreshIntervalSeconds, 10, 120),
    suggestionContextChunks: clamp(settings.suggestionContextChunks, 2, 40),
    answerContextChunks: clamp(settings.answerContextChunks, 4, 100),
    chatHistoryMessages: clamp(settings.chatHistoryMessages, 2, 40),
    suggestionTemperature: clamp(settings.suggestionTemperature, 0, 1),
    chatTemperature: clamp(settings.chatTemperature, 0, 1),
    suggestionMaxTokens: clamp(settings.suggestionMaxTokens, 300, 3000),
    chatMaxTokens: clamp(settings.chatMaxTokens, 300, 4000)
  };
}

function clamp(value: number, min: number, max: number) {
  if (Number.isNaN(value)) {
    return min;
  }

  return Math.min(Math.max(value, min), max);
}

function formatTime(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit"
  }).format(new Date(value));
}

function formatKind(kind: string) {
  return kind.replace(/_/g, " ");
}
