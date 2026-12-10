// Lets a party host swap the final round for a fresh AI-written "Spark Riddle".
// Only the room's host can call it, and only before the final round starts.
import "@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "@supabase/server";
import { generateRiddle } from "../_shared/ai.ts";

export default {
  fetch: withSupabase({ auth: "user" }, async (req, ctx) => {
    const userId = (ctx.userClaims?.id ?? ctx.jwtClaims?.sub) as string;
    const { code } = await req.json().catch(() => ({}));
    if (typeof code !== "string" || !/^[A-Z]{4}$/.test(code)) {
      return Response.json({ error: "A 4-letter room code is required" }, { status: 400 });
    }
    const admin = ctx.supabaseAdmin;
    const { data: room } = await admin.from("rooms")
      .select("code, host_id, round, total_rounds, question_ids, ai_question_id")
      .eq("code", code).maybeSingle();
    if (!room) return Response.json({ error: "Room not found" }, { status: 404 });
    if (room.host_id !== userId) return Response.json({ error: "Only the host can do that" }, { status: 403 });
    if (room.ai_question_id) return Response.json({ ok: true, already: true });
    if (!Deno.env.get("OPENAI_API_KEY")) return Response.json({ ok: false, ai: false });

    const riddle = await generateRiddle();
    if (!riddle) return Response.json({ ok: false, ai: true });
    const { data: row, error } = await admin.from("questions").insert(riddle).select("id").single();
    if (error) return Response.json({ error: error.message }, { status: 500 });

    const ids = [...room.question_ids];
    ids[room.total_rounds - 1] = row.id;
    const { data: updated } = await admin.from("rooms")
      .update({ question_ids: ids, ai_question_id: row.id })
      .eq("code", code).lt("round", room.total_rounds).is("ai_question_id", null)
      .select("code");
    return Response.json({ ok: Boolean(updated?.length), ai: true });
  }),
};
