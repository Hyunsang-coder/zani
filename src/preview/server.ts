import { existsSync, readFileSync, watchFile, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { stripTypeScriptTypes } from "node:module";
import { Worker } from "node:worker_threads";
import { basename, dirname, extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { adopt, edit, load, notesPath, readNotes, writeNotes } from "../file.ts";
import type { Note } from "../file.ts";
import type { Path } from "../source.ts";

/** This package's own modules, which the page imports directly: `src` when developing, `dist` once built. */
const root = fileURLToPath(new URL("..", import.meta.url));

/** Watches every motion for mistakes, beside the server's own work. */
const check = (text: string, file: string) =>
  new Promise((done, failed) => new Worker(new URL(`./checker${extname(import.meta.url)}`, import.meta.url), { workerData: { text, file } }).once("message", done).once("error", failed));

/** Serves the preview page for one file, on this machine only. */
export function serve(file: string, port: number) {
  const listeners = new Set<ServerResponse>();
  const undo: { before: string; after: string }[] = [];
  const read = () => readFileSync(file, "utf8");
  const announce = () => listeners.forEach((l) => l.write("data: changed\n\n"));
  const theirs = Object.keys(load(read(), false, file).libraries).filter((name) => /[./]/.test(name)).map((name) => resolve(dirname(file), name));
  for (const path of [file, notesPath(file), ...theirs]) watchFile(path, { interval: 200 }, announce);

  const change = (how: (before: string) => string) => {
    const before = read();
    const after = how(before);
    const problem = load(after, false, file).problems.find((p) => p.level === "error");
    if (problem) return problem.message;
    writeFileSync(file, after);
    undo.push({ before, after });
  };

  const post: Record<string, (body: never) => string | void> = {
    "/edit": (edits: { path: Path; value: unknown }[]) => change((before) => edits.reduce((text, { path, value }) => edit(text, path, value), before)),
    "/adopt": ({ motion }: { motion: string }) => change((before) => adopt(load(before, false, file), motion)),
    "/undo"() {
      const last = undo.pop();
      if (!last) return "Nothing to undo";
      if (read() !== last.after) {
        undo.length = 0;
        return "The file has changed since your last edit, so undoing would lose that change";
      }
      writeFileSync(file, last.before);
    },
    "/note"(note: Omit<Note, "id">) {
      const notes = readNotes(file);
      writeNotes(file, [...notes, { ...note, id: Math.max(0, ...notes.map((n) => n.id)) + 1 }]);
    },
    "/done"({ id }: { id: number }) {
      writeNotes(file, readNotes(file).map((n) => (n.id === id ? { ...n, done: true } : n)));
    },
  };

  const respond = async (request: IncomingMessage, response: ServerResponse) => {
    const send = (status: number, type: string, body: string) =>
      response.writeHead(status, { "content-type": type, "cache-control": "no-store" }).end(body);
    // Other sites open in the same browser must not be able to read or change the file.
    const hosts = [`localhost:${port}`, `127.0.0.1:${port}`];
    const { origin } = request.headers;
    if (!hosts.includes(request.headers.host ?? "") || (origin && !hosts.includes(origin.replace("http://", "")))) return send(403, "text/plain", "Forbidden");
    const { pathname } = new URL(request.url!, "http://localhost");

    if (request.method === "POST") {
      if (!(pathname in post) || !origin) return send(404, "text/plain", "Not found");
      let body = "";
      for await (const chunk of request) body += chunk;
      const problem = post[pathname](JSON.parse(body) as never);
      return problem ? send(422, "text/plain", problem) : send(200, "text/plain", "ok");
    }
    if (pathname === "/") return send(200, "text/html", readFileSync(root + "preview/index.html", "utf8"));
    if (pathname === "/state") {
      const { source, problems, libraries } = load(read(), false, file);
      return send(200, "application/json", JSON.stringify({ file: basename(file), source, libraries, problems, notes: readNotes(file).filter((n) => !n.done), canUndo: undo.length > 0 }));
    }
    if (pathname === "/problems") return send(200, "application/json", JSON.stringify(await check(read(), file)));
    if (pathname === "/events") {
      response.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" });
      listeners.add(response);
      request.on("close", () => listeners.delete(response));
      return;
    }
    if (/^(\/[\w-]+)+\.(js|ts)$/.test(pathname)) {
      const path = root + pathname.slice(1).replaceAll("/", sep);
      const typed = path.replace(/\.js$/, ".ts");
      if (existsSync(path) && path.endsWith(".js")) return send(200, "text/javascript", readFileSync(path, "utf8"));
      if (existsSync(typed)) return send(200, "text/javascript", stripTypeScriptTypes(readFileSync(typed, "utf8")));
    }
    send(404, "text/plain", "Not found");
  };

  const server = createServer((request, response) => {
    respond(request, response).catch((error: Error) => {
      if (!response.headersSent) response.writeHead(500, { "content-type": "text/plain" });
      response.end(error.message);
    });
  });
  server.on("error", (error: NodeJS.ErrnoException) => {
    console.error(error.code === "EADDRINUSE" ? `Port ${port} is taken. Try --port ${port + 1}` : error.message);
    process.exit(1);
  });
  server.listen(port, "127.0.0.1", () => console.log(`Previewing ${basename(file)} at http://localhost:${port}`));
}
