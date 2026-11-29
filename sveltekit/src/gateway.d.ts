// The gateway handlers stay in the root app; type their two entry points here
// so route code is checked without pulling untyped upstream JS into svelte-check.
declare module '@/sse/handlers/chat.js' {
	export function handleChat(request: Request, clientRawRequest?: unknown): Promise<Response>;
}

declare module 'open-sse/translator/index.js' {
	export function initTranslators(): void | Promise<void>;
}
