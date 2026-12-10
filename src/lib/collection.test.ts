import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { purchaseDate } from './polish';
import {
	addTag,
	bookFormat,
	centsToInput,
	collectionSearch,
	copyPayload,
	copyToForm,
	displayName,
	editionPayload,
	editionSummary,
	editionToForm,
	formatFits,
	formatLabels,
	formatOptions,
	formatPLN,
	kindCounts,
	kindLabels,
	isoDate,
	listsOwned,
	loanPayload,
	loanSummary,
	loanToForm,
	marksLine,
	options,
	orderLine,
	returnDay,
	parsePLN,
	readCollectionFilter,
	saleLine,
	seasonName,
	seriesLine,
	seriesNames,
	seriesSummary,
	seriesTotalPayload,
	shelfLine,
	shelfSummary,
	shelved,
	shelvedCount,
	soldCount,
	tagHref,
	tagsInUse,
	titlePayload,
	titleToForm,
	type Edition,
	spentLabel,
	uncopiedLine,
	uncopiedTitles,
	unpricedCount,
	unpricedLabel,
	wishLine,
	withoutCopies,
	type CollectionStatus,
	type CopyForm,
	type CopyPayload,
	type Title,
	type Totals
} from './collection';

describe('money', () => {
	it.each([
		['49,99', 4999],
		['49.9', 4990],
		['49', 4900],
		['1 234,50 zł', 123450],
		['0', 0],
		['', null],
		['  ', null],
		['abc', undefined],
		['1,234', undefined],
		['-5', undefined],
		['1000000', 100000000],
		['1000000,01', undefined]
	])('parsePLN(%j) = %j', (input, cents) => {
		expect(parsePLN(input)).toBe(cents);
	});

	it('formats and round-trips grosze', () => {
		expect(formatPLN(4999).replace(/\s/g, ' ')).toBe('49,99 zł');
		expect(formatPLN(null)).toBe('');
		expect(centsToInput(4990)).toBe('49,90');
		expect(centsToInput(null)).toBe('');
		expect(parsePLN(centsToInput(123456))).toBe(123456);
	});
});

describe('labels', () => {
	it('lists options in key order', () => {
		expect(options(formatLabels)).toEqual([
			{ value: 'dvd', label: 'DVD' },
			{ value: 'bluray', label: 'Blu-ray' },
			{ value: 'uhd', label: '4K UHD' },
			{ value: 'cd', label: 'CD' },
			{ value: 'vinyl', label: 'Winyl' },
			{ value: 'cassette', label: 'Kaseta' },
			{ value: 'audiobook', label: 'Audiobook' },
			{ value: 'ebook', label: 'E-book' }
		]);
	});

	it('takes an audiobook and an ebook as the book formats', () => {
		expect(formatLabels.audiobook).toBe('Audiobook');
		expect(formatLabels.ebook).toBe('E-book');
		expect(bookFormat('audiobook')).toBe('audiobook');
		expect(bookFormat('ebook')).toBe('ebook');
		expect(bookFormat('')).toBeNull();
		expect(bookFormat(null)).toBeNull();
		expect(bookFormat('cd')).toBeNull();
	});

	it('offers each kind its own media', () => {
		expect(formatOptions('movie').map((o) => o.value)).toEqual(['dvd', 'bluray', 'uhd']);
		expect(formatOptions('music').map((o) => o.value)).toEqual(['cd', 'vinyl', 'cassette']);
		expect(formatOptions('book')).toEqual([]);
		expect(formatFits('music', 'vinyl')).toBe(true);
		expect(formatFits('music', 'dvd')).toBe(false);
		expect(formatFits('book', '')).toBe(false);
	});

	it.each([
		[{ name: 'Seksmisja', polish_title: 'Seksmisja', original_title: null }, 'Seksmisja'],
		[{ name: 'Solaris', polish_title: null, original_title: 'Solaris' }, 'Solaris'],
		[{ name: 'Dune', polish_title: 'Diuna', original_title: 'Dune' }, 'Dune (Diuna)'],
		[{ name: 'Diuna', polish_title: null, original_title: 'Dune' }, 'Diuna (Dune)']
	])('displayName %j', (t, want) => {
		expect(displayName(t)).toBe(want);
	});

	it('summarizes editions', () => {
		expect(
			editionSummary({
				format: 'bluray',
				binding: null,
				label: 'Kolekcjonerska',
				packaging: ['steelbook'],
				barcode: '5901234123457'
			})
		).toBe('Blu-ray · Kolekcjonerska · Steelbook · 5901234123457');
		expect(editionSummary({ format: null, binding: 'paperback', label: '', barcode: null })).toBe(
			'Miękka oprawa'
		);
		expect(editionSummary({ format: null, binding: null, label: '', barcode: null })).toBe(
			'Wydanie bez opisu'
		);
		expect(
			editionSummary({
				format: 'audiobook',
				binding: null,
				label: 'Czyta Krzysztof Gosztyła',
				barcode: null
			})
		).toBe('Audiobook · Czyta Krzysztof Gosztyła');
	});

	it.each([
		[1, 'Winyl · czerwony · nakład 500 egz.'],
		[2, 'Winyl · 2 płyty · czerwony · nakład 500 egz.'],
		[5, 'Winyl · 5 płyt · czerwony · nakład 500 egz.']
	])('summarizes a limited vinyl edition of %i discs', (discs, want) => {
		expect(
			editionSummary({
				format: 'vinyl',
				binding: null,
				label: '',
				disc_count: discs,
				limited_to: 500,
				color: 'czerwony',
				barcode: null
			})
		).toBe(want);
	});

	it('summarizes a limited book edition and a multi-disc film', () => {
		expect(
			editionSummary({
				format: null,
				binding: 'hardcover',
				label: '',
				limited_to: 1500,
				barcode: null
			})
		).toBe('Twarda oprawa · nakład 1500 egz.');
		expect(
			editionSummary({
				format: 'bluray',
				binding: null,
				label: 'Kolekcjonerska',
				packaging: ['steelbook'],
				disc_count: 3,
				barcode: null
			})
		).toBe('Blu-ray · 3 płyty · Kolekcjonerska · Steelbook');
	});
});

