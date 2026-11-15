"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Cloud, Laptop, LockKeyhole } from "lucide-react";
import { useAuthSession } from "./auth-store";
import { getGoogleStorage, type GoogleStorage } from "@/lib/google-storage-api";
import { getRegisteredDevices, type RegisteredDevice } from "@/lib/device-api";
import { logoutClientSession } from "@/lib/session-coordinator";
import { StorageSettings } from "./storage-settings";

const tabs = [{ id: "general", label: "Profile" }, { id: "storage", label: "Storage" }, { id: "security", label: "Security" }, { id: "connections", label: "Connections" }, { id: "devices", label: "Devices" }];
export function AccountSettings({ tab = "general" }: { tab?: string }) {
  const session = useAuthSession(state => state.session);
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(true);
  const [sources, setSources] = useState<{ owner: string; cloud: GoogleStorage | null; devices: RegisteredDevice[] | null; error: string[] } | null>(null);
  const scope = `${session?.user.id}:${session?.accessToken}`;
  useEffect(() => {
    if (!session || tab === "security" || tab === "privacy") return;
    let active = true;
    setLoading(true);
    void Promise.all([getGoogleStorage(), getRegisteredDevices()]).then(([cloud, devices]) => {
      if (!active || useAuthSession.getState().session?.accessToken !== session.accessToken) return;
      const matchingCloud = cloud.ok && cloud.data.email.toLowerCase() === session.user.email.toLowerCase() ? cloud.data : null;
      setSources({ owner: scope, cloud: matchingCloud, devices: devices.ok ? devices.data.devices : null, error: [cloud.ok ? "" : cloud.message, devices.ok ? "" : devices.message].filter(Boolean) });
      setLoading(false);
    });
    return () => { active = false; };
  }, [session, scope, tab, attempt]);
  if (!session) return null;
  const current = sources?.owner === scope ? sources : null;
  const show = (id: string) => tab === "general" || tab === id;
  return <div className="account-settings-details"><nav className="settings-tabs" aria-label="Account settings sections">{tabs.map(entry => <Link key={entry.id} href={`/app/settings/${entry.id}`} aria-current={tab === entry.id ? "page" : undefined}>{entry.label}</Link>)}</nav>
    {show("storage") && <StorageSettings cloud={current?.cloud || null} devices={current?.devices || null} loading={loading || !current} refresh={() => setAttempt(value => value + 1)} />}
    {show("general") && <section className="work-panel"><h2>Account details</h2><dl className="detail-list"><dt>Display name</dt><dd>{session.user.name || "Not provided"}</dd><dt>Registered email</dt><dd>{session.user.email}</dd></dl><p className="source-note">Use this email to sign in and connect your Google account.</p><div className="inline-links"><Link className="secondary" href="/app/connections">Manage connected account</Link><Link className="secondary" href="/app/devices">Manage my devices</Link></div></section>}
    {show("security") && <section className="work-panel"><h2><LockKeyhole size={20} /> Security & session</h2><dl className="detail-list"><dt>Session status</dt><dd>Signed in</dd><dt>Signed-in email</dt><dd>{session.user.email}</dd><dt>Staying signed in</dt><dd>Your session renews automatically when possible</dd></dl><p>Reset your password securely or sign out when you are finished using this device.</p><div className="inline-links"><Link className="secondary" href="/forgot-password">Reset password</Link><button className="secondary danger-text" type="button" onClick={() => void logoutClientSession()}>Sign out of this session</button></div></section>}
    {show("connections") && <section className="work-panel"><h2><Cloud size={20} /> Google connection</h2><dl className="detail-list"><dt>Registered email</dt><dd>{session.user.email}</dd><dt>Google access</dt><dd>{!current ? "Checking connection..." : !current.cloud ? "Connection status unavailable" : current.cloud.connected ? "Connected · Read-only metadata" : "Not connected"}</dd><dt>Connected email</dt><dd>{!current ? "Checking connection..." : !current.cloud ? "Unavailable" : current.cloud.connected ? current.cloud.email : "No connected Google account"}</dd><dt>Available permissions</dt><dd>Gmail metadata and Google Drive metadata, after Google consent</dd></dl><p>Only the same verified email registered with Guardrail can be connected. Google sign-in and Google data access are separate permissions.</p>{current?.cloud?.problem && <p role="alert" className="field-error">{current.cloud.problem}</p>}<Link className="secondary" href="/app/connections">Manage Google connection</Link></section>}
    {show("devices") && <section className="work-panel"><h2><Laptop size={20} /> Devices & companion</h2><dl className="detail-list"><dt>Registered devices</dt><dd>{!current ? "Loading..." : current.devices ? current.devices.length : "Unavailable"}</dd><dt>Paired companions</dt><dd>{!current ? "Loading..." : current.devices ? current.devices.filter(device => device.paired).length : "Unavailable"}</dd><dt>Capacity reports received</dt><dd>{!current ? "Loading..." : current.devices ? current.devices.filter(device => !!device.storage).length : "Unavailable"}</dd></dl><p>Device registration saves your device to this account. Pairing connects the Windows companion; folder scanning requires a separate local selection and confirmation.</p><div className="inline-links"><Link className="button small" href="/app/devices">Add or manage devices</Link><Link className="secondary" href="/app/scan">Scanning instructions</Link></div></section>}
    {current?.error.map(error => <p className="field-error" key={error} role="alert">{error}</p>)}
  </div>;
}
