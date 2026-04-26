"use client";

import type { AppSettings } from "@/lib/types";

type SettingsDialogProps = {
  apiKey: string;
  draftApiKey: string;
  draftSettings: AppSettings;
  isOpen: boolean;
  onClose: () => void;
  onDraftApiKeyChange: (value: string) => void;
  onDraftSettingsChange: (settings: AppSettings) => void;
  onSave: () => void;
};

export function SettingsDialog({
  apiKey,
  draftApiKey,
  draftSettings,
  isOpen,
  onClose,
  onDraftApiKeyChange,
  onDraftSettingsChange,
  onSave
}: SettingsDialogProps) {
  if (!isOpen) {
    return null;
  }

  const setField = <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => {
    onDraftSettingsChange({ ...draftSettings, [key]: value });
  };

  return (
    <div className="modal-backdrop" role="presentation">
      <section className="settings-modal" role="dialog" aria-modal="true" aria-label="Settings">
        <header className="settings-header">
          <div>
            <p className="eyebrow">Session settings</p>
            <h2>Groq, prompts, and timing</h2>
          </div>
          <button className="ghost-button" type="button" onClick={onClose}>
            Close
          </button>
        </header>

        <div className="settings-grid">
          <label className="field span-2">
            <span>Groq API key</span>
            <input
              autoComplete="off"
              placeholder={apiKey ? "Key is set for this session" : "gsk_..."}
              type="password"
              value={draftApiKey}
              onChange={(event) => onDraftApiKeyChange(event.target.value)}
            />
          </label>

          <NumberField
            label="Refresh interval (seconds)"
            min={10}
            max={120}
            value={draftSettings.refreshIntervalSeconds}
            onChange={(value) => setField("refreshIntervalSeconds", value)}
          />
          <NumberField
            label="Live context chunks"
            min={2}
            max={40}
            value={draftSettings.suggestionContextChunks}
            onChange={(value) => setField("suggestionContextChunks", value)}
          />
          <NumberField
            label="Answer context chunks"
            min={4}
            max={100}
            value={draftSettings.answerContextChunks}
            onChange={(value) => setField("answerContextChunks", value)}
          />
          <NumberField
            label="Chat history messages"
            min={2}
            max={40}
            value={draftSettings.chatHistoryMessages}
            onChange={(value) => setField("chatHistoryMessages", value)}
          />
          <NumberField
            label="Suggestion temperature"
            min={0}
            max={1}
            step={0.05}
            value={draftSettings.suggestionTemperature}
            onChange={(value) => setField("suggestionTemperature", value)}
          />
          <NumberField
            label="Chat temperature"
            min={0}
            max={1}
            step={0.05}
            value={draftSettings.chatTemperature}
            onChange={(value) => setField("chatTemperature", value)}
          />
          <NumberField
            label="Suggestion max tokens"
            min={300}
            max={3000}
            step={50}
            value={draftSettings.suggestionMaxTokens}
            onChange={(value) => setField("suggestionMaxTokens", value)}
          />
          <NumberField
            label="Chat max tokens"
            min={300}
            max={4000}
            step={50}
            value={draftSettings.chatMaxTokens}
            onChange={(value) => setField("chatMaxTokens", value)}
          />

          <label className="field span-2">
            <span>Reasoning effort</span>
            <select
              value={draftSettings.reasoningEffort}
              onChange={(event) =>
                setField("reasoningEffort", event.target.value as AppSettings["reasoningEffort"])
              }
            >
              <option value="low">Low latency</option>
              <option value="medium">Balanced</option>
              <option value="high">Deeper answers</option>
            </select>
          </label>

          <TextAreaField
            label="Transcription prompt"
            value={draftSettings.transcriptionPrompt}
            onChange={(value) => setField("transcriptionPrompt", value)}
          />
          <TextAreaField
            label="Live suggestion prompt"
            tall
            value={draftSettings.liveSuggestionPrompt}
            onChange={(value) => setField("liveSuggestionPrompt", value)}
          />
          <TextAreaField
            label="Detailed answer prompt"
            tall
            value={draftSettings.detailAnswerPrompt}
            onChange={(value) => setField("detailAnswerPrompt", value)}
          />
          <TextAreaField
            label="Direct chat prompt"
            tall
            value={draftSettings.chatPrompt}
            onChange={(value) => setField("chatPrompt", value)}
          />
        </div>

        <footer className="settings-footer">
          <button className="secondary-button" type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="primary-button" type="button" onClick={onSave}>
            Save settings
          </button>
        </footer>
      </section>
    </div>
  );
}

function NumberField({
  label,
  value,
  onChange,
  min,
  max,
  step = 1
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min: number;
  max: number;
  step?: number;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <input
        max={max}
        min={min}
        step={step}
        type="number"
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </label>
  );
}

function TextAreaField({
  label,
  value,
  onChange,
  tall = false
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  tall?: boolean;
}) {
  return (
    <label className={`field span-2 ${tall ? "field-tall" : ""}`}>
      <span>{label}</span>
      <textarea value={value} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}