describe('collection search links', () => {
	it('reads an old wishlist address as no status, since wishes live in Okazje', () => {
		const blank = { kind: '', format: '', status: '', q: '' };
		expect(readCollectionFilter(new URLSearchParams('status=wishlist'))).toEqual(blank);
		expect(readCollectionFilter(new URLSearchParams('kind=book&status=wishlist&q=Lem'))).toEqual({
			...blank,
			kind: 'book',
			q: 'Lem'
		});
	});

	it('restores shareable filters and encodes special characters', () => {
		const filter = {
			kind: 'music',
			format: 'vinyl',
			status: 'owned',
			q: 'Łódź + jazz & blues'
		} as const;
		expect(readCollectionFilter(new URLSearchParams(collectionSearch(filter)))).toEqual(filter);
	});

	it('round-trips a tag with the other filters', () => {
		const filter = {
			kind: 'music',
			format: 'vinyl',
			status: 'owned',
			q: 'jazz',
			tag: 'Do sprzedania & czytania'
		} as const;
		expect(collectionSearch(filter)).toBe(
			'?kind=music&format=vinyl&status=owned&q=jazz&tag=Do+sprzedania+%26+czytania'
		);
		expect(readCollectionFilter(new URLSearchParams(collectionSearch(filter)))).toEqual(filter);
	});

	it('trims a tag as the server reads it and leaves out a blank one', () => {
		const filter = { kind: '', format: '', status: '', q: '', tag: ' Dla dzieci ' } as const;
		expect(collectionSearch(filter)).toBe('?tag=Dla+dzieci');
		expect(readCollectionFilter(new URLSearchParams('tag=%20Dla%20dzieci%20'))).toEqual({
			...filter,
			tag: 'Dla dzieci'
		});
		expect(collectionSearch({ ...filter, tag: '  ' })).toBe('');
		expect(readCollectionFilter(new URLSearchParams('tag=%20%20'))).not.toHaveProperty('tag');
	});

	it('keeps a tag for titles without copies', () => {
		expect(readCollectionFilter(new URLSearchParams('tag=horror&status=none'))).toEqual({
			kind: '',
			format: '',
			status: 'none',
			q: '',
			tag: 'horror'
		});
	});

	it('links a tag to Kolekcja filtered by it', () => {
		expect(tagHref('Dla dzieci & młodzieży')).toBe('/?tag=Dla+dzieci+%26+m%C5%82odzie%C5%BCy');
		expect(readCollectionFilter(new URL(tagHref('horror'), 'https://o.test').searchParams)).toEqual(
			{ kind: '', format: '', status: '', q: '', tag: 'horror' }
		);
	});

	it('ignores unsupported options without dropping the query', () => {
		expect(
			readCollectionFilter(
				new URLSearchParams('kind=constructor&format=bad&status=owned&q=Solaris')
			)
		).toEqual({ kind: '', format: '', status: 'owned', q: 'Solaris' });
	});

	it('keeps the unpriced copies in the address, with kind, format and search', () => {
		const filter = { kind: 'movie', format: 'dvd', status: 'unpriced', q: 'Alien' } as const;
		expect(collectionSearch(filter)).toBe('?kind=movie&format=dvd&status=unpriced&q=Alien');
		expect(readCollectionFilter(new URLSearchParams(collectionSearch(filter)))).toEqual(filter);
	});

	it('keeps the lent copies in the address, as the server reads them, with the other filters', () => {
		const filter = { kind: 'book', format: '', status: 'owned', q: 'Lem', loaned: true } as const;
		expect(collectionSearch(filter)).toBe('?kind=book&status=owned&loaned=1&q=Lem');
		expect(readCollectionFilter(new URLSearchParams(collectionSearch(filter)))).toEqual(filter);
		expect(collectionSearch({ ...filter, loaned: false })).toBe('?kind=book&status=owned&q=Lem');
		expect(readCollectionFilter(new URLSearchParams('loaned=true'))).toEqual({
			kind: '',
			format: '',
			status: '',
			q: ''
		});
	});

	it('keeps "Do nadrobienia" in the address, as the server reads it, with the other filters', () => {
		const filter = { kind: 'book', format: '', status: '', q: 'Lem', unfinished: true } as const;
		expect(collectionSearch(filter)).toBe('?kind=book&unfinished=1&q=Lem');
		expect(readCollectionFilter(new URLSearchParams(collectionSearch(filter)))).toEqual(filter);
		const lent = { ...filter, status: 'owned', loaned: true } as const;
		expect(collectionSearch(lent)).toBe('?kind=book&status=owned&loaned=1&unfinished=1&q=Lem');
		expect(readCollectionFilter(new URLSearchParams(collectionSearch(lent)))).toEqual(lent);
		expect(collectionSearch({ ...filter, unfinished: false })).toBe('?kind=book&q=Lem');
		expect(readCollectionFilter(new URLSearchParams('status=unpriced&unfinished=1'))).toEqual({
			kind: '',
			format: '',
			status: 'unpriced',
			q: '',
			unfinished: true
		});
		for (const off of [
			'unfinished=true',
			'unfinished=0',
			'status=none&unfinished=1',
			'status=sold&unfinished=1'
		]) {
			expect(readCollectionFilter(new URLSearchParams(off))).not.toHaveProperty('unfinished');
		}
	});

	it('lets "Do nadrobienia" narrow only statuses that list owned copies', () => {
		expect(['', 'owned', 'unpriced'].every((s) => listsOwned(s as CollectionStatus))).toBe(true);
		expect(['wishlist', 'sold', 'none'].some((s) => listsOwned(s as CollectionStatus))).toBe(false);
	});

	it('drops the loan filter while titles without copies are listed', () => {
		expect(readCollectionFilter(new URLSearchParams('status=none&loaned=1'))).toEqual({
			kind: '',
			format: '',
			status: 'none',
			q: ''
		});
	});

	it('keeps the sold copies in the address, with kind, format and search', () => {
		const filter = { kind: 'movie', format: 'dvd', status: 'sold', q: 'Alien' } as const;
		expect(collectionSearch(filter)).toBe('?kind=movie&format=dvd&status=sold&q=Alien');
		expect(readCollectionFilter(new URLSearchParams(collectionSearch(filter)))).toEqual(filter);
		expect(readCollectionFilter(new URLSearchParams('status=sold'))).toEqual({
			kind: '',
			format: '',
			status: 'sold',
			q: ''
		});
	});

	it('keeps the ordered copies in the address, with kind and search', () => {
		const filter = { kind: 'movie', format: '', status: 'ordered', q: 'diuna' } as const;
		expect(collectionSearch(filter)).toBe('?kind=movie&status=ordered&q=diuna');
		expect(readCollectionFilter(new URLSearchParams(collectionSearch(filter)))).toEqual(filter);
	});

	it('keeps titles without copies in the address, with no format', () => {
		const filter = { kind: 'book', format: '', status: 'none', q: 'Lem' } as const;
		expect(collectionSearch(filter)).toBe('?kind=book&status=none&q=Lem');
		expect(readCollectionFilter(new URLSearchParams(collectionSearch(filter)))).toEqual(filter);
		expect(readCollectionFilter(new URLSearchParams('status=none&format=dvd'))).toEqual({
			kind: '',
			format: '',
			status: 'none',
			q: ''
		});
	});
});

describe('the location in collection links', () => {
	it('round-trips a location with the other filters', () => {
		const filter = {
			kind: 'movie',
			format: 'dvd',
			status: 'owned',
			location: 'Regał 2 & pudło',
			q: 'Alien'
		} as const;
		expect(collectionSearch(filter)).toBe(
			'?kind=movie&format=dvd&status=owned&location=Rega%C5%82+2+%26+pud%C5%82o&q=Alien'
		);
		expect(readCollectionFilter(new URLSearchParams(collectionSearch(filter)))).toEqual(filter);
	});

	it('leaves out a blank location and trims one with spaces', () => {
		const blank = { kind: '', format: '', status: '', location: '  ', q: '' } as const;
		expect(collectionSearch(blank)).toBe('');
		expect(readCollectionFilter(new URLSearchParams('location=%20Rega%C5%82%202%20'))).toEqual({
			kind: '',
			format: '',
			status: '',
			location: 'Regał 2',
			q: ''
		});
		expect(readCollectionFilter(new URLSearchParams('location=%20'))).not.toHaveProperty(
			'location'
		);
	});

	it('drops the location while titles without copies are listed', () => {
		expect(
			readCollectionFilter(new URLSearchParams('status=none&location=Rega%C5%82%202'))
		).not.toHaveProperty('location');
	});
});

const anyFilter = { kind: '', format: '', status: '', q: '' } as const;

/** The copy a form describes, as the server would answer it. */
function copyPayloadOf(form: CopyForm): CopyPayload {
	const parsed = copyPayload(form, 3);
	if (!parsed.ok) throw new Error(parsed.issue.message);
	return parsed.value;
}

describe('the location of a copy', () => {
	const owned = { ...copyToForm(null), location: '  Regał 2 ' };

	it('round-trips through the copy form', () => {
		const form = copyToForm({
			edition_id: 3,
			status: 'owned',
			price_cents: null,
			purchased_on: null,
			shop: '',
			acquired_as: null,
			condition: null,
			notes: '',
			max_price_cents: null,
			location: 'Regał 2'
		});
		expect(form.location).toBe('Regał 2');
		const parsed = copyPayload(form, 3);
		expect(parsed.ok && parsed.value.location).toBe('Regał 2');
	});

	it('is sent trimmed for an owned copy', () => {
		const parsed = copyPayload(owned, 3);
		expect(parsed.ok && parsed.value.location).toBe('Regał 2');
	});

	it('keeps a byte order mark the server keeps, so saving other fields leaves it', () => {
		const form = copyToForm({ ...copyPayloadOf(owned), location: '\ufeffRegał' });
		const parsed = copyPayload({ ...form, notes: 'Nowe' }, 3);
		expect(parsed.ok && parsed.value.location).toBe('\ufeffRegał');
		expect(
			readCollectionFilter(
				new URLSearchParams(collectionSearch({ ...anyFilter, location: '\ufeffRegał' }))
			).location
		).toBe('\ufeffRegał');
	});

	it('is left out when blank or on a wish', () => {
		const blank = copyPayload({ ...owned, location: ' ' }, 3);
		expect(blank.ok && 'location' in blank.value).toBe(false);
		const wish = copyPayload({ ...owned, status: 'wishlist' }, 3);
		expect(wish.ok && 'location' in wish.value).toBe(false);
	});
});

