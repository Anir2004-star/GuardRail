"use client";

import { useRef, useState, type ReactNode } from "react";
import { moveDriveItemsToTrash, requestTrashPermission, TrashPermissionRequired, type GoogleStorage } from "@/lib/google-storage-api";
import { GoogleDriveItemLink } from "./google-drive-item-link";

type DriveItem = NonNullable<GoogleStorage["snapshot"]>["drive"]["items"][number];
const folderType = "application/vnd.google-apps.folder";

type SelectionRow = (item: DriveItem) => ReactNode;

export function DriveTrashSelection({ items, refresh, children }: { items: DriveItem[]; refresh: () => void; children: (items: DriveItem[], row: SelectionRow) => ReactNode }) {
  const [selected, setSelected] = useState<string[]>([]);
  const [removed, setRemoved] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const visible = items.filter(item => !removed.includes(item.id));
  const chosen = visible.filter(item => selected.includes(item.id));
  const includesFolder = chosen.some(item => item.type === folderType);

  async function confirm() {
    if (busy || !chosen.length) return;
    dialog.current?.close();
    setBusy(true);
    setMessage("");
    try {
      const results = await moveDriveItemsToTrash(chosen.map(item => item.id));
      const trashed = results.filter(item => item.status === "trashed").map(item => item.id);
      const skipped = results.filter(item => item.status === "skipped").length;
      const unknown = results.filter(item => item.status === "unknown").length;
      const notSent = results.filter(item => item.status === "notSent").length;
      setRemoved(previous => [...previous, ...trashed]);
      setSelected([]);
      setMessage([
        `${trashed.length} item${trashed.length === 1 ? "" : "s"} moved to Drive Trash or already there.`,
        skipped ? `${skipped} skipped. Check ownership and permissions in Drive.` : "",
        unknown ? `${unknown} could not be confirmed. Check Drive Trash before trying again.` : "",
        notSent ? `${notSent} were left untouched after the batch stopped.` : "",
      ].filter(Boolean).join(" "));
      refresh();
    } catch (error) {
      if (error instanceof TrashPermissionRequired) {
        const result = await requestTrashPermission(error);
        setMessage(result.message || "Opening Google consent…");
      } else {
        setMessage(error instanceof Error && !(error instanceof TypeError || error instanceof SyntaxError || error instanceof DOMException) ? error.message : "Check Drive Trash and refresh before trying again.");
      }
    } finally { setBusy(false); }
  }

  function row(item: DriveItem) {
    const checked = selected.includes(item.id);
    return <><label className="drive-selection-row">
      <input type="checkbox" checked={checked} disabled={busy} onChange={() => setSelected(previous => checked ? previous.filter(id => id !== item.id) : [...previous, item.id])} />
      <span>{item.name} ({item.type === folderType ? "Folder" : "File"})</span>
    </label><GoogleDriveItemLink item={item} /></>;
  }

  return <>
    <p>Select Drive files or folders below. Moving a folder to Trash also affects its contents.</p>
    <button type="button" className="button small" disabled={busy || chosen.length === 0} onClick={() => dialog.current?.showModal()}>Delete selected ({chosen.length})</button>
    {message && <p role="status">{message}</p>}
    {children(visible, row)}
    <dialog className="item-dialog" ref={dialog} aria-labelledby="drive-trash-title">
      <h3 id="drive-trash-title">Move selected items to Drive Trash?</h3>
      <ul>{chosen.map(item => <li key={item.id}>{item.name}</li>)}</ul>
      {includesFolder && <p>Any selected folder’s contents will also be affected, including items outside this list.</p>}
      <div className="inline-links"><button type="button" className="secondary" onClick={() => dialog.current?.close()} autoFocus>Cancel</button><button type="button" className="button small" onClick={() => void confirm()}>Confirm move to Trash</button></div>
    </dialog>
  </>;
}
