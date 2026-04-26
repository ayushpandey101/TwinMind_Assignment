# TwinMind Live Suggestions

A deployable prototype for the TwinMind live suggestions assignment. The app captures microphone audio in browser chunks, transcribes with Groq Whisper Large V3, generates exactly three live suggestions with GPT-OSS 120B, and opens clicked suggestions into a streaming chat panel.

## Stack

- Next.js app router for the frontend and small server proxy routes.
- Groq `whisper-large-v3` for transcription.
- Groq `openai/gpt-oss-120b` for live suggestions and chat.
- Browser `MediaRecorder` for roughly 30-second audio chunks.
- No login or database. Session transcript, suggestions, and chat stay in memory until reload.

## Run locally

```bash
npm install
npm run dev
```

Open `http://localhost:3000`, paste a Groq API key in Settings, then start the mic.

## Deployment

This can deploy directly to Vercel, Netlify, or any host that supports Next.js server routes. No Groq key is stored on the server. The user pastes their own key in the Settings screen, and the browser sends it to the local Next.js API routes for each request.

## Prompt strategy

The live suggestion prompt is intentionally opinionated. It asks the model to choose the right mix for the moment instead of forcing fixed categories. Each refresh returns JSON with exactly three cards, and each card must include a short preview that is already useful before clicking. The prompt also passes recent prior suggestions so the model avoids repeating stale cards.

The clicked-suggestion prompt is separate from direct chat. A click means the user wants an immediately usable expansion: possible wording, rationale, next question, risks, or verification guidance. Direct chat uses the same transcript context but lets the user ask anything in one continuous session thread.

The defaults favor latency:

- 30-second audio chunks, matching Whisper's documented sweet spot.
- 8 recent transcript chunks for live suggestions.
- 24 transcript chunks for expanded answers.
- Low reasoning effort by default, editable in Settings.
- Conservative temperatures so suggestions stay specific and stable without becoming repetitive.

## Export

Use Export to download a JSON file containing:

- transcript chunks with timestamps,
- every suggestion batch with timestamps,
- full chat history with timestamps,
- model names and active settings, with the API key redacted.

## Tradeoffs

- Audio chunks are sent after each browser `MediaRecorder` timeslice. Browser timing is close to, but not exactly, 30 seconds.
- The app normalizes model output to exactly three suggestions. If Groq returns malformed or incomplete JSON, the server pads with sensible fallback suggestions so the UI contract stays intact.
- There is no persistence by design. Reloading the page clears the session.