const title: Title = {
	id: 1,
	kind: 'book',
	name: 'Solaris',
	original_title: null,
	polish_title: null,
	year: 1961,
	tmdb_id: null,
	authors: ['Stanisław Lem', 'Ktoś'],
	bn_id: 'b1',
	openlibrary_id: null,
	notes: '',
	tags: [],
	edition_count: 0,
	copy_count: 0,
	created_at: '',
	updated_at: ''
};

describe('titles without copies by tag', () => {
	const catalog: Title[] = [
		{ ...title, id: 1, tags: ['Horror', 'Kult'] },
		{ ...title, id: 2, tags: ['horror'], copy_count: 1 },
		{ ...title, id: 3, kind: 'music', name: 'Kind of Blue', tags: ['Jazz', 'Do sprzedania'] },
		{ ...title, id: 4, name: 'Lód', authors: ['Jacek Dukaj'], tags: ['do SPRZEDANIA'] },
		{ ...title, id: 5, name: 'Rejs' }
	];

	it.each([
		[{ kind: '', q: '', tag: '' }, [1, 3, 4, 5]],
		[{ kind: '', q: '' }, [1, 3, 4, 5]],
		[{ kind: '', q: '', tag: 'HORROR' }, [1]],
		[{ kind: '', q: '', tag: ' do sprzedania ' }, [3, 4]],
		[{ kind: 'book', q: '', tag: 'Do Sprzedania' }, [4]],
		[{ kind: '', q: 'dukaj', tag: 'do sprzedania' }, [4]],
		[{ kind: '', q: '', tag: 'sprzedania' }, []]
	] as const)('narrows to %j', (filter, want) => {
		expect(uncopiedTitles(catalog, filter).map((t) => t.id)).toEqual(want);
	});
});

describe('titles without copies', () => {
	const catalog: Title[] = [
		{ ...title, id: 1 },
		{ ...title, id: 2, name: 'Lalka', authors: ['Bolesław Prus'], copy_count: 1 },
		{
			...title,
			id: 3,
			kind: 'movie',
			name: 'Seksmisja',
			polish_title: null,
			original_title: 'Sexmission',
			authors: [],
			edition_count: 2
		},
		{ ...title, id: 4, kind: 'music', name: 'Kind of Blue', authors: ['Miles Davis'] }
	];
	const ids = (titles: Title[]) => titles.map((t) => t.id);

	it('keeps only titles with no copy', () => {
		expect(ids(withoutCopies(catalog))).toEqual([1, 3, 4]);
	});

	it.each([
		[{ kind: '', q: '' }, [1, 3, 4]],
		[{ kind: 'movie', q: '' }, [3]],
		[{ kind: 'book', q: '' }, [1]],
		[{ kind: '', q: '  LEM ' }, [1]],
		[{ kind: '', q: 'sexmission' }, [3]],
		[{ kind: '', q: 'solaris stanisław' }, [1]],
		[{ kind: '', q: 'prus' }, []],
		[{ kind: 'movie', q: 'miles' }, []]
	] as const)('narrows to %j', (filter, want) => {
		expect(ids(uncopiedTitles(catalog, filter))).toEqual(want);
	});

	it('leaves out titles an owned box set holds', () => {
		const boxed: Title[] = [
			...catalog,
			{ ...title, id: 5, kind: 'movie', name: 'Dwie wieże', authors: [], in_owned_box_set: true },
			{ ...title, id: 6, kind: 'movie', name: 'Powrót króla', authors: [], in_owned_box_set: false }
		];
		expect(ids(withoutCopies(boxed))).toEqual([1, 3, 4, 6]);
		expect(ids(uncopiedTitles(boxed, { kind: 'movie', q: '' }))).toEqual([3, 6]);
		expect(ids(uncopiedTitles(boxed, { kind: '', q: 'wieże' }))).toEqual([]);
	});

	it.each([
		[
			{ kind: 'book', authors: ['Stanisław Lem', 'Ktoś'], edition_count: 0 },
			'Stanisław Lem, Ktoś · Brak wydań'
		],
		[{ kind: 'movie', authors: [], edition_count: 2 }, 'Film · 2 wydania'],
		[{ kind: 'music', authors: ['Miles Davis'], edition_count: 1 }, 'Miles Davis · 1 wydanie']
	] as const)('describes %j as %s', (t, want) => {
		expect(uncopiedLine({ ...t, authors: [...t.authors] })).toBe(want);
	});
});

describe('title form', () => {
	it('round-trips a title', () => {
		const form = titleToForm({ ...title, cover_url: 'https://example.test/title.jpg' });
		expect(form.authors).toBe('Stanisław Lem\nKtoś');
		expect(form.year).toBe('1961');
		const parsed = titlePayload(form);
		expect(parsed.ok && parsed.value).toMatchObject({
			kind: 'book',
			authors: ['Stanisław Lem', 'Ktoś'],
			bn_id: 'b1',
			cover_url: 'https://example.test/title.jpg',
			year: 1961,
			tmdb_id: null
		});
	});

	it('keeps commas inside an author name', () => {
		const parsed = titlePayload(
			titleToForm({ ...title, authors: ['Asimov, Isaac', 'Lem, Stanisław'] })
		);
		expect(parsed.ok && parsed.value.authors).toEqual(['Asimov, Isaac', 'Lem, Stanisław']);
	});

	it('drops book fields from a movie', () => {
		const form = { ...titleToForm(title), kind: 'movie' as const, tmdb_id: '11906' };
		const parsed = titlePayload(form);
		expect(parsed.ok && parsed.value).toMatchObject({
			authors: [],
			bn_id: null,
			openlibrary_id: null,
			tmdb_id: 11906
		});
	});

	it('starts empty with a kind', () => {
		expect(titleToForm(null, 'book')).toMatchObject({ kind: 'book', name: '', authors: '' });
	});

	it('starts with no tags', () => {
		expect(titleToForm(null)).toMatchObject({ tags: [], tag: '' });
	});

	it('round-trips tags and adds the one still typed', () => {
		const form = titleToForm({ ...title, tags: ['Horror', 'Kult'] });
		expect(form.tags).toEqual(['Horror', 'Kult']);
		const kept = titlePayload(form);
		expect(kept.ok && kept.value.tags).toEqual(['Horror', 'Kult']);
		const typed = titlePayload({ ...form, tag: '  Dla dzieci ' });
		expect(typed.ok && typed.value.tags).toEqual(['Horror', 'Kult', 'Dla dzieci']);
		const repeated = titlePayload({ ...form, tag: 'KULT' });
		expect(repeated.ok && repeated.value.tags).toEqual(['Horror', 'Kult']);
		const cleared = titlePayload({ ...form, tags: [] });
		expect(cleared.ok && cleared.value.tags).toEqual([]);
	});

	it('adds a tag once, case aside, and never a blank one', () => {
		expect(addTag(['Horror'], ' kult ')).toEqual(['Horror', 'kult']);
		expect(addTag(['Horror'], 'HORROR')).toEqual(['Horror']);
		expect(addTag(['Horror'], ' ')).toEqual(['Horror']);
		expect(addTag(['ΟΣ'], 'ος')).toEqual(['ΟΣ']);
	});

	it('offers each tag in use once, with the first spelling, by name', () => {
		expect(
			tagsInUse(
				[{ tags: ['Żywe', 'horror'] }, {}, { tags: ['Horror', 'akcja'] }],
				[{ tags: ['Akcja', 'Dla dzieci'] }]
			)
		).toEqual(['akcja', 'Dla dzieci', 'horror', 'Żywe']);
	});

	it.each([
		[{ name: ' ' }, 'name'],
		[{ name: 'x', year: '19x4' }, 'year'],
		[{ name: 'x', kind: 'movie' as const, tmdb_id: 'abc' }, 'tmdb_id']
	])('rejects %j on %s', (patch, field) => {
		const parsed = titlePayload({ ...titleToForm(null), ...patch });
		expect(parsed.ok).toBe(false);
		expect(!parsed.ok && parsed.issue.field).toBe(field);
	});
});

