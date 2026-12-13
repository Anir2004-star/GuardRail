import { moveItemsToTrash, requestTrashPermission, TrashPermissionRequired, type GoogleStorage } from "@/lib/google-storage-api";
import { useRef, useState } from "react";
import { DriveTrashSelection } from "./drive-trash-selection";
import { GoogleTrash } from "./google-trash";
import { useGooglePages } from "./use-google-pages";

type Snapshot = NonNullable<GoogleStorage["snapshot"]>;
type Item = Snapshot["drive"]["items"][number];

function driveCategory(item: Item) {
  const { type } = item;
  if (type.startsWith("image/")) return "Images";
  if (type.startsWith("video/") || type.startsWith("audio/")) return "Video and audio";
  if (/spreadsheet|excel|csv/.test(type)) return "Spreadsheets";
  if (/presentation|powerpoint/.test(type)) return "Presentations";
  if (/pdf|document|word|^text\//.test(type)) return "Documents";
  if (/zip|compressed|archive/.test(type)) return "Archives";
  return "Other files";
}

function mailCategory(item: Item) {
  if (/\b(receipt|invoice|order confirmation)\b/i.test(item.name)) return "Receipts and orders";
  if (/\b(newsletter|digest|weekly roundup)\b/i.test(item.name)) return "Newsletters and digests";
  return "Other messages";
}

function group(items: Item[], category: (item: Item) => string) {
  const groups = new Map<string, Item[]>();
  for (const item of items) {
    const label = category(item);
    const existing = groups.get(label);
    if (existing) existing.push(item);
    else groups.set(label, [item]);
  }
  return groups;
}

function copyName(name: string) {
  return name.normalize("NFKC").trim().toLowerCase()
    .replace(/^copy of\s+/u, "")
    .replace(/\s+\(\d+\)(?=\.[^.]+$|$)/u, "");
}

function MailRows({ items, selected, toggle, busy }: { items: Item[]; selected: Set<string>; toggle: (id: string) => void; busy: boolean }) {
  return <ul>{items.map(item => <li key={item.id}>
    <label className="drive-selection-row">
      <input type="checkbox" checked={selected.has(item.id)} disabled={busy} onChange={() => toggle(item.id)} />
      <span>{item.name}</span>
    </label>
  </li>)}</ul>;
}

export function CleanupReview({ snapshot, refresh }: { snapshot: Snapshot; refresh: () => void }) {
  const pages = useGooglePages(snapshot, "active");
  const loaded = pages.current ?? snapshot;
  const [selectedMail, setSelectedMail] = useState<Set<string>>(() => new Set());
  const [trashedMail, setTrashedMail] = useState<Set<string>>(() => new Set());
  const [busy, setBusy] = useState(false);
  const [mailMessage, setMailMessage] = useState("");
  const mailDialog = useRef<HTMLDialogElement>(null);
  function toggleMail(id: string) {
    setSelectedMail(previous => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  const mail = loaded.gmail.items.filter(item => !trashedMail.has(item.id));
  const chosenMail = mail.filter(item => selectedMail.has(item.id));
  const selectedMailCount = chosenMail.length;
  async function confirmMailTrash() {
    if (busy || !chosenMail.length) return;
    mailDialog.current?.close();
    setBusy(true);
    setMailMessage("");
    try {
      const results = await moveItemsToTrash(chosenMail.map(item => item.id), "gmail");
      const moved = results.filter(item => item.status === "trashed").map(item => item.id);
      setTrashedMail(previous => new Set([...previous, ...moved]));
      setSelectedMail(new Set());
      const notSent = results.filter(item => item.status === "notSent").length;
      const unsuccessful = results.length - moved.length - notSent;
      setMailMessage(`${moved.length} moved to Gmail Trash.${unsuccessful ? ` ${unsuccessful} could not be confirmed. Check Trash before trying again.` : ""}${notSent ? ` ${notSent} were left untouched after the batch stopped.` : ""}`);
      refresh();
    } catch (error) {
      if (error instanceof TrashPermissionRequired) {
        const result = await requestTrashPermission(error);
        setMailMessage(result.message || "Opening Google consent…");
      } else {
        setMailMessage("Check Gmail Trash and refresh before trying again.");
      }
    } finally { setBusy(false); }
  }
  const files = loaded.drive.items.filter(item => item.type !== "application/vnd.google-apps.folder");
  const comparable = files.filter(item => item.bytes !== null && item.type !== "application/vnd.google-apps.shortcut");
  const possibleCopies = [...group(comparable, item => JSON.stringify([copyName(item.name), item.type, item.bytes])).values()]
    .filter(items => items.length > 1);
  const mailGroups = group(mail, mailCategory);
  const newsletters = mailGroups.get("Newsletters and digests") || [];

  return <div className="cleanup-review-content">
    <p>Recommendations use the retrieved Gmail subjects and Drive file metadata. Every retrieved item is considered regardless of size.</p>
    <GoogleTrash />
    <div className="inline-links">
      <button className="button small" type="button" disabled={busy || !selectedMailCount} onClick={() => mailDialog.current?.showModal()}>Move Gmail selection to Trash ({selectedMailCount})</button>
      {selectedMailCount > 0 && <button className="secondary" type="button" disabled={busy} onClick={() => setSelectedMail(new Set())}>Clear Gmail selection</button>}
    </div>
    {mailMessage && <p role="status">{mailMessage}</p>}
    <dialog className="item-dialog" ref={mailDialog} aria-labelledby="gmail-trash-title">
      <h3 id="gmail-trash-title">Move selected messages to Gmail Trash?</h3>
      <ul>{chosenMail.map(item => <li key={item.id}>{item.name}</li>)}</ul>
      <div className="inline-links"><button type="button" className="secondary" autoFocus onClick={() => mailDialog.current?.close()}>Cancel</button><button className="button small" type="button" onClick={() => void confirmMailTrash()}>Confirm move to Gmail Trash</button></div>
    </dialog>
    <div className="inline-links">
      {loaded.gmail.nextCursor && <button className="secondary" type="button" disabled={pages.busy} onClick={() => void pages.loadMore("gmail")}>Load more Gmail messages</button>}
      {loaded.drive.nextCursor && <button className="secondary" type="button" disabled={pages.busy} onClick={() => void pages.loadMore("drive")}>Load more Drive items</button>}
    </div>
    {pages.error && <p role="status">{pages.error}</p>}
    <DriveTrashSelection items={loaded.drive.items} refresh={refresh}>{(visible, row) => {
      const folderType = "application/vnd.google-apps.folder";
      const folders = visible.filter(item => item.type === folderType);
      const visibleIds = new Set(visible.map(item => item.id));
      const copies = possibleCopies.map(items => items.filter(item => visibleIds.has(item.id))).filter(items => items.length > 1);
      const copyIds = new Set(copies.flatMap(items => items.map(item => item.id)));
      const categories = group(visible.filter(item => item.type !== folderType && !copyIds.has(item.id)), driveCategory);
      return <>
        <h3>What to review for removal</h3>
        {copies.length > 0 && <details open><summary>Possible Drive copies ({copies.length} groups)</summary><p>These files have similar names, the same type, and the same reported size. Compare their contents before removing a copy.</p>{copies.map(items => <details key={items[0].id} open><summary>{items[0].name} ({items.length} files)</summary><ul>{items.map(item => <li key={item.id}>{row(item)}</li>)}</ul></details>)}</details>}
        {newsletters.length > 0 && <details><summary>Newsletters and digests ({newsletters.length} {newsletters.length === 1 ? "message" : "messages"})</summary><p>Review these subject matches for messages you no longer need.</p><MailRows items={newsletters} selected={selectedMail} toggle={toggleMail} busy={busy} /></details>}
        {!copies.length && !newsletters.length && <p>No removal candidates stood out in this batch. You can still review the suggested groups below.</p>}
        <h3>Suggested folders and labels</h3>
        <details open><summary>Google Drive → GuardRail Review</summary>
        {folders.length > 0 && <details open><summary>Existing Drive folders ({folders.length})</summary><ul>{folders.map(item => <li key={item.id}>{row(item)}</li>)}</ul></details>}
        {[...categories].map(([name, items]) => <details key={name} open><summary>{name} ({items.length})</summary><ul>{items.map(item => <li key={item.id}>{row(item)}</li>)}</ul></details>)}
        {copies.length > 0 && <p>Possible copies are listed under “What to review for removal.”</p>}
        {!visible.length && <p>No files or folders in the retrieved Drive items.</p>}
        </details>
      </>;
    }}</DriveTrashSelection>
    <details open><summary>Gmail → GuardRail Review</summary>
      {[...mailGroups].map(([name, items]) => <details key={name}><summary>{name} ({items.length})</summary><MailRows items={items} selected={selectedMail} toggle={toggleMail} busy={busy} /></details>)}
      {!mail.length && <p>No messages in the retrieved Gmail items.</p>}
    </details>
    <p className="source-note">Suggested folders and Gmail labels are previews. Trash applies to the selected existing Google items.</p>
  </div>;
}
