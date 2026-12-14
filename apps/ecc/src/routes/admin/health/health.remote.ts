import { query } from "$app/server";
import { getLoom } from "#lib/server/loom.ts";
import { context, rkeyOf } from "../admin.server.ts";

export const integrityReport = query(async () => {
  await context();
  const { client } = await getLoom();
  const check = await client.Admin.dataCheck();
  return {
    sections: check.sections,
    corpses: check.corpses,
    checkedAt: new Date().toISOString(),
    brokenPanels: check.brokenPanels.map((item) => ({
      corpseId: rkeyOf(item.corpse),
      type: item.type,
      sectionId: rkeyOf(item.section),
      problem: item.problem,
    })),
    unused: check.unused.map(rkeyOf),
  };
});
