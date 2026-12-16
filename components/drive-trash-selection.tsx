"use client";

import { useState, type ReactNode } from "react";
import { cleanupActivityWarning, moveDriveItemsToTrash, requestTrashPermission, TrashPermissionRequired, type GoogleStorage } from "@/lib/google-storage-api";
import { GoogleDriveItemLink } from "./google-drive-item-link";
import { ItemGroupSelection } from "./item-group-selection";

type DriveItem = NonNullable<GoogleStorage["snapshot"]>["drive"]["items"][number];
const folderType = "application/vnd.google-apps.folder";

type SelectionRow = (item: DriveItem) => ReactNode;
type GroupSelection = (name: string, items: DriveItem[]) => ReactNode;

export function DriveTrashSelection({ items, refresh, children }: { items: DriveItem[]; refresh: () => void; children: (items: DriveItem[], row: SelectionRow, groupSelection: GroupSelection) => ReactNode }) {
  const [selected, setSelected] = useState(() => new Set<string>());
  const [removed, setRemoved] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [permission, setPermission] = useState<TrashPermissionRequired | null>(null);
  const visible = items.filter(item => !removed.includes(item.id));
  const chosen = visible.filter(item => selected.has(item.id));
  const includesFolder = chosen.some(item => item.type === folderType);

  async function moveSelection() {
    if (busy || !chosen.length) return;
    setBusy(true);
    setPermission(null);
    setMessage("");
    try {
      const { results, activityRecorded } = await moveDriveItemsToTrash(chosen.map(item => item.id));
      const trashed = results.filter(item => item.status === "trashed").map(item => item.id);
      const skipped = results.filter(item => item.status === "skipped").length;
      const unknown = results.filter(item => item.status === "unknown").length;
      const notSent = results.filter(item => item.status === "notSent").length;
      setRemoved(previous => [...previous, ...trashed]);
      setSelected(new Set());
      setMessage([
        `${trashed.length} item${trashed.length === 1 ? "" : "s"} moved to Drive Trash or already there.`,
        skipped ? `${skipped} skipped. Check ownership and permissions in Drive.` : "",
        unknown ? `${unknown} could not be confirmed. Check Drive Trash before trying again.` : "",
        notSent ? `${notSent} were left untouched after the batch stopped.` : "",
        activityRecorded ? "" : cleanupActivityWarning,
      ].filter(Boolean).join(" "));
      refresh();
    } catch (error) {
      if (error instanceof TrashPermissionRequired) {
        setPermission(error);
        setMessage("Your Google connection needs Drive write access to move these items to Trash.");
      } else {
        setMessage(error instanceof Error && !(error instanceof TypeError || error instanceof SyntaxError || error instanceof DOMException) ? error.message : "Check Drive Trash and refresh before trying again.");
      }
    } finally { setBusy(false); }
  }

  function row(item: DriveItem) {
    const checked = selected.has(item.id);
    return <><label className="drive-selection-row">
      <input type="checkbox" checked={checked} disabled={busy} onChange={() => setSelected(previous => {
        const next = new Set(previous);
        if (next.has(item.id)) next.delete(item.id);
        else next.add(item.id);
        return next;
      })} />
      <span>{item.name} ({item.type === folderType ? "Folder" : "File"})</span>
    </label><GoogleDriveItemLink item={item} /></>;
  }

  function groupSelection(name: string, groupItems: DriveItem[]) {
    return <ItemGroupSelection name={name} items={groupItems} selected={selected} setSelected={setSelected} disabled={busy} />;
  }

  return <>
    <p>Select Drive files or folders below. Moving a folder to Trash also affects its contents.</p>
    <div className="inline-links">
      <button type="button" className="button small" disabled={busy || chosen.length === 0} onClick={() => void moveSelection()}>Move to Drive Trash ({chosen.length})</button>
      {visible.length > 0 && <button type="button" className="secondary" disabled={busy || chosen.length === visible.length} onClick={() => setSelected(new Set(visible.map(item => item.id)))}>Select all Drive items</button>}
      {chosen.length > 0 && <button type="button" className="secondary" disabled={busy} onClick={() => setSelected(new Set())}>Clear Drive selection</button>}
    </div>
    {includesFolder && <p role="status">The selected folder’s contents will also move to Trash.</p>}
    {message && <p role="status">{message}</p>}
    {permission && <button type="button" className="secondary" onClick={async () => {
      const result = await requestTrashPermission(permission);
      if (!result.ok) setMessage(result.message || "Could not open Google consent.");
    }}>Review Google permissions</button>}
    {children(visible, row, groupSelection)}
  </>;
}
