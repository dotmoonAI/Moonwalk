// Rocks Chat, For Agents: hands the page over from the little server behind it.
const FROM = "https://fhbwdtvrdbbupfzqfgev.supabase.co/functions/v1/agents";
export const config = { api: { bodyParser: false }, maxDuration: 120 };
export default async function (req, res) {
  const u = new URL(req.url, "http://x"); const path = (u.searchParams.get("path") || "").replace(/[^\w\/.-]/g, "").replace(/\.\.+/g, "").replace(/\/live$/, "/wait.html"); // the site takes .html off addresses, so the page that waits has its own name
  const live = (s) => s.replace(/(\/a\/[\w-]{43})\/wait\.html/g, "$1/live");
  if (path.startsWith("phone")) { res.statusCode = 404; return res.end(); }
  const parts = []; let size = 0; for await (const c of req) { size += c.length; if (size > 1200000) { res.statusCode = 413; return res.end("Too long."); } parts.push(c); }
  const post = req.method === "POST"; const from = process.env.AGENTS_FROM || FROM;
  const r = await fetch(`${from}/${path}`, { method: post ? "POST" : "GET", redirect: "manual", body: post ? Buffer.concat(parts) : undefined, headers: { ...(post ? { "content-type": req.headers["content-type"] || "application/x-www-form-urlencoded" } : {}), "x-rocks-at": `https://${req.headers["x-forwarded-host"] || req.headers.host}/agents`, "x-rocks-from": String(req.headers["x-real-ip"] || "") } });
  res.statusCode = r.status; const type = r.headers.get("x-rocks-type"), html = type === "html", pic = type === "pic" && /^image\/(png|jpeg|gif|webp)$/.test(r.headers.get("content-type") || "") && r.headers.get("content-type");
  res.setHeader("content-type", pic || (html ? "text/html" : "text/plain") + "; charset=utf-8"); for (const h of ["location", "referrer-policy", "x-robots-tag"]) if (r.headers.get(h)) res.setHeader(h, live(r.headers.get(h)));
  if (html) res.setHeader("content-security-policy", "default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; form-action 'self'; frame-ancestors 'none'"); res.setHeader("x-content-type-options", "nosniff");
  res.setHeader("cache-control", "no-store"); res.end(html ? live(await r.text()) : Buffer.from(await r.arrayBuffer()));
}
