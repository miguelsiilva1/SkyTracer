/**
 * SkyTracer HTTP server: the public entry point (REST + WebSocket).
 *
 * Every route is answered by the Tracker, which also runs the collection loop.
 */
import { createServer, type IncomingMessage, type Server } from "node:http";
import { type WebSocket, WebSocketServer } from "ws";
import type { Config } from "./config";
import type { Tracker } from "./tracker";

function corsHeaders(origin: string | null, cfg: Config): Record<string, string> {
	if (!origin || !cfg.corsOrigins.includes(origin)) return {};
	return {
		"Access-Control-Allow-Origin": origin,
		"Access-Control-Allow-Methods": "GET, OPTIONS",
		"Access-Control-Allow-Headers": "*",
		Vary: "Origin",
	};
}

/** Most WebSocket clients served at once; more are refused, so they cannot exhaust the memory. */
const MAX_WS_CLIENTS = 300;
/** Clients are pinged this often; one that did not answer the last ping is dropped. */
const HEARTBEAT_MS = 30_000;

/** Answers one REST request, adding CORS headers for the allowed origins. */
export async function handle(request: Request, tracker: Tracker, cfg: Config): Promise<Response> {
	const cors = corsHeaders(request.headers.get("Origin"), cfg);

	if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
	if (request.method !== "GET") return Response.json({ detail: "Method not allowed" }, { status: 405, headers: cors });

	let resp: Response;
	try {
		resp = await tracker.handle(request);
	} catch (err) {
		console.error(`${request.url} failed: ${err}`);
		resp = Response.json({ detail: "Internal error" }, { status: 500 });
	}
	const out = new Response(resp.body, resp);
	for (const [k, v] of Object.entries(cors)) out.headers.set(k, v);
	return out;
}

function toRequest(req: IncomingMessage): Request {
	const headers = new Headers();
	for (let i = 0; i < req.rawHeaders.length; i += 2) headers.append(req.rawHeaders[i]!, req.rawHeaders[i + 1]!);
	return new Request(new URL(req.url ?? "/", "http://localhost"), { method: req.method, headers });
}

/** Starts the HTTP server; WebSocket clients connect to /ws/live. */
export function startServer(tracker: Tracker, cfg: Config, port = cfg.port): Server {
	// clients never send data, so their messages are kept tiny
	const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 });
	const server = createServer(async (req, res) => {
		try {
			const resp = await handle(toRequest(req), tracker, cfg);
			res.writeHead(resp.status, Object.fromEntries(resp.headers));
			res.end(Buffer.from(await resp.arrayBuffer()));
		} catch {
			// a request the WHATWG Request cannot represent (unusual method or URL)
			if (!res.headersSent) res.writeHead(400);
			res.end();
		}
	});
	const alive = new WeakMap<WebSocket, boolean>();
	server.on("upgrade", (req, socket, head) => {
		let path: string;
		try {
			path = new URL(req.url ?? "/", "http://localhost").pathname;
		} catch {
			return socket.destroy(); // a target the URL parser rejects
		}
		if (path !== "/ws/live" || wss.clients.size >= MAX_WS_CLIENTS) return socket.destroy();
		wss.handleUpgrade(req, socket, head, (ws) => {
			alive.set(ws, true);
			ws.on("pong", () => alive.set(ws, true));
			tracker.addClient(ws);
		});
	});
	const heartbeat = setInterval(() => {
		for (const ws of wss.clients) {
			if (!alive.get(ws)) {
				ws.terminate();
				continue;
			}
			alive.set(ws, false);
			ws.ping();
		}
	}, HEARTBEAT_MS);
	heartbeat.unref();
	server.on("close", () => clearInterval(heartbeat));
	return server.listen(port);
}
