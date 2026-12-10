// Starts a 60-second solo Spark Run for the signed-in player.
// The run and its questions are created in the database, where the answer key stays hidden.
// When an OpenAI key is set, a fresh AI "Spark Riddle" is written in the background and
// slotted in right after the question the player is currently on.
import "@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "@supabase/server";
import { generateRiddle } from "../_shared/ai.ts";

export default {
  fetch: withSupabase({ auth: "user" }, async (_req, ctx) => {
    const userId = (ctx.userClaims?.id ?? ctx.jwtClaims?.sub) as string;
    const admin = ctx.supabaseAdmin;
    const { data: run, error } = await admin.rpc("create_run", { p_user: userId, p_count: 30 });
    if (error) return Response.json({ error: error.message }, { status: 400 });

    const aiEnabled = Boolean(Deno.env.get("OPENAI_API_KEY"));
    if (aiEnabled) {
      EdgeRuntime.waitUntil((async () => {
        const riddle = await generateRiddle();
        if (!riddle) return;
        const { data: row, error: insertError } = await admin.from("questions").insert(riddle).select("id").single();
        if (insertError) return console.error("Could not save riddle", insertError.message);
        const { error: spliceError } = await admin.rpc("splice_ai_question", { p_run: run.run_id, p_question: row.id });
        if (spliceError) console.error("Could not add riddle to run", spliceError.message);
      })());
    }
    return Response.json({ ...run, ai: aiEnabled });
  }),
};
