import assert from "node:assert/strict";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { rolldown } from "rolldown";

import { rolldownTransform } from "../../dist/rolldown-transform.js";

test("preserves hook options and calls the handler with its context", async () => {
	const filter = { id: /\.ts$/ };
	const context = { marker: "context" };
	let receivedContext;
	const hook = rolldownTransform({
		filter,
		order: "pre",
		handler() {
			receivedContext = this;
			return null;
		},
	});

	assert.equal(hook.filter, filter);
	assert.equal(hook.order, "pre");
	assert.equal(await hook.handler.call(context, "", "file.ts"), null);
	assert.equal(receivedContext, context);
});

test("creates Vite fallback metadata and normalizes MagicString results", async () => {
	let receivedMeta;

	const hook = rolldownTransform({
		async handler(_code, _id, meta) {
			receivedMeta = meta;
			assert.equal(meta.moduleType, "tsx");
			assert.equal(meta.ssr, true);
			assert.equal(meta.ast.type, "Program");
			meta.magicString.prepend("/* transformed */\n");
			return { code: meta.magicString };
		},
	});

	const result = await hook.handler("const value: number = 1;", "/src/file.vue?vue&type=script&lang.tsx", { ssr: true });

	assert.equal(result.code, "/* transformed */\nconst value: number = 1;");
	assert.equal(typeof result.map, "string");
	assert.equal(receivedMeta.magicString, receivedMeta.magicString);
	assert.equal(receivedMeta.ast, receivedMeta.ast);
});

test("passes complete Rolldown metadata and synchronous results through", () => {
	const ast = { type: "Program" };
	const magicString = { marker: "native" };
	const meta = { ast, magicString, moduleType: "js" };

	let receivedMeta;

	const hook = rolldownTransform({
		handler(_code, _id, value) {
			receivedMeta = value;
			return { code: "unchanged" };
		},
	});

	const result = hook.handler("", "file.js", meta);

	assert.equal(result instanceof Promise, false);
	assert.deepEqual(result, { code: "unchanged" });
	assert.equal(receivedMeta, meta);
});

test("does not read lazy metadata before the handler requests it", () => {
	const meta = { moduleType: "js" };

	Object.defineProperties(meta, {
		ast: {
			get() {
				throw new Error("AST was read eagerly");
			},
		},
		magicString: {
			get() {
				throw new Error("MagicString was read eagerly");
			},
		},
	});

	const hook = rolldownTransform({
		handler() {
			return null;
		},
	});

	assert.equal(hook.handler("", "file.js", meta), null);
});

test("infers common module types", async () => {
	const values = new Map();
	const hook = rolldownTransform({
		handler(_code, id, meta) {
			values.set(id, meta.moduleType);
			return null;
		},
	});

	for (const id of ["file.mjs", "file.mts", "file.jsx?raw", "file.txt", "virtual-module", "virtual?file=.ts"]) {
		await hook.handler("", id);
	}

	assert.deepEqual([...values.values()], ["js", "ts", "jsx", "text", "js", "js"]);
});

test("adds a module type to otherwise complete legacy metadata", async () => {
	const existingMeta = { ast: { type: "Program" }, magicString: { marker: "existing" }, ssr: true };

	let receivedMeta;

	const hook = rolldownTransform({
		handler(_code, _id, meta) {
			receivedMeta = meta;
			return null;
		},
	});

	await hook.handler("", "file.ts", existingMeta);

	assert.notEqual(receivedMeta, existingMeta);
	assert.equal(receivedMeta.moduleType, "ts");
	assert.equal(receivedMeta.ast, existingMeta.ast);
	assert.equal(receivedMeta.magicString, existingMeta.magicString);
	assert.equal(receivedMeta.ssr, true);
});

test("preserves synchronous fallback results and an explicitly null source map", () => {
	const hook = rolldownTransform({
		handler(_code, _id, meta) {
			meta.magicString.append("!");
			return { code: meta.magicString, map: null };
		},
	});

	const result = hook.handler("value", "file.js");

	assert.equal(result instanceof Promise, false);
	assert.deepEqual(result, { code: "value!", map: null });
});

test("normalizes asynchronous results from another JavaScript realm", async () => {
	const ForeignPromise = runInNewContext("Promise");
	const hook = rolldownTransform({
		handler(_code, _id, meta) {
			meta.magicString.append("!");

			return ForeignPromise.resolve({ code: meta.magicString });
		},
	});
	const pendingResult = hook.handler("value", "file.js");

	assert.equal(pendingResult instanceof Promise, false);

	const result = await pendingResult;

	assert.equal(result.code, "value!");
	assert.equal(typeof result.map, "string");
});

test("recognizes RolldownMagicString results by their public brand", () => {
	const hook = rolldownTransform({
		handler(_code, _id, meta) {
			const { magicString } = meta;

			magicString.append("!");

			return {
				code: {
					isRolldownMagicString: true,
					generateMap: magicString.generateMap.bind(magicString),
					toString: magicString.toString.bind(magicString),
				},
			};
		},
	});
	const result = hook.handler("value", "file.js");

	assert.equal(result.code, "value!");
	assert.equal(typeof result.map, "string");
});

test("runs through the Rolldown plugin pipeline", async () => {
	let receivedNativeMeta = false;

	const bundle = await rolldown({
		input: "entry.ts",
		plugins: [
			{
				name: "virtual-entry",
				resolveId(id) {
					return id === "entry.ts" ? id : null;
				},
				load(id) {
					return id === "entry.ts" ? { code: "export const value: number = 1;", moduleType: "ts" } : null;
				},
			},
			{
				name: "wrapped-transform",
				transform: rolldownTransform({
					filter: { id: /entry\.ts$/ },
					handler(_code, _id, meta) {
						receivedNativeMeta = meta.moduleType === "ts" && meta.ast.type === "Program";
						meta.magicString.replace("1", "2");
						return { code: meta.magicString };
					},
				}),
			},
		],
	});

	try {
		const { output } = await bundle.generate({ format: "es" });

		assert.equal(receivedNativeMeta, true);
		assert.match(output[0].code, /value = 2/);
	} finally {
		await bundle.close();
	}
});
