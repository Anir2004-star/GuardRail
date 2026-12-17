"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Cloud, HardDrive, RefreshCcw } from "lucide-react";
import type { GoogleStorageQuota } from "@/lib/google-storage-api";
import { useAuthSession } from "./auth-store";
const size = (value: number | null) => value === null ? "Unavailable" : value >= 1024 ** 3 ? `${(value / 1024 ** 3).toFixed(2)} GiB` : value >= 1024 ** 2 ? `${(value / 1024 ** 2).toFixed(1)} MiB` : `${(value / 1024).toFixed(1)} KiB`;
const time = (value: string) => `${new Date(value).toLocaleString("en-GB", { timeZone: "UTC", dateStyle: "medium", timeStyle: "short" })} UTC`;
const percentageFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
function displayPercent(percent: number) {
  return percent > 0 && percent < 0.01 ? "<0.01%" : `${percentageFormat.format(percent)}%`;
}
export function StorageSettings({ cloud, loading, refresh }: { cloud: GoogleStorageQuota | null; loading: boolean; refresh: () => void }) {
  const owner = useAuthSession(state => state.session?.user.id);
  const report = cloud?.snapshot;
  const percent = report?.quota.limitBytes ? report.quota.usedBytes / report.quota.limitBytes * 100 : null;
  return <section className="work-panel storage-settings"><div className="section-bar"><h2><HardDrive size={20} /> Storage & reports</h2><button className="secondary" disabled={loading} onClick={refresh}><RefreshCcw size={15} />{loading ? "Refreshing storage..." : "Refresh storage"}</button></div>
    <div className="settings-storage-grid"><article><h3><Cloud size={18} /> Google account</h3><span className="badge">{loading ? "Checking..." : cloud?.connected ? "Connected" : cloud ? "Not connected" : "Unavailable"}</span>{report ? <><dl className="detail-list"><dt>Shared storage used</dt><dd>{size(report.quota.usedBytes)}</dd><dt>Storage limit</dt><dd>{size(report.quota.limitBytes)}</dd><dt>Google Drive usage</dt><dd>{size(report.quota.driveBytes)}</dd><dt>Last refreshed</dt><dd>{time(report.fetchedAt)}</dd></dl>{percent !== null && <><progress className="real-quota-progress" max={100} value={Math.min(percent, 100)} aria-label="Google storage percentage" /><p>{displayPercent(percent)} of the reported quota used.</p></>}<p className="source-note">While this page is open and visible, usage refreshes every minute. Google may take time to reflect recent changes.</p></> : <p>{loading ? "Reading storage status..." : cloud?.connected ? "Storage usage is unavailable. Refresh or reconnect your Google account." : "Connect your registered Google email to see actual storage usage."}</p>}<Link className="secondary" href="/app/connections">Manage Google storage connection</Link></article></div>
    {owner && <StorageWarnings key={owner} owner={owner} usage={percent === null ? [] : [{ label: "Google account", percent }]} />}
    <div className="settings-storage-help"><Link className="secondary" href="/app/cleanup">Review large connected items</Link></div>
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
  return <div className="settings-storage-help"><h3>Storage usage warnings</h3><p>On-page warnings only. Settings are saved in this browser for your account and apply to your Google storage.</p>{!ready ? <p>Loading warning preferences...</p> : <><form className="settings-form" aria-label="Storage warning preferences" onSubmit={event => {
    event.preventDefault();
    if (!valid(draft)) { setMessage("Use whole percentages from 1 to 100. Warning must be lower than critical."); return; }
    try { localStorage.setItem(key, JSON.stringify(draft)); setSaved(draft); setMessage("Storage warning preferences saved in this browser."); } catch { setMessage("Preferences could not be saved in this browser."); }
  }}><label className="check-row"><input type="checkbox" checked={draft.enabled} onChange={event => { setDraft({ ...draft, enabled: event.target.checked }); setMessage(""); }} />Show storage usage warnings</label><div className="storage-threshold-inputs"><label>Warning threshold (%)<input type="number" min={1} max={99} step={1} required value={draft.warning} onChange={event => { setDraft({ ...draft, warning: event.target.valueAsNumber }); setMessage(""); }} /></label><label>Critical threshold (%)<input type="number" min={2} max={100} step={1} required value={draft.critical} onChange={event => { setDraft({ ...draft, critical: event.target.valueAsNumber }); setMessage(""); }} /></label></div><button className="button small" type="submit">Save warning settings</button>{message && <p className="feedback" role="status">{message}</p>}</form>{saved.enabled && usage.filter(source => source.percent >= saved.warning).map(source => <p className="feedback" role="status" key={source.label}><b>{source.percent >= saved.critical ? "Critical usage" : "Storage warning"}: {source.label}</b> · {displayPercent(source.percent)} of reported capacity used.</p>)}{!usage.length && <p className="source-note">Usage warnings will appear after a source reports real storage figures.</p>}</>}</div>;
}
