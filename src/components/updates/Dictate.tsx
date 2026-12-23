"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Mic, Square } from "lucide-react";
import { FormError } from "@/components/account/AccountShell";

/** The parts of the Web Speech API used here. TypeScript does not ship types for it. */
interface Recognition {
  lang: string; continuous: boolean; interimResults: boolean;
  onresult: (event: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void;
  onerror: (event: { error: string }) => void;
  onend: () => void;
  start: () => void;
  stop: () => void;
  abort: () => void;
}
type Ctor = new () => Recognition;

const recogniser = () => {
  const w = window as unknown as { SpeechRecognition?: Ctor; webkitSpeechRecognition?: Ctor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
};
const never = () => () => {};

/** A button that types what is said. Shows nothing in browsers that cannot do it. */
export function Dictate({ question, onText }: { question: string; onText: (said: string) => void }) {
  const supported = useSyncExternalStore(never, () => Boolean(recogniser()), () => false);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const active = useRef<Recognition | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  if (!supported) return null;

  const toggle = () => {
    if (listening) return active.current?.stop();
    const Speech = recogniser();
    if (!Speech) return;
    const next = new Speech();
    next.lang = "en-GB";
    next.continuous = true;
    next.interimResults = false;
    next.onresult = (event) => {
      for (let i = event.resultIndex; i < event.results.length; i++) if (event.results[i].isFinal) onText(event.results[i][0].transcript.trim());
    };
    next.onerror = (event) => {
      if (event.error !== "aborted" && event.error !== "no-speech") setError(event.error === "not-allowed" ? "Allow the microphone to use dictation." : "Dictation stopped. You can type instead.");
    };
    next.onend = () => setListening(false);
    active.current = next;
    setError(null);
    try {
      next.start();
      setListening(true);
    } catch {
      setError("Dictation could not start. You can type instead.");
    }
  };

  return (
    <div className="space-y-1">
      <button type="button" className="btn btn-sm" aria-pressed={listening} aria-label={`${listening ? "Stop dictating" : "Dictate"}: ${question}`} onClick={toggle}>
        {listening ? <Square className="h-3.5 w-3.5" aria-hidden /> : <Mic className="h-3.5 w-3.5" aria-hidden />}
        {listening ? "Stop" : "Dictate"}
      </button>
      <FormError message={error} />
    </div>
  );
}
