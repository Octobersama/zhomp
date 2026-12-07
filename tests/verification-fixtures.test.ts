import { strict as assert } from "node:assert";
import { test } from "bun:test";
import { runCommand } from "./verification-fixtures";

test("command results preserve a program's exit status and both output streams", async () => {
	const result = await runCommand(process.execPath, ["--no-install", "--no-env-file", "-e", 'process.stdout.write("out"); process.stderr.write("err"); process.exitCode = 7;']);
	assert.deepEqual(result, { exitCode: 7, stdout: "out", stderr: "err" });
});

// This checks OS child termination; a fake timer cannot exercise the spawned process's deadline.
test("a command deadline reports the timeout instead of a silent program failure", async () => {
	const result = await runCommand(process.execPath, ["--no-install", "--no-env-file", "-e", "setInterval(() => {}, 1000);"], { timeout: 100 });
	assert.equal(result.exitCode, 1);
	assert.ok(result.stderr.includes(`Command timed out after 100 ms: ${process.execPath}`));
});
