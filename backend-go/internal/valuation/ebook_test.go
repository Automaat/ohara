package valuation

import (
	"context"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/Automaat/ohara/backend-go/internal/dbtest"
	"github.com/Automaat/ohara/backend-go/internal/deals"
	"github.com/Automaat/ohara/backend-go/internal/server"
)

// TestEbooksAreListedWithoutAValue owns an ebook of a book that is also
// owned in print: the run asks the buy-back about the print ISBN only,
// stores no price for the ebook, and Wartość lists the ebook copy without
// a range, while the print copy keeps the OLX prices of its title.
func TestEbooksAreListedWithoutAValue(t *testing.T) {
	pool := dbtest.Migrated(t)
	seed(t, pool)
	exec(t, pool, `INSERT INTO edition (id, title_id, barcode, format) OVERRIDING SYSTEM VALUE
		VALUES (41, 1, '9788308073216', 'ebook')`)
	exec(t, pool, `INSERT INTO copy (edition_id, status, price_cents) VALUES (41, 'owned', 2900)`)
	olx := &fakeSource{name: "olx", listings: []deals.Listing{
		listing("1", "Katedra Jacek Dukaj", 2000, used()),
		listing("2", "Katedra Dukaj książka", 2100, used()),
		listing("3", "Dukaj Katedra", 2200, used()),
	}}
	bb := &fakeBuyBack{quotes: map[string]Quote{
		"9788308073209": {Offered: true, Cents: 537},
		"9788308073216": {Offered: true, Cents: 900},
	}}
	r := newTestRunner(pool, bb, olx)
	logger := slog.New(slog.DiscardHandler)
	srv := httptest.NewServer(server.New(server.Config{}, logger, server.Deps{DB: pool, API: []server.Mounter{NewHandler(r.store, r, logger)}}))
	t.Cleanup(srv.Close)

	res, err := r.Run(context.Background())
	if err != nil {
		t.Fatalf("Run: %v", err)
	}
	if res.Editions != 2 {
		t.Fatalf("Run valued %d editions, want the print book and the film", res.Editions)
	}
	if strings.Join(bb.asked, ",") != "9788308073209" {
		t.Fatalf("buy-back asked for %v, want the print book only", bb.asked)
	}
	var prices int
	if err := pool.QueryRow(context.Background(), `SELECT count(*) FROM price_observation WHERE edition_id = 41`).Scan(&prices); err != nil || prices != 0 {
		t.Fatalf("ebook edition has %d prices, %v", prices, err)
	}

	var view View
	if code := get(t, srv.URL+"/api/valuation", &view); code != http.StatusOK {
		t.Fatalf("GET = %d", code)
	}
	var ebook, paper bool
	for _, c := range view.Copies {
		switch c.EditionID {
		case 41:
			ebook = true
			if c.Floor != nil || c.Mid != nil || c.Ceiling != nil || c.LikelySold != nil {
				t.Fatalf("ebook copy = %+v, want it listed without a value", c)
			}
		case 10:
			paper = c.Mid != nil
		}
	}
	if !ebook || !paper {
		t.Fatalf("valuation copies = %+v, want the ebook without a value and the print book with a mid", view.Copies)
	}
}

// TestAPrintEditionEditedToAnEbookLosesItsValue values a print book, then
// edits its edition to an ebook: the prices stored for the print edition
// no longer value its copy, the summary or the title's used markets.
func TestAPrintEditionEditedToAnEbookLosesItsValue(t *testing.T) {
	pool := dbtest.Migrated(t)
	seed(t, pool)
	olx := &fakeSource{name: "olx", listings: []deals.Listing{
		listing("1", "Katedra Jacek Dukaj", 2000, used()),
		listing("2", "Katedra Dukaj książka", 2100, used()),
		listing("3", "Dukaj Katedra", 2200, used()),
	}}
	bb := &fakeBuyBack{quotes: map[string]Quote{"9788308073209": {Offered: true, Cents: 537}}}
	r := newTestRunner(pool, bb, olx)
	logger := slog.New(slog.DiscardHandler)
	srv := httptest.NewServer(server.New(server.Config{}, logger, server.Deps{DB: pool, API: []server.Mounter{NewHandler(r.store, r, logger)}}))
	t.Cleanup(srv.Close)
	ctx := context.Background()
	katedra := func() CopyValue {
		t.Helper()
		var view View
		if code := get(t, srv.URL+"/api/valuation", &view); code != http.StatusOK {
			t.Fatalf("GET = %d", code)
		}
		for _, c := range view.Copies {
			if c.EditionID == 10 {
				return c
			}
		}
		t.Fatalf("valuation does not list the book: %+v", view.Copies)
		return CopyValue{}
	}

	if _, err := r.Run(ctx); err != nil {
		t.Fatalf("Run: %v", err)
	}
	if c := katedra(); c.Floor == nil || c.Mid == nil {
		t.Fatalf("print copy = %+v, want a floor and a mid", c)
	}

	exec(t, pool, `UPDATE edition SET format = 'ebook', binding = NULL, updated_at = now() WHERE id = 10`)
	if _, err := r.Run(ctx); err != nil {
		t.Fatalf("Run: %v", err)
	}
	if c := katedra(); c.Floor != nil || c.Mid != nil || c.Ceiling != nil {
		t.Fatalf("ebook copy = %+v, want it listed without a value", c)
	}
	markets, err := r.store.Markets(ctx, 90*24*time.Hour, 1)
	if err != nil || len(markets) != 0 {
		t.Fatalf("Markets = %+v, %v, want none for the ebook", markets, err)
	}
}
