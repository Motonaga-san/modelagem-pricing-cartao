import { spawn } from "node:child_process";

const port = Number(process.env.SMOKE_PORT ?? 3100 + Math.floor(Math.random() * 500));
const base = `http://127.0.0.1:${port}`;
const nextBin = "node_modules/next/dist/bin/next";

const child = spawn(process.execPath, [nextBin, "start", "-p", String(port)], {
  stdio: ["ignore", "pipe", "pipe"],
  env: { ...process.env, NODE_ENV: "production" },
});

let logs = "";
child.stdout.on("data", (chunk) => {
  logs += chunk.toString();
});
child.stderr.on("data", (chunk) => {
  logs += chunk.toString();
});

async function waitForServer() {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(base, { redirect: "manual" });
      if (response.status < 500) return;
    } catch {
      // server not ready yet
    }
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  throw new Error(`server did not become ready on ${base}\n${logs}`);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const routes = [
  { path: "/", type: "text/html", includes: ["Modelagem", "Margem de contribuição"] },
  { path: "/manual", type: "text/html", includes: ["Manual"] },
  { path: "/robots.txt", type: "text/plain", includes: ["Sitemap"] },
  { path: "/sitemap.xml", type: "application/xml", includes: ["<urlset"] },
  { path: "/opengraph-image", type: "image/png", includes: [] },
];

try {
  await waitForServer();
  for (const route of routes) {
    const response = await fetch(`${base}${route.path}`);
    const body = await response.text();
    assert(response.ok, `${route.path} returned ${response.status}`);
    const contentType = response.headers.get("content-type") ?? "";
    assert(contentType.includes(route.type), `${route.path} content-type ${contentType} != ${route.type}`);
    for (const text of route.includes) {
      assert(body.includes(text), `${route.path} missing "${text}"`);
    }
    console.log(`ok ${route.path} (${response.status}, ${contentType.split(";")[0]})`);
  }
  console.log(`smoke ok on ${base}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  child.kill("SIGTERM");
  await new Promise((resolve) => setTimeout(resolve, 300));
}
