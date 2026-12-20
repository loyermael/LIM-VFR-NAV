// Essai sur l'ordinateur, sans compte : node relay/essai-local.mjs → http://localhost:8787
import { createServer } from "node:http";
import worker from "./worker.js";
createServer(async (q, r) => {
  const res = await worker.fetch(new Request(`http://localhost:8787${q.url}`, { method: q.method }));
  r.writeHead(res.status, Object.fromEntries(res.headers));
  r.end(Buffer.from(await res.arrayBuffer()));
}).listen(8787, "127.0.0.1", () => console.log("relais d'essai : http://localhost:8787"));
