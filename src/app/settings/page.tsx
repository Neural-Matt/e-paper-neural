"use client";

import { useExport } from "@/components/data/use-export";
import { localDate } from "@/lib/date";
import Link from "next/link";
import { useState } from "react";
import { CheckCircle2, Download, Eye, EyeOff, Loader2, RotateCcw, Sparkles, Upload, XCircle } from "lucide-react";
import { SecuritySettingsCard } from "@/components/account/SecuritySettingsCard";
import { SharedWorkspaceCard } from "@/components/account/SharedWorkspaceCard";
import { RecordTable } from "@/components/data/RecordTable";
import { CalendarSettingsCard, NotificationSettingsCard } from "@/components/settings/IntegrationSettings";
import { PageHeader } from "@/components/ui/PageHeader";
import { useToast } from "@/components/ui/Toast";
import { AiConfig, DemoDataBundle } from "@/data/types";
import { downloadText } from "@/lib/csv";
import { cn } from "@/lib/utils";
import { useDemoStore } from "@/state/demo-store";
import { resetAiStatusCache, useAi } from "@/state/use-ai";
import { useUiPreferences } from "@/state/ui-preferences";

const presets: Array<{ name: string; note: string; config: AiConfig; keyHint: string }> = [
  { name: "DeepSeek", note: "Very low cost, strong reasoning", config: { baseUrl: "https://api.deepseek.com/v1", model: "deepseek-chat", apiKey: "" }, keyHint: "Key from platform.deepseek.com" },
  { name: "Ollama", note: "Free & private, runs on this computer", config: { baseUrl: "http://localhost:11434/v1", model: "llama3.1", apiKey: "" }, keyHint: "No key needed. Run: ollama pull llama3.1" },
  { name: "Groq", note: "Free tier, very fast open models", config: { baseUrl: "https://api.groq.com/openai/v1", model: "llama-3.3-70b-versatile", apiKey: "" }, keyHint: "Free key from console.groq.com" },
  { name: "OpenRouter", note: "Many free open-source models", config: { baseUrl: "https://openrouter.ai/api/v1", model: "deepseek/deepseek-chat:free", apiKey: "" }, keyHint: "Free key at openrouter.ai; any model id ending in :free works" },
  { name: "LM Studio", note: "Free desktop app, local models", config: { baseUrl: "http://localhost:1234/v1", model: "local-model", apiKey: "" }, keyHint: "No key needed. Start the local server in LM Studio" },
];

