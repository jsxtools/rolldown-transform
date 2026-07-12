import assert from "node:assert/strict";

import { rolldownTransform } from "../dist/rolldown-transform.js";

/** Return the median value from an array of benchmark samples. */
function median(values) {
	const sorted = values.toSorted((left, right) => left - right);

	return sorted[Math.floor(sorted.length / 2)];
}

/** Measure repeated synchronous invocations in nanoseconds. */
function measureSync(run, iterations) {
	const start = process.hrtime.bigint();

	for (let index = 0; index < iterations; ++index) run();

	return Number(process.hrtime.bigint() - start);
}

/** Measure repeated serial asynchronous invocations in nanoseconds. */
async function measureAsync(run, iterations) {
	const start = process.hrtime.bigint();

	for (let index = 0; index < iterations; ++index) await run();

	return Number(process.hrtime.bigint() - start);
}

/** Benchmark direct dispatch, native and fallback paths, and the previous async boundary. */
async function main() {
	const iterations = Number.parseInt(process.argv[2] ?? "1000000", 10);
	const sampleCount = 7;
	const warmupIterations = Math.min(iterations, 10000);
	const nativeMeta = { ast: {}, magicString: {}, moduleType: "js" };

	let callCount = 0;

	const handler = () => {
		++callCount;

		return null;
	};
	const hook = rolldownTransform({ handler });
	const runDirect = () => handler();
	const runRolldown = () => hook.handler("", "entry.js", nativeMeta);
	const runRollup = () => hook.handler("", "entry.js");
	const syncBenchmarks = [
		["direct handler", runDirect],
		["Rolldown native path", runRolldown],
		["Rollup fallback path", runRollup],
	];
	const runWithPreviousAsyncBoundary = async () => runRolldown();

	for (const [, run] of syncBenchmarks) measureSync(run, warmupIterations);

	await measureAsync(runWithPreviousAsyncBoundary, warmupIterations);

	const syncResults = syncBenchmarks.map(([name, run]) => [
		name,
		median(Array.from({ length: sampleCount }, () => measureSync(run, iterations))) / iterations,
	]);
	const asyncSamples = [];

	for (let index = 0; index < sampleCount; ++index) asyncSamples.push(await measureAsync(runWithPreviousAsyncBoundary, iterations));

	const asyncNanoseconds = median(asyncSamples) / iterations;
	const expectedCalls = (syncBenchmarks.length + 1) * (warmupIterations + sampleCount * iterations);

	assert.equal(callCount, expectedCalls);
	assert.equal(runRolldown(), null);

	for (const [name, nanoseconds] of syncResults) console.log(`${name}: ${nanoseconds.toFixed(1)} ns/op`);
	console.log(`previous async boundary: ${asyncNanoseconds.toFixed(1)} ns/op`);
}

await main();
