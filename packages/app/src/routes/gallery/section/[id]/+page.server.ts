import { redirect } from "@sveltejs/kit";
import { CLUB_HANDLE } from "#lib/server/loom.ts";

/** The old Firestore-id URL: a section now lives at `/@<handle>/<rkey>` (D9). */
export const load = ({ params }: { params: { id: string } }) => {
  redirect(301, `/@${CLUB_HANDLE}/${params.id}`);
};
