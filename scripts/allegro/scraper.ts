import { errors, type Browser, type Page } from 'playwright';
import { allegroListingURL } from '../../src/lib/allegro.ts';

export class Refusal extends Error {
	status: number;
	constructor(status: number) {
		super(`Allegro refused the search (HTTP ${status})`);
		this.status = status;
	}
}

// Runs in the page. Saved HTML is parsed in an inert document.
function extract({ html, movie }: { html?: string; movie: boolean }) {
	const root = html === undefined ? document : new DOMParser().parseFromString(html, 'text/html');
	const text = (node: Element | null) => node?.textContent?.replace(/\s+/gu, ' ').trim() ?? '';
	if (
		movie &&
		![...root.querySelectorAll<HTMLInputElement>('input[type=checkbox]:checked')].some((input) =>
			[...(input.labels ?? [])].some((label) => /^język napisów\s*:\s*polski$/iu.test(text(label)))
		)
	) {
		throw new Error('Allegro did not confirm the Polish subtitle filter');
	}
	const offers = new Map<
		string,
		{
			id: string;
			url: string;
			title: string;
			price_cents: number;
			condition: string | null;
		}
	>();
	let auctions = 0;
	const cards = root.querySelectorAll('article');
	for (const card of cards) {
		const link = card.querySelector('h2 a[href], h3 a[href]');
		const title = text(link);
		const href = link?.getAttribute('href');
		if (!title || !href || !URL.canParse(href, 'https://allegro.pl')) continue;
		const url = new URL(href, 'https://allegro.pl');
		if (url.origin !== 'https://allegro.pl') continue;
		const id = url.pathname.startsWith('/produkt/')
			? url.searchParams.get('offerId')
			: url.pathname.match(/^\/oferta\/(?:[^/]+-)?(\d+)\/?$/)?.[1];
		if (!id || !/^[1-9]\d{0,18}$/.test(id)) continue;
		if (
			[...card.querySelectorAll('p,span')].some((el) => /^licytacja$|licytuj[ąe]/iu.test(text(el)))
		) {
			auctions++;
			continue;
		}
		const label = card.querySelector('[aria-label*="aktualna cena" i]')?.getAttribute('aria-label');
		const price = label?.match(/^\s*(\d{1,3}(?:\s\d{3})*|\d+),(\d{2})\s*zł\s+aktualna cena\s*$/iu);
		if (!price) continue;
		const cents = Number(price[1].replace(/\s/g, '') + price[2]);
		if (!Number.isSafeInteger(cents) || cents < 1 || cents > 100_000_000) continue;
		const state = [...card.querySelectorAll('dt')].find((el) => /^stan:?$/i.test(text(el)));
		const value = text(state?.nextElementSibling ?? null).toLowerCase();
		const condition = value === 'nowy' ? 'new' : value === 'używany' ? 'used' : null;
		if (!offers.has(id))
			offers.set(id, {
				id,
				url: `https://allegro.pl/oferta/${id}`,
				title,
				price_cents: cents,
				condition
			});
	}
	if (!offers.size && !(auctions && auctions === cards.length)) {
		const empty =
			/^(?:nie znaleźliśmy (?:żadnych )?(?:ofert|wyników|produktów)|brak wyników dla)/iu;
		if (
			!cards.length &&
			[...root.querySelectorAll('h1, h2, [role="heading"]')].some((el) => empty.test(text(el)))
		)
			return [];
		throw new Error('Unrecognized Allegro results page');
	}
	return [...offers.values()];
}

export async function search(page: Page, query: string, movie = false, requireLogin = false) {
	const url = allegroListingURL(query, movie);
	url.searchParams.set('order', 'p');
	const response = await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 15000 });
	if (!response) throw new Error('Missing Allegro response');
	const status = response.status();
	if (status === 403 || status === 429) throw new Refusal(status);
	if (!response.ok()) throw new Error(`Allegro HTTP ${status}`);
	if (new URL(page.url()).origin !== url.origin) throw new Error('Unexpected Allegro redirect');
	const challenge = 'iframe[src*="captcha" i]';
	try {
		await page
			.locator(`article [aria-label*="aktualna cena" i], ${challenge}`)
			.first()
			.waitFor({ state: 'attached', timeout: 5000 });
	} catch (error) {
		if (!(error instanceof errors.TimeoutError)) throw error;
	}
	if (await page.locator(challenge).count()) throw new Refusal(403);
	if (requireLogin && !(await page.getByText(/^Wyloguj się$/i).count())) {
		throw new Error('Cannot confirm Allegro login. Run npm run allegro -- --login');
	}
	// Chromium guesses a legacy encoding when a UTF-8 response omits its charset.
	if (await page.evaluate(() => document.characterSet !== 'UTF-8')) {
		const html = new TextDecoder('utf-8', { fatal: true }).decode(await response.body());
		return page.evaluate(extract, { html, movie });
	}
	return page.evaluate(extract, { movie });
}

export async function scrape(
	browser: Browser,
	input: ({ query: string } | { html: string }) & { movie?: boolean }
) {
	const context = await browser.newContext({ locale: 'pl-PL', serviceWorkers: 'block' });
	try {
		const page = await context.newPage();
		if ('html' in input) {
			await context.setOffline(true);
			return await page.evaluate(extract, { html: input.html, movie: !!input.movie });
		}
		return await search(page, input.query, input.movie);
	} finally {
		await context.close();
	}
}
