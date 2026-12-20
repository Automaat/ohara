package lookup_test

import (
	"context"
	"errors"
	"slices"
	"testing"
	"time"

	"github.com/Automaat/ohara/backend-go/internal/lookup"
	"github.com/Automaat/ohara/backend-go/internal/lookup/books"
	"github.com/Automaat/ohara/backend-go/internal/metrics"
)

type coverSearch struct {
	results []lookup.Candidate
	calls   int
}

func (*coverSearch) Name() string { return "cover_search_fixture" }
func (s *coverSearch) SearchText(context.Context, string, string) ([]lookup.Candidate, error) {
	s.calls++
	return s.results, nil
}

func TestBookCoverFallback(t *testing.T) {
	const code = "9788368240405"
	const cover = "https://example.org/front.jpg"
	for _, tt := range []struct {
		name, first, second, want string
		fail                      bool
		calls                     int
	}{
		{"national cover", cover, "", "eisbn", false, 1},
		{"cart after miss", "", cover, "skupszop_cover", false, 2},
		{"cart after error", "", cover, "skupszop_cover", true, 3},
		{"other edition", "", "", "cover_search_fixture", false, 2},
	} {
		t.Run(tt.name, func(t *testing.T) {
			c := book(code, "Dawca przysięgi. Cz. 2", 0.9)
			c.Title.Authors = []string{"Brandon Sanderson"}
			c.Title.OriginalTitle = new("Oathbringer")
			metadata := &lookup.Registry{}
			if err := metadata.Register(&fixedProvider{name: "bn", cands: []lookup.Candidate{c}}, time.Hour); err != nil {
				t.Fatal(err)
			}
			covers := &lookup.Registry{}
			calls := 0
			for _, source := range []string{"eisbn", "skupszop_cover"} {
				provider := books.CoverProvider{Source: source, Find: func(_ context.Context, isbn string) (string, string, error) {
					calls++
					if isbn != code {
						t.Errorf("isbn = %s", isbn)
					}
					if source == "eisbn" {
						if tt.fail {
							return "", metrics.SourceError, errors.New("unavailable")
						}
						return tt.first, metrics.SourceOK, nil
					}
					return tt.second, metrics.SourceOK, nil
				}}
				if err := covers.Register(provider, time.Hour); err != nil {
					t.Fatal(err)
				}
			}
			other := book("", "Oathbringer", 0.6)
			other.Title.Authors = c.Title.Authors
			other.CoverURL = cover
			wrong := other
			wrong.Title.Authors = []string{"Someone Else"}
			wrong.CoverURL = "https://example.org/wrong"
			part := wrong
			part.Title.Authors = c.Title.Authors
			part.Title.Name = "Dawca przysięgi. Cz. 1"
			second := other
			second.CoverURL = "https://example.org/another"
			search := &coverSearch{results: []lookup.Candidate{wrong, part, other, second}}
			svc := lookup.NewService(metadata, &memCache{}, discard()).WithBookCovers(covers, search)
			for range 2 {
				res := svc.Lookup(t.Context(), code)
				if len(res.Candidates) != 1 || res.NeedsConfirmation || len(res.Errors) != 0 {
					t.Fatalf("lookup = %+v", res)
				}
				got := res.Candidates[0]
				if got.CoverURL != cover || got.Title.Name != c.Title.Name || got.Confidence != c.Confidence || !slices.Equal(got.Sources, []string{"bn", tt.want}) {
					t.Fatalf("got %+v", got)
				}
			}
			if calls != tt.calls || (search.calls == 1) != (tt.want == search.Name()) {
				t.Fatalf("catalog calls = %d, text searches = %d", calls, search.calls)
			}
		})
	}
}

func TestSkipBookCover(t *testing.T) {
	const code = "9788375780635"
	for _, tc := range []struct{ name, kind, code, existing string }{
		{"covered", "book", code, "https://example.org/existing"},
		{"movie", "movie", code, ""},
		{"foreign", "book", "9781529361872", ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			c := book(tc.code, "Title", 0.9)
			c.Type, c.CoverURL = tc.kind, tc.existing
			metadata, covers := &lookup.Registry{}, &lookup.Registry{}
			if err := metadata.Register(&fixedProvider{name: "metadata", cands: []lookup.Candidate{c}}, time.Hour); err != nil {
				t.Fatal(err)
			}
			if err := covers.Register(books.CoverProvider{Source: "eisbn", Find: func(context.Context, string) (string, string, error) {
				t.Error("unexpected request")
				return "", metrics.SourceOK, nil
			}}, time.Hour); err != nil {
				t.Fatal(err)
			}
			svc := lookup.NewService(metadata, nil, discard()).WithBookCovers(covers, nil)
			res := svc.Lookup(t.Context(), tc.code)
			if len(res.Candidates) != 1 || res.Candidates[0].CoverURL != tc.existing {
				t.Fatalf("got %+v", res)
			}
		})
	}
}
