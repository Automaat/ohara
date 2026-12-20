// Package lookup resolves a barcode to candidate titles and editions through
// a registry of metadata providers. Raw provider responses are cached in
// lookup_cache, so a repeated scan costs no provider request.
package lookup

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"slices"
	"sync"
	"time"

	"github.com/Automaat/ohara/backend-go/internal/metrics"
	"github.com/Automaat/ohara/backend-go/internal/recovery"
)

// TitleFields mirrors the title body of POST /api/titles, so a client can
// send a picked candidate's title as is.
type TitleFields struct {
	Name          string  `json:"name"`
	OriginalTitle *string `json:"original_title,omitempty" ts:",null"`
	PolishTitle   *string `json:"polish_title,omitempty" ts:",null"`
	Year          *int    `json:"year,omitempty" ts:",null"`
	TMDBID        *int64  `json:"tmdb_id,omitempty" ts:",null"`
	// Season is a TV candidate's season of the show TMDBID names.
	Season        *int     `json:"season,omitempty" ts:",null"`
	Authors       []string `json:"authors,omitempty"`
	BNID          *string  `json:"bn_id,omitempty" ts:",null"`
	OpenLibraryID *string  `json:"openlibrary_id,omitempty" ts:",null"`
	// SeriesName and SeriesNumber name the series the title is in, as the
	// title body does; BN fills them from MARC 800.
	SeriesName   *string `json:"series_name,omitempty" ts:",null"`
	SeriesNumber *int    `json:"series_number,omitempty" ts:",null"`
}

// FormatAudiobook is the format of a book edition that is a recording; a
// print book has none, and only print has a binding.
const FormatAudiobook = "audiobook"

// EditionFields mirrors the edition body of POST /api/editions without
// title_id.
type EditionFields struct {
	Barcode     string   `json:"barcode"`
	Label       string   `json:"label,omitempty"`
	Publisher   string   `json:"publisher,omitempty"`
	Year        *int     `json:"year,omitempty" ts:",null"`
	Format      *string  `json:"format,omitempty" ts:"Format,null"`
	PLSubtitles string   `json:"pl_subtitles,omitempty" ts:"TriState"`
	PLVoiceover string   `json:"pl_voiceover,omitempty" ts:"TriState"`
	Packaging   []string `json:"packaging,omitempty" ts:"Packaging"`
	Binding     *string  `json:"binding,omitempty" ts:"Binding,null"`
	// DiscogsReleaseID names the Discogs release an album candidate is.
	DiscogsReleaseID *int64 `json:"discogs_release_id,omitempty" ts:",null"`
}

// Candidate is one possible match for a barcode. Type is "movie", "book",
// "music" or, from a title search, "tv"; Confidence is in [0, 1]. Provider is the main source and Sources
// lists every provider whose fields went into the candidate. CoverURL and
// Description are for display only; they are not stored.
type Candidate struct {
	Type        string        `json:"type" ts:"Kind"`
	Title       TitleFields   `json:"title"`
	Edition     EditionFields `json:"edition"`
	CoverURL    string        `json:"cover_url,omitempty"`
	Description string        `json:"description,omitempty"`
	Provider    string        `json:"provider"`
	Sources     []string      `json:"sources" ts:",null"`
	Confidence  float64       `json:"confidence"`
}

// Provider is one metadata source. Fetch returns the raw response for a
// normalized barcode as JSON (wrap HTML or text in a JSON string), which may
// be a valid "no match" answer; Parse turns a raw response, fresh or cached,
// into candidates.
type Provider interface {
	Name() string
	Fetch(ctx context.Context, barcode string) (json.RawMessage, error)
	Parse(barcode string, raw json.RawMessage) ([]Candidate, error)
}

// Scoped is implemented by providers that only know some barcodes, such as
// book catalogs. The service skips a provider whose Accepts returns false:
// no request, no cache entry and no error.
type Scoped interface {
	Accepts(barcode string) bool
}

// Fallback is implemented by providers that answer some barcodes only when
// the other providers found nothing for them, such as the movie and music
// chains for an ISBN-range code, which book catalogs answer first. A
// provider whose Fallback reports true for a code is asked in a second
// round, only when no provider of the first round returned a candidate; a
// failed first-round provider counts as no answer and keeps its error.
type Fallback interface {
	Fallback(barcode string) bool
}

