import { redirect } from "@sveltejs/kit";

/** The old Firestore-id URL: a corpse now lives at `/corpse/<rkey>` (D9). */
export const load = ({ params }: { params: { id: string } }) => {
  redirect(301, `/corpse/${params.id}`);
};
