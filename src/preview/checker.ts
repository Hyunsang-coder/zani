import { parentPort, workerData } from "node:worker_threads";
import { load } from "../file.ts";

// Playing every motion takes a second or more, and the page has to be able to save meanwhile.
const { text, file } = workerData as { text: string; file: string };
parentPort!.postMessage(load(text, true, file).problems);