// Timed is implemented by providers whose fetch needs its own time limit
// instead of the service's provider timeout, such as the movie chain, which
// asks its fallback sources only after the first ones answered. The
// lookup's overall budget still caps it.
type Timed interface {
	FetchTimeout() time.Duration
}

// Cache stores raw provider responses keyed by provider and barcode.
type Cache interface {
	Get(ctx context.Context, provider, barcode string, maxAge time.Duration) (json.RawMessage, bool, error)
	Put(ctx context.Context, provider, barcode string, raw json.RawMessage) error
}

// PartialError is a Fetch answer built while some of the provider's own
// sources failed. The lookup reports Err next to the candidates parsed from
// Raw and does not cache Raw, so the failure shows on every scan until the
// source recovers or is switched off.
type PartialError struct {
	Raw json.RawMessage
	Err error
}

func (e *PartialError) Error() string { return e.Err.Error() }

func (e *PartialError) Unwrap() error { return e.Err }

// ErrDuplicateProvider reports a second registration under one name.
var ErrDuplicateProvider = errors.New("provider already registered")

type entry struct {
	provider Provider
	ttl      time.Duration
}

// Registry holds the providers in registration order.
type Registry struct {
	entries []entry
}

// Register adds p. A positive ttl caches its responses for that long; zero
// never caches, for providers that are cheap or synthetic.
func (r *Registry) Register(p Provider, ttl time.Duration) error {
	for _, e := range r.entries {
		if e.provider.Name() == p.Name() {
			return fmt.Errorf("%w: %s", ErrDuplicateProvider, p.Name())
		}
	}
	r.entries = append(r.entries, entry{provider: p, ttl: ttl})
	metrics.InitLookupProvider(p.Name())
	return nil
}

// Names lists the registered providers in order.
func (r *Registry) Names() []string {
	names := make([]string, 0, len(r.entries))
	for _, e := range r.entries {
		names = append(names, e.provider.Name())
	}
	return names
}

// ProviderError reports one provider that failed for a lookup.
type ProviderError struct {
	Provider string `json:"provider"`
	Error    string `json:"error"`
}

// Result is the GET /api/lookup/{barcode} body. Candidates are sorted by
// confidence, then by provider registration order. Book candidates for the
// looked-up ISBN from several providers are merged into one (see
// mergeBooks). When NeedsConfirmation is false, Candidates[0] is the only
// candidate at or above ConfirmThreshold and a client may take it without
// asking; otherwise the user picks (or enters the item by hand when there
// are no candidates).
type Result struct {
	Barcode           string          `json:"barcode"`
	Candidates        []Candidate     `json:"candidates"`
	NeedsConfirmation bool            `json:"needs_confirmation"`
	Errors            []ProviderError `json:"errors"`
}

// ConfirmThreshold is the confidence a lone best candidate needs to be taken
// without a confirm step.
const ConfirmThreshold = 0.8

// SelectionProvider names a candidate the user picked for a barcode. A
// stored selection answers later lookups of that barcode with confidence 1
// and no provider requests.
const SelectionProvider = "selection"

// selectionTTL keeps a selection until the user replaces it.
const selectionTTL = 100 * 365 * 24 * time.Hour

func needsConfirmation(cands []Candidate) bool {
	switch {
	case len(cands) == 0, cands[0].Confidence < ConfirmThreshold:
		return true
	case len(cands) > 1 && cands[1].Confidence >= ConfirmThreshold:
		return true
	}
	return false
}

// lookupBudget is how long a lookup may ask providers, both rounds
// together: under the client's 20-second deadline (requestDeadlineMs in
// src/lib/api.ts), with room for the answer. A second round after a first
// that ran into its timeout gets what is left.
const lookupBudget = 17 * time.Second

// Service runs a lookup across every registered provider.
type Service struct {
	registry   *Registry
	bookCovers *Registry
	bookSearch TextSearcher
	cache      Cache
	logger     *slog.Logger
	timeout    time.Duration
	budget     time.Duration
	now        func() time.Time
	rechecks   recheckLog
	failures   failureLog
}

// NewService wires the registry. A nil cache disables caching.
func NewService(registry *Registry, cache Cache, logger *slog.Logger) *Service {
	if logger == nil {
		logger = slog.Default()
	}
	return &Service{registry: registry, cache: cache, logger: logger, timeout: 10 * time.Second, budget: lookupBudget, now: time.Now}
}

