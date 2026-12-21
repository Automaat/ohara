import { readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';
import { scrape } from './scraper.ts';
import { login, openSession } from './session.ts';
import { wishlistSearches } from './wishlist.ts';

const args = process.argv.slice(2);
const movie = args[0] === '--movie';
if (movie) args.shift();
const loginOnly = !movie && args.length === 1 && args[0] === '--login';
if (
	!args.join(' ').trim() ||
	(movie && args[0] === '--wishlist') ||
	(!loginOnly &&
		args[0].startsWith('--') &&
		(args.length !== 2 || !['--html', '--wishlist'].includes(args[0])))
) {
	throw new Error(
		'Usage: npm run allegro -- [--movie] ("Pulp Fiction Blu-ray" | --html results.html) | --wishlist ohara.json | --login'
	);
}

async function run() {
	if (loginOnly) return login();
	if (args[0] === '--html') {
		const html = await readFile(args[1], 'utf8');
		const browser = await chromium.launch();
		try {
			console.log(JSON.stringify(await scrape(browser, { html, movie }), null, 2));
		} finally {
			await browser.close();
		}
		return;
	}
	const session = await openSession();
	try {
		if (args[0] === '--wishlist') {
			const queries = wishlistSearches(JSON.parse(await readFile(args[1], 'utf8')));
			// Stop the batch at the first refusal, before sending another title.
			for await (const [index, input] of queries.entries()) {
				if (index) await delay(5000);
				const offers = await session.find(input).catch((error: unknown) => {
					console.error(`Stopped at wishlist search ${index + 1} of ${queries.length}.`);
					throw error;
				});
				console.log(JSON.stringify({ query: input.query, offers }));
			}
		} else {
			console.log(JSON.stringify(await session.find({ query: args.join(' '), movie }), null, 2));
		}
	} finally {
		await session.close();
	}
}
try {
	await run();
} catch (error) {
	console.error(error instanceof Error ? error.message : 'Search failed');
	process.exitCode = 1;
}
