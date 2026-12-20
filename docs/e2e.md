# Smoke suite

Read before changing `e2e/`, `scripts/e2e.sh` or a flow it covers.

Moved from `CLAUDE.md`, whose conventions still apply.

## Frontend

- The smoke suite (`e2e/`, `npm run test:e2e`) drives the production image
  in Chromium at 390 × 844 with touch: a wedge scan, quick confirm and
  "Cofnij", "Dodaj tytuł" by hand, the scan sheet sending no deals or queue
  read, the queue count following a queued scan, its add and undo,
  Kolekcja's filters, which also run at 1440 × 900, and its sort orders
  under active filters, tags from the title form to Kolekcja's filter,
  an album copy's grades (none on a film copy),
  a copy's autograph and number against its edition's run, an album copy
  pushed to the Discogs collection and a release the collection already
  holds,
  a book edition marked as an audiobook or an ebook in its form, on the
  shelf and in the "Nośnik" filter, wishes kept out of Kolekcja and listed in
  Okazje's "Lista życzeń", series from the title form and Kolekcja to the
  series page, cover photo uploads, the collection export, Statystyki with
  its value sections, the insurance report
  with its A4 printout, and the wishlist share link from Okazje with its
  public page, opened in a context without cookies and asking nothing
  outside `/share/`, and the app opened offline, whose "Brak połączenia"
  notice stands at the top of a phone's screen, so every tab, and the
  queue's "Cofnij" under "Połączenie wróciło", still take their taps, and
  stays on screen at 390 × 180.
  `scripts/e2e.sh` builds
  the image (or takes one as its first argument), starts it from
  `e2e/compose.yaml`
  with Postgres, `OHARA_LOOKUP_STUB=true`, `OHARA_MUSICBRAINZ=false` and no
  provider keys, and removes it afterwards. The app turns off external
  book cover lookups. A same-origin URL returning a non-image exercises
  the fallback jacket on the edition and title pages. App and Postgres sit on an
  internal network, so no public provider is reachable; BN and Open
  Library point at the `books` double there (busybox `httpd`), which
  answers every BN search with the recorded one for 9788375780635 and Open
  Library with no match, so a scan of that ISBN puts the book in its BN
  series. Each test also fails on a browser request to another origin and
  checks that `ohara_source_requests_total` stayed 0 for every source but
  those two. The Discogs collection flow
  (`e2e/discogs-collection.spec.ts`) runs instead against `app-discogs` on
  127.0.0.1:8101: the same image with its own database (`ohara_discogs`,
  from `e2e/postgres-init.sql`), a Discogs token and `OHARA_DISCOGS_URL`
  pointing at `scripts/e2e-discogs-double.mjs`, an in-memory Discogs
  double that already holds release 2000002 and cuts off its answer to an add of 2000003. The camera starts only on "Włącz
  aparat" or a remembered choice, so a fresh browser gets no camera prompt.
  Needs `npx playwright install chromium` once.
