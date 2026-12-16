import { cleanupActivityWarning, moveItemsToTrash, requestTrashPermission, TrashPermissionRequired, type GoogleStorage } from "@/lib/google-storage-api";
import { useEffect, useRef, useState } from "react";
import { DriveTrashSelection } from "./drive-trash-selection";
import { GoogleTrash } from "./google-trash";
import { ItemGroupSelection } from "./item-group-selection";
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
  const { current, busy: loadingPage, error: pageError, loadMore } = useGooglePages(snapshot, "active");
  const loaded = current ?? snapshot;
  const pageBoundary = useRef<HTMLParagraphElement>(null);
  const nextSource = loaded.gmail.nextCursor ? "gmail" : loaded.drive.nextCursor ? "drive" : null;
  const [selectedMail, setSelectedMail] = useState<Set<string>>(() => new Set());
  const [trashedMail, setTrashedMail] = useState<Set<string>>(() => new Set());
  const [busy, setBusy] = useState(false);
  const [mailMessage, setMailMessage] = useState("");
  const [mailPermission, setMailPermission] = useState<TrashPermissionRequired | null>(null);

  useEffect(() => {
    const boundary = pageBoundary.current;
    if (!boundary || !nextSource || loadingPage || pageError) return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        observer.disconnect();
        void loadMore(nextSource);
      }
    });
    observer.observe(boundary);
    return () => observer.disconnect();
  }, [loadingPage, loadMore, nextSource, pageError]);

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
  async function moveMailSelection() {
    if (busy || !chosenMail.length) return;
    setBusy(true);
    setMailPermission(null);
    setMailMessage("");
    try {
      const { results, activityRecorded } = await moveItemsToTrash(chosenMail.map(item => item.id), "gmail");
      const moved = results.filter(item => item.status === "trashed").map(item => item.id);
      setTrashedMail(previous => new Set([...previous, ...moved]));
      setSelectedMail(new Set());
      const notSent = results.filter(item => item.status === "notSent").length;
      const unsuccessful = results.length - moved.length - notSent;
      setMailMessage(`${moved.length} moved to Gmail Trash.${unsuccessful ? ` ${unsuccessful} could not be confirmed. Check Trash before trying again.` : ""}${notSent ? ` ${notSent} were left untouched after the batch stopped.` : ""}${activityRecorded ? "" : ` ${cleanupActivityWarning}`}`);
      refresh();
    } catch (error) {
      if (error instanceof TrashPermissionRequired) {
        setMailPermission(error);
        setMailMessage("Your Google connection needs Gmail write access to move these messages to Trash.");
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

  function mailGroup(name: string, items: Item[]) {
    return <>
      <ItemGroupSelection name={name} items={items} selected={selectedMail} setSelected={setSelectedMail} disabled={busy || loadingPage} />
      <MailRows items={items} selected={selectedMail} toggle={toggleMail} busy={busy} />
    </>;
  }

  return <div className="cleanup-review-content">
    <p>Recommendations use the retrieved Gmail subjects and Drive file metadata. Select all applies to loaded items.</p>
    <GoogleTrash />
    <div className="inline-links">
      <button className="button small" type="button" disabled={busy || !selectedMailCount} onClick={() => void moveMailSelection()}>Move Gmail selection to Trash ({selectedMailCount})</button>
      {mail.length > 0 && <button className="secondary" type="button" disabled={busy || loadingPage || selectedMailCount === mail.length} onClick={() => setSelectedMail(new Set(mail.map(item => item.id)))}>Select all Gmail messages</button>}
      {selectedMailCount > 0 && <button className="secondary" type="button" disabled={busy} onClick={() => setSelectedMail(new Set())}>Clear Gmail selection</button>}
    </div>
    {mailMessage && <p role="status">{mailMessage}</p>}
    {mailPermission && <button type="button" className="secondary" onClick={async () => {
      const result = await requestTrashPermission(mailPermission);
      if (!result.ok) setMailMessage(result.message || "Could not open Google consent.");
    }}>Review Google permissions</button>}
    <DriveTrashSelection items={loaded.drive.items} refresh={refresh}>{(visible, row, groupSelection) => {
      const folderType = "application/vnd.google-apps.folder";
      const folders = visible.filter(item => item.type === folderType);
      const visibleIds = new Set(visible.map(item => item.id));
      const copies = possibleCopies.map(items => items.filter(item => visibleIds.has(item.id))).filter(items => items.length > 1);
      const copyIds = new Set(copies.flatMap(items => items.map(item => item.id)));
      const categories = group(visible.filter(item => item.type !== folderType && !copyIds.has(item.id)), driveCategory);
      return <>
        <h3>What to review for removal</h3>
        {copies.length > 0 && <details open>
          <summary>Possible Drive copies ({copies.length} groups)</summary>
          <p>These files have similar names, the same type, and the same reported size. Compare their contents before removing a copy.</p>
          {groupSelection("Possible Drive copies", copies.flat())}
          {copies.map(items => <details key={items[0].id} open>
            <summary>{items[0].name} ({items.length} files)</summary>
            {groupSelection(`${items[0].name} copies`, items)}
            <ul>{items.map(item => <li key={item.id}>{row(item)}</li>)}</ul>
          </details>)}
        </details>}
        {newsletters.length > 0 && <details>
          <summary>Newsletters and digests ({newsletters.length} {newsletters.length === 1 ? "message" : "messages"})</summary>
          <p>Review these subject matches for messages you no longer need.</p>
          {mailGroup("Newsletter recommendations", newsletters)}
        </details>}
        {!copies.length && !newsletters.length && <p>No removal candidates stood out in this batch. You can still review the suggested groups below.</p>}
        <h3>Suggested folders and labels</h3>
        <details open><summary>Google Drive → GuardRail Review</summary>
        {groupSelection("Google Drive review", visible.filter(item => !copyIds.has(item.id)))}
        {folders.length > 0 && <details open>
          <summary>Existing Drive folders ({folders.length})</summary>
          {groupSelection("Existing Drive folders", folders)}
          <ul>{folders.map(item => <li key={item.id}>{row(item)}</li>)}</ul>
        </details>}
        {[...categories].map(([name, items]) => <details key={name} open>
          <summary>{name} ({items.length})</summary>
          {groupSelection(name, items)}
          <ul>{items.map(item => <li key={item.id}>{row(item)}</li>)}</ul>
        </details>)}
        {copies.length > 0 && <p>Possible copies are listed under “What to review for removal.”</p>}
        {!visible.length && <p>No files or folders in the retrieved Drive items.</p>}
        </details>
      </>;
    }}</DriveTrashSelection>
    <details open><summary>Gmail → GuardRail Review</summary>
      <ItemGroupSelection name="Gmail review" items={mail} selected={selectedMail} setSelected={setSelectedMail} disabled={busy || loadingPage} />
      {[...mailGroups].map(([name, items]) => <details key={name}>
        <summary>{name} ({items.length})</summary>
        {mailGroup(name, items)}
      </details>)}
      {!mail.length && <p>No messages in the retrieved Gmail items.</p>}
    </details>
    {pageError && <p role="status">{pageError}</p>}
    {loadingPage && <p role="status">Loading more items…</p>}
    <p ref={pageBoundary} className="source-note">Suggested folders and Gmail labels are previews. Trash applies to the selected existing Google items.</p>
  </div>;
}
