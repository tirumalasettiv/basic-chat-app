"use client";

import { useEffect, useState } from "react";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

type Message = { role: "user" | "assistant"; content: string };

type Turn = {
  turn: number;
  temperature: number;
  messages_sent: Message[];
  reply: string;
  input_tokens: number;
  output_tokens: number;
  pct_of_window: number;
};

export default function Home() {
  const [chat, setChat] = useState<Message[]>([]);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [system, setSystem] = useState("");
  const [contextWindow, setContextWindow] = useState(0);
  const [input, setInput] = useState("");
  const [temperature, setTemperature] = useState(0.7);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  // On page load, pull any conversation the backend already holds.
  useEffect(() => {
    fetch(`${API_URL}/context`)
      .then((res) => res.json())
      .then((data) => {
        setSystem(data.system);
        setContextWindow(data.context_window);
        setTurns(data.turns);
        const last: Turn | undefined = data.turns.at(-1);
        if (last) setChat([...last.messages_sent, { role: "assistant", content: last.reply }]);
      })
      .catch(() => setError(`Cannot reach the backend at ${API_URL}. Is it running?`));
  }, []);

  async function send() {
    const text = input.trim();
    if (!text || loading) return;
    setInput("");
    setError("");
    setLoading(true);
    setChat((prev) => [...prev, { role: "user", content: text }]);

    try {
      const res = await fetch(`${API_URL}/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: text, temperature }),
      });
      if (!res.ok) throw new Error(`Backend returned ${res.status}`);
      const data: { reply: string; turn: Turn } = await res.json();
      setChat((prev) => [...prev, { role: "assistant", content: data.reply }]);
      setTurns((prev) => [...prev, data.turn]);
    } catch (e) {
      // The backend did not save this turn, so take it back off the screen.
      setChat((prev) => prev.slice(0, -1));
      setInput(text);
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }

  async function reset() {
    await fetch(`${API_URL}/reset`, { method: "POST" });
    setChat([]);
    setTurns([]);
    setError("");
  }

  const maxInputTokens = Math.max(1, ...turns.map((t) => t.input_tokens));

  return (
    <main className="grid h-screen grid-cols-1 bg-gray-50 text-gray-900 md:grid-cols-2">
      {/* ---------------- Left: the chat ---------------- */}
      <section className="flex min-h-0 flex-col border-r border-gray-200 bg-white">
        <header className="flex items-center justify-between border-b border-gray-200 p-4">
          <h1 className="text-lg font-semibold">Basic Chat</h1>
          <button
            onClick={reset}
            className="rounded border border-gray-300 px-3 py-1 text-sm hover:bg-gray-100"
          >
            Reset chat
          </button>
        </header>

        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          {chat.length === 0 && (
            <p className="text-sm text-gray-500">Say hello to start the conversation.</p>
          )}
          {chat.map((m, i) => (
            <div
              key={i}
              className={`max-w-[85%] whitespace-pre-wrap rounded-lg px-3 py-2 text-sm ${
                m.role === "user" ? "ml-auto bg-slate-dark text-white" : "bg-gray-100"
              }`}
            >
              {m.content}
            </div>
          ))}
          {loading && <p className="text-sm text-gray-500">Thinking…</p>}
        </div>

        <div className="space-y-3 border-t border-gray-200 p-4">
          <label className="block text-sm">
            <span className="font-medium">Temperature: {temperature.toFixed(1)}</span>
            <span className="ml-2 text-gray-500">0 = focused &amp; repeatable, 1 = varied &amp; creative</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.1}
              value={temperature}
              onChange={(e) => setTemperature(Number(e.target.value))}
              className="mt-1 w-full accent-slate-dark"
            />
          </label>

          {error && <p className="text-sm text-red-600">{error}</p>}

          <div className="flex gap-2">
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  send();
                }
              }}
              rows={2}
              placeholder="Type a message (Enter to send, Shift+Enter for a new line)"
              className="flex-1 resize-none rounded border border-gray-300 p-2 text-sm focus:outline-2 focus:outline-slate-dark"
            />
            <button
              onClick={send}
              disabled={loading}
              className="rounded bg-slate-dark px-4 text-sm font-medium text-white hover:bg-slate-medium disabled:opacity-50"
            >
              Send
            </button>
          </div>
        </div>
      </section>

      {/* ---------------- Right: the context window, turn by turn ---------------- */}
      <section className="flex min-h-0 flex-col">
        <header className="border-b border-gray-200 p-4">
          <h2 className="text-lg font-semibold">Context Window</h2>
          <p className="text-sm text-gray-500">
            Every turn re-sends the whole conversation. Bars show input tokens relative to the
            largest turn so far; the % is of the model&apos;s {contextWindow.toLocaleString()}-token
            window.
          </p>
        </header>

        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          {turns.length === 0 && <p className="text-sm text-gray-500">No turns yet.</p>}
          {turns.map((t) => (
            <details key={t.turn} className="rounded-lg border border-gray-200 bg-white p-3">
              <summary className="cursor-pointer text-sm">
                <span className="font-medium">Turn {t.turn}</span>
                <span className="text-gray-500">
                  {" "}
                  · temp {t.temperature.toFixed(1)} · {t.messages_sent.length} messages sent ·{" "}
                  {t.input_tokens.toLocaleString()} in / {t.output_tokens.toLocaleString()} out
                  tokens · {t.pct_of_window}% of window
                </span>
                <span className="mt-2 block h-2 rounded bg-gray-100">
                  <span
                    className="block h-2 rounded bg-slate-light"
                    style={{ width: `${(100 * t.input_tokens) / maxInputTokens}%` }}
                  />
                </span>
              </summary>

              <ol className="mt-3 space-y-2 text-sm">
                <li className="rounded bg-amber-50 p-2">
                  <span className="font-mono text-xs uppercase text-amber-700">system</span>
                  <p className="whitespace-pre-wrap">{system}</p>
                </li>
                {t.messages_sent.map((m, i) => (
                  <li key={i} className={`rounded p-2 ${m.role === "user" ? "bg-slate-dark/10" : "bg-gray-100"}`}>
                    <span className="font-mono text-xs uppercase text-gray-600">{m.role}</span>
                    <p className="whitespace-pre-wrap">{m.content}</p>
                  </li>
                ))}
                <li className="rounded border border-dashed border-green-400 p-2">
                  <span className="font-mono text-xs uppercase text-green-700">
                    reply (added to context next turn)
                  </span>
                  <p className="whitespace-pre-wrap">{t.reply}</p>
                </li>
              </ol>
            </details>
          ))}
        </div>
      </section>
    </main>
  );
}