export default function SettingsPage() {
  const { shared, settings, updateSettings, resetDemoData, replaceWorkspace, data } = useDemoStore();
  const exporter = useExport();
  const { startGuidedDemo } = useUiPreferences();
  const { pushToast } = useToast();
  const ai = useAi();
  const [aiForm, setAiForm] = useState<AiConfig>(settings.ai);
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const preset = presets.find((p) => p.config.baseUrl === aiForm.baseUrl);
  const dirty = JSON.stringify(aiForm) !== JSON.stringify(settings.ai);

  const saveAi = (config: AiConfig) => {
    updateSettings({ ai: config });
    resetAiStatusCache();
    window.localStorage.removeItem("titan-ai-brief-v1");
  };

  const test = async () => {
    if (dirty) saveAi(aiForm);
    setTesting(true);
    setTestResult(null);
    const response = await fetch("/api/ai", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ task: "test", config: aiForm.baseUrl ? aiForm : undefined }),
    })
      .then((r) => r.json() as Promise<{ ok: boolean; error?: string; text?: string; model?: string }>)
      .catch((e: Error) => ({ ok: false, error: e.message }) as { ok: boolean; error?: string; text?: string; model?: string });
    setTesting(false);
    setTestResult(response.ok ? { ok: true, message: `Connected to ${response.model}. It replied: "${response.text?.slice(0, 40)}"` } : { ok: false, message: response.error ?? "Failed" });
  };

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <PageHeader title="Settings" description="Set up your team, calendar, reminders and AI. Everything saves as you go." />

      <nav className="no-print sticky top-[61px] z-20 -mx-1 flex gap-1 overflow-x-auto rounded-xl border border-[var(--line)] bg-white/90 p-1 backdrop-blur" aria-label="Settings sections">
        {[
          ["#profile", "Profile"],
          ["#people", "People"],
          ["#calendar", "Calendar"],
          ["#notifications", "Reminders"],
          ["#ai", "AI model"],
          ...(shared ? [["#security", "Security"]] : []),
          ["#workspace", "Data"],
        ].map(([href, label]) => (
          <a key={href} href={href} className="whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium text-[var(--ink-2)] hover:bg-[var(--surface-2)] hover:text-[var(--ink-1)]">
            {label}
          </a>
        ))}
      </nav>

      <section id="profile" className="card card-pad scroll-mt-28">
        <h3 className="text-sm font-semibold">Profile</h3>
        <p className="text-xs text-[var(--ink-3)]">{shared ? "Set by your organisation's administrator." : "Used in greetings, ownership defaults and the brief header. Changes save as you type."}</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {(
            [
              ["organisationName", "Organisation"],
              ["userName", "Your name"],
              ["userRole", "Your role"],
              ["userEmail", "Your email (for your own reminders)"],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="block">
              <span className="mb-1 block text-xs font-medium text-[var(--ink-2)]">{label}</span>
              <input className="input" disabled={Boolean(shared)} value={settings[key]} onChange={(e) => updateSettings({ [key]: e.target.value })} />
            </label>
          ))}
        </div>
      </section>

      <section id="people" className="scroll-mt-28">
        <RecordTable
          collection="users"
          title="People"
          description="Owners Titan can assign work to. Add emails so calendar invites and reminders reach them."
        />
      </section>

      {shared?.member.permissions.capabilities.includes("members.manage") ? (
        <section className="card card-pad flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold">Members and invitations</h3>
            <p className="text-xs text-[var(--ink-3)]">Invite people and manage their access in Administration.</p>
          </div>
          <Link href="/administration?tab=members" className="btn">
            Open Administration
          </Link>
        </section>
      ) : null}
      {shared ? <SecuritySettingsCard /> : null}
      {shared ? <SharedWorkspaceCard /> : null}

      <CalendarSettingsCard />

      <NotificationSettingsCard />

      <section id="ai" className="card card-pad scroll-mt-28">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-1.5 text-sm font-semibold">
              <Sparkles className="h-4 w-4 text-[var(--accent)]" /> AI model
            </h3>
            <p className="mt-0.5 max-w-xl text-xs text-[var(--ink-3)]">
              Works with any OpenAI-compatible endpoint, including free and open-source models. Without one, Titan uses its built-in rule engine. Facts are always computed locally; the model only writes the narrative.
            </p>
          </div>
          <span className={cn("chip", ai.enabled ? "chip-good" : "")}>{ai.enabled ? `Active · ${ai.label}` : "Not connected"}</span>
        </div>

        {ai.status?.locked ? (
          <p className="mt-3 rounded-lg bg-[var(--warn-soft)] px-3 py-2 text-xs text-[var(--warn-ink)]">
            This deployment is locked to its server configuration (AI_LOCK_CONFIG=true). Browser settings below are ignored.
          </p>
        ) : null}
        {ai.status?.serverConfigured ? (
          <p className="mt-3 text-xs text-[var(--ink-3)]">
            Server default: {ai.status.model} at {ai.status.host}. Settings saved here override it for this browser.
          </p>
        ) : null}

        <div className="mt-4 grid gap-2 sm:grid-cols-3 lg:grid-cols-5">
          {presets.map((p) => (
            <button
              key={p.name}
              onClick={() => {
                setAiForm({ ...p.config, apiKey: preset?.name === p.name ? aiForm.apiKey : "" });
                setTestResult(null);
              }}
              className={cn("rounded-xl border p-3 text-left hover:border-[var(--accent)]", preset?.name === p.name ? "border-[var(--accent)] bg-[var(--accent-soft)]" : "border-[var(--line)]")}
            >
              <p className="text-sm font-semibold">{p.name}</p>
              <p className="mt-0.5 text-[11px] leading-snug text-[var(--ink-3)]">{p.note}</p>
            </button>
          ))}
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="block sm:col-span-2">
            <span className="mb-1 block text-xs font-medium text-[var(--ink-2)]">Base URL</span>
            <input className="input font-mono text-xs" placeholder="https://api.example.com/v1" value={aiForm.baseUrl} onChange={(e) => setAiForm({ ...aiForm, baseUrl: e.target.value })} />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-[var(--ink-2)]">Model</span>
            <input className="input font-mono text-xs" placeholder="deepseek-chat" value={aiForm.model} onChange={(e) => setAiForm({ ...aiForm, model: e.target.value })} />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-[var(--ink-2)]">API key</span>
            <span className="relative block">
              <input
                className="input pr-9 font-mono text-xs"
                type={showKey ? "text" : "password"}
                placeholder={preset?.keyHint ?? "Leave blank for local models"}
                value={aiForm.apiKey}
                onChange={(e) => setAiForm({ ...aiForm, apiKey: e.target.value })}
                autoComplete="off"
              />
              <button type="button" aria-label={showKey ? "Hide key" : "Show key"} className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--ink-3)]" onClick={() => setShowKey((v) => !v)}>
                {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </span>
          </label>
        </div>
        {preset ? <p className="mt-2 text-xs text-[var(--ink-3)]">{preset.keyHint}</p> : null}

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button
            className="btn btn-primary"
            disabled={!dirty}
            onClick={() => {
              saveAi(aiForm);
              pushToast(aiForm.baseUrl ? "AI model saved" : "AI disconnected");
            }}
          >
            Save
          </button>
          <button className="btn" onClick={() => void test()} disabled={testing || (!aiForm.baseUrl && !ai.status?.serverConfigured)}>
            {testing ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Test connection
          </button>
          {settings.ai.baseUrl ? (
            <button
              className="btn btn-ghost"
              onClick={() => {
                const blank = { baseUrl: "", model: "", apiKey: "" };
                setAiForm(blank);
                saveAi(blank);
                setTestResult(null);
                pushToast("AI disconnected; using local engine");
              }}
            >
              Disconnect
            </button>
          ) : null}
          {testResult ? (
            <span className={cn("inline-flex items-center gap-1.5 text-xs", testResult.ok ? "text-[var(--good-ink)]" : "text-[var(--critical-ink)]")}>
              {testResult.ok ? <CheckCircle2 className="h-4 w-4" /> : <XCircle className="h-4 w-4" />}
              {testResult.message.slice(0, 160)}
            </span>
          ) : null}
        </div>
        <p className="mt-3 text-[11px] text-[var(--ink-3)]">
          Keys entered here stay in this browser and are only sent to this app&apos;s own server, which forwards them to the provider. For shared deployments, set AI_BASE_URL, AI_MODEL and AI_API_KEY on the server instead.
        </p>
      </section>

      <section id="workspace" className="card card-pad scroll-mt-28">
        <h3 className="text-sm font-semibold">Workspace</h3>
        <p className="text-xs text-[var(--ink-3)]">
          {shared ? "Records you can see in your organisation's shared workspace" : "Your data is saved in this browser"}: {data.actions.length} actions, {data.projects.length} projects, {data.opportunities.length} deals.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          {exporter.allowed ? (
            <button className="btn" onClick={() => void exporter.run({ name: "Everything I can see", rows: shared?.records.length ?? 0 }, () => downloadText(`titan-workspace-${localDate()}.json`, JSON.stringify(data, null, 2), "application/json"))}>
            <Download className="h-4 w-4" /> Back up (JSON)
          </button>
          ) : null}
          <label className="btn cursor-pointer">
            <Upload className="h-4 w-4" /> Restore backup
            <input
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                try {
                  const parsed = JSON.parse(await file.text()) as DemoDataBundle;
                  if (!Array.isArray(parsed.actions) || !Array.isArray(parsed.projects)) throw new Error("Not a Titan backup");
                  replaceWorkspace(parsed);
                  pushToast("Workspace restored");
                } catch (err) {
                  pushToast(err instanceof Error ? err.message : "Invalid file", { tone: "error" });
                }
                e.target.value = "";
              }}
            />
          </label>
          <button className="btn" onClick={startGuidedDemo}>
            <Sparkles className="h-4 w-4" /> Take the tour
          </button>
          {shared ? null : <button
            className="btn ml-auto text-[var(--critical-ink)]"
            onClick={() => {
              if (!window.confirm("Reset all data to the demo workspace? Your edits will be lost unless you back up first.")) return;
              resetDemoData();
              pushToast("Demo workspace restored");
            }}
          >
            <RotateCcw className="h-4 w-4" /> Reset demo data
          </button>}
        </div>
      </section>
    </div>
  );
}
