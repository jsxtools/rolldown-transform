import type { Plugin } from "rollup";

import { rolldownTransform } from "../../src/rolldown-transform.js";

const transform = rolldownTransform({
	handler(_code, _id, meta) {
		return { code: meta.magicString };
	},
});
const plugin: Plugin = { name: "rollup-type-test", transform };

void plugin;
