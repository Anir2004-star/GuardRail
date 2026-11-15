"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Activity, Bell, Bot, ChevronDown, FileHeart, Home, Laptop, Menu, PanelLeftClose, Search, Settings, Sparkles, Unplug, X } from "lucide-react";
import { useAuthSession } from "./auth-store";
import { leaveClientSession, logoutClientSession } from "@/lib/session-coordinator";
import { SessionNotice } from "./session-manager";

const items = [{ name: "Overview", icon: Home, route: "dashboard" }, { name: "AI Assistant", icon: Bot, route: "assistant" }, { name: "My devices", icon: Laptop, route: "devices" }, { name: "Connections & Devices", icon: Unplug, route: "connections" }, { name: "Cleanup Review", icon: Sparkles, route: "cleanup" }, { name: "Protected Items", icon: FileHeart, route: "protected" }, { name: "Activity", icon: Activity, route: "activity" }, { name: "Settings", icon: Settings, route: "settings" }];
export function AppShell({ children }: { children: React.ReactNode }) {
  const [offline, setOffline] = useState(false); const [open, setOpen] = useState(false); const [collapsed, setCollapsed] = useState(false); const [profileOpen, setProfileOpen] = useState(false);
  const session = useAuthSession(state => state.session); const status = useAuthSession(state => state.status);
  const name = session?.user.name || session?.user.email || "Your account";
  const path = usePathname(); const router = useRouter(); const page = path.split("/")[2];
  useEffect(() => {
    const update = () => setOffline(!navigator.onLine); update();
    const keyboard = (event: KeyboardEvent) => { if (event.key === "Escape") { setOpen(false); setProfileOpen(false); } if ((event.ctrlKey || event.metaKey) && event.key === "k") { event.preventDefault(); router.push("/app/search"); } };
    window.addEventListener("online", update); window.addEventListener("offline", update); window.addEventListener("keydown", keyboard);
    return () => { window.removeEventListener("online", update); window.removeEventListener("offline", update); window.removeEventListener("keydown", keyboard); };
  }, [router]);
  return <div className={`app-shell ${collapsed ? "is-collapsed" : ""}`} data-appearance="light">
    {open && <button className="mobile-backdrop" onClick={() => setOpen(false)} aria-label="Close navigation" />}
    <aside className={`app-sidebar ${open ? "open" : ""}`}><div className="sidebar-brand"><Link className="brand inverse" href="/">GUARDRAIL</Link><button className="sidebar-close" onClick={() => setOpen(false)} aria-label="Close navigation"><X /></button></div>
      <nav aria-label="Workspace navigation"><div className="nav-group"><span className="nav-label">WORKSPACE</span>{items.map(({ name: label, icon: Icon, route }) => <Link key={route} className={`app-nav-item ${page === route ? "active" : ""}`} aria-label={label} aria-current={page === route ? "page" : undefined} href={`/app/${route}`} onClick={() => setOpen(false)} title={label}><Icon size={18} /><span>{label}</span></Link>)}</div></nav>
      <div className="profile-area"><button className="sidebar-profile" onClick={() => setProfileOpen(!profileOpen)} aria-expanded={profileOpen}><span className="profile-avatar">{name.slice(0, 2).toUpperCase()}</span><span><b>{name}</b><small>{session ? "Registered account" : status === "restoring" ? "Restoring session..." : "Sign in required"}</small></span><ChevronDown size={14} /></button>{profileOpen && <div className="profile-menu"><Link href="/app/settings/general" onClick={() => setProfileOpen(false)}>Account settings</Link>{session ? <button type="button" onClick={() => { setProfileOpen(false); void logoutClientSession(); }}>Sign out</button> : <Link href="/login" onClick={leaveClientSession}>Sign in</Link>}</div>}</div>
    </aside><div className="app-main"><header className="app-topbar"><div className="topbar-title"><button className="menu-button" onClick={() => setOpen(true)} aria-label="Open navigation"><Menu /></button><button className="desktop-collapse" onClick={() => setCollapsed(!collapsed)} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}><PanelLeftClose size={18} /></button>{page !== "dashboard" && <span>{items.find(item => item.route === page)?.name || "Workspace"}</span>}</div>
      <Link className="global-search" href="/app/search"><Search size={16} /><span>Search connected content</span><kbd>Ctrl K</kbd></Link><div className="topbar-actions"><Link className="secondary" href="/app/connections">Connections</Link><Link className="icon-button" href="/app/notifications" aria-label="Notifications"><Bell size={19} /></Link><Link className="assistant-button" href="/app/assistant"><Bot size={16} /><span>AI Assistant</span></Link></div>
    </header><SessionNotice />{offline && <div className="feedback" role="status">Offline. Account sources cannot be refreshed until your connection returns.</div>}{children}</div>
  </div>;
}
