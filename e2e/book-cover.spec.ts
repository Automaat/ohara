import { expect, expectNoSourceRequests, test } from './fixtures.js';

test('a book keeps a titled jacket when the cover URL returns no image', async ({
	page,
	request,
	baseURL
}) => {
	const name = 'Książka bez zdjęcia ' + Date.now();
	const title = await request.post('/api/titles', {
		data: { kind: 'book', name, cover_url: new URL('/health', baseURL).href }
	});
	expect(title.ok()).toBe(true);
	const { id } = (await title.json()) as { id: number };
	const edition = await request.post('/api/editions', { data: { title_id: id } });
	expect(edition.ok()).toBe(true);
	const { id: editionID } = (await edition.json()) as { id: number };
	await page.goto('/editions/' + editionID);
	const button = page.getByRole('button', { name: 'Zmień okładkę' });
	await expect(button).toHaveAccessibleDescription('Okładka zastępcza');
	await expect(button.getByText(name, { exact: true })).toBeVisible();
	await page.goto('/titles/' + id);
	await expect(page.locator('.cover.book').first().getByText(name, { exact: true })).toBeVisible();
	await expectNoSourceRequests(request);
});
