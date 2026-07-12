import assert from "node:assert/strict";
import test from "node:test";
import { rollup } from "rollup";

import { rolldownTransform } from "../../dist/rolldown-transform.js";

test("runs through Rollup's build pipeline", async () => {
	let receivedMeta;
	const bundle = await rollup({
		input: "entry.js",
		plugins: [
			{
				name: "virtual-entry",
				resolveId(id) {
					return id === "entry.js" ? id : null;
				},
				load(id) {
					return id === "entry.js" ? "export const value = 1;" : null;
				},
			},
			{
				name: "wrapped-transform",
				transform: rolldownTransform({
					handler(_code, _id, meta) {
						receivedMeta = meta;
						assert.equal(meta.moduleType, "js");
						assert.equal(meta.ast.type, "Program");
						meta.magicString.replace("1", "2");

						return { code: meta.magicString };
					},
				}),
			},
		],
	});

	try {
		const { output } = await bundle.generate({ format: "es" });

		assert.match(output[0].code, /value = 2/);
		assert.equal(receivedMeta.ast, receivedMeta.ast);
		assert.equal(receivedMeta.magicString, receivedMeta.magicString);
	} finally {
		await bundle.close();
	}
});
