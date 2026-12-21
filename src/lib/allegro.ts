// The general listing accepts the subtitle parameter but ignores it.
export function allegroListingURL(query: string, polishSubtitles: boolean): URL {
	const url = new URL(
		polishSubtitles ? 'https://allegro.pl/kategoria/filmy' : 'https://allegro.pl/listing'
	);
	url.searchParams.set('string', query);
	if (polishSubtitles) url.searchParams.set('jezyk-napisow', 'polski');
	return url;
}
