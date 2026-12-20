package valuation

import (
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/Automaat/ohara/backend-go/internal/metrics"
)

func TestSkupSzopCover(t *testing.T) {
	const code = "9788308073209"
	const want = "https://skupszop.pl/images/items/9788308073209/963938/webp/thumbnail.webp"
	for _, tt := range []struct{ name, replacement, expected string }{
		{"second item", want, want},
		{"missing image", "", ""},
		{"wrong ISBN", strings.Replace(want, code, "9788308074770", 1), ""},
		{"wrong host", strings.Replace(want, "skupszop.pl", "example.com", 1), ""},
	} {
		t.Run(tt.name, func(t *testing.T) {
			shop := newFakeShop(t)
			shop.cart = []byte(strings.ReplaceAll(string(shop.cart), want, tt.replacement))
			srv := httptest.NewServer(shop)
			defer srv.Close()
			source := SkupSzop{BaseURL: srv.URL, Client: srv.Client()}
			got, status, err := source.Cover(t.Context(), code)
			if err != nil || status != metrics.SourceOK || got != tt.expected {
				t.Fatalf("got %q, status %s, error %v", got, status, err)
			}
		})
	}
}
