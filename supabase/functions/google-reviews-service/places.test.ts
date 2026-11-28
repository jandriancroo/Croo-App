import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { describePlacesError, isValidPlaceId, MAX_REVIEWS, normalizePlace, normalizeSearch } from "./places.ts";

Deno.test("normalizePlace keeps the 5 newest reviews and the overall rating", () => {
  const reviews = Array.from({ length: 7 }, (_, i) => ({
    name: `places/x/reviews/${i}`,
    rating: 4,
    text: { text: `r${i}` },
    publishTime: `2026-11-0${i + 1}T00:00:00Z`,
    authorAttribution: { displayName: `A${i}`, uri: "https://maps.google.com/u", photoUri: "javascript:alert(1)" },
  }));
  const out = normalizePlace({ rating: 4.46, userRatingCount: 321, reviews, googleMapsUri: "https://maps.google.com/?cid=1" });
  assertEquals(out.rating, 4.5);
  assertEquals(out.user_rating_count, 321);
  assertEquals(out.reviews.length, MAX_REVIEWS);
  assertEquals(out.reviews[0].text, "r6");
  assertEquals(out.reviews[0].authorPhotoUri, null);
  assertEquals(out.google_maps_uri, "https://maps.google.com/?cid=1");
});

Deno.test("normalizePlace handles an empty place", () => {
  assertEquals(normalizePlace({}), { rating: null, user_rating_count: null, reviews: [], google_maps_uri: null });
});

Deno.test("place IDs cannot change the request path", () => {
  assertEquals(isValidPlaceId("ChIJN1t_tDeuEmsRUsoyG83frY4"), true);
  assertEquals(isValidPlaceId("../places:searchText"), false);
  assertEquals(isValidPlaceId("abc?key=1"), false);
});

Deno.test("errors never echo the response body", () => {
  assertEquals(describePlacesError(403, { error: { status: "PERMISSION_DENIED", message: "API key AIza... invalid" } }), "places_http_403_PERMISSION_DENIED");
});

Deno.test("normalizeSearch drops bad IDs", () => {
  const out = normalizeSearch({ places: [{ id: "bad id" }, { id: "ChIJN1t_tDeuEmsRUsoyG83frY4", displayName: { text: "Coop's" } }] });
  assertEquals(out.length, 1);
  assertEquals(out[0].name, "Coop's");
});

import { needsFullPull, reviewItemRows } from "./places.ts";

Deno.test("needsFullPull: only no items or a higher count; no age rule", () => {
  const base = { storedCount: 100, hasItems: true, newCount: 100 };
  assertEquals(needsFullPull(base), false);
  assertEquals(needsFullPull({ ...base, newCount: 99 }), false);
  assertEquals(needsFullPull({ ...base, newCount: 101 }), true);
  assertEquals(needsFullPull({ ...base, hasItems: false }), true);
});

Deno.test("reviewItemRows skips reviews without a real Google name", () => {
  const out = normalizePlace({ reviews: [{ name: "places/x/reviews/1", publishTime: "2026-11-01T00:00:00Z" }, { rating: 5 }] });
  const rows = reviewItemRows("loc", out.reviews);
  assertEquals(rows.length, 1);
  assertEquals(rows[0].google_review_id, "places/x/reviews/1");
});
