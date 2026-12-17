"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Cloud, LockKeyhole } from "lucide-react";
import { useAuthSession } from "./auth-store";
import { getGoogleStorageQuota, type GoogleStorageQuota } from "@/lib/google-storage-api";
import { logoutClientSession } from "@/lib/session-coordinator";
import { StorageSettings } from "./storage-settings";

const tabs = [{ id: "general", label: "Profile" }, { id: "storage", label: "Storage" }, { id: "security", label: "Security" }, { id: "connections", label: "Connections" }];
const storageRefreshInterval = 60_000;
export function AccountSettings({ tab = "general" }: { tab?: string }) {
  const session = useAuthSession(state => state.session);
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(true);
  const [sources, setSources] = useState<{ owner: string; cloud: GoogleStorageQuota | null; error: string } | null>(null);
  const scope = `${session?.user.id}:${session?.accessToken}`;
  const showStorage = tab === "general" || tab === "storage";
  useEffect(() => {
    if (!session || (!showStorage && tab !== "connections")) return;
    let active = true;
    let inFlight = false;
    let lastStarted = 0;

    async function load(foreground: boolean) {
      if (!session || inFlight) return;
      inFlight = true;
      lastStarted = Date.now();
      if (foreground) setLoading(true);
      const cloud = await getGoogleStorageQuota();
      inFlight = false;
      if (!active || useAuthSession.getState().session?.accessToken !== session.accessToken) return;
      if (cloud.ok && cloud.data.email.toLowerCase() === session.user.email.toLowerCase()) {
        const data = cloud.data;
        setSources(previous => {
          const recent = previous?.owner === scope ? previous.cloud : null;
          const snapshot = !data.snapshot && data.connected && data.problem && recent && data.connectedAt === recent.connectedAt
            ? recent.snapshot : data.snapshot;
          return { owner: scope, cloud: { ...data, snapshot }, error: showStorage ? data.problem ?? "" : "" };
        });
      } else {
        const error = cloud.ok ? "Google account does not match your registered email." : cloud.message;
        setSources(previous => ({ owner: scope, cloud: previous?.owner === scope ? previous.cloud : null, error }));
      }
      setLoading(false);
    }

    function refreshVisible() {
      if (document.visibilityState === "visible" && Date.now() - lastStarted >= storageRefreshInterval) void load(false);
    }

    void load(true);
    if (!showStorage) return () => { active = false; };
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void load(false);
    }, storageRefreshInterval);
    document.addEventListener("visibilitychange", refreshVisible);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshVisible);
    };
  }, [session, scope, tab, attempt, showStorage]);
  if (!session) return null;
  const current = sources?.owner === scope ? sources : null;
  const show = (id: string) => tab === "general" || tab === id;
  return <div className="account-settings-details"><nav className="settings-tabs" aria-label="Account settings sections">{tabs.map(entry => <Link key={entry.id} href={`/app/settings/${entry.id}`} aria-current={tab === entry.id ? "page" : undefined}>{entry.label}</Link>)}</nav>
    {showStorage && <StorageSettings cloud={current?.cloud || null} loading={loading || !current} refresh={() => setAttempt(value => value + 1)} />}
    {show("general") && <section className="work-panel"><h2>Account details</h2><dl className="detail-list"><dt>Display name</dt><dd>{session.user.name || "Not provided"}</dd><dt>Registered email</dt><dd>{session.user.email}</dd></dl><p className="source-note">Use this email to sign in and connect your Google account.</p><div className="inline-links"><Link className="secondary" href="/app/connections">Manage connected account</Link></div></section>}
    {show("security") && <section className="work-panel"><h2><LockKeyhole size={20} /> Security & session</h2><dl className="detail-list"><dt>Session status</dt><dd>Signed in</dd><dt>Signed-in email</dt><dd>{session.user.email}</dd><dt>Staying signed in</dt><dd>Your session renews automatically when possible</dd></dl><p>Reset your password securely or sign out when you are finished using this device.</p><div className="inline-links"><Link className="secondary" href="/forgot-password">Reset password</Link><button className="secondary danger-text" type="button" onClick={() => void logoutClientSession()}>Sign out of this session</button></div></section>}
    {show("connections") && <section className="work-panel"><h2><Cloud size={20} /> Google connection</h2><dl className="detail-list"><dt>Registered email</dt><dd>{session.user.email}</dd><dt>Google access</dt><dd>{!current ? "Checking connection..." : !current.cloud ? "Connection status unavailable" : current.cloud.connected ? "Connected" : "Not connected"}</dd><dt>Connected email</dt><dd>{!current ? "Checking connection..." : !current.cloud ? "Unavailable" : current.cloud.connected ? current.cloud.email : "No connected Google account"}</dd><dt>Available permissions</dt><dd>Gmail metadata and Google Drive metadata, after Google consent</dd></dl><p>Only the same verified email registered with Guardrail can be connected. Google sign-in and Google data access are separate permissions.</p>{current?.cloud?.problem && <p role="alert" className="field-error">{current.cloud.problem}</p>}<Link className="secondary" href="/app/connections">Manage Google connection</Link></section>}
    {current?.error && <p className="field-error" role="alert">{current.error}</p>}
  </div>;
}
