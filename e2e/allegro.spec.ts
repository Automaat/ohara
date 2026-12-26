import { test, expect } from '@playwright/test';
import { scrape, search } from '../scripts/allegro/scraper';
import { signedInSession } from '../scripts/allegro/session';
import { wishlistQueries, wishlistSearches } from '../scripts/allegro/wishlist';

function card(href: string, extra = '') {
	return `<article>
		<h2><a href="${href}">Pulp Fiction <span>Blu-ray</span></a></h2>
		<dl><dt>Stan</dt><dd>Używany</dd></dl>
		${extra}
		<span aria-label="1&nbsp;099,90&nbsp;zł aktualna cena"></span>
		<span>1 110,00 zł z dostawą</span>
	</article>`;
}

test('uses the same signed-in tab and stops when the login disappears', async ({ page }) => {
	const session = signedInSession(page.context());
	const queries: string[] = [];
	await page.route('**/*', (route) => {
		const query = new URL(route.request().url()).searchParams.get('string') ?? '';
		queries.push(query);
		const account = query === 'expired' ? 'Zaloguj się' : 'Wyloguj się';
		return route.fulfill({
			contentType: 'text/html; charset=utf-8',
			body: `<button>${account}</button>${card('/oferta/123')}`
		});
	});
	await expect(session.find({ query: 'first', movie: false })).resolves.toHaveLength(1);
	await page.evaluate(() => sessionStorage.setItem('test', 'same tab'));
	await expect(session.find({ query: 'second', movie: false })).resolves.toHaveLength(1);
	expect(await page.evaluate(() => sessionStorage.getItem('test'))).toBe('same tab');
	await expect(session.find({ query: 'expired', movie: false })).rejects.toThrow(
		'Cannot confirm Allegro login'
	);
	expect(queries).toEqual(['first', 'second', 'expired']);
});

test('a signed-in search reports a refusal without a guest retry', async ({ page }) => {
	const session = signedInSession(page.context());
	let requests = 0;
	await page.route('**/*', (route) => {
		requests++;
		return route.fulfill({ status: 403, body: 'blocked' });
	});
	await expect(session.find({ query: 'DVD', movie: false })).rejects.toMatchObject({ status: 403 });
	expect(requests).toBe(1);
});

test('movie wishes require a confirmed Polish subtitle filter, even without a format', async ({
	page
}) => {
	const editions = [{ format: null, copies: [{ status: 'wishlist' as const }] }];
	const searches = wishlistSearches([
		{ kind: 'movie', name: 'Solaris', authors: [], editions },
		{ kind: 'book', name: 'Solaris', authors: [], editions }
	]);
	expect(searches).toEqual([
		{ query: 'Solaris', movie: true },
		{ query: 'Solaris', movie: false }
	]);
	const label =
		'<input id="sub" type="checkbox" checked><label for="sub"><span>Język napisów: </span>polski</label>';
	await page.route('**/*', (route) =>
		route.fulfill({
			contentType: 'text/html; charset=utf-8',
			body: label + card('/oferta/13')
		})
	);
	await expect(search(page, 'Solaris', true)).resolves.toMatchObject([{ id: '13' }]);
	const url = new URL(page.url());
	expect(url.pathname).toBe('/kategoria/filmy');
	expect(url.searchParams.get('jezyk-napisow')).toBe('polski');
});

test('a Polish voiceover, another subtitle language or an unchecked filter cannot qualify a film', async ({
	browser
}) => {
	const label =
		'<input id="sub" type="checkbox" checked><label for="sub">Język napisów: polski</label>';
	const html = card('/oferta/42', '<p>LEKTOR PL</p>');
	await expect(scrape(browser, { movie: true, html: label + html })).resolves.toMatchObject([
		{ id: '42' }
	]);
	await Promise.all(
		[
			'',
			label.replace('napisów', 'lektora'),
			label.replace('polski', 'angielski'),
			label.replace(' checked', '')
		].map(async (filter) => {
			await expect(scrape(browser, { movie: true, html: filter + html })).rejects.toThrow(
				'Polish subtitle filter'
			);
		})
	);
});

