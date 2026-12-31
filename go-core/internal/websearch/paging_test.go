package websearch

import (
	"context"
	"testing"
)

func TestOutOfPoolBookmarkDoesNotFetchOrAllocateCache(t *testing.T) {
	c := New("http://127.0.0.1:1")
	for _, tc := range [][2]int{{7, 100}, {601, 1}, {31, 20}} {
		result, err := c.SearchPage(context.Background(), "fixture", "general", tc[0], tc[1])
		if err != nil || result.HasMore || len(result.Hits) != 0 || result.Page != tc[0] || result.PageSize != tc[1] || len(c.pools) != 0 {
			t.Fatalf("%v: %#v %v", tc, result, err)
		}
	}
}
