"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Cloud, HardDrive, RefreshCcw } from "lucide-react";
import type { GoogleStorage } from "@/lib/google-storage-api";
import type { RegisteredDevice } from "@/lib/device-api";
import { useAuthSession } from "./auth-store";
const size = (value: number | null) => value === null ? "Unavailable" : value >= 1024 ** 3 ? `${(value / 1024 ** 3).toFixed(2)} GiB` : value >= 1024 ** 2 ? `${(value / 1024 ** 2).toFixed(1)} MiB` : `${(value / 1024).toFixed(1)} KiB`;
const time = (value: string) => `${new Date(value).toLocaleString("en-GB", { timeZone: "UTC", dateStyle: "medium", timeStyle: "short" })} UTC`;
export function StorageSettings({ cloud, devices, loading, refresh }: { cloud: GoogleStorage | null; devices: RegisteredDevice[] | null; loading: boolean; refresh: () => void }) {
  const owner = useAuthSession(state => state.session?.user.id);
  const report = cloud?.snapshot;
  const percent = report?.quota.limitBytes ? Math.round(report.quota.usedBytes / report.quota.limitBytes * 100) : null;
  return <section className="work-panel storage-settings"><div className="section-bar"><h2><HardDrive size={20} /> Storage & reports</h2><button className="secondary" disabled={loading} onClick={refresh}><RefreshCcw size={15} />{loading ? "Refreshing storage..." : "Refresh storage"}</button></div><p>Google quota and laptop capacity are separate sources. Their totals are never combined.</p>
    <div className="settings-storage-grid"><article><h3><Cloud size={18} /> Google account</h3><span className="badge">{loading ? "Checking..." : cloud?.connected ? "Connected" : cloud ? "Not connected" : "Unavailable"}</span>{report ? <><dl className="detail-list"><dt>Shared storage used</dt><dd>{size(report.quota.usedBytes)}</dd><dt>Storage limit</dt><dd>{size(report.quota.limitBytes)}</dd><dt>Google Drive usage</dt><dd>{size(report.quota.driveBytes)}</dd><dt>Last refreshed</dt><dd>{time(report.fetchedAt)}</dd></dl>{percent !== null && <><progress className="real-quota-progress" max={100} value={Math.min(percent, 100)} aria-label="Google storage percentage" /><p>{percent}% of the reported quota used.</p></>}<p className="source-note">Gmail and Photos usage are not separately supplied. No values are estimated.</p></> : <p>{loading ? "Reading storage status..." : cloud?.connected ? "Storage usage is unavailable. Refresh or reconnect your Google account." : "Connect your registered Google email to see actual storage usage."}</p>}<Link className="secondary" href="/app/connections">Manage Google storage connection</Link></article>
    <article><h3><HardDrive size={18} /> Device capacity</h3>{!devices ? <p>{loading ? "Loading device reports..." : "Device reports are unavailable."}</p> : !devices.length ? <p>No device is registered yet. Add a device and pair Guardrail Companion to receive capacity reports.</p> : <div className="settings-device-reports">{devices.map(device => <div key={device.id}><b>{device.name}</b><span className="badge">{device.paired ? "Paired" : "Not paired"}</span>{device.storage ? <><p>{size(device.storage.usedBytes)} used of {size(device.storage.totalBytes)} · {size(device.storage.freeBytes)} free</p><progress className="real-quota-progress" value={device.storage.usedBytes} max={device.storage.totalBytes} aria-label={`${device.name} storage used`} /><p className="source-note">Measured {time(device.storage.collectedAt)}<br />Received {time(device.storage.receivedAt)}</p></> : <p>{device.paired ? "No capacity report received yet. Send capacity from the companion app." : "Pair the companion to receive storage reports."}</p>}<Link href={`/app/devices/${device.id}`} className="secondary">{device.paired ? "View reports & folder scans" : "Pair this device"}</Link></div>)}</div>}<Link className="secondary" href="/app/devices">Add or manage devices</Link></article></div>
    {owner && <StorageWarnings key={owner} owner={owner} usage={[...(percent === null ? [] : [{ label: "Google account", percent }]), ...(devices || []).flatMap(device => device.storage ? [{ label: device.name, percent: Math.round(device.storage.usedBytes / device.storage.totalBytes * 100) }] : [])]} />}
    <div className="settings-storage-help"><h3>Refresh & reporting</h3><ul><li>Refresh storage updates the latest available Google data and saved device reports.</li><li>Device capacity sharing is controlled in Guardrail Companion. Website refresh does not start a device scan.</li><li>Choose and confirm a folder in the companion for a read-only scan, then view its results on the device page.</li></ul><div className="inline-links"><Link className="secondary" href="/app/scan">How to scan a folder</Link><Link className="secondary" href="/app/cleanup">Review large connected items</Link></div></div>
  </section>;
}

