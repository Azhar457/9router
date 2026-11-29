import type { RequestHandler } from '@sveltejs/kit';
import { handleChat } from '@/sse/handlers/chat.js';
import { initTranslators } from 'open-sse/translator/index.js';

let initialization: Promise<void> | undefined;

function ensureInitialized(): Promise<void> {
	initialization ??= Promise.resolve(initTranslators()).catch((error) => {
		initialization = undefined;
		throw error;
	});
	return initialization;
}

export const OPTIONS: RequestHandler = async () => {
	return new Response(null, {
		headers: {
			'Access-Control-Allow-Origin': '*',
			'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
			'Access-Control-Allow-Headers': '*'
		}
	});
};

export const POST: RequestHandler = async ({ request }) => {
	await ensureInitialized();
	return await handleChat(request);
};
