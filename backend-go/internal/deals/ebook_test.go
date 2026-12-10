package deals

import (
	"context"
	"testing"

	"github.com/Automaat/ohara/backend-go/internal/dbtest"
)

func katedra(format *string, maxPrice *int64) *Want {
	w := book("Katedra", "Jacek Dukaj")
	w.Format = format
	w.MaxPriceCents = maxPrice
	return &w
}

func TestWantsLeaveEbooksOut(t *testing.T) {
	pool := dbtest.Migrated(t)
	ctx := context.Background()
	wishlist(t, pool, katedra(new("ebook"), new(int64(5000))))
	paper := wishlist(t, pool, katedra(nil, new(int64(5000))))
	audio := wishlist(t, pool, katedra(new(FormatAudiobook), new(int64(5000))))
	store := NewStore(pool)
	wants, err := store.Wants(ctx)
	if err != nil || len(wants) != 2 || wants[0].CopyID != paper || wants[1].CopyID != audio {
		t.Fatalf("Wants = %+v, %v, want the print book and the audiobook", wants, err)
	}
	if n, err := store.SearchedWishCount(ctx, false); err != nil || n != 2 {
		t.Fatalf("SearchedWishCount = %d, %v, want 2", n, err)
	}
}

func TestRunSearchesNoListingForAnEbook(t *testing.T) {
	pool := dbtest.Migrated(t)
	wishlist(t, pool, katedra(new("ebook"), new(int64(100000))))
	olx := olxFixture(t)
	res := mustRun(t, newTestHunter(pool, &fakeNotifier{}, olx))
	if res.Wants != 0 || res.Matched != 0 || res.Alerts != 0 || len(olx.queries) != 0 {
		t.Fatalf("run = %+v, queries %q, want no search for an ebook", res, olx.queries)
	}
}

func TestAWishMovedToAnEbookLeavesItsListingsAndAlerts(t *testing.T) {
	pool := dbtest.Migrated(t)
	ctx := context.Background()
	copyID := wishlist(t, pool, katedra(nil, new(int64(6000))))
	store := NewStore(pool)
	wants, err := store.Wants(ctx)
	if err != nil || len(wants) != 1 {
		t.Fatalf("Wants = %d, %v", len(wants), err)
	}
	l := Listing{Source: "olx", ExternalID: "1", Title: "Katedra Jacek Dukaj", PriceCents: 4000}
	if _, _, err := store.Record(ctx, &l, &wants[0], true); err != nil {
		t.Fatalf("Record: %v", err)
	}
	state := func() (int, int) {
		t.Helper()
		matched, err := store.Recent(ctx, RecentFilter{Limit: 50, Matched: true})
		if err != nil {
			t.Fatalf("Recent: %v", err)
		}
		alerts, err := store.PendingAlerts(ctx)
		if err != nil {
			t.Fatalf("PendingAlerts: %v", err)
		}
		return len(matched), len(alerts)
	}
	if matched, pending := state(); matched != 1 || pending != 1 {
		t.Fatalf("print wish: matched %d, pending %d, want 1 each", matched, pending)
	}

	if _, err := pool.Exec(ctx, `UPDATE edition SET format = 'ebook'
		WHERE id = (SELECT edition_id FROM copy WHERE id = $1)`, copyID); err != nil {
		t.Fatalf("edit wish to an ebook: %v", err)
	}
	if matched, pending := state(); matched != 0 || pending != 0 {
		t.Fatalf("ebook wish: matched %d, pending %d, want none", matched, pending)
	}
}
