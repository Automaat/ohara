import { setTimeout as delay } from 'node:timers/promises';
import type { TitleDetail, EditionWithCopies, Copy } from '../../src/lib/api.gen.ts';

type ExportTitle = Pick<TitleDetail, 'name' | 'kind' | 'authors' | 'season'> & {
	editions: (Pick<EditionWithCopies, 'format'> & { copies: Pick<Copy, 'status'>[] })[];
};

export function wishlistQueries(titles: ExportTitle[]) {
	const queries = new Set<string>();
	for (const title of titles) {
		for (const edition of title.editions) {
			if (edition.format === 'ebook' || !edition.copies.some((copy) => copy.status === 'wishlist'))
				continue;
			const creator = title.kind === 'music' || title.kind === 'book' ? title.authors?.[0] : null;
			const season = title.kind === 'tv' && title.season != null ? `sezon ${title.season}` : null;
			const format =
				edition.format === 'bluray' ? 'blu-ray' : edition.format === 'uhd' ? '4k' : edition.format;
			const query = [title.name.trim(), creator, season, format].filter(Boolean).join(' ');
			if (title.name.trim()) queries.add(query);
		}
	}
	return [...queries];
}

export function wishlistSearches(titles: ExportTitle[]) {
	return [true, false].flatMap((movie) =>
		wishlistQueries(titles.filter((title) => (title.kind === 'movie') === movie)).map((query) => ({
			query,
			movie
		}))
	);
}

// Only start the next pause when the caller has finished the previous query.
export async function* pacedSearches(queries: ReturnType<typeof wishlistSearches>) {
	for await (const [index, input] of queries.entries()) {
		if (index > 0) {
			const seconds = 60 + Math.floor(Math.random() * 31);
			console.error(
				`Waiting ${seconds}s before wishlist search ${index + 1} of ${queries.length}.`
			);
			await delay(seconds * 1000);
		}
		yield [index, input] as const;
	}
}
