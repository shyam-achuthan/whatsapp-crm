import { Worker } from "node:worker_threads";
/**
 * Docker restarts a worker that stops, but not one that is stuck in a loop: that still looks alive while every message waits.
 * A separate thread watches the main one count, and ends the process when it hasn't moved for two looks in a row.
 */
export function watchdog(ms = 30_000) {
  const count = new Int32Array(new SharedArrayBuffer(4));
  setInterval(() => Atomics.add(count, 0, 1), Math.min(1000, ms / 5)).unref();
  new Worker(`const { workerData: c } = require("node:worker_threads"), fs = require("node:fs"); let last = -1, still = 0;
    setInterval(() => { const n = Atomics.load(c, 0); still = n === last ? still + 1 : 0; last = n;
      if (still > 1) { fs.writeSync(2, "[worker] stuck, restarting\\n"); process.kill(process.pid, "SIGKILL"); } }, ${ms});`, { eval: true, workerData: count }).unref();
}
