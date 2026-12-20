package lookup

import (
	"context"
	"encoding/json"
	"slices"
	"strings"
	"time"
	"unicode"

	"github.com/Automaat/ohara/backend-go/internal/barcode"
	"github.com/Automaat/ohara/backend-go/internal/metrics"
)

// WithBookCovers adds optional artwork without turning a cover into an identification.
func (s *Service) WithBookCovers(covers *Registry, search TextSearcher) *Service {
	s.bookCovers, s.bookSearch = covers, search
	if search != nil {
		metrics.InitLookupProvider(textCover{TextSearcher: search}.Name())
	}
	return s
}

func (s *Service) fillBookCover(ctx context.Context, c *Candidate, code string, recheck bool, deadline time.Time) {
	if c.Type != "book" || c.Confidence < mergeMinConfidence || c.CoverURL != "" || c.Edition.Barcode != code || !barcode.IsBook(code) {
		return
	}
	ctx, cancel := context.WithDeadline(ctx, deadline)
	defer cancel()
	for _, e := range s.bookCovers.entries {
		if scoped, ok := e.provider.(Scoped); ok && !scoped.Accepts(code) {
			continue
		}
		found, err := s.query(ctx, e, code, recheck, deadline)
		if err != nil {
			s.logger.WarnContext(ctx, "book cover lookup failed", "provider", e.provider.Name(), "err", err)
			continue
		}
		if len(found) > 0 && found[0].CoverURL != "" && found[0].Edition.Barcode == code {
			c.CoverURL = found[0].CoverURL
			c.Sources = append(c.Sources, e.provider.Name())
			return
		}
	}
	if s.bookSearch == nil || len(c.Title.Authors) == 0 || ctx.Err() != nil {
		return
	}
	provider := textCover{TextSearcher: s.bookSearch, title: c.Title}
	results, err := s.query(ctx, entry{provider: provider, ttl: 24 * time.Hour}, code, recheck, deadline)
	if err != nil {
		s.logger.WarnContext(ctx, "book cover search failed", "provider", s.bookSearch.Name(), "err", err)
		return
	}
	c.CoverURL = alternateCover(c.Title, results)
	if c.CoverURL != "" && !slices.Contains(c.Sources, s.bookSearch.Name()) {
		c.Sources = append(c.Sources, s.bookSearch.Name())
	}
}

type textCover struct {
	TextSearcher
	title TitleFields
}

func (p textCover) Name() string              { return p.TextSearcher.Name() + "_cover" }
func (textCover) FetchTimeout() time.Duration { return 2 * time.Second }

func (p textCover) Fetch(ctx context.Context, _ string) (json.RawMessage, error) {
	results, err := p.SearchText(ctx, p.title.Name+" "+p.title.Authors[0], "")
	if err != nil {
		return nil, err
	}
	return json.Marshal(results)
}

func (textCover) Parse(_ string, raw json.RawMessage) ([]Candidate, error) {
	var results []Candidate
	err := json.Unmarshal(raw, &results)
	return results, err
}

func alternateCover(title TitleFields, results []Candidate) string {
	for _, name := range []*string{&title.Name, title.PolishTitle, title.OriginalTitle} {
		if name == nil || bookKey(*name) == "" {
			continue
		}
		for i := range results {
			other := &results[i]
			if other.Type != "book" || !strings.HasPrefix(other.CoverURL, "https://") || bookKey(other.Title.Name) != bookKey(*name) {
				continue
			}
			for _, author := range title.Authors {
				if bookKey(author) != "" && slices.ContainsFunc(other.Title.Authors, func(a string) bool { return bookKey(a) == bookKey(author) }) {
					return other.CoverURL
				}
			}
		}
	}
	return ""
}

func bookKey(s string) string {
	words := strings.FieldsFunc(strings.ToLower(s), func(r rune) bool { return !unicode.IsLetter(r) && !unicode.IsNumber(r) })
	if len(words) > 1 && words[0] == "the" {
		words = words[1:]
	}
	return strings.Join(words, " ")
}
