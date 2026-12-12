// Local loom development. Does nothing unless LOOM_LOCAL is set.
//   pnpm run loom:local   # link every @loom-sdk/* to ../../loom
//   pnpm run loom:npm     # back to the npm versions
// The path is the loom checkout, relative to this repo's root. --force makes pnpm
// re-resolve even when the lockfile already satisfies the manifest. A local install
// rewrites pnpm-lock.yaml; restore it (`git checkout pnpm-lock.yaml`) before committing.

const path = require('node:path');

const local = process.env.LOOM_LOCAL;
const loomRoot = local ? path.resolve(__dirname, local) : undefined;
const fields = ['dependencies', 'devDependencies', 'optionalDependencies'];

module.exports = {
	hooks: {
		readPackage(pkg) {
			if (loomRoot === undefined) return pkg;
			for (const field of fields) {
				for (const name of Object.keys(pkg[field] ?? {})) {
					if (!name.startsWith('@loom-sdk/')) continue;
					pkg[field][name] = `link:${path.join(loomRoot, 'packages', name.slice('@loom-sdk/'.length))}`;
				}
			}
			return pkg;
		},
	},
};
