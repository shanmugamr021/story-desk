// Sends a question from anywhere in a story (an issue, a sync item) into the Story Assistant's Ask mode.
let pending = ''
export function askInChat(text: string) { pending = text; dispatchEvent(new CustomEvent('sd-ask', { detail: text })) }
export function takePendingAsk() { const t = pending; pending = ''; return t }
