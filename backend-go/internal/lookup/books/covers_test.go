package books_test

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/Automaat/ohara/backend-go/internal/lookup/books"
	"github.com/Automaat/ohara/backend-go/internal/metrics"
)

func TestEISBNFrontCover(t *testing.T) {
	const code = "9788367016698"
	const link = "https://e-isbn.pl/IsbnWeb/record/show_cover.jpg?picture_id=138948"
	const record = `<ONIXMessage xmlns="http://ns.editeur.org/onix/3.0/reference">
 <Product><ProductIdentifier><ProductIDType>15</ProductIDType><IDValue>` + code + `</IDValue></ProductIdentifier>
 <CollateralDetail><SupportingResource><ResourceContentType>01</ResourceContentType><ResourceMode>03</ResourceMode>
 <ResourceVersion><ResourceLink>` + link + `</ResourceLink></ResourceVersion></SupportingResource></CollateralDetail>
 </Product></ONIXMessage>`
	for _, tt := range []struct {
		name, body, want string
		malformed        bool
	}{
		{"cover", record, link, false},
		{"other ISBN", strings.Replace(record, code, "9788379648580", 1), "", false},
		{"back cover", strings.Replace(record, ">01<", ">02<", 1), "", false},
		{"foreign host", strings.Replace(record, "https://e-isbn.pl/", "https://example.org/", 1), "", false},
		{"absent", "<ONIXMessage/>", "", false},
		{"invalid document", "<html/>", "", true},
	} {
		t.Run(tt.name, func(t *testing.T) {
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.URL.Path != "/IsbnWeb/api.xml" || r.URL.Query().Get("isbn") != code {
					t.Errorf("url = %v", r.URL)
				}
				_, _ = fmt.Fprint(w, tt.body)
			}))
			defer server.Close()
			api := books.EISBN{BaseURL: server.URL, Client: server.Client()}
			got, status, err := api.Cover(t.Context(), code)
			if got != tt.want || (err != nil) != tt.malformed || (status == metrics.SourceParseError) != tt.malformed {
				t.Fatalf("cover = %q, status %s, error %v", got, status, err)
			}
		})
	}
}
