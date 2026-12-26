# Deals

The wishlist deal hunter. Read before changing deal sources, matching,
alerts, dismissals, Telegram, pacing or canaries. Outside-source metrics and
`fetch.Do` are in [lookup.md](lookup.md).

Moved from `CLAUDE.md`, whose conventions still apply.

## Local Allegro scraper

The standalone Playwright command reads the first results page, ordered by
price. It uses the project's Node and Playwright versions. Run `npm ci`
and `npx playwright install chromium` once.

On macOS, run `npm run allegro -- --login` to open Microsoft Edge with
Ohara's dedicated local profile in
`~/Library/Application Support/Ohara/AllegroEdge`. Sign in to Allegro and
close the tab. Keep this profile out of source control and backups shared
with other users. Only one process can open it at a time.

Live searches automatically use that profile when present. A batch uses
one visible Edge tab. Each result page must contain the Polish sign-out
control. If the session expires, use `--login` again. A refusal (403, 429
or a CAPTCHA) stops the run, even while signed in. The command reports
the failed search number on stderr. It never retries with a guest session.
Without that profile, searches use headless Chromium. Saved HTML always
uses an isolated offline context.

```sh
npm run --silent allegro -- --movie "Pulp Fiction Blu-ray"
npm run --silent allegro -- --wishlist ohara-2026-12-20.json
npm run --silent allegro -- --movie --html results.html
```

The wishlist input is the JSON download from Kolekcja → Eksportuj kolekcję.
The scraper sends only distinct search phrases for wished physical copies
and audiobooks to Allegro. The first search starts immediately. Before
each subsequent search the command picks a fresh delay of 60 to 90 seconds
and prints it to stderr. Each successful query prints one JSON line with
the query and its offers. A failure stops the batch with a nonzero exit
code. Earlier lines remain usable.

Every movie wish uses the Filmy category and requires the checked
“Język napisów: polski” filter. The general listing ignores the same
query parameter. A missing filter stops the search, even if a title
mentions a Polish voiceover. For a single phrase or saved page, pass
`--movie` to apply the same check. Omit it for other media.

Allegro can refuse Chromium with HTTP 403. To read results offline, save
the rendered results page in a browser as HTML and pass it to `--html`.
This mode uses an offline browser context and parses the file without
executing its scripts. A single query or HTML file prints a JSON array.
Each item has an offer ID, canonical link, title, price in grosze without
delivery, and condition (`new`, `used`, or null). Auctions are skipped.
Grouped products contribute only the offer linked by the visible card.
Results are candidates and can include other editions. The command does
not write to the collection, send Telegram alerts or run on a schedule.

## Backend

- The hunter never searches for an ebook wish (format `ebook`): it is
  left out of the wants and the searched wish count, and a wish edited to
  an ebook drops its matched listings and pending alerts.
