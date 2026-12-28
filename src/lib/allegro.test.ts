import { expect, it } from 'vitest';
import { allegroSearchURL } from './deals';

it('filters only movie links by Polish subtitle language', () => {
	const options = { polishMovieSubtitles: true };
	const movie = new URL(
		allegroSearchURL({ kind: 'movie', name: 'A + B', format: 'bluray' }, options) ?? ''
	);
	expect(movie.pathname).toBe('/kategoria/filmy');
	expect(movie.searchParams.get('string')).toBe('A + B Blu-ray');
	expect(movie.searchParams.get('jezyk-napisow')).toBe('polski');
	for (const kind of ['music', 'book', 'tv'] as const) {
		const wish = { kind, name: 'Solaris', format: null };
		expect(allegroSearchURL(wish, options)).toBe(allegroSearchURL(wish));
	}
});
