import { NextResponse } from "next/server";
import { TRANSCRIPTION_MODEL } from "@/lib/defaults";
import { cleanApiKey, readGroqError, requireApiKey } from "@/lib/server/groq";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const incoming = await request.formData();
    const apiKey = requireApiKey(incoming.get("apiKey"));
    const audio = incoming.get("audio");
    const prompt = cleanApiKey(incoming.get("prompt"));

    if (!audio || typeof audio === "string") {
      return NextResponse.json(
        { error: "No audio chunk was received." },
        { status: 400 }
      );
    }

    const groqForm = new FormData();
    groqForm.append("model", TRANSCRIPTION_MODEL);
    groqForm.append("response_format", "json");
    groqForm.append("file", audio, audio.name || "meeting-chunk.webm");

    if (prompt) {
      groqForm.append("prompt", prompt);
    }

    const response = await fetch(
      "https://api.groq.com/openai/v1/audio/transcriptions",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`
        },
        body: groqForm
      }
    );

    if (!response.ok) {
      return NextResponse.json(
        { error: await readGroqError(response) },
        { status: response.status }
      );
    }

    const data = (await response.json()) as { text?: string };
    return NextResponse.json({
      text: data.text?.trim() ?? "",
      createdAt: new Date().toISOString()
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Transcription failed." },
      { status: 500 }
    );
  }
}
