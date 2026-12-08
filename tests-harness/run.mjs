import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const files = [
  "src/lib/linterna/voice.test.ts",
  "src/lib/linterna/voice-follow.test.ts",
  "src/lib/linterna/net-guard.test.ts",
  "src/lib/linterna/text-voice.test.ts",
  "src/lib/linterna/quota.test.ts",
  "src/lib/linterna/quota-db.test.ts",
  "src/lib/linterna/persist.test.ts",
  "src/lib/linterna/roll.test.ts",
  "src/lib/linterna/backup.test.ts",
];

const result = spawnSync(process.execPath, ["--experimental-strip-types", "--test", ...files], {
  cwd: root,
  stdio: "inherit",
});
process.exit(result.status ?? 1);
