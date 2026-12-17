// ひみつのおさんぽ日記：AI日記を書く関数（Supabase Edge Function）
// Supabase の Edge Functions で「diary」という名前で作り、このファイルの中身を全部貼り付けてください。
// 必要な Secret：GEMINI_API_KEY（Google AI Studio で作ったキー）
// 任意の Secret：GEMINI_MODEL（使うモデルを変えたいとき）、DAILY_LIMIT（1人1日の回数上限。初期値 20）

import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const MODELS = [Deno.env.get("GEMINI_MODEL"), "gemini-3.5-flash-lite", "gemini-3.8-flash"].filter(Boolean) as string[];

async function callGemini(prompt: string, key: string) {
  let last = "";
  for (const model of [...new Set(MODELS)]) {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { temperature: 1.0, maxOutputTokens: 4096 },
      }),
    });
    if (r.ok) {
      const d = await r.json();
      const text = (d?.candidates?.[0]?.content?.parts ?? [])
        .filter((p: { thought?: boolean }) => !p.thought)
        .map((p: { text?: string }) => p.text ?? "")
        .join("")
        .trim();
      if (text) return { text, model };
      last = "empty";
      continue;
    }
    last = `${r.status} ${await r.text()}`.slice(0, 400);
    if (r.status === 429) return { error: "busy", detail: last };
    // モデル名が使えないときだけ次のモデルを試す
    if (r.status !== 404 && r.status !== 400) break;
  }
  return { error: "ai_failed", detail: last };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method" }, 405);

  const auth = req.headers.get("Authorization") ?? "";
  const apikey = req.headers.get("apikey") ?? "";
  const url = Deno.env.get("SUPABASE_URL");
  if (!auth.startsWith("Bearer ") || !apikey || !url) return json({ error: "not_signed_in" }, 401);

  // ログイン中の本人として Supabase に接続し、メンバー確認と回数カウントをする
  const sb = createClient(url, apikey, { global: { headers: { Authorization: auth } } });
  const { data: u, error: ue } = await sb.auth.getUser(auth.slice(7));
  if (ue || !u?.user) return json({ error: "not_signed_in" }, 401);

  const limit = Number(Deno.env.get("DAILY_LIMIT") ?? "20") || 20;
  const { data: q, error: qe } = await sb.rpc("use_ai_quota", { daily_limit: limit });
  if (qe) return json({ error: "quota_check_failed", detail: qe.message }, 500);
  if (!q?.ok) return json({ error: q?.reason ?? "denied" }, q?.reason === "limit" ? 429 : 403);

  let prompt = "";
  try {
    prompt = String((await req.json())?.prompt ?? "");
  } catch { /* ignore */ }
  if (!prompt || prompt.length > 6000) return json({ error: "bad_prompt" }, 400);

  const key = Deno.env.get("GEMINI_API_KEY");
  if (!key) return json({ error: "no_api_key" }, 500);

  const out = await callGemini(prompt, key);
  if ("error" in out) return json(out, out.error === "busy" ? 429 : 502);
  return json(out);
});