// recheckLog remembers when a recheck last asked a provider about a
// barcode, so the hourly floor holds while that request is in flight and
// after it failed, when no fresh answer reached the cache.
type recheckLog struct {
	mu sync.Mutex
	at map[string]time.Time
}

// claim records a recheck request for provider and code at now. It reports
// false when one was made less than RecheckAfter ago.
func (l *recheckLog) claim(provider, code string, now time.Time) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	for key, at := range l.at {
		if now.Sub(at) >= RecheckAfter {
			delete(l.at, key)
		}
	}
	key := provider + "\x00" + code
	if _, ok := l.at[key]; ok {
		return false
	}
	if l.at == nil {
		l.at = map[string]time.Time{}
	}
	l.at[key] = now
	return true
}

type outcome struct {
	candidates []Candidate
	err        error
}

// FailureRequests is how many requests a cached provider gets for one
// barcode within any FailureWindow while none of them succeeds. Past that,
// lookups of the barcode answer with the last failure and ask the provider
// nothing until the oldest of those requests is a window old, so taps on a
// code during an outage cannot drain a source's quota. A failed answer is
// never cached, so without this limit every lookup would ask again.
const (
	FailureRequests = 3
	FailureWindow   = 10 * time.Minute
)

// PausedError is a failure of a provider's source that holds back its
// requests for a rate limit. Resumed, the provider's own check, reports
// whether the source takes requests again. Past FailureRequests, a lookup
// whose last failure names a pause that was on when it failed asks the
// provider once more when Resumed reports true, so a source is asked as
// soon as its limit resets.
type PausedError struct {
	Err     error
	Resumed func() bool
}

func (e *PausedError) Error() string { return e.Err.Error() }

func (e *PausedError) Unwrap() error { return e.Err }

func (e *PausedError) resumed() bool { return e.Resumed != nil && e.Resumed() }

// anyResumed reports whether a pause err wraps or joins has resumed.
func anyResumed(err error) bool {
	if paused, ok := err.(interface{ resumed() bool }); ok {
		return paused.resumed()
	}
	if joined, ok := err.(interface{ Unwrap() []error }); ok {
		return slices.ContainsFunc(joined.Unwrap(), anyResumed)
	}
	if next := errors.Unwrap(err); next != nil {
		return anyResumed(next)
	}
	return false
}

// pauseState reports whether err names a pause and whether one has
// resumed. A Resumed that panics counts as not resumed.
func (s *Service) pauseState(provider string, err error) (bool, bool) {
	if _, ok := errors.AsType[*PausedError](err); !ok {
		return false, false
	}
	resumed, perr := recovery.Call(s.logger, "lookup provider panicked", func() (bool, error) {
		return anyResumed(err), nil
	}, "provider", provider, "call", "resumed")
	return true, perr == nil && resumed
}

// onlyCause reports whether every error err wraps or joins is cause, so a
// failure a source answered next to the cancellation of another is not
// taken for the cancellation.
func onlyCause(err, cause error) bool {
	if joined, ok := err.(interface{ Unwrap() []error }); ok {
		errs := joined.Unwrap()
		return len(errs) > 0 && !slices.ContainsFunc(errs, func(e error) bool { return !onlyCause(e, cause) })
	}
	if next := errors.Unwrap(err); next != nil {
		return onlyCause(next, cause)
	}
	return errors.Is(err, cause)
}

// errNoRequest answers a lookup past FailureRequests whose counted requests
// are still in flight, so no failure is known yet.
var errNoRequest = errors.New("not asked: earlier requests for this code are still pending")

// failureLog counts, in memory, the requests a provider got for a barcode
// in the last FailureWindow, until one succeeds.
type failureLog struct {
	mu sync.Mutex
	at map[string]*failures
}

type requestState int

const (
	requestPending requestState = iota
	requestFailed
	requestCanceled
)

// request is one counted request: when it was made and how it ended.
type request struct {
	at    time.Time
	state requestState
}

type failures struct {
	requests []*request
	last     *outcome
	// pause is the last failure that named a pause still on when it
	// failed; once the pause resumes it lets one request past the limit.
	pause error
}

