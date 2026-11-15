"use client";
import Link from "next/link";
import { useState } from "react";
import { Bot, MessageSquarePlus, Send } from "lucide-react";
import { useAuthSession } from "./auth-store";
import { getGoogleStorage } from "@/lib/google-storage-api";
import { getRegisteredDevices } from "@/lib/device-api";
import { takeAssistantDraft } from "@/lib/assistant-handoff";

export function AssistantPage() {
  const owner = useAuthSession(state => state.session?.user.id);
  return <AccountAssistant key={owner || "anonymous"} />;
}
function AccountAssistant() {
  const session = useAuthSession(state => state.session);
  const [input, setInput] = useState(() => takeAssistantDraft(session?.user.id)); const [scope, setScope] = useState("all"); const [busy, setBusy] = useState(false);
  const [messages, setMessages] = useState<{ role: "user" | "assistant"; text: string }[]>([]);
  async function send(prompt = input) {
    if (!prompt.trim() || busy || !session) return;
    const token = session.accessToken;
    setMessages(previous => [...previous, { role: "user", text: prompt.trim() }]); setInput(""); setBusy(true);
    const [cloud, devices] = await Promise.all([scope !== "devices" ? getGoogleStorage() : Promise.resolve(null), scope === "all" || scope === "devices" ? getRegisteredDevices() : Promise.resolve(null)]);
    if (useAuthSession.getState().session?.accessToken !== token) { setBusy(false); return; }
    const summary: string[] = [];
    if (cloud) {
      if (!cloud.ok) summary.push(cloud.message);
      else if (cloud.data.email.toLowerCase() !== session.user.email.toLowerCase()) summary.push("The Google source does not match your registered email.");
      else if (!cloud.data.connected) summary.push("Google is not connected. Open Connections & Devices and connect your registered email.");
      else if (!cloud.data.snapshot) summary.push(cloud.data.problem || "Google metadata is unavailable. Try refreshing your connection.");
      else {
        const snapshot = cloud.data.snapshot;
        const items = [...(scope === "all" || scope === "gmail" ? snapshot.gmail.items : []), ...(scope === "all" || scope === "drive" ? snapshot.drive.items : [])];
        const matches = /large|big|size|storage/i.test(prompt) ? items.filter(item => item.bytes !== null && item.bytes >= 10 * 1024 ** 2) : items;
        summary.push(`${matches.length} matching records in the retrieved metadata for ${session.user.email}. Coverage is limited to up to 50 Gmail messages and 100 Drive items, not the whole account.`);
        summary.push(...matches.slice().sort((a, b) => (b.bytes || 0) - (a.bytes || 0)).slice(0, 5).map(item => `${item.name} — ${item.bytes === null ? "size unavailable" : `${(item.bytes / 1024 ** 2).toFixed(1)} MiB`}`));
      }
    }
    if (devices) summary.push(devices.ok ? devices.data.devices.length ? `Registered devices: ${devices.data.devices.map(device => `${device.name} (${device.paired ? "paired" : "awaiting pairing"})`).join(", ")}. Open My devices to pair, view capacity, or see folder scan results.` : "No device is registered yet. Open My devices → Add device to register your laptop." : devices.message);
    summary.push("This is a connected-data summary, not a model-generated recommendation. No content was moved, protected or deleted.");
    setMessages(previous => [...previous, { role: "assistant", text: summary.join("\n\n") }]); setBusy(false);
  }
  return <div className="assistant-workspace"><aside className="conversation-panel" aria-label="Assistant conversations"><div className="panel-header"><h2>Conversations</h2></div><button className="button small new-conversation" disabled={busy} onClick={() => setMessages([])}><MessageSquarePlus /> New conversation</button><p>Current account: {session?.user.email}</p><p>Messages remain in memory for this session.</p><Link className="secondary" href="/app/devices">My devices</Link></aside><section className="assistant-chat"><header className="assistant-chat-header"><div><span className="eyebrow">YOUR ACCOUNT ASSISTANT</span><h1>AI Assistant</h1><p>Review your connected sources and device status.</p></div><label>Scope<select aria-label="Assistant scope" value={scope} disabled={busy} onChange={event => setScope(event.target.value)}><option value="all">All connected sources</option><option value="gmail">Gmail</option><option value="drive">Google Drive</option><option value="devices">My devices</option></select></label></header><div className="demo-assistant-notice"><Bot /><span>Live AI generation is not configured. Data summaries below use your real connected metadata; no sample results are used.</span></div><div className="assistant-history" aria-live="polite">{!messages.length && <p>Ask about your registered devices or review large items in your connected account.</p>}{messages.map((message, index) => <article className={`assistant-message ${message.role}`} key={index}><span>{message.role === "user" ? "YOU" : "GUARDRAIL · CONNECTED DATA"}</span><p style={{ whiteSpace: "pre-wrap" }}>{message.text}</p></article>)}{busy && <p role="status">Reading your connected sources...</p>}</div><div className="assistant-suggestions">{["Show my devices", "Review large items", "Summarize connected content"].map(prompt => <button key={prompt} className="secondary" disabled={busy} onClick={() => void send(prompt)}>{prompt}</button>)}</div><form className="assistant-composer" onSubmit={event => { event.preventDefault(); void send(); }}><div><textarea aria-label="Message the assistant" placeholder="Ask about your connected account or devices..." rows={3} maxLength={2000} disabled={busy} value={input} onChange={event => setInput(event.target.value)} /></div><button className="button" disabled={busy || !input.trim()}><Send /> Send</button></form><div className="inline-links"><Link href="/app/connections">Connections & Devices</Link><Link href="/app/cleanup">Cleanup Review</Link><Link href="/app/protected">Protected Items</Link></div></section></div>;
}
