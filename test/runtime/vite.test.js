import assert from "node:assert/strict";
import test from "node:test";
import { createServer as createVite6Server } from "vite6";
import { createServer as createVite7Server } from "vite7";
import { createServer as createVite8Server } from "vite8";

import { rolldownTransform } from "../../dist/rolldown-transform.js";

for (const [name, createServer] of [
	["Vite 6.4.3", createVite6Server],
	["Vite 7.3.6", createVite7Server],
	["Vite 8.1.4", createVite8Server],
]) {
	test(`runs through ${name}'s development transform pipeline`, async () => {
		let receivedMeta;

		const server = await createServer({
			appType: "custom",
			configFile: false,
			logLevel: "silent",
			optimizeDeps: { noDiscovery: true },
			plugins: [
				{
					name: "virtual-entry",
					resolveId(id) {
						return id === "/entry.ts" ? "\0entry.ts" : null;
					},
					load(id) {
						return id === "\0entry.ts" ? "export const value: number = 1;" : null;
					},
				},
				{
					name: "wrapped-transform",
					transform: rolldownTransform({
						filter: { id: /entry\.ts$/ },
						handler(_code, _id, meta) {
							receivedMeta = meta;
							assert.equal(meta.moduleType, "ts");
							assert.equal(meta.ast.type, "Program");
							meta.magicString.replace("1", "2");
							return { code: meta.magicString };
						},
					}),
				},
			],
			server: { hmr: false, middlewareMode: true },
		});

		try {
			const result = await server.transformRequest("/entry.ts");

			assert.match(result.code, /= 2;/);
			assert.equal(receivedMeta.ast, receivedMeta.ast);
			assert.equal(receivedMeta.magicString, receivedMeta.magicString);
		} finally {
			await server.close();
		}
	});
}
