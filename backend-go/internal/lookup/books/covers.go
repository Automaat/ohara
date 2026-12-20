package books

import (
	"context"
	"encoding/json"
	"encoding/xml"
	"fmt"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"

	"github.com/Automaat/ohara/backend-go/internal/barcode"
	"github.com/Automaat/ohara/backend-go/internal/fetch"
	"github.com/Automaat/ohara/backend-go/internal/lookup"
	"github.com/Automaat/ohara/backend-go/internal/metrics"
)

// CoverProvider caches only the public image URL, never a shop's session or cart.
type CoverProvider struct {
	Source  string
	Find    func(context.Context, string) (string, string, error)
	Timeout time.Duration
}

func (p CoverProvider) Name() string                { return p.Source }
func (p CoverProvider) FetchTimeout() time.Duration { return p.Timeout }
func (CoverProvider) Accepts(code string) bool {
	return barcode.IsBook(code) && strings.HasPrefix(code, "97883")
}

func (p CoverProvider) Fetch(ctx context.Context, code string) (json.RawMessage, error) {
	start := time.Now()
	image, status, err := p.Find(ctx, code)
	metrics.ObserveSourceDuration(p.Source, time.Since(start))
	metrics.ObserveSource(p.Source, status)
	if err != nil {
		return nil, err
	}
	count := 0
	if image != "" {
		count = 1
	}
	metrics.SetSourceResults(p.Source, count)
	return json.Marshal(image)
}

func (CoverProvider) Parse(code string, raw json.RawMessage) ([]lookup.Candidate, error) {
	var image string
	if err := json.Unmarshal(raw, &image); err != nil {
		return nil, err
	}
	if image == "" {
		return nil, nil
	}
	return []lookup.Candidate{{Type: "book", Edition: lookup.EditionFields{Barcode: code}, CoverURL: image}}, nil
}

// EISBN reads publisher-provided front covers in the national ISBN registry.
type EISBN struct {
	Client  *http.Client
	BaseURL string
}

type onixMessage struct {
	XMLName  xml.Name `xml:"ONIXMessage"`
	Products []struct {
		Identifiers []struct {
			Type  string `xml:"ProductIDType"`
			Value string `xml:"IDValue"`
		} `xml:"ProductIdentifier"`
		Resources []struct {
			Type  string   `xml:"ResourceContentType"`
			Mode  string   `xml:"ResourceMode"`
			Links []string `xml:"ResourceVersion>ResourceLink"`
		} `xml:"CollateralDetail>SupportingResource"`
	} `xml:"Product"`
}

var eisbnImage = regexp.MustCompile(`^https://e-isbn\.pl/IsbnWeb/record/show_cover\.jpg\?picture_id=[0-9]+$`)

// Cover accepts only an ONIX front cover on the product with the requested ISBN.
func (p EISBN) Cover(ctx context.Context, code string) (string, string, error) {
	res, err := fetch.Do(ctx, p.Client, fetch.Request{
		URL:    p.BaseURL + "/IsbnWeb/api.xml?isbn=" + url.QueryEscape(code),
		Header: http.Header{"Accept": {"application/xml"}, "User-Agent": {userAgent}}, MaxBody: maxBody,
	})
	if err != nil {
		return "", fetch.Outcome(err), err
	}
	var msg onixMessage
	if err := xml.Unmarshal(res.Body, &msg); err != nil {
		return "", metrics.SourceParseError, fmt.Errorf("e-isbn: %w", err)
	}
	for _, product := range msg.Products {
		match := false
		for _, id := range product.Identifiers {
			if id.Type == "15" && id.Value == code {
				match = true
				break
			}
		}
		if !match {
			continue
		}
		for _, resource := range product.Resources {
			if resource.Type != "01" || resource.Mode != "03" {
				continue
			}
			for _, link := range resource.Links {
				if eisbnImage.MatchString(link) {
					return link, metrics.SourceOK, nil
				}
			}
		}
	}
	return "", metrics.SourceOK, nil
}