type WarningPreferences = { enabled: boolean; warning: number; critical: number };
const defaults: WarningPreferences = { enabled: true, warning: 70, critical: 90 };
function valid(value: unknown): value is WarningPreferences {
  if (!value || typeof value !== "object") return false;
  const entry = value as WarningPreferences;
  return typeof entry.enabled === "boolean" && Number.isInteger(entry.warning) && Number.isInteger(entry.critical) && entry.warning >= 1 && entry.critical <= 100 && entry.warning < entry.critical;
}
function StorageWarnings({ owner, usage }: { owner: string; usage: { label: string; percent: number }[] }) {
  const [draft, setDraft] = useState(defaults); const [saved, setSaved] = useState(defaults); const [ready, setReady] = useState(false); const [message, setMessage] = useState("");
  const key = `guardrail.storage-warnings.v1:${owner}`;
  useEffect(() => {
    try { const raw: unknown = JSON.parse(localStorage.getItem(key) || "null"); if (valid(raw)) { setDraft(raw); setSaved(raw); } } catch { /* Use defaults when preferences are unavailable. */ }
    setReady(true);
  }, [key]);
  return <div className="settings-storage-help"><h3>Storage usage warnings</h3><p>On-page warnings only. Settings are saved in this browser for your account and apply separately to Google and each device.</p>{!ready ? <p>Loading warning preferences...</p> : <><form className="settings-form" aria-label="Storage warning preferences" onSubmit={event => {
    event.preventDefault();
    if (!valid(draft)) { setMessage("Use whole percentages from 1 to 100. Warning must be lower than critical."); return; }
    try { localStorage.setItem(key, JSON.stringify(draft)); setSaved(draft); setMessage("Storage warning preferences saved in this browser."); } catch { setMessage("Preferences could not be saved in this browser."); }
  }}><label className="check-row"><input type="checkbox" checked={draft.enabled} onChange={event => { setDraft({ ...draft, enabled: event.target.checked }); setMessage(""); }} />Show storage usage warnings</label><div className="storage-threshold-inputs"><label>Warning threshold (%)<input type="number" min={1} max={99} step={1} required value={draft.warning} onChange={event => { setDraft({ ...draft, warning: event.target.valueAsNumber }); setMessage(""); }} /></label><label>Critical threshold (%)<input type="number" min={2} max={100} step={1} required value={draft.critical} onChange={event => { setDraft({ ...draft, critical: event.target.valueAsNumber }); setMessage(""); }} /></label></div><button className="button small" type="submit">Save warning settings</button>{message && <p className="feedback" role="status">{message}</p>}</form>{saved.enabled && usage.filter(source => source.percent >= saved.warning).map(source => <p className="feedback" role="status" key={source.label}><b>{source.percent >= saved.critical ? "Critical usage" : "Storage warning"}: {source.label}</b> · {source.percent}% of reported capacity used.</p>)}{!usage.length && <p className="source-note">Usage warnings will appear after a source reports real storage figures.</p>}</>}</div>;
}
