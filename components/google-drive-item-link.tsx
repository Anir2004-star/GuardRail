import type { GoogleStorage } from "@/lib/google-storage-api";

type DriveItem = NonNullable<GoogleStorage["snapshot"]>["drive"]["items"][number];

export function GoogleDriveItemLink({ item }: { item: DriveItem }) {
  if (!/^[A-Za-z0-9_-]+$/.test(item.id)) return null;

  const folder = item.type === "application/vnd.google-apps.folder";
  const path = folder ? `drive/folders/${item.id}` : `file/d/${item.id}/view`;
  return <a className="secondary google-drive-item-link" href={`https://drive.google.com/${path}`} target="_blank" rel="noopener noreferrer">Open in Google Drive</a>;
}
