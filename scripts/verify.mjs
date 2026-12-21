import { spawnSync } from "node:child_process";

const steps = ["test", "typecheck", "build"];

for (const step of steps) {
  console.log(`\n==> Running npm run ${step}`);
  const result = spawnSync("npm", ["run", step], {
    stdio: "inherit",
    shell: process.platform === "win32",
  });

  if (result.error) {
    console.error(`Failed to start npm run ${step}:`, result.error.message);
    process.exit(1);
  }

  if (result.status !== 0) {
    console.error(`Step "${step}" failed with exit code ${result.status ?? 1}`);
    process.exit(result.status ?? 1);
  }
}

console.log("\n==> All verify checks passed.");
