import { readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';
import { scrape } from './scraper.ts';
import { wishlistSearches } from './wishlist.ts';

const args = process.argv.slice(2);
const movie = args[0] === '--movie';
if (movie) args.shift();
if (
	!args.join(' ').trim() ||
	(movie && args[0] === '--wishlist') ||
	(args[0].startsWith('--') && (args.length !== 2 || !['--html', '--wishlist'].includes(args[0])))
) {
	throw new Error(
		'Usage: npm run allegro -- [--movie] ("Pulp Fiction Blu-ray" | --html results.html) | --wishlist ohara.json'
	);
}

const browser = await chromium.launch();
try {
	if (args[0] === '--wishlist') {
		const queries = wishlistSearches(JSON.parse(await readFile(args[1], 'utf8')));
		// Stop the batch at the first refusal, before sending another title.
		for await (const [index, input] of queries.entries()) {
			if (index) await delay(5000);
			const offers = await scrape(browser, input);
			console.log(JSON.stringify({ query: input.query, offers }));
		}
	} else {
		const input =
			args[0] === '--html' ? { html: await readFile(args[1], 'utf8') } : { query: args.join(' ') };
		console.log(JSON.stringify(await scrape(browser, { ...input, movie }), null, 2));
	}
} catch (error) {
	console.error(error instanceof Error ? error.message : 'Search failed');
	process.exitCode = 1;
} finally {
	await browser.close();
}