test('reads one fixed price per offer and keeps the query intact', async ({ page }) => {
	const requests: string[] = [];
	await page.route('**/*', (route) => {
		requests.push(route.request().url());
		return route.fulfill({
			contentType: 'text/html',
			body: [
				card('/produkt/film?offerId=123&tracking=x'),
				card('/oferta/film-123'),
				card('/oferta/456'),
				card('/oferta/789', '<p>LICYTACJA</p>'),
				card('https://example.org/oferta/1234'),
				card('/produkt/film?offerId=123abc')
			].join('')
		});
	});
	const results = await search(page, 'Żółć & 4K + Blu-ray');
	expect(requests).toEqual([
		'https://allegro.pl/listing?string=%C5%BB%C3%B3%C5%82%C4%87+%26+4K+%2B+Blu-ray&order=p'
	]);
	expect(results).toEqual(
		['123', '456'].map((id) => ({
			id,
			url: `https://allegro.pl/oferta/${id}`,
			title: 'Pulp Fiction Blu-ray',
			price_cents: 109990,
			condition: 'used'
		}))
	);
});

test('reads rendered prices and leaves unknown condition unset', async ({ page }) => {
	await page.route('**/*', (route) =>
		route.fulfill({
			contentType: 'text/html; charset=utf-8',
			body: `<main></main><script>
		setTimeout(() => {document.querySelector('main').innerHTML = ${JSON.stringify(card('/oferta/42').replace('Używany', 'Inny'))}}, 50)
		</script>`
		})
	);
	await expect(search(page, 'DVD')).resolves.toMatchObject([{ id: '42', condition: null }]);
});

test('rejects a challenge served as a successful response', async ({ page }) => {
	await page.route('**/*', (route) =>
		route.fulfill({
			contentType: 'text/html; charset=utf-8',
			body: '<iframe src="about:blank#captcha"></iframe>'
		})
	);
	await expect(search(page, 'DVD')).rejects.toMatchObject({ status: 403 });
});

test('saved HTML never runs scripts or substitutes delivery prices', async ({ browser }) => {
	const html = card('/oferta/23').replace('Używany', 'Nowy').replace('1&nbsp;099,90', '12,09');
	const results = await scrape(browser, { html: `<script>document.write("x")</script>${html}` });
	expect(results).toMatchObject([{ id: '23', price_cents: 1209, condition: 'new' }]);
	await expect(
		scrape(browser, { html: html.replace('aktualna cena', 'cena z dostawą') })
	).rejects.toThrow('Unrecognized');
});

test('an empty result or auctions alone differ from an unreadable page', async ({ browser }) => {
	await Promise.all(
		['<h2>Brak wyników dla foo</h2>', card('/oferta/1', '<p>Licytacja</p>')].map(async (html) => {
			expect(await scrape(browser, { html })).toEqual([]);
		})
	);
	await expect(scrape(browser, { html: '<body>blocked</body>' })).rejects.toThrow('Unrecognized');
});

test('only distinct physical wishes from an Ohara export generate searches', () => {
	const wishes = [{ status: 'wishlist' }] as const;
	expect(
		wishlistQueries([
			{
				kind: 'movie',
				name: 'Pulp Fiction',
				authors: [],
				editions: [
					{ format: 'dvd', copies: [{ status: 'owned' }] },
					{ format: 'bluray', copies: [...wishes, ...wishes] },
					{ format: 'bluray', copies: [...wishes] },
					{ format: 'uhd', copies: [...wishes] }
				]
			},
			{
				kind: 'book',
				name: 'Solaris',
				authors: ['Stanisław Lem'],
				editions: [
					{ format: 'ebook', copies: [...wishes] },
					{ format: null, copies: [...wishes] }
				]
			}
		])
	).toEqual(['Pulp Fiction blu-ray', 'Pulp Fiction 4k', 'Solaris Stanisław Lem']);
});

for (const status of [403, 429]) {
	test(`propagates HTTP ${status} without retrying`, async ({ page }) => {
		let requests = 0;
		await page.route('**/*', (route) => {
			requests++;
			return route.fulfill({ status, body: 'blocked' });
		});
		await expect(search(page, 'DVD')).rejects.toMatchObject({ status });
		expect(requests).toBe(1);
	});
}
