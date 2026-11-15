"use client";
import { RealWorkspacePage } from "./real-workspace";
import { AssistantPage } from "./assistant-page";
import { AccountSettings } from "./account-settings";
import { RegisteredDeviceDetailsPage, RegisteredDevicesPage } from "./registered-devices";

export function WorkspacePage({ section }: { section: string[] }) {
  if (section[0] === "assistant") return <main className="workspace-page"><AssistantPage /></main>;
  if (section[0] === "settings") return <main className="workspace-page"><RealWorkspacePage section={section} /><AccountSettings tab={section[1]} />{section[1] === "devices" && <section className="work-panel real-device-panel"><RegisteredDevicesPage embedded /></section>}</main>;
  return <main className="workspace-page">{section[0] === "devices" ? section[1] ? <RegisteredDeviceDetailsPage id={section[1]} key={section[1]} /> : <RegisteredDevicesPage /> : <><RealWorkspacePage section={section} />{(section[0] === "connections" || (section[0] === "settings" && section[1] === "devices")) && <section className="work-panel real-device-panel"><RegisteredDevicesPage embedded /></section>}</>}</main>;
}
