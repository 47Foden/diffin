import { loadEnvConfig } from "@next/env";
import { writeFile, mkdir, rename } from "node:fs/promises";
import { POST } from "@/app/api/card/route";
import { demos } from "@/lib/demos";
import { snapshotPath } from "@/lib/snapshots";
import { sleep } from "@/lib/http";
import type { Card } from "@/types";
async function prewarm() {
  loadEnvConfig(process.cwd());
  await mkdir("data/cache", { recursive: true });
  let count = 0,
    live = 0;
  for (const concept of demos)
    for (const purpose of ["flow", "latest"] as const) {
      if (count++) await sleep(3100);
      const q = { concept, purpose };
      try {
        const res = await POST(
          new Request("http://localhost/api/card", {
            method: "POST",
            body: JSON.stringify(q),
          }),
        );
        const card: Card & { saved?: boolean; stale?: boolean } =
          await res.json();
        if (!res.ok || card.timeline.length < 4)
          throw Error("insufficient data " + res.status);
        if (!card.saved && !card.stale) {
          const path = snapshotPath(q)!;
          await writeFile(path + ".tmp", JSON.stringify(card, null, 2) + "\n");
          await rename(path + ".tmp", path);
          live++;
        }
        console.info(
          concept,
          purpose,
          card.timeline.length,
          card.saved || card.stale ? "preserved snapshot" : "generated",
        );
      } catch (e) {
        console.error(concept, purpose, String(e));
        process.exitCode = 1;
      }
    }
  console.log("Generated or loaded live cache:", live, "of", count);
  if (!live)
    console.warn(
      "No live snapshots updated. Check API credentials and quotas.",
    );
}
prewarm().catch((e) => {
  console.error(String(e));
  process.exitCode = 1;
});
