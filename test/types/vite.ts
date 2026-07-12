import type { Plugin as Vite6Plugin } from "vite6";
import type { Plugin as Vite7Plugin } from "vite7";
import type { Plugin as Vite8Plugin } from "vite8";

import { rolldownTransform } from "../../src/rolldown-transform.js";

const transform = rolldownTransform({
	handler(_code, _id, meta) {
		return { code: meta.magicString };
	},
});

const vite6Plugin: Vite6Plugin = { name: "vite-6-type-test", transform };
const vite7Plugin: Vite7Plugin = { name: "vite-7-type-test", transform };
const vite8Plugin: Vite8Plugin = { name: "vite-8-type-test", transform };

void [vite6Plugin, vite7Plugin, vite8Plugin];
