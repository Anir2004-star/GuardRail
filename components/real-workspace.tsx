"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Cloud, FolderSearch, RefreshCcw } from "lucide-react";
import { useAuthSession } from "./auth-store";
import { changeGoogleStorage, getGoogleStorage, type GoogleStorage } from "@/lib/google-storage-api";
import { getRegisteredDevices, type RegisteredDevice } from "@/lib/device-api";
import { CleanupReview } from './cleanup-review';
import { GoogleDriveItemLink } from './google-drive-item-link';
import { AccountOverview } from "./account-overview";

const size = (value: number | null) => value === null ? "Unavailable" : value >= 1024 ** 3 ? `${(value / 1024 ** 3).toFixed(2)} GiB` : value >= 1024 ** 2 ? `${(value / 1024 ** 2).toFixed(1)} MiB` : value >= 1024 ? `${(value / 1024).toFixed(1)} KiB` : `${value} B`;
function date(value: string | null) { return value ? `${new Date(value).toLocaleString("en-GB", { timeZone: "UTC", dateStyle: "medium", timeStyle: "short" })} UTC` : "Unavailable"; }
const headings: Record<string, string> = { dashboard: "Your workspace", connections: "Connections & devices", search: "Your connected content", scan: "Refresh your data", cleanup: "Cleanup Review", proposals: "Cleanup Review", protected: "Protected items", activity: "Activity", notifications: "Notifications", settings: "Your account", assistant: "AI Assistant", organize: "Organize content", restore: "Restore content", execution: "Actions", help: "Help" };
export function RealWorkspacePage({ section = ["dashboard"] }: { section?: string[] }) {
  const page = section[0] || "dashboard";
  const session = useAuthSession(state => state.session);
  const identity = `${session?.user.id}:${session?.accessToken}`;
  const [result, setResult] = useState<{ identity: string; google: GoogleStorage | null; devices: RegisteredDevice[] | null; errors: string[] } | null>(null);
  const [busy, setBusy] = useState(false); const [message, setMessage] = useState(""); const [query, setQuery] = useState("");
  const epoch = useRef(0);
  const needsCloud = ["dashboard", "connections", "search", "scan", "cleanup", "proposals"].includes(page);
  const load = useCallback(async () => {
    const request = ++epoch.current;
    if (!session || !needsCloud) return;
    setBusy(true);
    const [cloud, devices] = await Promise.all([getGoogleStorage(), getRegisteredDevices()]);
    if (request !== epoch.current || useAuthSession.getState().session?.accessToken !== session.accessToken) return;
    const errors = [cloud.ok ? "" : cloud.message, devices.ok ? "" : devices.message].filter(Boolean);
    const google = cloud.ok && cloud.data.email.toLowerCase() === session.user.email.toLowerCase() ? cloud.data : null;
    if (cloud.ok && !google) errors.push("Google account does not match your registered email.");
    setResult({ identity, google, devices: devices.ok ? devices.data.devices : null, errors }); setBusy(false);
  }, [session, identity, needsCloud]);
  useEffect(() => { void load(); return () => { ++epoch.current; }; }, [load]);
  useEffect(() => {
    // Only fixed result codes from our callback become user-facing text.
    const outcome = new URLSearchParams(window.location.search).get("google");
    if (outcome === "wrong-account") setMessage("Choose the same Google email registered with Guardrail.");
    else if (outcome === "failed") setMessage("Google connection was not completed. Check permissions and try again.");
    else if (outcome === "connected") setMessage("Google account connected. Loading your metadata.");
    else if (outcome === "trash-access-granted") setMessage("Google granted Trash access. Open Trash, select your items again, and choose Delete permanently.");
    else if (outcome === "permission-missing") setMessage("Google did not grant the requested Trash permission. Select the permission on the Google consent screen to enable deletion.");
    else if (outcome === "permission-not-saved") setMessage("Google granted permission for this visit but did not make it available for future requests. Your previous connection was kept. Try granting permission again from Trash.");
    else if (outcome === "consent-denied") setMessage("Google consent was canceled. Your existing connection is still available.");
  }, []);
  if (!session) return <section className="work-panel"><h1>Sign in to your account</h1><p>Sign in to see your own account and device data.</p><Link className="button" href="/login">Sign in</Link></section>;
  const current = result?.identity === identity ? result : null;
  const google = current?.google;
  const snapshot = google?.snapshot;
  const cloudItems = snapshot ? [...snapshot.gmail.items.map(item => ({ ...item, provider: "Gmail" })), ...snapshot.drive.items.map(item => ({ ...item, provider: "Google Drive" }))] : [];

  const items = cloudItems.filter(item => `${item.name} ${item.provider}`.toLowerCase().includes(query.toLowerCase())).sort((a, b) => (b.bytes ?? -1) - (a.bytes ?? -1));
  const act = async (action: "connect" | "disconnect") => {
    setBusy(true); setMessage("");
    const owner = identity; const response = await changeGoogleStorage(action);
    if (`${useAuthSession.getState().session?.user.id}:${useAuthSession.getState().session?.accessToken}` !== owner) return;
    setMessage(response.message || (action === "disconnect" ? "Google connection removed from Guardrail." : "Opening Google consent..."));
    if (response.ok && action === "disconnect") { setResult(null); await load(); }
    setBusy(false);
  };
  const connection = <section className="work-panel real-google-panel"><div className="section-bar"><h2><Cloud size={22} aria-hidden="true" /> Google account storage</h2><span className="badge">{google?.connected ? "Connected" : "Not connected"}</span></div><p>{session.user.email}</p>
    {!google?.connected && <><p>Google storage is not connected.</p><p>Connect this same Google email to read storage usage, Gmail subjects and sizes, and Drive file metadata. Email bodies, attachments and file contents are not read.</p></>}
    {snapshot && <><div className="real-quota"><b>{size(snapshot.quota.usedBytes)}</b><span> used{snapshot.quota.limitBytes !== null ? ` of ${size(snapshot.quota.limitBytes)}` : " · quota limit unavailable"}</span></div>{snapshot.quota.limitBytes !== null && snapshot.quota.limitBytes > 0 && <progress className="real-quota-progress" max={snapshot.quota.limitBytes} value={snapshot.quota.usedBytes} aria-label="Google account storage used" />}<p>Drive usage: <b>{size(snapshot.quota.driveBytes)}</b></p><p className="source-note">Google reports one shared quota. Gmail and Photos usage are not separately supplied by this connection; no breakdown is estimated.</p><p className="source-note">Fetched {date(snapshot.fetchedAt)}. Storage figures can lag recent changes.</p></>}
    {google?.problem && <p className="field-error" role="alert">{google.problem}</p>}
    {google && !google.configured && <p className="feedback">Google connection is not available yet. The app administrator must finish the Google API setup.</p>}
    <div className="inline-links"><button className="button" disabled={busy || !google?.configured} onClick={() => void act("connect")}>{google?.connected ? "Reconnect Google account" : "Connect Google account"}</button>{google?.connected && <button className="secondary" disabled={busy} onClick={() => void act("disconnect")}>Disconnect Google</button>}</div>
    {google?.connected && <p className="source-note">Disconnect removes Guardrail’s saved authorization. You can also revoke access in your Google account’s third-party connections.</p>}
  </section>;
  if (page === "dashboard") return <AccountOverview google={google || null} devices={current?.devices || null} busy={busy} errors={current?.errors || []} refresh={() => void load()} connect={() => void act("connect")} message={message} />;
  return <div className="real-workspace">
    <div className="page-heading"><div><span className="eyebrow">YOUR ACCOUNT</span><h1>{headings[page] || "Your account"}</h1><p>{session.user.name || session.user.email} · {session.user.email}</p></div>{needsCloud && <button className="secondary" disabled={busy} onClick={() => void load()}><RefreshCcw size={16} />{busy ? "Loading account data..." : "Refresh account data"}</button>}</div>
    {message && <p role="status" className="feedback">{message}</p>}{current?.errors.map(error => <p key={error} role="alert" className="field-error">{error}</p>)}
    {needsCloud && !current && <p role="status">Loading your account sources...</p>}
    {page === "connections" && connection}
    {["dashboard", "scan"].includes(page) && <>{connection}<section className="work-panel"><div className="section-bar"><h2>Your devices</h2><Link className="secondary" href="/app/devices">My devices</Link></div><p>Only devices registered to {session.user.email} are shown. Capacity and folder scans come from the paired companion.</p>{current?.devices ? current.devices.length ? <div className="real-device-list">{current.devices.map(device => <Link key={device.id} href={`/app/devices/${device.id}`}><b>{device.name}</b><span>{device.paired ? "Paired" : "Registered"}</span><span>{device.storage ? `${size(device.storage.usedBytes)} used of ${size(device.storage.totalBytes)} · Received ${date(device.storage.receivedAt)}` : "No storage report received"}</span></Link>)}</div> : <p>No devices registered to this account yet.</p> : <p>Device data is unavailable.</p>}</section></>}
    {["cleanup", "proposals"].includes(page) && <section className="work-panel"><h2>Cleanup recommendations</h2>{snapshot ? <><CleanupReview key={identity} snapshot={snapshot} refresh={() => void load()} /></> : <><p>{needsCloud && !current ? "Loading your connected data..." : "Connect Google and refresh account data to see suggestions."}</p><Link href="/app/connections" className="secondary">Open connections</Link></>}</section>}
    {page === "search" && <section className="work-panel"><h2>Connected Gmail & Drive items</h2>{!snapshot ? <><p>Connect Google and refresh account data to see real items.</p><Link className="secondary" href="/app/connections">Open connections</Link></> : <><p>Showing up to 50 Gmail messages and 100 recently modified Drive items. {snapshot.gmail.partial || snapshot.drive.partial ? "More items exist; this is partial coverage." : "These are the items returned by Google."}</p><label className="search-field">Search retrieved items<input value={query} onChange={event => setQuery(event.target.value)} placeholder="Name, subject or source" /></label>{items.length ? <div className="data-scroll"><table className="data-table"><thead><tr><th>Name / subject</th><th>Source</th><th>Open</th></tr></thead><tbody>{items.map(item => <tr key={`${item.provider}:${item.id}`}><td>{item.name}</td><td>{item.provider}</td><td>{item.provider === "Google Drive" && <GoogleDriveItemLink item={item} />}</td></tr>)}</tbody></table></div> : <p>No matching items in the retrieved metadata.</p>}</>}</section>}
    {page === "settings" && <section className="work-panel"><h2>Registered profile</h2><dl className="detail-list"><dt>First name</dt><dd>{session.user.firstName || "Not provided"}</dd><dt>Middle name</dt><dd>{session.user.middleName || "Not provided"}</dd><dt>Last name</dt><dd>{session.user.lastName || "Not provided"}</dd><dt>Email</dt><dd>{session.user.email}</dd><dt>Registered</dt><dd>{date(session.user.createdAt)}</dd></dl><p>These details come from your registered account.</p><Link href="/forgot-password" className="secondary">Reset password</Link></section>}
    {page === "assistant" && <section className="work-panel"><h2>AI analysis is not connected.</h2><p>Guardrail does not generate simulated conversations or action plans. You can view real provider metadata and companion reports using the links below.</p><div className="inline-links"><Link className="secondary" href="/app/search">View connected content</Link><Link className="secondary" href="/app/devices">View device reports</Link></div></section>}
    {["protected", "organize", "restore", "execution"].includes(page) && <section className="work-panel"><h2>This action is not available yet</h2><p>The current connections are read only. Protection rules, moving items, cleanup execution and restore are not connected to your providers. No account content has been modified.</p><Link className="secondary" href="/app/search">View connected content</Link></section>}
    {["activity", "notifications"].includes(page) && <section className="work-panel"><h2>{page === "activity" ? "Account activity history is not available yet" : "No notification service is connected"}</h2><p>Guardrail does not display sample events or storage warnings. Check device report timestamps and Google’s fetched time for the latest available data.</p></section>}
    {page === "scan" && <section className="work-panel"><FolderSearch aria-hidden="true" /><h2>Scan a selected laptop folder</h2><p>Open Guardrail Companion, select a local folder, confirm metadata sharing and click Scan and send metadata. Open that device’s details to see results. Website refresh does not start a local folder scan.</p><Link href="/app/devices" className="secondary">Open my devices</Link></section>}
    {page === "help" && <section className="work-panel"><h2>Get started with real data</h2><ol><li>Open Connections and connect the same Google email used for your Guardrail account.</li><li>Approve read-only Gmail and Drive metadata access on Google’s consent screen.</li><li>Refresh account data to view Google quota and retrieved items.</li><li>Register and pair your Windows companion to report laptop capacity or scan a selected folder.</li></ol></section>}
  </div>;
}
