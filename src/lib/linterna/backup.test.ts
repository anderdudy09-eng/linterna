import assert from "node:assert/strict";
import test from "node:test";
import { parseBackup } from "./backup.ts";

test("versão malformada não entra no roteiro importado", () => {
  const raw = JSON.stringify({
    schema: 1,
    app: "linterna",
    projects: [{ id: "p", name: "A", createdAt: 1 }],
    scripts: [
      {
        id: "s",
        projectId: "p",
        title: "T",
        text: "oi",
        createdAt: 1,
        versions: [{ id: "v", at: 1, label: "ok", text: "oi", manual: true }, { no: "pe" }, null],
      },
    ],
  });
  const parsed = parseBackup(raw);
  assert.equal(parsed.scripts[0].versions.length, 1);
  assert.equal(parsed.scripts[0].versions[0].label, "ok");
});