describe('series', () => {
	it('round-trips a title in a series', () => {
		const form = titleToForm({ ...title, series_name: 'Wiedźmin', series_number: 3 });
		expect(form).toMatchObject({ series_name: 'Wiedźmin', series_number: '3' });
		const parsed = titlePayload({ ...form, series_name: '  Wiedźmin ', series_number: ' 4 ' });
		expect(parsed.ok && parsed.value).toMatchObject({ series_name: 'Wiedźmin', series_number: 4 });
	});

	it('sends the series only when the form changed it, so a stale form keeps it', () => {
		const unchanged = titlePayload({ ...titleToForm(title), notes: 'Nowe' });
		expect(unchanged.ok && 'series_name' in unchanged.value).toBe(false);
		expect(unchanged.ok && 'series_number' in unchanged.value).toBe(false);
		const kept = titleToForm({ ...title, series_name: 'Diuna', series_number: 2 });
		const same = titlePayload({ ...kept, series_name: ' Diuna ', series_number: '2' });
		expect(same.ok && 'series_name' in same.value).toBe(false);
		const left = titlePayload({ ...kept, series_name: '', series_number: '' });
		expect(left.ok && left.value).toMatchObject({ series_name: null, series_number: null });
		const renumbered = titlePayload({ ...kept, series_number: '3' });
		expect(renumbered.ok && renumbered.value).toMatchObject({
			series_name: 'Diuna',
			series_number: 3
		});
		const unnumbered = titlePayload({ ...titleToForm(title), series_name: 'Diuna' });
		expect(unnumbered.ok && unnumbered.value).toMatchObject({
			series_name: 'Diuna',
			series_number: null
		});
	});

	it.each([
		[{ series_name: 'Saga', series_number: '0' }, 'series_number'],
		[{ series_name: 'Saga', series_number: '2.5' }, 'series_number'],
		[{ series_name: 'Saga', series_number: '-1' }, 'series_number'],
		[{ series_name: 'Saga', series_number: '10001' }, 'series_number'],
		[{ series_name: ' ', series_number: '2' }, 'series_name']
	])('rejects %j on %s', (patch, field) => {
		const parsed = titlePayload({ ...titleToForm(null), name: 'x', ...patch });
		expect(!parsed.ok && parsed.issue.field).toBe(field);
	});

	it.each([
		[{ series_name: 'Wiedźmin', series_number: 3 }, 'Wiedźmin · tom 3'],
		[{ series_name: 'Wiedźmin', series_number: null }, 'Wiedźmin'],
		[{ series_name: null, series_number: null }, null],
		[{}, null]
	])('places %j as %s', (t, want) => {
		expect(seriesLine(t)).toBe(want);
	});

	it.each([
		[{ title_count: 1, missing_count: 0 }, '1 tytuł'],
		[{ title_count: 4, missing_count: 2 }, '4 tytuły · brakuje 2'],
		[{ title_count: 12, missing_count: 1 }, '12 tytułów · brakuje 1']
	])('sums up %j as %s', (s, want) => {
		expect(seriesSummary(s)).toBe(want);
	});

	it('suggests the series of the title kind only', () => {
		const series = [
			{ kind: 'book' as const, name: 'Wiedźmin' },
			{ kind: 'movie' as const, name: 'Bond' },
			{ kind: 'book' as const, name: 'Diuna' }
		];
		expect(seriesNames(series, 'book')).toEqual(['Wiedźmin', 'Diuna']);
		expect(seriesNames(series, 'music')).toEqual([]);
	});

	it.each([
		['8', { ok: true, value: { total_volumes: 8 } }],
		[' ', { ok: true, value: { total_volumes: null } }],
		['0', { ok: false }],
		['abc', { ok: false }],
		['10001', { ok: false }]
	])('reads a total of %j', (input, want) => {
		expect(seriesTotalPayload(input)).toMatchObject(want);
	});
});

const edition: Edition = {
	id: 3,
	title_id: 1,
	barcode: '5901234123457',
	label: '',
	publisher: 'Best Film',
	year: 2019,
	format: 'bluray',
	pl_subtitles: 'yes',
	pl_voiceover: 'no',
	packaging: ['steelbook'],
	binding: null,
	discogs_release_id: null,
	notes: '',
	copy_count: 0,
	created_at: '',
	updated_at: ''
};