- Deal sources implement `deals.Source`. Matching folds every Latin
  letter with a diacritic to its base letter ("Bjork" for "Björk") in
  names, listing titles and phrases; search queries keep the want's
  spelling. A want's names are its Polish title, original title and
  name; a Polish book edition (`deals.PolishBookEdition`: an ISBN-13
  starting `97883`, or no barcode)
  drops the original title, which names foreign editions, from both its
  matching and its queries, in hunts and valuations alike. A run
  matches listing titles to wishlist copies (all title
  words; a name of words of at most two letters ("M", "Up", "It") only
  where it stands as the title: at the start, after a separator, a media
  word or the author (in any case), and before the end, a separator, a
  media word, a release year or the author, or anything right after the
  author, and a lone letter before a space ("M Fritz Lang"); the
  edition's format for movies, the author's surname in any case for
  books ("Andrzeja Sapkowskiego", "Lalka Prusa") and, for an audiobook
  only, a word naming one ("audiobook", "audiobooka", "audiobuk",
  "audioksiążka", not after "bez", "brak" or "nie", and more often than the
  want's own name or author does; a print book skips such listings, and
  an audiobook's queries add "audiobook"), the artist's words
  and a fitting medium for
  albums, where a listing naming no medium counts as a CD, minus the
  editable reject phrases a want's own name or artist does not contain),
  skips lots of several titles: a count of titles ("3 filmy", "20 szt.",
  "kolekcja filmów") unless a want's name makes it a set ("Trylogia"),
  and, before the wanted name, a set word ("zestaw", "pakiet", "komplet")
  or five discs or volumes or more ("5 płyt", "8 tomów"); past the name
  those describe one title's edition ("6 płyt CD"), and one title on a
  few discs ("2 płyty", "5xDVD") still matches,
  skips a want for a listing that names another title of its kind
  (wished, owned or neither) more specifically: one phrase, past media
  words and disc counts, holding every word of a want's name it carries
  and more ("Alien: Covenant" for an "Alien" want; a short name counts
  its single letters, "X-Men" for an "X" want), stores
  each listing once in `price_observation` (`source`, `external_id`) and
  queues one `deal_alert` per listing at or below the copy's
  `max_price_cents` or its `max_market_percent` (1 to 100) of the
  title and format's used market price, when either holds; a listing seen again keeps its row, takes the new
  price and `last_seen_at`, and alerts if it has no alert yet. Alerts are retried up to 5 times within a week.
  An answer that contradicts a stored listing keeps its stored price,
  but takes its unsent alert to none (`Store.Unmatch`), so the alert
  never goes out at that price, even in a later run that no answer
  carries the listing. An answer contradicts it when it holds the
  listing under a title that matches no wish (a Blu-ray listing renamed
  "4K UHD"), the canary's answer included, or without a price, also
  next to the listing under a matching title with a price; that record
  is not stored, so a sent alert stays sent. `Store.Unmatch` takes the
  listing's row as `Store.SendAlert` does, so a message already on its
  way goes out first. An answer that matches the listing again within a
  wish's limit queues it for that wish at the new price.
  A hunt or valuation that matches a stored listing to another title (its
  edition's) moves it to that title and the matched edition and sets
  `moved_at`; a valuation match drops the wish it was recorded for. Its
  unsent alert for a wish of another title moves to the new wish, or to
  none (the deals view then shows no alert), so the old wish never gets
  it; a sent alert stays, and the deals view no longer shows the listing
  under the old title's wish. Each run reads the database time with its
  wishlist or holdings and titles; a listing keeps in `assigned_as_of` the
  newest such time of a run that matched it to its current title. A run
  that read its data before that does not move the listing (it matched
  from older data) and queues no alert for a wish of another title than
  the listing's. Another edition of the same title keeps the
  stored one.
  An album title that repeats its artist needs a distinct album alias
  in the listing (such as "Space Oddity" in "David Bowie aka Space Oddity")
  or a Discogs inventory release ID matching the edition. Deal searches
  use distinct aliases when available. The app verifies stored matches
  before showing them in the matched, under-limit or sent lists and before
  sending queued alerts. It keeps the observations, dismissals and alert history.
  A wish with "Tylko to wydanie" (`copy.exact_edition`, wishes only, off
  by default, cleared when the copy becomes owned) of a movie or book
  also needs the listing to name each detail its edition has: every
  packaging (steelbook, slipcover or "obwoluta", digipak, mediabook), a
  `yes` Polish voice-over ("lektor", "dubbing") or subtitles ("napisy"),
  and a hardcover ("twarda oprawa") or paperback ("miękka okładka",
  "broszurowa") binding (`deals.editionNamed`); `no`, `unknown` and an
  `other` binding need nothing, and a mention after "bez" or "brak"
  ("bez lektora", "brak polskich napisów") names nothing. Each stored
  listing keeps the details its title names (`edition_details`, null
  before migration 0035, naming none), so a wish turned exact later
  stops alerting on its stored listings and the wished deals lists
  (matched, "Pod limitem", "Wysłane", the badge) drop them. The wish form
  and the quick confirm's wish (Okazje's "Dodaj pozycję" too) offer it,
  except for albums. Albums and the valuation ignore it.
  A sent alert stores the price it named (`deal_alert.alerted_price_cents`);
  a later price under it, within the limit, queues the same row again and
  its message names the earlier price ("było …"). An alert still waiting
  goes out at the current price; one that gave up or expired is queued
  again only under the lowest price it was queued or tried at
  (`queued_price_cents`). An unsent alert whose wish is gone moves to the
  wish that now matches, keeping its attempts and age. Alerts sent before
  migration 0016 have no stored price and never repeat.
  Okazje's "Ignoruj" (`POST /api/deals/{id}/dismissal`, undone by `DELETE`,
  both 204 when repeated, 404 for an id no OLX, BlueDVD, Winylownia, Świat Książki, Pepper or Tezeusz listing has) sets
  the listing's `dismissed_at`, for every wish it matches: it leaves every
  deals list and the badge, its unsent alert is never sent and a run that
  sees it again keeps it dismissed and queues no alert. The hunter sends
  each alert holding the listing's row from its last check until the
  outcome is stored (`Store.SendAlert`), so a dismissal waits for a
  message already on its way. The observation, its alert and its price
  for the valuation stay. The page's toasts (`src/lib/deal-dismissals.svelte.ts`)
  offer "Cofnij", or "Spróbuj ponownie" after a failed request, and are
  taken back when the page goes away.
  Every Telegram alert carries inline "Ignoruj" and "Kupione" buttons
  (callback data `ignore:<observation id>` and
  `bought:<observation id>:<copy id>`, the wish the message was sent
  for, even after its alert moves to another wish). A "Kupione" press
  (`Store.BuyPress`) turns that wish into an owned copy, with no
  confirmation: the listing's price, bought today in Poland, the source's
  label as the shop, new or used from the listing (the wish's own value
  when it says nothing), both limits cleared; the copy keeps its id,
  edition, condition and notes and the listing is dismissed. The message
  then gets a "Kupione" line (its text cut short with "…" when the line
  would pass Telegram's 4096 characters) and loses its buttons. A button
  buys once, and only on a press's first delivery: every "Kupione" press
  is recorded in `telegram_press`, refused ones too, and every purchase in
  `telegram_purchase` (listing and wish), so a press sent again or pressed
  again only reads the state. A copy already owned whose listing is
  dismissed is answered "Już zapisano jako kupione" and its message is
  edited again, so a message whose edits failed is fixed by the next
  press; a purchase the collector changed back ("Ten zakup był już
  zapisany") or a wish no longer on the wishlist changes nothing and is
  only answered. With Telegram configured, the hunter's
  `TelegramPoller` long-polls `getUpdates` (no webhook: Telegram cannot
  reach the LAN) for callback queries only, 20 per call (halved after a
  reply over 1 MiB); a press in the alert chat dismisses the listing as
  Okazje's "Ignoruj" does, is answered, then has its button taken off the
  message, and a press from another chat changes nothing but is answered.
  The next poll's `offset`, and one more call on shutdown, confirm the
  handled updates; shutdown leaves the rest of a batch unconfirmed. A
  press Telegram still holds when polling resumes is handled then
  (Telegram keeps a callback only minutes, not the 24 hours it keeps
  other updates), and one sent again is applied once:
  `Store.DismissPress` records its callback id in `telegram_press` in the
  dismissal's transaction, so a replay never undoes a later "Cofnij"; it
  is only answered and its button taken off again. A keyboard edit the
  Bot API fails for now (no answer, 5xx, 429) is tried 3 times; a button
  still left works, since a new press answers and edits again. A dismissal that fails
  for now (a database error, or the listing's row held past the step's
  10 s) leaves the press unanswered and unconfirmed, and the poller asks
  for it again after 30 s. A failed poll (a webhook set on the bot
  answers 409) is logged and retried after 30 s.
  The wish a listing was recorded for (`raw.wishlist_copy_id`) is also the
  generated, indexed column `wishlist_copy_id`, so the deals list's filters
  start from wished listings instead of reading every observation. They
  take the listings an alert alone ties to a wish in one query, and read
  the hunter's own for wishes still on the wishlist newest first
  (`price_observation_wish_recent_idx`, or `price_observation_wish_idx`
  when those wishes hold few of them) in steps of 100 or the page size,
  then twice the last, until the page is full or none are left. All of
  it reads one snapshot, and a Discogs listing is fresh as of that
  snapshot's first query, so an alert sent after the listing expired
  does not bring it back. After a long hunt
  with alerts, when nearly every stored listing was recorded for a wish,
  a filtered page so neither sorts nor filters all of them; each
  listing's `raw` is read only after the cheaper filters kept it.
  A source that answers 403 or 429 is asked nothing more until the next
  run, in a hunt and in a valuation (SkupSzop quotes too); the run's
  errors name the refusal once with the requests it skipped, and skipped
  requests count in no source metric. Other failures do not stop asking.
  Hunts and valuations share one `deals.Pacer`, built in `cmd/api`, each
  in a lane of its own that paces every request of its HTTP client,
  redirects too: a request to a host is sent at least half of
  `OHARA_DEALS_DELAY` after the other lane's last one there. Sent means
  its last bytes reached the connection: HTTP/1 reports a request
  written while its end still sits in a buffer, so the pacer waits for
  the flush, and the lane's transport sends each TLS record whole so a
  flush is one write. HTTP/2 flushes before it reports a request
  written, as does HTTP/1 a Content-Length body larger than the buffer;
  those count as sent when reported written. A
  request holds the site until it is sent, never while it waits for an answer,
  so neither run waits for the other to finish; a lane never waits for
  itself, so a run on its own keeps its pacing.
  Every run also asks each query source the canary query, wishlist or not,
  and sets `ohara_source_canary_ok` (a feed's one request is its canary)
  and `ohara_source_results`. A wishlist query that is exactly the canary
  query takes the canary's answer, or its failure, so the source is asked
  it once and its listings count once. A canary without listings is a broken source.
  The last run, scheduled, manual or cut short by shutdown, is kept in
  `deal_run`: after a restart the status shows it and the first scheduled
  run comes one interval after it started, at least 5 minutes on.
- Operators can read the last run's coverage with
  `SELECT result->'coverage' FROM deal_run`. Each row identifies a source
  and wishlist copy. It counts successful replies (including empty ones),
  empty replies, failed requests, refusals and queries skipped after a
  refusal. A shared query credits each wish that asked for it, and feeds
  credit each eligible wish. A canary counts only when reused for a wish.
  Candidates count listing appearances, including repeats across queries.
  A match reached through another wish's query also credits the wish it
  was assigned to. Unique matches count each listing ID once per source
  and wish. Rejection counts show the first matcher reason for each
  rejected candidate, so the highest counts show the main causes.
  The summary keeps up to 1,000 source and wish pairs and sets
  `truncated` when it omits a pair. Prometheus keeps its source-level labels.
- BlueDVD (bluedvd.pl, a shop of 4K UHD and Blu-ray discs, steelbooks and
  preorders) serves film and TV wishes, on unless `OHARA_BLUEDVD=false`.
  Only BlueDVD searches TV wishes. A TV offer must name the wished season
  with `season` or `sezon` and a number, and match the wish's disc format
  when specified. Each
  query is one GET of the shop's WooCommerce Store API,
  `/wp-json/wc/store/v1/products?search=<query>&per_page=50`, with no
  `orderby` (robots.txt disallows it); no product page is fetched, and the
  search does not cover EANs. Each product becomes a listing: its ID, its
  name with HTML entities decoded, `permalink`, first image and
  `prices.price` (an integer in `prices.currency_minor_unit`, "14990" is
  149,90 zł), condition new. Out-of-stock products (stock class
  `out-of-stock`, or neither `is_in_stock` nor `is_on_backorder`) and prices
  in another currency than PLN are left out; preorders (`available-on-backorder`)
  stay. An empty array is an answer without listings; any other body
  that holds no product (an object with an ID), `["maintenance"]` too,
  counts as `parse_error`. The reader (`deals.wooStore`) takes the source
  name and endpoint, so another WooCommerce shop can reuse it. Its canary
  is `4k` (`deals.Canaried`), not `OHARA_DEALS_CANARY_QUERY`: `dvd` finds
  almost only out-of-stock DVDs there. The
  valuation does not ask BlueDVD. Its regulamin (§4) asks only that the
  shop is used lawfully and nothing disrupts it; it does not forbid
  automated access.
- DVDmax serves film wishes unless `OHARA_DVDMAX=false`. It searches the
  Polish and original titles without adding a format term, one paced
  request per distinct title to `/app/v2/products/q/title/`, for the first
  50 results in the film category. The product title or its parenthesized
  translation must match the whole query. It takes the disc format from `nosnik`
  and passes it to the matcher. New copies with a positive price can match
  when available or on preorder. It skips unavailable items, unsupported
  media, conflicting format labels and slash-separated bundles. A matching
  title or alias may contain its own slash, as in Face/Off. An explicit
  unavailable status hides a stored offer and stops its pending alert until
  a new matching price is found. The `Blade Runner` canary shares its answer
  with equivalent wish queries. The list response carries neither the EAN nor
  Polish language details. The source fetches no product pages.
- Winylownia (winylownia.pl, an IdoSell shop of new vinyl records) is a
  query source, on unless `OHARA_WINYLOWNIA=false`. As a record shop
  (`deals.KindSource`, kinds `music`) it is asked only the queries of album
  wishes, and its listings match only album wishes. Each query is one GET
  of `/search.php?text=<query>`, the first results page in the shop's
  default order: sorting is a `/settings.php` form, which robots.txt
  disallows, and no further page or product page is fetched. The page is
  read without its HTML comments, scripts and styles, matching elements by attribute and class
  token in any order. Each product tile (a `div` classed `product` with a
  numeric `data-product_id`) inside the results section
  (`section#search`, classed `search` and `products`) becomes a listing,
  read only from inside that tile: the ID, the title of its
  `a.product__name` (single-quoted when it holds a `"`), its link without
  IdoSell's `query_id` and the price of its `strong.price.--main`
  ("127,97 zł" is 12797 grosze; the `gtag` JSON on the page holds the
  price before a discount), condition new. A tile marked
  `data-product_disable="true"` (out of stock, "Brak") is left out, and so
  is one without its own title, link or price. A search without results
  redirects to `/pl/noproduct.html` (its container `div#container` classed
  `noproduct_page`), which answers 404: an answer without listings. Any
  other 404 counts as `http_404`, and a page that is neither a results
  page nor the no-results page, or a results section without a product
  tile, as `parse_error`. The reader (`parseIdoSellSearch`) takes the
  source name and search URL, so another IdoSell shop can reuse it. Its
  canary is `OHARA_DEALS_CANARY_QUERY`: `dvd` finds the shop's CD/DVD
  sets. The valuation does not ask Winylownia. Its regulamin (§ 11) says
  "Zabrania się kopiowania zdjęć oraz opisów (w całości lub w części) bez
  zgody właściciela i administratora strony", so a listing keeps no photo
  or description, only the tile's title, price and link; it does not
  forbid automated access. robots.txt asks `Crawl-delay: 1`: every request to the shop's host,
  redirect hops included, takes the host's one turn (`deals.crawlClock`),
  is sent 1 s after the previous answer's headers arrived and holds the
  turn until its own answer's do, so the shop never receives two requests
  less than 1 s apart. The jittered `OHARA_DEALS_DELAY` alone can fall to
  half its value, and a lane never paces its own hops.

## Tezeusz

- `deals.Tezeusz` searches the Tezeusz used-book shop (`tezeusz.pl`) as a
  query source: one `GET /szukaj?szukaj=<query>&tylko_dostepne=1` per
  query, in stock only, in the site's relevance order (sorting by price
  put unrelated books first), and no product page. As a bookshop
  (`deals.KindSource`, kinds `book`) it is asked only the queries of book
  wishes, and its cards match only book wishes, so "Born to Run - Bruce
  Springsteen" never alerts for the album. Each product card of
  the results page is one listing: `data-ga-product-id` as its ID, the
  card title with its author ("Ostatnie życzenie - Andrzej Sapkowski"),
  the card link made absolute, its cover and the card's lowest price
  ("od 27,12 zł do 89,65 zł" is 27,12 zł; a one-copy card's struck-out
  30-day lowest is not its price). A card is a book with any number of
  copies, so a listing names no condition. Only cards inside the results
  column (`#search-products-results-list`) count, not recommendations
  elsewhere on the page. A results page without cards has no listings; a page without the results column (a Cloudflare
  challenge, an error page) is a `parse_error`.
- It shares the canary query (`dvd` finds books sold with a film) and the
  refusal rule of the other sources. `OHARA_TEZEUSZ=false` leaves it out
  of runs and `/metrics`; `OHARA_DEALS_TEZEUSZ_URL` points it at a test
  double. The valuation never asks it.
- Its regulamin (`/info/regulamin`, read 2026-11-22) has no clause on
  automated access; robots.txt disallows `/szukaj?`.
- Świat Książki (swiatksiazki.pl, a shop of new books, films and music) is
  a query source, on unless `OHARA_SWIATKSIAZKI=false`. Each query is one
  GET of the shop's GraphQL endpoint, `/graphql?query=<document>`, a
  `products(search: …, pageSize: 50)` search in the shop's relevance
  order with the search as a JSON string literal; no POST, no `/rest/`
  path (robots.txt disallows `/rest/default/*`) and no product page. Each
  product becomes a listing: `sku` as its ID,
  `https://www.swiatksiazki.pl/<url_key>.html`, `small_image.url` and
  `price_range.minimum_price.final_price` in PLN (the discounted price
  when there is one), condition new. Product names leave out the author
  and the artist, so the title is `dictionary`'s authors, performers and
  composers, each once, then the name ("Pink Floyd - The Dark Side of the
  Moon (50th Anniversary Remaster) (Vinyl)"); a film has none. A disc
  count before the medium moves behind it ("Shogun (5 DVD)" becomes
  "Shogun (DVD, 5 płyt)"), since the matcher reads a number right after a
  film's name as a sequel. The `url_key`'s last word gives the listing's
  kinds (`deals.Listing.Kinds`): `ksiazka` and `podreczniki` a book,
  `muzyka` an album, `film` a movie or TV season; the hunter gives a
  listing with kinds to no want of another kind, so a book about an album,
  whose name carries the artist, never alerts that album's wish. Another
  ending, and every other source, sets no kinds and matches by title
  alone. Products out of stock, e-books and audio
  files (`url_key` ending `-e-book` or `-audiobook`) are left out. An
  answer with GraphQL `errors`, without `data.products.items` or that is
  no JSON counts as `parse_error`; an empty `items` list is an answer
  without listings. The default canary (`OHARA_DEALS_CANARY_QUERY`, `dvd`) finds its films. The
  valuation does not ask it. Its regulamin (in force from 10.10.2025)
  sets the terms of sale and says nothing of automated access.

## Discogs sellers

- With `OHARA_DISCOGS_TOKEN` and `OHARA_DISCOGS_SELLERS` (Discogs
  usernames, comma-separated, each kept once), every run reads each
  seller's 100 newest listings
  (`GET /users/{seller}/inventory?sort=listed&sort_order=desc&per_page=100`)
  as a feed source of its own, `deals.DiscogsSeller`, all under the
  source name `discogs_inventory` (label "Discogs"). Without either
  variable no such source exists, so `/metrics` has no series for it.
  Each request waits `OHARA_DEALS_DELAY` after the run's previous one and
  its turn in the token's Discogs budget (background priority), and counts
  in `ohara_source_requests_total` under `discogs_inventory`, not under
  the Discogs client's `discogs`. A 429 or 403 stops only that seller
  until the next run; a body that is no inventory (`{}`, HTML), or one
  with a listing that has no ID or status, is a `parse_error` and marks
  nothing gone. The sellers share the canary and results gauges: the
  canary holds once any seller answered with listings, and results count
  them all.
- Each listing "For Sale" becomes one listing: the Discogs listing ID,
  the release description as its title ("Pink Floyd - A Momentary Lapse Of
  Reason (LP, Album, Gat)"), `https://www.discogs.com/sell/item/<id>` and
  the release thumbnail. Its price turns into grosze at the NBP table A
  mid rate (`valuation.NBP`, `OHARA_VALUATION_NBP_URL`); a currency
  without a rate leaves the listing out, so a foreign amount is never
  stored as złoty, and the answer does not count as offering it: a stored
  listing whose currency lost its rate is gone, so its old złoty price is
  neither shown nor alerted on. A `Mint (M)` copy has no condition, every
  other grade is used; each answer sets the stored condition anew, so a
  copy regraded Mint loses "used".
- The listing's medium comes from the Discogs format, not its title
  (`Listing.Medium`, `deals.discogsMedium`): LP, vinyl and 7", 10" or 12"
  discs are vinyl, CD, CDr, SACD and HDCD a CD, Cass a cassette, the first
  of them in a box set's parts; anything else (DVD, File) or no format at
  all is no album medium (`other`). Such a listing matches album wants
  only, a CD want only a CD and a vinyl want only vinyl. The medium is
  stored with the listing (`raw.data.medium`), and a pending alert and the
  deals view check it against the wish's current edition (`mediumFits`),
  so a wish edited from vinyl to CD no longer holds an LP. Listings of
  other sources still take their medium from the title.
- The Discogs API Terms of Use make seller inventory Restricted Data:
  no commercial use, no transfer to third parties, never shown more than
  six hours older than discogs.com, kept no longer than needed. So a
  stored listing of a seller whose answer no longer holds it is gone at
  once (`Store.UpdateGone`, scoped to the seller through the listing's
  query), a listing gone or not offered by an answer for 5 h 45 min
  (`discogsShown`) leaves Okazje and its alert is not sent
  (`freshListing`), and every run first
  deletes the Discogs listings no answer has offered for 30 days, alerts,
  dismissals and purchases included (`Store.ForgetStale`). The 30 days
  keep a listing's dismissal and sent alert while its seller cannot be
  read. Every Telegram alert for one ends with "Data provided by
  Discogs." under its link, and its card in Okazje carries the same
  notice as a followable link to the listing. A visible Okazje page asks
  for its lists again every 10 minutes, and every list, the badge's
  included, draws a Discogs listing only while less than 14 minutes have
  passed since its request was asked (`confirmedListings`), checked when
  an answer arrives, every 30 seconds and when the tab shows again. The
  time is read on an age clock (`ageClock`) that moves by the larger of
  the wall and the monotonic clock's steps and never back; when the two
  part by more than 2 seconds between readings (the system clock was set,
  the computer slept), it expires every earlier answer, since how long
  passed is unknown. So with the 5 h 45 min window no card is more than
  6 hours old, whatever requests fail, overlap or hang, the system clock
  does or the computer sleeps, and one a run found gone leaves within 10
  minutes. The purchase happens on discogs.com.
- The valuation never reads `discogs_inventory`. A Discogs inventory
  release ID can confirm a self-titled album for the deal hunter.

## Discogs wantlist

- `internal/wantlist` mirrors the album wishes to the Discogs wantlist of
  the `OHARA_DISCOGS_TOKEN` owner (`GET /oauth/identity`), push only. Okazje
  shows "Synchronizuj z Discogs" when `GET /api/discogs/wantlist` says
  `enabled`; `POST /api/discogs/wantlist/sync` answers 202 and runs the sync
  in the background, 409 while one runs and 503 without the token. The page
  asks for the status every 2 s while a sync runs and shows its counts.
- A sync reads the whole wantlist (every page of
  `GET /users/{username}/wants`, at most 10,000 wants), then puts on it
  (`PUT .../wants/{release_id}`, no notes or rating) every distinct
  `discogs_release_id` of a music wishlist copy's edition that is not
  there yet. It counts those added, those already there and the album
  wishes (wishlist copies) whose edition has no release ID (skipped).
- `discogs_want` records the wants Ohara added, per username. A want is
  removed (`DELETE`) only while it is provably Ohara's: its add was
  confirmed (Discogs answered 2xx) and the row holds the want's
  `date_added`. Right after its adds the same sync reads the wantlist
  again and keeps each confirmed want's `date_added` when it falls between
  the add leaving (after its turn in the Discogs budget, which
  `discogs.Client.AddWant` returns) and its answer, give or take 10 s of
  clock skew; no later sync does. Before each `DELETE` the sync reads
  again only the page (100 wants) that held the want in its latest full
  read and sends the `DELETE` only when the want is there with that
  `date_added`. Listed there with another `date_added` it is the owner's
  and its row is forgotten; missing from that page (gone, or moved as the
  list changed) it waits for the next sync's full read. A want that was
  there before, one the owner re-added by hand (a new `date_added`) and
  one left unidentified (an add with no confirmation: a canceled sync, a
  lost answer, a 5xx; or a failed second read) is never removed; its row
  is forgotten instead.
- What can still pass as Ohara's: a hand add or re-add of the same release
  whose `date_added` lands within 10 s of Ohara's add request (before it
  left or after its answer), and a hand re-add between the answer to the
  page read before a `DELETE` and the `DELETE` leaving: one turn in the
  Discogs budget, about 1.2 s when it is busy. Discogs has no conditional
  delete, and no documentation found confirms a newest-first `sort` for
  the wantlist, so the sync does not rely on one.
- Cost on a wantlist of P pages: one full read (P requests), one more
  after any adds (P), one request per add, and two per removal (its page
  and the `DELETE`), all as `Background` in the shared budget. A sync
  with nothing to change sends no write.
- An add writes its row first, so a database failure stops the sync
  before the request; Discogs refusing it (a redirect or a 4xx, 429
  included) drops the row. A removal forgets the row only after Discogs
  confirms it (2xx or 404), so a failed one is retried by the next sync
  while the listed want keeps its `date_added`. A write is judged by its
  status alone, its body unread, and a redirect that would turn it into a
  GET is not followed. The first failure stops the sync; the status keeps
  the counts so far and the failure. The last sync's status lives until
  the process restarts. Sync requests wait in the Discogs budget as
  `Background` ([lookup.md](lookup.md)); deal runs never start a sync, and
  the sync never changes matching, limits or alerts.
- `WantlistSync` (`src/lib/wantlist-sync.svelte.ts`) polls the status for
  Okazje. When the status request fails before any status arrives, the
  page shows the error with "Spróbuj ponownie" instead of the section;
  leaving the page stops the polling, also for an answer still on its way.

## Wishlist share link

- `internal/wishshare` keeps at most one read-only link to the wishlist
  (`wishlist_share`, a single row). `POST /api/wishlist/share` makes a new
  one and answers `{url, created_at}`, `url` being its path on this site,
  `/share/{token}`; the token is 256 random bits in base64url. Making one
  again replaces the token, so the old link answers 404.
  `GET /api/wishlist/share` shows the current link (404 when off) and
  `DELETE` turns it off (204, also when already off). The token is stored
  as is: anyone who can read the database already reads the whole
  wishlist, so a hash would protect nothing, and the owner can copy the
  same link again later.
- Okazje's "Udostępnij listę życzeń" asks for the link when opened and
  offers "Utwórz link", then the link with "Kopiuj", "Nowy link" and
  "Wyłącz link".
- Everything public sits under `/share/`, served by the Go server, not
  the SPA, so the page loads no app asset, script or service worker:
  `GET /share/{token}` is the page "Lista życzeń", rendered on the server
  with its own style and a CSP that allows no script, and
  `GET /share/{token}/wishes` is its data, `{"wishes": [...]}` with
  `title` (a TV season's carries ", sezon N"), `creators`, `year`, `kind`,
  `format`, `binding` and `cover_url` per wished copy, TV series included,
  by title. Nothing else leaves: no price, limit, note, ID, owned copy or
  "Gdzie szukać". `cover_url` is the edition's or title's outside cover;
  an edition's own photo, served only under `/api`, and any cover on the
  request's own host, an IP address in any spelling or a name without a
  dot such as `localhost` are left out. The page's `img-src` names only
  the shown covers' origins, plus `archive.org`, where Open Library and the
  Cover Art Archive redirect, so neither a cover nor its redirect reaches
  the app outside `/share/`. The token and the wishes are read in one read-only
  snapshot, so a link turned off mid-request shows nothing it would not
  have shown before.
- An unknown or turned-off token, any other path under `/share/` and any
  method but GET answer the API's own 404 (`{"error":"not found"}`).
  Share answers carry `Cache-Control: no-store`,
  `Referrer-Policy: no-referrer` and `X-Robots-Tag: noindex, nofollow`.
  Ohara's logs never record the token: the access log, the panic log and
  every request-context log line write the path as `/share/{token}`.
  Traefik logs request paths on its own, so its share router runs without
  access logging (Automaat/home-nas#946).
- Okazje offers "Utwórz link" only once the server answered that no link
  is on; after a failed read it offers a retry, since a new link would
  break the one already sent. The service worker leaves `/share/` to the
  network (`serverPaths`), so offline a share link fails instead of
  showing the app.

## Frontend

- For a wish with neither price limit, Okazje puts an offer in
  "Pod limitem" when it is at least 20% below the typical asking price.
  `GET /api/deals/matched` returns the matched offers and their comparisons.
  The typical price is the median of at least five other verified listings
  for the same title, medium and known new or used state, priced within
  90 days. Repeated sightings of a source listing count once. Stored asking
  prices can outlive a listing and do not establish a sale. Exact-edition
  wishes require positive edition details on both sides of the comparison.
  The card shows the state, discount and sample size. Offers without a
  baseline stay in "Wszystkie" with the reason. The navigation badge uses
  the manual limits.
- Set `OHARA_DEALS_AUTOMATIC_ALERTS=true` with the Telegram bot and chat
  configured to send these automatic deals. The setting defaults to
  off. At the end of each run, the hunter queues qualifying offers it
  matched in that run and rechecks the comparison before each send,
  including retries. Automatic alerts share the manual queue's dismissal,
  retry and price-drop rules. Sent automatic alerts appear in "Wysłane".
- Okazje (`/deals`) lists every wish in its "Lista życzeń" section, with
  or without offers, since Kolekcja lists none. The page asks for them
  beside the offers (`GET /api/collection?status=wishlist`) and lists
  them title A–Z. Each SUI card names the title and links to its page,
  reads "Film · Blu-ray · limit 80 zł" (kind, authors, format and the
  price limit when the wish has one; the collection does not carry a
  market percent), and its "Edytuj" opens the copy's form at
  `/copies/<id>`. A failed answer keeps the last list with a retry; with
  no wish the section is left out and the page's "Lista życzeń jest
  pusta" stands.
- "Szukaj na Allegro" requires Polish subtitles for movies. It opens a new tab on click with the wish's title and,
  where available, its TV season, album artist and format. Rendering the
  wishlist makes no request to Allegro.
