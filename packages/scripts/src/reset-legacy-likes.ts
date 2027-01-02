/**
 * Clears the Firestore-era like counts (the frozen `legacyLikes` on every
 * section and corpse). Real likes are records in other people's repos and are
 * never touched. It is a one-off, so it lives here and not in the admin.
 *
 *   pnpm --filter @ecc/scripts reset:legacy-likes                     # says what it would do
 *   pnpm --filter @ecc/scripts reset:legacy-likes -- --write --confirm-account <ECC_SERVICE_DID>
 *
 * Environment: ECC_DATABASE_URL (or NETLIFY_DB_URL), ECC_SERVICE_DID. The run is
 * recorded in the admin's activity list. It writes only to the index, so it needs
 * no PDS credential.
 */
import { parseArgs } from "node:util";
import { argv } from "./args.js";
import { Boot } from "./import/boot.js";
import { Config } from "./import/config.js";

const { values } = parseArgs({
  args: argv(),
  options: { write: { type: "boolean", default: false }, "confirm-account": { type: "string" } },
});

try {
  const settings = Config.read(process.env, "index");
  Config.assertConfirmed({
    write: values.write,
    confirmAccount: values["confirm-account"],
    appDid: settings.appDid,
  });
  if (!values.write) {
    console.log("dry run: would clear legacyLikes on every section and corpse (pass --write)");
  } else {
    const opened = await Boot.open(settings, { write: false });
    try {
      const updated = await opened.client.Admin.resetLegacyLikes(settings.appDid);
      console.log(`cleared the Firestore-era like count on ${updated} drawings`);
    } finally {
      await opened.close();
    }
  }
} catch (error) {
  if (error instanceof Config.ConfigError || error instanceof Config.ConfirmError) {
    console.error(`${error.name}: ${error.message}`);
    process.exit(1);
  }
  throw error;
}
