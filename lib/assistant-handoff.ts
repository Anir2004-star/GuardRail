// One in-memory draft, bound to the account that created it. Never persisted.
let draft: { owner: string; text: string } | null = null;
export function setAssistantDraft(owner: string, text: string) { draft = { owner, text: text.slice(0, 2000) }; }
export function takeAssistantDraft(owner: string | undefined) { const value = draft; draft = null; return value && value.owner === owner ? value.text : ""; }