// limited reports whether the counted requests refuse another: there are
// FailureRequests of them and one failed or is in flight. Requests whose
// lookups were all given up on before an answer prove nothing about the
// source, for example ones queued behind its pacing that never went out.
func (f *failures) limited() bool {
	return len(f.requests) >= FailureRequests &&
		slices.ContainsFunc(f.requests, func(r *request) bool { return r.state != requestCanceled })
}

// claim counts a request for provider and code at now and returns it. It
// reports false, with the last failure known (nil when none ended yet),
// when the counted requests of the last FailureWindow refuse another and
// no pause a failure named has resumed, as resumed reports. The first
// request after a pause resumes uses its retry, within the limit or past
// it.
func (l *failureLog) claim(provider, code string, now time.Time, resumed func(error) bool) (*request, *outcome, bool) {
	l.mu.Lock()
	defer l.mu.Unlock()
	for key, f := range l.at {
		f.requests = slices.DeleteFunc(f.requests, func(r *request) bool { return now.Sub(r.at) >= FailureWindow })
		if len(f.requests) == 0 {
			delete(l.at, key)
		}
	}
	key := provider + "\x00" + code
	f, ok := l.at[key]
	if !ok {
		if l.at == nil {
			l.at = map[string]*failures{}
		}
		f = &failures{}
		l.at[key] = f
	}
	retry := f.pause != nil && resumed(f.pause)
	if retry {
		f.pause = nil
	}
	if !retry && f.limited() {
		return nil, f.last, false
	}
	r := &request{at: now}
	f.requests = append(f.requests, r)
	return r, nil, true
}

// failed records how a counted request failed. A failure caused by its
// lookup's cancellation only marks the request; any other becomes the
// answer past the limit, and when pause is set it names a pause still on.
func (l *failureLog) failed(provider, code string, r *request, o outcome, canceled, pause bool) {
	l.mu.Lock()
	defer l.mu.Unlock()
	f, ok := l.at[provider+"\x00"+code]
	if !ok {
		return
	}
	if canceled {
		r.state = requestCanceled
		return
	}
	r.state = requestFailed
	f.last = &o
	if pause {
		f.pause = o.err
	}
}

// succeeded forgets the provider's failures for code: its answer is
// cached now.
func (l *failureLog) succeeded(provider, code string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	delete(l.at, provider+"\x00"+code)
}

// RecheckAfter is how old a provider's cached answer must be before Recheck
// asks the provider again. The server keeps this floor whatever the client
// sends, so repeated rechecks cost at most one request per provider and
// barcode per period.
const RecheckAfter = time.Hour

// Lookup queries every provider concurrently for a normalized barcode, and
// the providers that are a Fallback for it afterwards, when the others
// returned no candidate. A failing provider is reported in Result.Errors
// and does not fail the lookup.
// A stored selection short-circuits the providers.
func (s *Service) Lookup(ctx context.Context, code string) Result {
	return s.lookup(ctx, code, false)
}

// Recheck is Lookup that asks a provider again when its cached answer is
// older than RecheckAfter, so a source that learned the barcode since the
// last lookup can answer before the cache expires. A fresh answer replaces
// the cached one; a stored selection still answers first. A provider is
// asked at most once per barcode and RecheckAfter, even when that request
// fails or is still in flight; until then the cached answer serves.
func (s *Service) Recheck(ctx context.Context, code string) Result {
	return s.lookup(ctx, code, true)
}

func (s *Service) lookup(ctx context.Context, code string, recheck bool) Result {
	if sel, ok := s.selection(ctx, code); ok {
		return Result{Barcode: code, Candidates: []Candidate{sel}, Errors: []ProviderError{}}
	}
	deadline := time.Now().Add(s.budget)
	outcomes := make([]outcome, len(s.registry.entries))
	s.round(ctx, code, recheck, deadline, outcomes, false)
	if !slices.ContainsFunc(outcomes, func(o outcome) bool { return len(o.candidates) > 0 }) {
		s.round(ctx, code, recheck, deadline, outcomes, true)
	}

	res := Result{Barcode: code, Candidates: []Candidate{}, Errors: []ProviderError{}}
	order := make(map[string]int, len(outcomes))
	for i, o := range outcomes {
		name := s.registry.entries[i].provider.Name()
		order[name] = i
		if o.err != nil {
			s.logger.Warn("lookup provider failed", "provider", name, "barcode", code, "err", o.err)
			res.Errors = append(res.Errors, ProviderError{Provider: name, Error: o.err.Error()})
		}
		for j := range o.candidates {
			c := o.candidates[j]
			c.Provider = name
			c.Sources = []string{name}
			c.Confidence = min(max(c.Confidence, 0), 1)
			fit(&c)
			res.Candidates = append(res.Candidates, c)
		}
	}
	res.Candidates = mergeBooks(code, res.Candidates)
	slices.SortStableFunc(res.Candidates, func(a, b Candidate) int {
		if c := cmp.Compare(b.Confidence, a.Confidence); c != 0 {
			return c
		}
		return cmp.Compare(order[a.Provider], order[b.Provider])
	})
	res.NeedsConfirmation = needsConfirmation(res.Candidates)
	if len(res.Candidates) == 1 && s.bookCovers != nil {
		s.fillBookCover(ctx, &res.Candidates[0], code, recheck, deadline)
	}
	return res
}