describe('edition form', () => {
	it('round-trips a movie edition', () => {
		const form = editionToForm({ ...edition, cover_url: 'https://example.test/edition.jpg' });
		const parsed = editionPayload(form, 1, 'movie');
		expect(parsed.ok && parsed.value).toMatchObject({
			barcode: '5901234123457',
			format: 'bluray',
			pl_subtitles: 'yes',
			packaging: ['steelbook'],
			binding: null,
			cover_url: 'https://example.test/edition.jpg',
			year: 2019
		});
	});

	it('drops movie fields from a book edition', () => {
		const form = { ...editionToForm(edition), binding: 'hardcover' as const, barcode: ' ' };
		const parsed = editionPayload(form, 2, 'book');
		expect(parsed.ok && parsed.value).toMatchObject({
			title_id: 2,
			barcode: null,
			format: null,
			pl_subtitles: 'unknown',
			pl_voiceover: 'unknown',
			packaging: [],
			binding: 'hardcover'
		});
	});

	it('keeps an audiobook format on a book edition and drops its binding', () => {
		const form = {
			...editionToForm(edition),
			format: 'audiobook' as const,
			binding: 'hardcover' as const
		};
		const parsed = editionPayload(form, 2, 'book');
		expect(parsed.ok && parsed.value).toMatchObject({
			format: 'audiobook',
			binding: null,
			packaging: []
		});
		const film = editionPayload({ ...form, format: 'dvd' }, 2, 'book');
		expect(film.ok && film.value).toMatchObject({ format: null, binding: 'hardcover' });
		const movie = editionPayload(form, 1, 'movie');
		expect(!movie.ok && movie.issue.field).toBe('format');
	});

	it('keeps an ebook format on a book edition, drops its binding and keeps no barcode', () => {
		const form = {
			...editionToForm(edition),
			barcode: '',
			format: 'ebook' as const,
			binding: 'paperback' as const
		};
		const parsed = editionPayload(form, 2, 'book');
		expect(parsed.ok && parsed.value).toMatchObject({
			barcode: null,
			format: 'ebook',
			binding: null
		});
		const movie = editionPayload(form, 1, 'movie');
		expect(!movie.ok && movie.issue.field).toBe('format');
	});

	it('requires a format for movies and a numeric year', () => {
		const noFormat = editionPayload(editionToForm(null), 1, 'movie');
		expect(!noFormat.ok && noFormat.issue.field).toBe('format');
		const badYear = editionPayload({ ...editionToForm(edition), year: 'MMXIX' }, 1, 'movie');
		expect(!badYear.ok && badYear.issue.field).toBe('year');
	});

	it("keeps an album edition's medium and Discogs release only", () => {
		const form = {
			...editionToForm(edition),
			format: 'vinyl' as const,
			discogs_release_id: ' 1873013 ',
			binding: 'hardcover' as const
		};
		expect(editionPayload(form, 4, 'music')).toEqual({
			ok: true,
			value: {
				title_id: 4,
				barcode: '5901234123457',
				label: '',
				publisher: 'Best Film',
				year: 2019,
				format: 'vinyl',
				pl_subtitles: 'unknown',
				pl_voiceover: 'unknown',
				packaging: [],
				binding: null,
				discogs_release_id: 1873013,
				cover_url: '',
				notes: ''
			}
		});
		const movie = editionPayload(form, 4, 'movie');
		expect(!movie.ok && movie.issue.field).toBe('format');
		const asMovie = editionPayload({ ...form, format: 'dvd' }, 4, 'movie');
		expect(asMovie.ok && asMovie.value.discogs_release_id).toBeNull();
	});

	it("keeps an audiobook's format when its run changes", () => {
		const form = { ...editionToForm(edition), format: 'audiobook' as const, limited_to: '500' };
		const parsed = editionPayload(form, 2, 'book');
		expect(parsed.ok && parsed.value).toMatchObject({
			format: 'audiobook',
			binding: null,
			limited_to: 500
		});
		expect(parsed.ok && ('disc_count' in parsed.value || 'color' in parsed.value)).toBe(false);
	});

	it('sends disc count, run and vinyl color only where they apply', () => {
		const form = {
			...editionToForm(edition),
			format: 'vinyl' as const,
			disc_count: ' 2 ',
			limited_to: '500',
			color: ' czerwony '
		};
		const vinyl = editionPayload(form, 4, 'music');
		expect(vinyl.ok && vinyl.value).toMatchObject({
			disc_count: 2,
			limited_to: 500,
			color: 'czerwony'
		});
		const cd = editionPayload({ ...form, format: 'cd' }, 4, 'music');
		expect(cd.ok && cd.value).toMatchObject({ disc_count: 2, limited_to: 500 });
		expect(cd.ok && 'color' in cd.value).toBe(false);
		const film = editionPayload({ ...form, format: 'bluray' }, 1, 'movie');
		expect(film.ok && film.value).toMatchObject({ disc_count: 2, limited_to: 500 });
		expect(film.ok && 'color' in film.value).toBe(false);
		const book = editionPayload(form, 2, 'book');
		expect(book.ok && book.value).toMatchObject({ limited_to: 500 });
		expect(book.ok && ('disc_count' in book.value || 'color' in book.value)).toBe(false);
	});

	it('round-trips edition details and refuses counts out of range', () => {
		const stored = { ...edition, disc_count: 2, limited_to: 1000 };
		expect(editionToForm(stored)).toMatchObject({
			disc_count: '2',
			limited_to: '1000',
			color: ''
		});
		expect(editionToForm(edition)).toMatchObject({ disc_count: '', limited_to: '', color: '' });
		for (const [field, value] of [
			['disc_count', '0'],
			['disc_count', '100'],
			['disc_count', '1,5'],
			['limited_to', '0'],
			['limited_to', '1000001']
		] as const) {
			const parsed = editionPayload({ ...editionToForm(edition), [field]: value }, 1, 'movie');
			expect(!parsed.ok && parsed.issue.field).toBe(field);
		}
	});

	it('requires a music medium and a numeric Discogs release for albums', () => {
		const disc = editionPayload({ ...editionToForm(edition), format: 'bluray' }, 4, 'music');
		expect(!disc.ok && disc.issue.field).toBe('format');
		const badID = editionPayload(
			{ ...editionToForm(edition), format: 'cd', discogs_release_id: 'r1873013' },
			4,
			'music'
		);
		expect(!badID.ok && badID.issue.field).toBe('discogs_release_id');
	});

	it("sends a box set's contents only once the reader changed them", () => {
		const towers = {
			id: 7,
			kind: 'movie' as const,
			name: 'Dwie wieże',
			original_title: null,
			polish_title: null,
			year: 2002
		};
		const hobbit = { ...towers, id: 8, kind: 'book' as const, name: 'Hobbit', year: 1937 };
		const plain = editionPayload(editionToForm(edition), 1, 'movie');
		expect(plain.ok && 'contents' in plain.value).toBe(false);
		const added = editionPayload({ ...editionToForm(edition), contents: [towers] }, 1, 'movie');
		expect(added.ok && added.value.contents).toEqual([7]);
		const form = editionToForm({ ...edition, contents: [towers, hobbit] });
		expect(form.contents).toEqual([towers, hobbit]);
		const untouched = editionPayload({ ...form, notes: 'Steelbook' }, 1, 'movie');
		expect(untouched.ok && 'contents' in untouched.value).toBe(false);
		const reordered = editionPayload({ ...form, contents: [hobbit, towers] }, 1, 'movie');
		expect(reordered.ok && reordered.value.contents).toEqual([8, 7]);
		const emptied = editionPayload({ ...form, contents: [] }, 1, 'movie');
		expect(emptied.ok && emptied.value.contents).toEqual([]);
	});

	it('starts empty', () => {
		expect(editionToForm(null)).toMatchObject({
			format: '',
			pl_subtitles: 'unknown',
			packaging: []
		});
	});
});

