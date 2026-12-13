"use client";

import { useState } from "react";
import { getGoogleTrash, type GoogleStorage } from "@/lib/google-storage-api";
import { useAuthSession } from "./auth-store";
import { useGooglePages } from "./use-google-pages";
import { GoogleDriveItemLink } from "./google-drive-item-link";

type Snapshot = NonNullable<GoogleStorage["snapshot"]>;

export function GoogleTrash() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const pages = useGooglePages(snapshot, "trash");
  const trash = pages.current;

  async function load() {
    const user = useAuthSession.getState().session?.user;
    if (!user || busy) return;
    setBusy(true);
    setMessage("");
    setSnapshot(null);
    try {
      const result = await getGoogleTrash();
      if (useAuthSession.getState().session?.user.id !== user.id) return;
      if (!result.ok) { setMessage(result.message); return; }
      if (result.data.email.toLowerCase() !== user.email.toLowerCase()) {
        setMessage("Google Trash belongs to a different account.");
        return;
      }
      setSnapshot(result.data.snapshot);
      if (!result.data.snapshot) setMessage(result.data.problem || "Connect your Google account to view Trash.");
    } finally { setBusy(false); }
  }

  return <details onToggle={event => {
    if (event.currentTarget.open && !snapshot && !busy && !message) void load();
  }}>
    <summary>Trash</summary>
    <p>View items in your Google Trash. To restore an item, open Trash in Google.</p>
    <button type="button" className="secondary" disabled={busy || pages.busy} onClick={() => void load()}>Refresh Trash</button>
    {busy && <p role="status">Loading Trash…</p>}
    {message && <p role="status">{message}</p>}
    {pages.error && <p role="status">{pages.error}</p>}
    {trash && <>
      <h4>Gmail Trash</h4>
      {trash.gmail.items.length ? <ul>{trash.gmail.items.map(item => <li key={item.id}>{item.name}</li>)}</ul> : <p>No Gmail messages found in Trash.</p>}
      {trash.gmail.nextCursor && <button type="button" className="secondary" disabled={pages.busy} onClick={() => void pages.loadMore("gmail")}>Load more Gmail Trash</button>}
      <h4>Drive Trash</h4>
      {trash.drive.items.length ? <ul>{trash.drive.items.map(item => <li key={item.id}>{item.name}<GoogleDriveItemLink item={item} /></li>)}</ul> : <p>No Drive items found in Trash.</p>}
      {trash.drive.nextCursor && <button type="button" className="secondary" disabled={pages.busy} onClick={() => void pages.loadMore("drive")}>Load more Drive Trash</button>}
    </>}
  </details>;
}