// round queries, concurrently, every provider that accepts code and is a
// fallback for it exactly when fallback is set, storing each answer at the
// provider's registry index in outcomes. No fetch runs past deadline.
func (s *Service) round(ctx context.Context, code string, recheck bool, deadline time.Time, outcomes []outcome, fallback bool) {
	var wg sync.WaitGroup
	for i, e := range s.registry.entries {
		if scoped, ok := e.provider.(Scoped); ok && !scoped.Accepts(code) {
			continue
		}
		if f, ok := e.provider.(Fallback); (ok && f.Fallback(code)) != fallback {
			continue
		}
		wg.Go(func() {
			cands, err := s.query(ctx, e, code, recheck, deadline)
			outcomes[i] = outcome{candidates: cands, err: err}
		})
	}
	wg.Wait()
}

// ErrNoCache reports a selection without a cache to keep it in.
var ErrNoCache = errors.New("lookup cache disabled")

// Select stores the candidate the user picked for a normalized barcode.
func (s *Service) Select(ctx context.Context, code string, c Candidate) (Candidate, error) {
	if s.cache == nil {
		return Candidate{}, ErrNoCache
	}
	c.Provider = SelectionProvider
	c.Confidence = 1
	c.Edition.Barcode = code
	raw, err := json.Marshal(c)
	if err != nil {
		return Candidate{}, fmt.Errorf("encode selection: %w", err)
	}
	if err := s.cache.Put(ctx, SelectionProvider, code, raw); err != nil {
		return Candidate{}, err
	}
	return c, nil
}

func (s *Service) selection(ctx context.Context, code string) (Candidate, bool) {
	if s.cache == nil {
		return Candidate{}, false
	}
	raw, ok, err := s.cache.Get(ctx, SelectionProvider, code, selectionTTL)
	if err != nil {
		s.logger.Warn("lookup selection read failed", "barcode", code, "err", err)
		return Candidate{}, false
	}
	if !ok {
		return Candidate{}, false
	}
	var c Candidate
	if err := json.Unmarshal(raw, &c); err != nil {
		s.logger.Warn("stored lookup selection unreadable", "barcode", code, "err", err)
		return Candidate{}, false
	}
	return c, true
}

func (s *Service) query(ctx context.Context, e entry, code string, recheck bool, deadline time.Time) ([]Candidate, error) {
	p := e.provider
	if s.cache != nil && e.ttl > 0 {
		maxAge := e.ttl
		if recheck {
			maxAge = min(maxAge, RecheckAfter)
		}
		cands, hit, err := s.cached(ctx, p, code, maxAge)
		if !hit && err == nil && maxAge < e.ttl && !s.rechecks.claim(p.Name(), code, s.now()) {
			cands, hit, err = s.cached(ctx, p, code, e.ttl)
		}
		if hit || err != nil {
			return cands, err
		}
	}
	if e.ttl <= 0 {
		return s.request(ctx, e, code, deadline)
	}
	return s.limitedRequest(ctx, e, code, deadline)
}

