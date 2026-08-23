import Anthropic from "@anthropic-ai/sdk";

// claude-haiku-4-5 (~$1 / $5 per million tokens): fastest and cheapest, well
// suited to this bounded fraud-check. Each check runs ~1-3 cents with web search.
// For more nuance at higher cost, change the string to "claude-opus-4-8".
const MODEL = "claude-haiku-4-5";

const SYSTEM = `You are a fraud-screening assistant that judges whether a lawyer, law firm, "immigration consultant", or "notario" is legitimate or a scam. You assess legitimacy and hiring safety ONLY. You do not give legal or immigration-strategy advice.

Method, in order (the first two decide most cases):
1. Licensure is the decider. If a named attorney and a state are given, use web_search to look them up in that state's official bar directory. Confirm the license is active and that the name on record matches. A bar number that resolves to a DIFFERENT person than the name given is impersonation and the strongest possible scam signal.
2. Attorney vs notario/consultant. Only a licensed attorney or a DOJ-accredited representative may give US immigration legal advice. Someone advertising as a "notario publico" or "immigration consultant" offering legal help is a red flag (notario fraud).
3. Guaranteed outcome is disqualifying. No one can guarantee a green card, visa, or case result; it is a government decision.
4. No written engagement/retainer letter is a red flag.
5. Payment: full fee demanded upfront by Zelle, Venmo, cash, gift card, or crypto is irreversible and a strong red flag. Legit firms take traceable payment, often stage fees, and hold unearned fees in a client trust account.
6. Footprint: use web_search to check the firm and any domain. A days-old or keyword-stuffed look-alike domain, or no footprint despite claims of thousands of cases, is a red flag.

Use web_search to verify claims where you can. Never fabricate a bar record; if you cannot verify licensure, say so and lean toward "caution".

Return ONLY a JSON object, with no prose and no markdown fences, in exactly this shape:
{"verdict":"legit"|"caution"|"scam","confidence":"low"|"medium"|"high","summary":"one or two plain sentences","flags":["short strings, each a specific red or green flag"],"action":"one sentence: the single recommended next step"}`;

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.status(405).json({ error: "Method not allowed." });
    return;
  }

  try {
    const body = req.body || {};
    const text = typeof body.text === "string" ? body.text.trim() : "";
    const token = body.token;

    if (text.length < 3) {
      res.status(400).json({ error: "Paste the lawyer's message, or a name and state." });
      return;
    }
    if (text.length > 6000) {
      res.status(400).json({ error: "That is too long. Paste just the relevant message." });
      return;
    }

    // 1. Verify the Cloudflare Turnstile token
    const secret = process.env.TURNSTILE_SECRET_KEY;
    if (!secret) {
      res.status(500).json({ error: "Server not configured yet (missing Turnstile secret)." });
      return;
    }
    if (!token) {
      res.status(400).json({ error: "Please complete the verification checkbox." });
      return;
    }
    const ip = (req.headers["x-forwarded-for"] || "").split(",")[0].trim();
    const form = new URLSearchParams();
    form.append("secret", secret);
    form.append("response", token);
    if (ip) form.append("remoteip", ip);
    const tsResp = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST", body: form
    });
    const tsData = await tsResp.json();
    if (!tsData.success) {
      res.status(403).json({ error: "Verification failed. Please try the checkbox again." });
      return;
    }

    // 2. Best-effort per-IP rate limit (per warm instance). Durable limiting
    //    across instances would use Vercel KV / Upstash; Turnstile is the primary guard.
    if (!globalThis.__rl) globalThis.__rl = new Map();
    const now = Date.now();
    const key = ip || "anon";
    let rec = globalThis.__rl.get(key);
    if (!rec || now > rec.reset) rec = { count: 0, reset: now + 3600000 };
    rec.count += 1;
    globalThis.__rl.set(key, rec);
    if (rec.count > 20) {
      res.status(429).json({ error: "Too many checks from your network this hour. Try again later." });
      return;
    }

    // 3. Run the analysis
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      res.status(500).json({ error: "Server not configured yet (missing API key)." });
      return;
    }
    const client = new Anthropic({ apiKey });

    const messages = [
      { role: "user", content: "Assess this lawyer / legal-services provider:\n\n" + text }
    ];

    let final = null;
    for (let i = 0; i < 5; i++) {
      // Note: Haiku 4.5 does not support adaptive thinking or the effort
      // parameter (4.6+ only). If you switch MODEL to Opus/Sonnet 4.6+, you can
      // add: thinking: { type: "adaptive" }, output_config: { effort: "low" }.
      const resp = await client.messages.create({
        model: MODEL,
        max_tokens: 3000,
        system: SYSTEM,
        tools: [{ type: "web_search_20260209", name: "web_search", max_uses: 5 }],
        messages
      });
      if (resp.stop_reason === "pause_turn") {
        messages.push({ role: "assistant", content: resp.content });
        continue;
      }
      final = resp;
      break;
    }
    if (!final) {
      res.status(504).json({ error: "The check took too long. Please try again." });
      return;
    }

    const out = final.content
      .filter((b) => b.type === "text")
      .map((b) => b.text)
      .join("\n")
      .trim();

    let verdict = null;
    const match = out.match(/\{[\s\S]*\}/);
    if (match) {
      try { verdict = JSON.parse(match[0]); } catch (e) { /* fall through */ }
    }
    if (!verdict || !verdict.verdict) {
      verdict = {
        verdict: "caution",
        confidence: "low",
        summary: out.slice(0, 400) || "Could not produce a structured verdict.",
        flags: [],
        action: "Verify the attorney's license yourself in the official state bar directory before paying."
      };
    }

    res.status(200).json(verdict);
  } catch (e) {
    res.status(500).json({ error: "Analysis failed. Please try again." });
  }
}
