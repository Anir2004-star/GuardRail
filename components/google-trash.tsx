"use client";

import { useState } from "react";
import { cleanupActivityWarning, deleteItemsFromTrash, getGoogleTrash, requestTrashPermission, TrashPermissionRequired, type GoogleStorage } from "@/lib/google-storage-api";
import { useAuthSession } from "./auth-store";
import { useGooglePages } from "./use-google-pages";
import { GoogleDriveItemLink } from "./google-drive-item-link";

type Snapshot = NonNullable<GoogleStorage["snapshot"]>;
type Source = "gmail" | "drive";

export function GoogleTrash() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [deleting, setDeleting] = useState(false);
  const pages = useGooglePages(snapshot, "trash");
  const trash = pages.current;

  async function load() {
    const user = useAuthSession.getState().session?.user;
    if (!user || busy || deleting || pages.busy) return;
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
    <p>Select the items you want to permanently delete. Select all applies to the items loaded in each Trash list.</p>
    <button type="button" className="secondary" disabled={busy || deleting || pages.busy} onClick={() => void load()}>Refresh Trash</button>
    {busy && <p role="status">Loading Trash…</p>}
    {message && <p role="status">{message}</p>}
    {pages.error && <p role="status">{pages.error}</p>}
    {trash && (["gmail", "drive"] as const).map(source => <TrashSelection key={source} source={source}
      list={trash[source]} busy={busy || deleting || pages.busy} setDeleting={setDeleting} loadMore={() => void pages.loadMore(source)} />)}
  </details>;
}

function TrashSelection({ source, list, busy, setDeleting, loadMore }: {
  source: Source;
  list: Snapshot[Source];
  busy: boolean;
  setDeleting: (value: boolean) => void;
  loadMore: () => void;
}) {
  const [selected, setSelected] = useState(new Set<string>());
  const [removed, setRemoved] = useState(new Set<string>());
  const [message, setMessage] = useState("");
  const [permission, setPermission] = useState<TrashPermissionRequired | null>(null);
  const label = source === "gmail" ? "Gmail" : "Drive";
  const visible = list.items.filter(item => !removed.has(item.id));
  const chosen = visible.filter(item => selected.has(item.id));

  function toggle(id: string) {
    setSelected(current => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function deleteSelected() {
    if (busy || !chosen.length) return;
    const folderWarning = chosen.some(item => item.type === "application/vnd.google-apps.folder")
      ? "\nDeleting a folder also deletes the items you own inside it." : "";
    if (!window.confirm(`Permanently delete ${chosen.length} selected ${label} item(s) from Google? This cannot be undone.${folderWarning}`)) return;
    setDeleting(true);
    setMessage("");
    setPermission(null);
    try {
      const { results, activityRecorded } = await deleteItemsFromTrash(chosen.map(item => item.id), source);
      const deleted = results.filter(result => result.status === "deleted").map(result => result.id);
      setRemoved(current => new Set([...current, ...deleted]));
      setSelected(new Set());
      const remaining = chosen.length - deleted.length;
      setMessage([
        remaining ? `Deletion could not be confirmed for ${remaining} item(s). Refresh Trash to check.` : "",
        activityRecorded ? "" : cleanupActivityWarning,
      ].filter(Boolean).join(" "));
    } catch (error) {
      if (error instanceof TrashPermissionRequired) setPermission(error);
      else setMessage(error instanceof Error ? error.message : "Could not confirm deletion. Refresh Trash to check.");
    } finally {
      setDeleting(false);
    }
  }

  async function enablePermission() {
    if (!permission || busy) return;
    setDeleting(true);
    setMessage("");
    try {
      const result = await requestTrashPermission(permission, source);
      if (!result.ok) setMessage(result.message || "Could not open Google consent. Try again.");
    } finally {
      setDeleting(false);
    }
  }

  return <section aria-label={`${label} Trash`}>
    <h4>{label} Trash</h4>
    {visible.length > 0 && <div className="inline-links">
      <button type="button" className="secondary" disabled={busy || chosen.length === visible.length}
        onClick={() => setSelected(new Set(visible.map(item => item.id)))}>Select all {label} Trash items</button>
      {chosen.length > 0 && <button type="button" className="secondary" disabled={busy}
        onClick={() => setSelected(new Set())}>Clear {label} Trash selection</button>}
    </div>}
    {visible.length ? <ul>{visible.map(item => <li key={item.id}>
      <label><input type="checkbox" checked={selected.has(item.id)} disabled={busy} onChange={() => toggle(item.id)} /> {item.name}</label>
      {source === "drive" && <GoogleDriveItemLink item={item} />}
    </li>)}</ul> : <p>No {label} items found in Trash.</p>}
    {visible.length > 0 && <button type="button" className="secondary" disabled={busy || !chosen.length}
      onClick={() => void deleteSelected()}>Delete permanently{chosen.length ? ` (${chosen.length})` : ""}</button>}
    {list.nextCursor && <button type="button" className="secondary" disabled={busy} onClick={loadMore}>Load more {label} Trash</button>}
    {permission && <>
      <p role="status">{source === "gmail" ? "Google requires full Gmail access to delete messages permanently." : "Google requires Drive management access to delete these items."}</p>
      <button type="button" className="secondary" disabled={busy} onClick={() => void enablePermission()}>Grant {label} deletion permission</button>
    </>}
    {message && <p role="status">{message}</p>}
  </section>;
}