// limitedRequest is request within the provider's FailureRequests for
// code. A lookup already given up on asks nothing; one given up on before
// its source answered counts, but blocks nothing on its own.
func (s *Service) limitedRequest(ctx context.Context, e entry, code string, deadline time.Time) ([]Candidate, error) {
	if err := ctx.Err(); err != nil {
		return nil, fmt.Errorf("fetch: %w", err)
	}
	name := e.provider.Name()
	resumed := func(err error) bool {
		_, ok := s.pauseState(name, err)
		return ok
	}
	r, last, ok := s.failures.claim(name, code, s.now(), resumed)
	if !ok {
		if last == nil {
			return nil, errNoRequest
		}
		return last.candidates, last.err
	}
	cands, err := s.request(ctx, e, code, deadline)
	if err == nil {
		s.failures.succeeded(name, code)
		return cands, nil
	}
	canceled := ctx.Err() != nil && onlyCause(err, ctx.Err())
	paused, ended := s.pauseState(name, err)
	s.failures.failed(name, code, r, outcome{candidates: cands, err: err}, canceled, paused && !ended)
	return cands, err
}

// request asks the provider, parses its answer and caches it when it is
// complete.
func (s *Service) request(ctx context.Context, e entry, code string, deadline time.Time) ([]Candidate, error) {
	p := e.provider
	metrics.ObserveLookupRequest(p.Name())
	raw, err := s.fetch(ctx, p, code, deadline)
	if partial, ok := errors.AsType[*PartialError](err); ok {
		metrics.ObserveLookupError(p.Name())
		cands, perr := s.parse(p, code, partial.Raw)
		if perr != nil {
			return nil, fmt.Errorf("parse: %w", perr)
		}
		return cands, fmt.Errorf("partial: %w", partial.Err)
	}
	if err != nil {
		metrics.ObserveLookupError(p.Name())
		return nil, fmt.Errorf("fetch: %w", err)
	}
	cands, err := s.parse(p, code, raw)
	if err != nil {
		metrics.ObserveLookupError(p.Name())
		return nil, fmt.Errorf("parse: %w", err)
	}
	if s.cache != nil && e.ttl > 0 {
		if err := s.cache.Put(ctx, p.Name(), code, raw); err != nil {
			s.logger.Warn("lookup cache write failed", "provider", p.Name(), "err", err)
		}
	}
	return cands, nil
}

// cached parses the provider's cached answer younger than maxAge. It
// reports no hit when there is none or it is unreadable, so the caller
// fetches, and an error when parsing it panicked.
func (s *Service) cached(ctx context.Context, p Provider, code string, maxAge time.Duration) ([]Candidate, bool, error) {
	raw, ok, err := s.cache.Get(ctx, p.Name(), code, maxAge)
	if err != nil {
		s.logger.Warn("lookup cache read failed", "provider", p.Name(), "err", err)
	}
	if !ok {
		return nil, false, nil
	}
	cands, err := s.parse(p, code, raw)
	if err == nil {
		metrics.ObserveLookupCacheHit(p.Name())
		return cands, true, nil
	}
	if _, panicked := errors.AsType[*recovery.PanicError](err); panicked {
		metrics.ObserveLookupError(p.Name())
		return nil, false, fmt.Errorf("parse cached: %w", err)
	}
	s.logger.Warn("cached lookup response unreadable, refetching", "provider", p.Name(), "err", err)
	return nil, false, nil
}

// fetch calls the provider's Fetch for at most the service's provider
// timeout, or the provider's own (Timed), and never past deadline. A panic
// in it or in FetchTimeout, which the router's recoverer cannot catch in
// this goroutine, fails the provider like an error.
func (s *Service) fetch(ctx context.Context, p Provider, code string, deadline time.Time) (json.RawMessage, error) {
	return recovery.Call(s.logger, "lookup provider panicked", func() (json.RawMessage, error) {
		timeout := s.timeout
		if t, ok := p.(Timed); ok {
			if d := t.FetchTimeout(); d > 0 {
				timeout = d
			}
		}
		if limit := time.Now().Add(timeout); limit.Before(deadline) {
			deadline = limit
		}
		ctx, cancel := context.WithDeadline(ctx, deadline)
		defer cancel()
		return p.Fetch(ctx, code)
	}, "provider", p.Name(), "barcode", code, "call", "fetch")
}

// parse calls the provider's Parse; a panic in it fails the provider like
// an unreadable answer.
func (s *Service) parse(p Provider, code string, raw json.RawMessage) ([]Candidate, error) {
	return recovery.Call(s.logger, "lookup provider panicked", func() ([]Candidate, error) {
		return p.Parse(code, raw)
	}, "provider", p.Name(), "barcode", code, "call", "parse")
}
