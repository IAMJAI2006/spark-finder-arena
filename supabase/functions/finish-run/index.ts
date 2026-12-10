// Ends a solo run. The score is recomputed from the answers the database recorded,
// never taken from the client, then saved to the leaderboard and the player's profile.
// Also returns an AI career match based on the industries the player knew best.
import "@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "@supabase/server";
import { careerMatch } from "../_shared/ai.ts";

export default {
  fetch: withSupabase({ auth: "user" }, async (req, ctx) => {
    const userId = (ctx.userClaims?.id ?? ctx.jwtClaims?.sub) as string;
    const body = await req.json().catch(() => ({}));
    const runId = body?.run_id;
    if (typeof runId !== "string" || !/^[0-9a-f-]{36}$/i.test(runId)) {
      return Response.json({ error: "run_id is required" }, { status: 400 });
    }
    const admin = ctx.supabaseAdmin;
    const { data: result, error } = await admin.rpc("finalize_run", { p_run: runId, p_user: userId });
    if (error) return Response.json({ error: error.message }, { status: 400 });

    const { data: profile } = await admin.from("profiles").select("display_name").eq("id", userId).single();
    const match = await careerMatch(result.run_industries ?? {}, result.all_industries ?? {}, profile?.display_name ?? "Explorer");
    return Response.json({ ...result, match });
  }),
};
