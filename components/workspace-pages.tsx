"use client";
import { RealWorkspacePage } from "./real-workspace";
import { AssistantPage } from "./assistant-page";
import { AccountSettings } from "./account-settings";

export function WorkspacePage({ section }: { section: string[] }) {
  if (section[0] === "assistant") return <main className="workspace-page"><AssistantPage /></main>;
  return <main className="workspace-page">
    <RealWorkspacePage section={section} />
    {section[0] === "settings" && <AccountSettings tab={section[1]} />}
  </main>;
}
