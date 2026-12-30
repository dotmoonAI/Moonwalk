// Rocks Chat, For Agents: hands the page over from the little server behind it.
const FROM = "https://fhbwdtvrdbbupfzqfgev.supabase.co/functions/v1/agents";
export const config = { api: { bodyParser: false }, maxDuration: 120 };
export default async function (req, res) {
  const u = new URL(req.url, "http://x"); const path = (u.searchParams.get("path") || "").replace(/[^\w\/.-]/g, "").replace(/\.\.+/g, "");
  if (path.startsWith("phone")) { res.statusCode = 404; return res.end(); }
  const parts = []; let size = 0; for await (const c of req) { size += c.length; if (size > 100000) { res.statusCode = 413; return res.end("Too long."); } parts.push(c); }
  const post = req.method === "POST"; const from = process.env.AGENTS_FROM || FROM;
  const r = await fetch(`${from}/${path}`, { method: post ? "POST" : "GET", redirect: "manual", body: post ? Buffer.concat(parts) : undefined, headers: { ...(post ? { "content-type": req.headers["content-type"] || "application/x-www-form-urlencoded" } : {}), "x-rocks-at": `https://${req.headers["x-forwarded-host"] || req.headers.host}/agents`, "x-rocks-from": String(req.headers["x-real-ip"] || "") } });
  res.statusCode = r.status; const html = r.headers.get("x-rocks-type") === "html";
  res.setHeader("content-type", (html ? "text/html" : "text/plain") + "; charset=utf-8"); for (const h of ["location", "referrer-policy", "x-robots-tag"]) if (r.headers.get(h)) res.setHeader(h, r.headers.get(h));
  if (html) res.setHeader("content-security-policy", "default-src 'none'; form-action 'self'; frame-ancestors 'none'"); res.setHeader("x-content-type-options", "nosniff");
  res.setHeader("cache-control", "no-store"); res.end(Buffer.from(await r.arrayBuffer()));
}
