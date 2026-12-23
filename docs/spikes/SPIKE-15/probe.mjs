// SPDX-License-Identifier: AGPL-3.0-only
// SPIKE-15 probe: reports what Coolify passed to this container and how its proxy treats streams.
import { createServer } from "node:http";
import { readFileSync, statfsSync } from "node:fs";
import { availableParallelism, cpus, loadavg, networkInterfaces, totalmem, freemem } from "node:os";
import { lookup } from "node:dns/promises";

const read = (path) => {
  try { return readFileSync(path, "utf8").trim(); } catch { return null; }
};
const started = new Date().toISOString();
let stopping = null;

async function egress(url) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
    return `open (${res.status})`;
  } catch (error) {
    return `blocked (${error.cause?.code ?? error.name})`;
  }
}

const server = createServer(async (req, res) => {
  if (req.url === "/info") {
    const info = {
      started,
      oom_score_adj: read("/proc/self/oom_score_adj"),
      memory_max: read("/sys/fs/cgroup/memory.max"),
      memory_low: read("/sys/fs/cgroup/memory.low"),
      pids_max: read("/sys/fs/cgroup/pids.max"),
      cpu_weight: read("/sys/fs/cgroup/cpu.weight"),
      migrate_marker: read("/shared/migrated"),
      bind_mount: read("/data/marker") ?? "missing",
      secret_present: Boolean(process.env.SPIKE_SECRET),
      secret_length: process.env.SPIKE_SECRET?.length ?? 0,
      egress_internet: await egress("https://example.com"),
      egress_isolated_peer: await egress("http://isolated:8081/"),
      user: process.getuid?.(),
      host: (() => {
        const meminfo = Object.fromEntries((read("/proc/meminfo") ?? "").split("\n").map((line) => line.split(/:\s+/)));
        const disk = (() => { try { const s = statfsSync("/data"); return { total_gb: +(s.blocks * s.bsize / 1e9).toFixed(1), free_gb: +(s.bavail * s.bsize / 1e9).toFixed(1) }; } catch { return null; } })();
        return { cpus: availableParallelism(), cpu_model: cpus()[0]?.model, load: loadavg().map((n) => +n.toFixed(2)), mem_total_gb: +(totalmem() / 1e9).toFixed(2), mem_free_gb: +(freemem() / 1e9).toFixed(2), mem_available: meminfo.MemAvailable, swap_total: meminfo.SwapTotal, swap_free: meminfo.SwapFree, kernel: read("/proc/sys/kernel/osrelease"), srv_disk: disk };
      })(),
      interfaces: Object.entries(networkInterfaces())
        .filter(([name]) => name !== "lo")
        .map(([name, addrs]) => `${name} ${addrs.map((a) => a.cidr).join(" ")}`),
      dns: Object.fromEntries(await Promise.all(["bridge", "isolated", "migrate", "coolify-proxy", "coolify", "coolify-db", "coolify-redis", "coolify-realtime"].map(async (host) => {
        try { return [host, (await lookup(host)).address]; } catch (error) { return [host, error.code]; }
      }))),
    };
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(info, null, 2));
    return;
  }
  if (req.url === "/headers") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ method: req.method, url: req.url, headers: req.headers }, null, 2));
    return;
  }
  if (req.url === "/sse") {
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
    let n = 0;
    const timer = setInterval(() => {
      res.write(`id: ${n}\ndata: ${JSON.stringify({ n, sent: Date.now() })}\n\n`);
      if (++n === 10) { clearInterval(timer); res.end(); }
    }, 1000);
    req.on("close", () => clearInterval(timer));
    return;
  }
  if (req.url?.startsWith("/upload") && req.method === "POST") {
    let bytes = 0;
    req.on("data", (chunk) => { bytes += chunk.length; });
    req.on("end", () => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ bytes }));
    });
    return;
  }
  res.writeHead(200, { "content-type": "text/plain" });
  res.end(stopping ? `stopping since ${stopping}\n` : "ok\n");
});

process.on("SIGTERM", () => {
  stopping = new Date().toISOString();
  if (process.env.HOLD_ON_SIGTERM === "1") {
    console.log(`SIGTERM at ${stopping}; holding for 70 s to measure the grace period`);
    setInterval(() => console.log(`still alive ${Math.round((Date.now() - Date.parse(stopping)) / 1000)} s after SIGTERM`), 10000);
  } else {
    console.log(`SIGTERM at ${stopping}; exiting`);
    server.close(() => process.exit(0));
  }
});

server.listen(8080, () => console.log(`probe listening on 8080, started ${started}`));
