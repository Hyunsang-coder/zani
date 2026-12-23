import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** A Chrome that is on this machine already, if there is one. */
export const chrome = [
  process.env.CHROME_PATH ?? "", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "/usr/bin/google-chrome", "/usr/bin/chromium", "/opt/pw-browsers/chromium",
].find((path) => path && existsSync(path));

/** Waits for a line that a program prints. */
const said = (child: ChildProcess, what: RegExp) => new Promise<string>((done, failed) => {
  let text = "";
  for (const stream of [child.stdout!, child.stderr!]) stream.on("data", (chunk) => {
    text += chunk;
    const found = what.exec(text);
    if (found) done(found[1]);
  });
  child.once("exit", () => failed(new Error(`ended early: ${text}`)));
});

/** Opens a file in `zani preview`, in a real browser, and drives it the way a person would. */
export async function preview(file: string) {
  const profile = mkdtempSync(join(tmpdir(), "zani-chrome-"));
  const port = 20000 + Math.floor(Math.random() * 20000);
  const cli = new URL("../src/cli.ts", import.meta.url).pathname;
  const server = spawn(process.execPath, [decodeURIComponent(cli), "preview", file, "--port", String(port)]);
  const browser = spawn(chrome!, ["--headless=new", "--no-sandbox", "--no-first-run", "--remote-debugging-port=0", "--window-size=1400,900", `--user-data-dir=${profile}`, "about:blank"]);
  const [url, debug] = await Promise.all([said(server, /(http:\S+)/), said(browser, /listening on (ws:\S+)/)]);
  const list = await (await fetch(`http://${new URL(debug).host}/json`)).json() as { type: string; webSocketDebuggerUrl: string }[];
  const socket = new WebSocket(list.find((t) => t.type === "page")!.webSocketDebuggerUrl);
  await new Promise((done) => socket.addEventListener("open", done, { once: true }));

  const waiting = new Map<number, (answer: { result: never; error?: { message: string } }) => void>();
  const errors: string[] = [];
  socket.addEventListener("message", ({ data }) => {
    const answer = JSON.parse(data);
    waiting.get(answer.id)?.(answer);
    if (answer.method === "Runtime.exceptionThrown") errors.push(answer.params.exceptionDetails.exception?.description ?? answer.params.exceptionDetails.text);
  });
  let count = 0;
  const call = <T>(method: string, params: object = {}) => new Promise<T>((done, failed) => {
    const id = ++count;
    waiting.set(id, ({ result, error }) => (error ? failed(new Error(error.message)) : done(result)));
    socket.send(JSON.stringify({ id, method, params }));
  });
  /** Runs code in the page and gives back what it comes to. */
  const run = async <T>(code: string): Promise<T> => {
    const { result, exceptionDetails } = await call<{ result: { value: T }; exceptionDetails?: { exception: { description: string } } }>("Runtime.evaluate", { expression: code, awaitPromise: true, returnByValue: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception.description);
    return result.value;
  };
  const until = async (what: string, is: () => boolean | Promise<boolean>) => {
    for (let i = 0; i < 100; i++) {
      if (await is()) return;
      await new Promise((done) => setTimeout(done, 50));
    }
    throw new Error(`waited too long for ${what}`);
  };
  const mouse = (type: string, [x, y]: number[], held = 0, modifiers = 0) => call("Input.dispatchMouseEvent", { type, x, y, modifiers, buttons: held, button: held || type === "mouseReleased" ? "left" : "none", clickCount: 1 });

  await call("Runtime.enable");
  await call("Page.enable");
  await call("Page.navigate", { url });
  await until("the page", () => run<boolean>('!!document.querySelector("#views button")'));

  return {
    run, until, errors,
    press: (text: string) => run(`[...document.querySelectorAll("button")].find((b) => b.textContent === ${JSON.stringify(text)}).click()`),
    async drag(from: number[], to: number[], modifiers = 0) {
      await mouse("mouseMoved", from);
      await mouse("mousePressed", from, 1, modifiers);
      for (let i = 1; i <= 5; i++) await mouse("mouseMoved", from.map((v, k) => v + ((to[k] - v) * i) / 5), 1, modifiers);
      await mouse("mouseReleased", to, 0, modifiers);
    },
    close() {
      socket.close();
      const gone = new Promise((done) => browser.once("exit", done));
      server.kill();
      browser.kill();
      return gone.then(() => rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
    },
  };
}
