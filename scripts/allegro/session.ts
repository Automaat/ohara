import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { chromium, type BrowserContext } from 'playwright';
import { scrape, search } from './scraper.ts';

type SearchInput = { query: string; movie: boolean };

const profile = join(homedir(), 'Library', 'Application Support', 'Ohara', 'AllegroEdge');

async function openEdge() {
	if (process.platform !== 'darwin') throw new Error('The Ohara Edge profile requires macOS');
	await mkdir(profile, { recursive: true, mode: 0o700 });
	try {
		return await chromium.launchPersistentContext(profile, {
			channel: 'msedge',
			headless: false,
			viewport: null,
			// Keep the same macOS credential store as an ordinary Edge launch.
			ignoreDefaultArgs: ['--use-mock-keychain', '--password-store=basic']
		});
	} catch (error) {
		if (
			error instanceof Error &&
			/ProcessSingleton|SingletonLock|profile.*in use/i.test(error.message)
		) {
			throw new Error('Close the Ohara Edge window before starting another run', { cause: error });
		}
		throw error;
	}
}

export async function login() {
	const context = await openEdge();
	try {
		const page = context.pages()[0] ?? (await context.newPage());
		await page.goto('https://allegro.pl/login/form', { waitUntil: 'domcontentloaded' });
		console.error('Sign in to Allegro in Edge, then close the login tab.');
		await page.waitForEvent('close', { timeout: 0 });
	} finally {
		await context.close();
	}
}

export function signedInSession(context: BrowserContext) {
	let tab = context.pages().at(0);
	return {
		async find({ query, movie }: SearchInput) {
			tab ??= await context.newPage();
			return search(tab, query, movie, true);
		},
		close: () => context.close()
	};
}

export async function openSession() {
	if (process.platform === 'darwin' && existsSync(profile))
		return signedInSession(await openEdge());
	const browser = await chromium.launch();
	return {
		find: (input: SearchInput) => scrape(browser, input),
		close: () => browser.close()
	};
}
