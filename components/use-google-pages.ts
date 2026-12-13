"use client";

import { useState } from "react";
import { getGooglePage, type GoogleStorage } from "@/lib/google-storage-api";
import { useAuthSession } from "./auth-store";

type Snapshot = NonNullable<GoogleStorage["snapshot"]>;
type Source = "gmail" | "drive";

export function useGooglePages(snapshot: Snapshot | null, list: "active" | "trash") {
  const [extra, setExtra] = useState<{ base: Snapshot; data: Snapshot } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const current = extra?.base === snapshot ? extra.data : snapshot;

  async function loadMore(source: Source) {
    const user = useAuthSession.getState().session?.user;
    const cursor = current?.[source].nextCursor;
    if (!user || !snapshot || !current || !cursor || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await getGooglePage(list, source, cursor);
      if (useAuthSession.getState().session?.user.id !== user.id) return;
      if (!result.ok) { setError(result.message); return; }
      if (!result.data.snapshot || result.data.email.toLowerCase() !== user.email.toLowerCase()) {
        setError("The next page is unavailable. Refresh this list to try again.");
        return;
      }
      const page = result.data.snapshot[source];
      const items = new Map(current[source].items.map(item => [item.id, item]));
      for (const item of page.items) items.set(item.id, item);
      setExtra({ base: snapshot, data: { ...current, [source]: { ...page, items: [...items.values()] } } });
    } catch { setError("Could not load more items. Refresh this list to try again."); }
    finally { setBusy(false); }
  }

  return { current, busy, error, loadMore };
}
