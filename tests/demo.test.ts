import test from "node:test";
import assert from "node:assert/strict";
import { POST } from "@/app/api/card/route";
import { demos } from "@/lib/demos";
import type { Card } from "@/types";
test("six offline demo variants are complete, ordered and fully referenced", async (t) => {
  const network = t.mock.method(globalThis, "fetch", () => {
    throw Error("Unexpected network");
  });
  for (const concept of demos)
    for (const purpose of ["flow", "latest"]) {
      const response = await POST(
        new Request("http://localhost/api/card", {
          method: "POST",
          body: JSON.stringify({ concept, purpose, demo: true }),
        }),
      );
      assert.equal(response.status, 200);
      const card: Card = await response.json();
      assert.equal(card.concept, concept);
      assert.equal(card.purpose, purpose);
      assert.ok(card.timeline.length >= 4 && card.timeline.length <= 6);
      assert.equal(
        new Set(card.timeline.map((n) => n.paperId)).size,
        card.timeline.length,
      );
      assert.deepEqual(
        card.timeline.map((n) => n.year),
        card.timeline.map((n) => n.year).sort(),
      );
      assert.equal(card.layer4.length, card.timeline.length);
      for (const layer of [card.layer1, card.layer2!, ...card.layer4]) {
        assert.ok(layer.evidenceIds.length);
        for (const id of layer.evidenceIds)
          assert.ok(card.evidences.find((e) => e.id === id && e.text && e.url));
      }
    }
  assert.equal(network.mock.calls.length, 0);
});
