"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getCleanupActivity, type CleanupActivityPage } from "@/lib/google-storage-api";

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const sourceName = { gmail: "Gmail", drive: "Google Drive" };

export function CleanupActivity() {
  const [history, setHistory] = useState<CleanupActivityPage | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const request = useRef(0);

  const load = useCallback(async (before?: string) => {
    const current = ++request.current;
    setBusy(true);
    setError("");
    const result = await getCleanupActivity(before);
    if (current !== request.current) return;
    if (result.ok) {
      const next = result.data;
      setHistory(previous => ({
        entries: before && previous ? [...previous.entries, ...next.entries] : next.entries,
        earlierTotals: before ? previous?.earlierTotals ?? next.earlierTotals : next.earlierTotals,
        nextCursor: next.nextCursor,
      }));
    } else {
      setError(result.message);
    }
    setBusy(false);
  }, []);

  useEffect(() => {
    void load();
    return () => { ++request.current; };
  }, [load]);

  const earlierTotals = history?.earlierTotals ?? [];
  return <section className="work-panel">
    <div className="section-bar">
      <h2>Cleanup history</h2>
      <button type="button" className="secondary" disabled={busy} onClick={() => void load()}>Refresh activity</button>
    </div>
    <p>Each row shows one cleanup action and how many items Google confirmed.</p>
    {busy && <p role="status">Loading activity…</p>}
    {error && <p role="alert" className="field-error">{error}</p>}
    {history && history.entries.length === 0 && <p>{earlierTotals.length ? "Your next cleanup action will appear here." : "No cleanup activity recorded yet."}</p>}
    {!!history?.entries.length && <div className="data-scroll">
      <table className="data-table">
        <thead><tr><th scope="col">Action</th><th scope="col">Source</th><th scope="col">Submitted</th><th scope="col">Confirmed</th><th scope="col">Date and time</th></tr></thead>
        <tbody>{history.entries.map(entry => <tr key={entry.id}>
          <td>{entry.action === "deleted" ? "Permanent deletion" : "Move to Trash"}</td>
          <td>{sourceName[entry.source]}</td>
          <td>{entry.submittedCount ?? "Unavailable"}</td>
          <td>{entry.itemCount}</td>
          <td><time dateTime={entry.createdAt}>{dateFormat.format(new Date(entry.createdAt))}</time></td>
        </tr>)}</tbody>
      </table>
    </div>}
    {history?.nextCursor && <button type="button" className="secondary" disabled={busy}
      onClick={() => void load(history.nextCursor ?? undefined)}>Older activity</button>}
    {earlierTotals.length > 0 && <details>
      <summary>Earlier cleanup totals</summary>
      <ul>{earlierTotals.map(({ source, action, itemCount }) => <li key={`${source}-${action}`}>
        {itemCount} {sourceName[source]} {itemCount === 1 ? "item" : "items"} {action === "deleted" ? "permanently deleted" : "moved to Trash"}
      </li>)}</ul>
    </details>}
  </section>;
}