describe('copy form', () => {
	it('round-trips an owned copy', () => {
		const form = copyToForm({
			edition_id: 3,
			status: 'owned',
			price_cents: 4999,
			purchased_on: '2026-11-01',
			shop: 'OLX',
			acquired_as: 'used',
			condition: 'good',
			notes: '',
			max_price_cents: null
		});
		expect(form.price).toBe('49,99');
		const parsed = copyPayload(form, 3);
		expect(parsed.ok && parsed.value).toEqual({
			edition_id: 3,
			status: 'owned',
			price_cents: 4999,
			purchased_on: '2026-11-01',
			shop: 'OLX',
			acquired_as: 'used',
			condition: 'good',
			notes: '',
			max_price_cents: null
		});
	});

	it("round-trips an album copy's grades and leaves blank ones out", () => {
		const form = copyToForm({
			edition_id: 3,
			status: 'owned',
			price_cents: null,
			purchased_on: null,
			shop: '',
			acquired_as: null,
			condition: 'good',
			media_grade: 'very_good_plus',
			sleeve_grade: 'no_cover',
			notes: '',
			max_price_cents: null
		});
		expect([form.media_grade, form.sleeve_grade]).toEqual(['very_good_plus', 'no_cover']);
		const graded = copyPayload(form, 3);
		expect(graded.ok && graded.value).toMatchObject({
			condition: 'good',
			media_grade: 'very_good_plus',
			sleeve_grade: 'no_cover'
		});
		const blank = copyPayload({ ...form, media_grade: '', sleeve_grade: '' }, 3);
		expect(blank.ok && 'media_grade' in blank.value).toBe(false);
		expect(blank.ok && 'sleeve_grade' in blank.value).toBe(false);
	});

	it('keeps the maximum price of a wishlist copy only', () => {
		const form = copyToForm({
			edition_id: 3,
			status: 'wishlist',
			price_cents: null,
			purchased_on: null,
			shop: '',
			acquired_as: null,
			condition: null,
			notes: '',
			max_price_cents: 6000
		});
		expect(form.max_price).toBe('60,00');
		const wish = copyPayload(form, 3);
		expect(wish.ok && wish.value.max_price_cents).toBe(6000);
		const owned = copyPayload({ ...form, status: 'owned' }, 3);
		expect(owned.ok && owned.value.max_price_cents).toBeNull();
		const blank = copyPayload({ ...form, max_price: ' ' }, 3);
		expect(blank.ok && blank.value.max_price_cents).toBeNull();
	});

	it('strips price and date from a wishlist copy', () => {
		const form = {
			...copyToForm(null),
			status: 'wishlist' as const,
			price: '10',
			purchased_on: '2026-01-01'
		};
		const parsed = copyPayload(form, 3);
		expect(parsed.ok && parsed.value).toMatchObject({
			price_cents: null,
			purchased_on: null,
			acquired_as: null,
			condition: null
		});
	});

	it('round-trips a wish with a market percent', () => {
		const form = copyToForm({
			edition_id: 3,
			status: 'wishlist',
			price_cents: null,
			purchased_on: null,
			shop: '',
			acquired_as: null,
			condition: null,
			notes: '',
			max_price_cents: null,
			max_market_percent: 70
		});
		expect(form.market_percent).toBe('70');
		const wish = copyPayload(form, 3);
		expect(wish.ok && wish.value.max_market_percent).toBe(70);
		const typed = copyPayload({ ...form, market_percent: ' 80 % ' }, 3);
		expect(typed.ok && typed.value.max_market_percent).toBe(80);
		const blank = copyPayload({ ...form, market_percent: ' ' }, 3);
		expect(blank.ok && 'max_market_percent' in blank.value).toBe(false);
		const owned = copyPayload({ ...form, status: 'owned' }, 3);
		expect(owned.ok && 'max_market_percent' in owned.value).toBe(false);
	});

	it('round-trips a wish of only its edition, off by default', () => {
		expect(copyToForm(null).exact_edition).toBe(false);
		const form = copyToForm({
			edition_id: 3,
			status: 'wishlist',
			price_cents: null,
			purchased_on: null,
			shop: '',
			acquired_as: null,
			condition: null,
			notes: '',
			max_price_cents: null,
			exact_edition: true
		});
		expect(form.exact_edition).toBe(true);
		const wish = copyPayload(form, 3);
		expect(wish.ok && wish.value.exact_edition).toBe(true);
		const any = copyPayload({ ...form, exact_edition: false }, 3);
		expect(any.ok && 'exact_edition' in any.value).toBe(false);
		const owned = copyPayload({ ...form, status: 'owned' }, 3);
		expect(owned.ok && 'exact_edition' in owned.value).toBe(false);
		const sold = copyPayload({ ...form, status: 'sold', sold_on: '2026-05-10' }, 3);
		expect(sold.ok && 'exact_edition' in sold.value).toBe(false);
	});

	it('round-trips a sold copy with its purchase and sale', () => {
		const form = copyToForm({
			edition_id: 3,
			status: 'sold',
			price_cents: 4999,
			purchased_on: '2024-03-01',
			shop: 'Empik',
			acquired_as: 'used',
			condition: 'good',
			notes: '',
			max_price_cents: null,
			sold_on: '2026-05-10',
			sale_price_cents: 3500
		});
		expect(form).toMatchObject({ sold_on: '2026-05-10', sale_price: '35,00', price: '49,99' });
		const parsed = copyPayload(form, 3);
		expect(parsed.ok && parsed.value).toEqual({
			edition_id: 3,
			status: 'sold',
			price_cents: 4999,
			purchased_on: '2024-03-01',
			shop: 'Empik',
			acquired_as: 'used',
			condition: 'good',
			notes: '',
			max_price_cents: null,
			sold_on: '2026-05-10',
			sale_price_cents: 3500
		});
	});

	it('takes a leap day', () => {
		const parsed = copyPayload(
			{ ...copyToForm(null), status: 'sold', purchased_on: '2024-02-29', sold_on: '2028-02-29' },
			3
		);
		expect(parsed.ok && parsed.value).toMatchObject({
			purchased_on: '2024-02-29',
			sold_on: '2028-02-29'
		});
	});

	it('sends a sold copy without a sale price, and no limit of a wish', () => {
		const form = {
			...copyToForm(null),
			status: 'sold' as const,
			sold_on: ' 2026-05-10 ',
			max_price: '60',
			market_percent: '70'
		};
		const parsed = copyPayload(form, 3);
		expect(parsed.ok && parsed.value).toMatchObject({
			sold_on: '2026-05-10',
			max_price_cents: null
		});
		expect(parsed.ok && 'sale_price_cents' in parsed.value).toBe(false);
		expect(parsed.ok && 'max_market_percent' in parsed.value).toBe(false);
	});

	it.each(['owned', 'wishlist'] as const)('drops the sale of a copy set back to %s', (status) => {
		const form = copyToForm({
			edition_id: 3,
			status: 'sold',
			price_cents: null,
			purchased_on: null,
			shop: '',
			acquired_as: null,
			condition: null,
			notes: '',
			max_price_cents: null,
			sold_on: '2026-05-10',
			sale_price_cents: 3500
		});
		const parsed = copyPayload({ ...form, status }, 3);
		expect(parsed.ok && 'sold_on' in parsed.value).toBe(false);
		expect(parsed.ok && 'sale_price_cents' in parsed.value).toBe(false);
	});

	it.each([
		[{ sold_on: '' }, 'sold_on'],
		[{ sold_on: '10.05.2026' }, 'sold_on'],
		[{ sold_on: '2026-02-30' }, 'sold_on'],
		[{ sold_on: '2026-13-01' }, 'sold_on'],
		[{ sold_on: '2026-05-10', purchased_on: '2023-02-29' }, 'purchased_on'],
		[{ sold_on: '2026-05-10', sale_price: 'dużo' }, 'sale_price_cents'],
		[{ sold_on: '2026-05-10', sale_price: '-5' }, 'sale_price_cents'],
		[{ sold_on: '2026-05-10', sale_price: '1000000,01' }, 'sale_price_cents'],
		[{ sold_on: '2026-05-10', price: 'dużo' }, 'price_cents'],
		[{ sold_on: '2026-05-10', purchased_on: '1.03.2024' }, 'purchased_on']
	])('rejects a sold copy with %j on %s', (patch, field) => {
		const parsed = copyPayload({ ...copyToForm(null), status: 'sold', ...patch }, 3);
		expect(!parsed.ok && parsed.issue.field).toBe(field);
	});

	it('round-trips an ordered copy with its order and expected delivery', () => {
		const form = copyToForm({
			edition_id: 3,
			status: 'ordered',
			price_cents: 12999,
			purchased_on: '2026-11-02',
			shop: 'Allegro',
			acquired_as: 'new',
			condition: null,
			notes: '',
			max_price_cents: null,
			expected_on: '2026-12-15'
		});
		expect(form).toMatchObject({ expected_on: '2026-12-15', price: '129,99' });
		const parsed = copyPayload({ ...form, max_price: '60', market_percent: '70' }, 3);
		expect(parsed.ok && parsed.value).toEqual({
			edition_id: 3,
			status: 'ordered',
			price_cents: 12999,
			purchased_on: '2026-11-02',
			shop: 'Allegro',
			acquired_as: 'new',
			condition: null,
			notes: '',
			max_price_cents: null,
			expected_on: '2026-12-15'
		});
	});

	it('sends an ordered copy without an expected delivery or a location', () => {
		const parsed = copyPayload(
			{ ...copyToForm(null), status: 'ordered', expected_on: '  ', location: 'Regał 2' },
			3
		);
		expect(parsed.ok && 'expected_on' in parsed.value).toBe(false);
		expect(parsed.ok && 'location' in parsed.value).toBe(false);
	});

	it('receives an ordered copy: owned, keeping its order, without the delivery day', () => {
		const form = copyToForm({
			edition_id: 3,
			status: 'ordered',
			price_cents: 12999,
			purchased_on: '2026-11-02',
			shop: 'Allegro',
			acquired_as: null,
			condition: null,
			notes: '',
			max_price_cents: null,
			expected_on: '2026-12-15'
		});
		const parsed = copyPayload({ ...form, status: 'owned' }, 3);
		expect(parsed.ok && parsed.value).toMatchObject({
			status: 'owned',
			price_cents: 12999,
			purchased_on: '2026-11-02',
			shop: 'Allegro'
		});
		expect(parsed.ok && 'expected_on' in parsed.value).toBe(false);
	});

	it.each(['15.12.2026', '2026-02-30', 'jutro'])('rejects an expected delivery %j', (day) => {
		const parsed = copyPayload({ ...copyToForm(null), status: 'ordered', expected_on: day }, 3);
		expect(!parsed.ok && parsed.issue.field).toBe('expected_on');
	});

	it.each(['0', '101', '70,5', 'dużo', '-5'])('rejects market percent %j', (percent) => {
		const parsed = copyPayload(
			{ ...copyToForm(null), status: 'wishlist', market_percent: percent },
			3
		);
		expect(!parsed.ok && parsed.issue.field).toBe('max_market_percent');
	});

	it.each([
		[{ price: 'dużo' }, 'price_cents'],
		[{ purchased_on: '1.11.2026' }, 'purchased_on'],
		[{ status: 'wishlist' as const, max_price: 'tanio' }, 'max_price_cents']
	])('rejects %j on %s', (patch, field) => {
		const parsed = copyPayload({ ...copyToForm(null), ...patch }, 3);
		expect(!parsed.ok && parsed.issue.field).toBe(field);
	});
});

describe('spentLabel', () => {
	const base = { copies: 3, owned: 3, wishlist: 0, priced: 3, spent_cents: 12000 };
	it.each([
		{ name: 'every owned copy priced', totals: base, want: /^120,00\s*zł$/ },
		{
			name: 'some without a price',
			totals: { ...base, priced: 1 },
			want: /^120,00\s*zł \(2 bez ceny\)$/
		},
		{
			name: 'none priced',
			totals: { ...base, priced: 0, spent_cents: 0 },
			want: /^0,00\s*zł \(3 bez ceny\)$/
		}
	])('$name', ({ totals, want }) => {
		expect(spentLabel(totals)).toMatch(want);
	});
});

describe('unpriced copies', () => {
	it.each([
		{ owned: 3, priced: 1, want: 2, label: '2 bez ceny' },
		{ owned: 3, priced: 3, want: 0, label: '0 bez ceny' },
		{ owned: 12345, priced: 0, want: 12345, label: /^12\s345 bez ceny$/ }
	])('$owned owned, $priced priced', ({ owned, priced, want, label }) => {
		expect(unpricedCount({ owned, priced })).toBe(want);
		expect(unpricedLabel(want)).toMatch(label);
	});
});

describe('collection header', () => {
	it('counts copies of each kind, including kinds with none', () => {
		const items = [{ kind: 'movie' }, { kind: 'book' }, { kind: 'movie' }] as const;
		expect(kindCounts(items)).toEqual({ movie: 2, book: 1, music: 0 });
		expect(kindCounts([])).toEqual({ movie: 0, book: 0, music: 0 });
	});

	it.each([
		{ owned: 20, want: '20 na półce' },
		{ owned: 0, want: '0 na półce' },
		{ owned: 12345, want: /^12\s345 na półce$/ }
	])('summarizes $owned owned', ({ owned, want }) => {
		expect(shelfSummary({ owned })).toMatch(want);
	});

	it.each([
		{ ordered: 1, want: '20 na półce · 1 zamówiony' },
		{ ordered: 2, want: '20 na półce · 2 zamówione' },
		{ ordered: 5, want: '20 na półce · 5 zamówionych' },
		{ ordered: 0, want: '20 na półce' }
	])('names $ordered copies on order', ({ ordered, want }) => {
		expect(shelfSummary({ owned: 20, ordered })).toBe(want);
	});

	describe('Kolekcja counts no wishes', () => {
		/** 20 on the shelf, 2 on order, 4 wishes and 3 sold copies. */
		const totals: Totals = {
			copies: 29,
			owned: 20,
			ordered: 2,
			wishlist: 4,
			priced: 18,
			spent_cents: 0
		};

		it('leaves wishes out of the summary', () => {
			expect(shelfSummary(totals)).toBe('20 na półce · 2 zamówione');
			expect(shelfSummary({ ...totals, ordered: undefined })).toBe('20 na półce');
		});

		it('counts the copies on the shelf or on order', () => {
			expect(shelvedCount(totals)).toBe(22);
			expect(shelvedCount({ ...totals, ordered: undefined })).toBe(20);
		});

		it('counts the sold copies apart from the wishes', () => {
			expect(soldCount(totals)).toBe(3);
			expect(soldCount({ ...totals, copies: 26 })).toBe(0);
		});

		it('shelves owned and ordered copies only', () => {
			expect(shelved('owned')).toBe(true);
			expect(shelved('ordered')).toBe(true);
			expect(shelved('wishlist')).toBe(false);
			expect(shelved('sold')).toBe(false);
		});
	});
});

describe('shelf tile line', () => {
	const owned = {
		status: 'owned' as const,
		max_price_cents: null,
		authors: ['Stanisław Lem'],
		format: null,
		binding: 'hardcover' as const,
		label: ''
	};

	it.each([
		{ max: 8000, want: /^Lista życzeń · do\u00a080\szł$/ },
		{ max: 7999, want: /^Lista życzeń · do\u00a079,99\szł$/ },
		{ max: 0, want: /^Lista życzeń · do\u00a00\szł$/ },
		{ max: null, want: /^Lista życzeń$/ }
	])('names a wish with limit $max', ({ max, want }) => {
		expect(wishLine(max)).toMatch(want);
		expect(shelfLine({ ...owned, status: 'wishlist', max_price_cents: max })).toMatch(want);
	});

	it.each([
		{ due: '2026-05-09', want: 'Wypożyczony: Ania · po terminie' },
		{ due: '2026-05-10', want: 'Wypożyczony: Ania' },
		{ due: '2026-05-11', want: 'Wypożyczony: Ania' },
		{ due: undefined, want: 'Wypożyczony: Ania' }
	])('names who has a lent copy due on $due, late only after that day', ({ due, want }) => {
		const lent = { ...owned, loan_borrower: 'Ania', loan_due_on: due };
		expect(shelfLine(lent, '2026-05-10')).toBe(want);
	});

	it('takes the reader’s today when none is given', () => {
		expect(shelfLine({ ...owned, loan_borrower: 'Ania', loan_due_on: '2000-01-01' })).toBe(
			'Wypożyczony: Ania · po terminie'
		);
		expect(shelfLine({ ...owned, loan_borrower: 'Ania', loan_due_on: '2999-01-01' })).toBe(
			'Wypożyczony: Ania'
		);
	});

	it.each([
		{ sold: '2026-05-10', cents: 3500, want: /^Sprzedany 10 maj 2026 · 35,00\szł$/ },
		{ sold: '2026-05-10', cents: null, want: /^Sprzedany 10 maj 2026$/ },
		{ sold: '2026-05-10', cents: 0, want: /^Sprzedany 10 maj 2026 · 0,00\szł$/ }
	])('names a sale on $sold for $cents', ({ sold, cents, want }) => {
		expect(saleLine(sold, cents)).toMatch(want);
		expect(shelfLine({ ...owned, status: 'sold', sold_on: sold, sale_price_cents: cents })).toMatch(
			want
		);
	});

	describe('of an ordered copy', () => {
		beforeEach(() => {
			vi.useFakeTimers();
			vi.setSystemTime(new Date(2026, 11, 15, 12, 0));
		});
		afterEach(() => {
			vi.useRealTimers();
		});

		it.each([
			{ when: 'yesterday', expected: '2026-12-14', want: /^Dostawa 14 gru 2026 · po terminie$/ },
			{ when: 'today', expected: '2026-12-15', want: /^Dostawa 15 gru 2026$/ },
			{ when: 'tomorrow', expected: '2026-12-16', want: /^Dostawa 16 gru 2026$/ }
		])('names a delivery due $when', ({ expected, want }) => {
			expect(isoDate(new Date())).toBe('2026-12-15');
			expect(shelfLine({ ...owned, status: 'ordered', expected_on: expected })).toMatch(want);
			expect(orderLine(expected, '2026-12-15')).toMatch(want);
		});

		it('reads Zamówiony without an expected day', () => {
			expect(shelfLine({ ...owned, status: 'ordered', expected_on: null })).toBe('Zamówiony');
			expect(shelfLine({ ...owned, status: 'ordered' })).toBe('Zamówiony');
		});
	});

	it('turns late after the day passes, by the day it is given', () => {
		expect(orderLine('2026-12-15', '2026-12-15')).not.toMatch(/po terminie/);
		expect(orderLine('2026-12-15', '2027-01-01')).toMatch(/· po terminie$/);
		expect(orderLine('2026-12-31', '2027-01-01')).toMatch(/· po terminie$/);
	});

	it('gives an owned copy its creators and edition, without a status', () => {
		expect(shelfLine(owned)).toBe('Stanisław Lem · Twarda oprawa');
		expect(shelfLine({ ...owned, authors: [], format: 'bluray', binding: null })).toBe('Blu-ray');
		expect(shelfLine({ ...owned, authors: undefined, binding: null })).toBe('Wydanie bez opisu');
	});
});

describe('loans', () => {
	it('starts a loan form lent today, with no borrower or due date', () => {
		expect(loanToForm('2026-05-10')).toEqual({ borrower: '', lent_on: '2026-05-10', due_on: '' });
	});

	it.each([
		{
			form: { borrower: '  Ania ', lent_on: '2026-05-10', due_on: '2026-06-01' },
			want: { ok: true, value: { borrower: 'Ania', lent_on: '2026-05-10', due_on: '2026-06-01' } }
		},
		{
			form: { borrower: 'Ania', lent_on: ' ', due_on: '' },
			want: { ok: true, value: { borrower: 'Ania', lent_on: null, due_on: null } }
		},
		{
			form: { borrower: 'Ania', lent_on: '2026-05-10', due_on: '2026-05-10' },
			want: { ok: true, value: { borrower: 'Ania', lent_on: '2026-05-10', due_on: '2026-05-10' } }
		},
		{ form: { borrower: ' ', lent_on: '', due_on: '' }, field: 'borrower' },
		{ form: { borrower: 'Ania', lent_on: '10.05.2026', due_on: '' }, field: 'lent_on' },
		{ form: { borrower: 'Ania', lent_on: '', due_on: 'jutro' }, field: 'due_on' },
		{ form: { borrower: 'Ania', lent_on: '2026-05-10', due_on: '2026-05-09' }, field: 'due_on' }
	])('reads a loan form $form', ({ form, want, field }) => {
		const parsed = loanPayload(form);
		if (want) expect(parsed).toEqual(want);
		else expect(!parsed.ok && parsed.issue.field).toBe(field);
	});

	const loan = { borrower: 'Ania', lent_on: '2026-05-01', due_on: null, returned_on: null };
	const may = (d: number) => purchaseDate(`2026-05-${String(d).padStart(2, '0')}`);
	it.each([
		{ over: {}, want: `Ania · od ${may(1)}` },
		{ over: { due_on: '2026-05-10' }, want: `Ania · od ${may(1)} · termin ${may(10)}` },
		{
			over: { due_on: '2026-05-09' },
			want: `Ania · od ${may(1)} · termin ${may(9)} · po terminie`
		},
		{
			over: { due_on: '2026-05-09', returned_on: '2026-05-20' },
			want: `Ania · ${may(1)} – ${may(20)}`
		}
	])('sums up a loan $over on 10 May', ({ over, want }) => {
		expect(loanSummary({ ...loan, ...over }, '2026-05-10')).toBe(want);
	});
});

describe('return day', () => {
	it.each([
		{ lent: '2026-05-01', today: '2026-05-10', want: '2026-05-10' },
		{ lent: '2026-05-10', today: '2026-05-10', want: '2026-05-10' },
		{ lent: '2026-05-11', today: '2026-05-10', want: '2026-05-11' }
	])('returns a loan from $lent on $today on $want', ({ lent, today, want }) => {
		expect(returnDay(lent, today)).toBe(want);
	});
});

describe('TV seasons', () => {
	it('labels the kind and offers it the film media', () => {
		expect(kindLabels.tv).toBe('Serial');
		expect(options(kindLabels).map((o) => o.label)).toEqual([
			'Film',
			'Książka',
			'Muzyka',
			'Serial'
		]);
		expect(formatOptions('tv')).toEqual([
			{ value: 'dvd', label: 'DVD' },
			{ value: 'bluray', label: 'Blu-ray' },
			{ value: 'uhd', label: '4K UHD' }
		]);
		expect(formatFits('tv', 'uhd')).toBe(true);
		expect(formatFits('tv', 'cd')).toBe(false);
	});

	it('names a season after its show', () => {
		expect(
			displayName({ name: 'Dark', polish_title: 'Dark', original_title: 'Dark', season: 2 })
		).toBe('Dark · sezon 2');
		expect(
			displayName({
				name: 'Rodzina Soprano',
				polish_title: null,
				original_title: 'The Sopranos',
				season: 0
			})
		).toBe('Rodzina Soprano (The Sopranos) · sezon 0');
		expect(seasonName('Seksmisja', undefined)).toBe('Seksmisja');
	});

	it('counts TV copies apart', () => {
		expect(kindCounts([{ kind: 'tv' }, { kind: 'movie' }, { kind: 'tv' }])).toEqual({
			movie: 1,
			book: 0,
			music: 0,
			tv: 2
		});
	});

	it('round-trips a season with the show and the film fields', () => {
		const form = {
			...titleToForm(null, 'tv'),
			name: 'Dark',
			season: '2',
			tmdb_id: '70523',
			authors: 'Ktoś',
			bn_id: 'b1'
		};
		const parsed = titlePayload(form);
		expect(parsed.ok && parsed.value).toMatchObject({
			kind: 'tv',
			season: 2,
			tmdb_id: 70523,
			authors: [],
			bn_id: null
		});
		if (parsed.ok) expect(titleToForm(parsed.value).season).toBe('2');
	});

	it.each([
		['', 'Podaj numer sezonu.'],
		['dwa', 'Sezon to liczba, 0 dla odcinków specjalnych.'],
		['10000', 'Sezon to liczba do 9999.']
	])('refuses season %j', (season, message) => {
		const parsed = titlePayload({ ...titleToForm(null, 'tv'), name: 'Dark', season });
		expect(!parsed.ok && parsed.issue).toEqual({ field: 'season', message });
	});

	it('takes specials and leaves other kinds without a season', () => {
		const specials = titlePayload({ ...titleToForm(null, 'tv'), name: 'Dark', season: '0' });
		expect(specials.ok && specials.value.season).toBe(0);
		const film = titlePayload({ ...titleToForm(null, 'movie'), name: 'Miś', season: '3' });
		expect(film.ok && film.value.season).toBeNull();
	});

	it('keeps the film fields on a TV edition', () => {
		const parsed = editionPayload(
			{ ...editionToForm(null), format: 'bluray', pl_subtitles: 'yes', packaging: ['steelbook'] },
			1,
			'tv'
		);
		expect(parsed.ok && parsed.value).toMatchObject({
			format: 'bluray',
			pl_subtitles: 'yes',
			packaging: ['steelbook'],
			binding: null
		});
		const missing = editionPayload(editionToForm(null), 1, 'tv');
		expect(!missing.ok && missing.issue.field).toBe('format');
	});
});

describe('collector marks', () => {
	const owned: CopyForm = { ...copyToForm(null), price: '', signed: true, copy_number: ' 123 ' };

	it('reads a signed, numbered copy into the form and sends both marks', () => {
		const form = copyToForm({ ...copyPayloadOf(owned), status: 'sold', sold_on: '2026-01-02' });
		expect([form.signed, form.copy_number]).toEqual([true, '123']);
		const parsed = copyPayload(form, 3);
		expect(parsed.ok && parsed.value).toMatchObject({ signed: true, copy_number: 123 });
		const ordered = copyPayload({ ...owned, status: 'ordered' }, 3);
		expect(ordered.ok && ordered.value).toMatchObject({ signed: true, copy_number: 123 });
	});

	it('leaves out marks a copy does not carry', () => {
		const plain = copyPayload({ ...owned, signed: false, copy_number: '' }, 3);
		expect(plain.ok && 'signed' in plain.value).toBe(false);
		expect(plain.ok && 'copy_number' in plain.value).toBe(false);
		const wish = copyPayload({ ...owned, status: 'wishlist' }, 3);
		expect(wish.ok && 'signed' in wish.value).toBe(false);
		expect(wish.ok && 'copy_number' in wish.value).toBe(false);
		expect(copyToForm(null)).toMatchObject({ signed: false, copy_number: '' });
	});

	it.each(['0', '-1', '1,5', 'nr 5', '2147483648'])('refuses copy number %s', (input) => {
		expect(copyPayload({ ...owned, copy_number: input }, 3)).toEqual({
			ok: false,
			issue: { field: 'copy_number', message: 'Numer egzemplarza to liczba całkowita od 1.' }
		});
	});

	it.each([
		{
			c: { signed: true, copy_number: 123 },
			run: 500,
			want: 'Z autografem · Egzemplarz nr 123/500'
		},
		{ c: { copy_number: 123 }, run: null, want: 'Egzemplarz nr 123' },
		{ c: { copy_number: 7 }, run: undefined, want: 'Egzemplarz nr 7' },
		{ c: { signed: true, copy_number: null }, run: 500, want: 'Z autografem' },
		{ c: {}, run: 500, want: '' }
	])('describes $c against run $run', ({ c, run, want }) => {
		expect(marksLine(c, run)).toBe(want);
	});

	it('says a signed copy on the shelf is signed', () => {
		const item = {
			status: 'owned' as const,
			max_price_cents: null,
			authors: ['Stanisław Lem'],
			format: null,
			binding: 'hardcover' as const,
			label: ''
		};
		expect(shelfLine({ ...item, signed: true })).toBe(
			'Stanisław Lem · Twarda oprawa · z autografem'
		);
		expect(shelfLine({ ...item, signed: false })).toBe('Stanisław Lem · Twarda oprawa');
	});
});
