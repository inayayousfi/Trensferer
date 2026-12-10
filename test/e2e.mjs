// Trensferer against a real Chromium browser, in a throwaway profile: three tabs,
// one pinned, two in a group, then a round trip through a bundle.
//
//   node test/e2e.mjs
//   HELIUM=/opt/helium-browser-bin/helium node test/e2e.mjs
//
// The browser loads the extension unpacked and is driven over its debugging port.
// It is killed and its profile removed when the test ends, whatever happens.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const extension = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const browser = process.env.HELIUM ?? "/opt/helium-browser-bin/helium";
const port = Number(process.env.TRENSFERER_PORT ?? 9333);
const base = `http://127.0.0.1:${port}`;
// An unpacked extension's id is the SHA-256 of its path, each half-byte named a to p.
const id = createHash("sha256")
  .update(extension)
  .digest("hex")
  .slice(0, 32)
  .replace(/[0-9a-f]/g, (digit) => String.fromCharCode("a".charCodeAt(0) + parseInt(digit, 16)));

const pause = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

async function get(pathname, options) {
  const response = await fetch(`${base}${pathname}`, options);
  if (!response.ok) {
    throw new Error(`${pathname}: ${response.status}`);
  }
  return response.json();
}

async function waitForBrowser() {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      await get("/json/version");
      return;
    } catch {
      await pause(200);
    }
  }
  throw new Error("the browser never answered on its debugging port");
}

async function newTab(url) {
  return get(`/json/new?${encodeURIComponent(url)}`, { method: "PUT" });
}

// Runs `expression` in the extension's own page, which carries the extension's
// permissions, and returns its value.
async function evaluate(expression) {
  const targets = await get("/json/list");
  const target = targets.find((candidate) => candidate.url.includes("/src/page.html"));
  if (!target) {
    throw new Error("the extension page is not open");
  }
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve) => socket.addEventListener("open", resolve));
  const answer = new Promise((resolve) =>
    socket.addEventListener("message", (event) => resolve(JSON.parse(event.data))),
  );
  socket.send(
    JSON.stringify({
      id: 1,
      method: "Runtime.evaluate",
      params: { expression, awaitPromise: true, returnByValue: true },
    }),
  );
  const message = await answer;
  socket.close();
  if (message.result?.exceptionDetails) {
    throw new Error(`in the page: ${message.result.exceptionDetails.text}`);
  }
  return message.result?.result?.value;
}

const windows = `(async () => {
  const all = await chrome.windows.getAll({ populate: true });
  return all.map((w) => w.tabs.map((t) => ({ url: t.url, pinned: t.pinned, groupId: t.groupId })));
})()`;

async function main() {
  const profile = await mkdtemp(path.join(tmpdir(), "trensferer-"));
  // Helium's persistent pins, off by default in the extension's own test: with them
  // on, a pinned tab of one window is shown in every window, which would measure
  // Helium's feature rather than the restore.
  await mkdir(path.join(profile, "Default"), { recursive: true });
  await writeFile(
    path.join(profile, "Default", "Preferences"),
    JSON.stringify({ helium: { browser: { persistent_pins: false } } }),
  );
  const child = spawn(
    browser,
    [
      `--user-data-dir=${profile}`,
      `--load-extension=${extension}`,
      `--remote-debugging-port=${port}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--headless=new",
      "about:blank",
    ],
    { detached: true, stdio: "ignore" },
  );
  try {
    await waitForBrowser();
    for (const url of ["https://example.com/", "https://example.org/", "https://example.net/"]) {
      await newTab(url);
    }
    await newTab(`chrome-extension://${id}/src/page.html`);
    await pause(1500);

    const before = await evaluate(windows);
    assert.equal(before.length, 1, "the browser starts with one window");

    const prepared = await evaluate(`(async () => {
      const tabs = await chrome.tabs.query({});
      const find = (url) => tabs.find((tab) => tab.url === url).id;
      await chrome.tabs.update(find("https://example.com/"), { pinned: true });
      const groupId = await chrome.tabs.group({
        tabIds: [find("https://example.org/"), find("https://example.net/")],
      });
      await chrome.tabGroups.update(groupId, { title: "E2E", color: "pink" });
      return groupId;
    })()`);
    assert.ok(prepared > 0, "the browser made a group");

    const counts = await evaluate(`(async () => {
      const { exportBundle } = await import("./browser.js");
      const { bundle, counts } = await exportBundle();
      globalThis.bundle = bundle;
      return counts;
    })()`);
    assert.deepEqual(
      { windows: counts.windows, tabs: counts.tabs, pinned: counts.pinned, groups: counts.groups },
      { windows: 1, tabs: 3, pinned: 1, groups: 1 },
      "the bundle holds the three example tabs, one pinned, in one group",
    );
    assert.ok(counts.skipped >= 1, "the browser's own pages are counted as skipped");

    const lines = await evaluate(`(async () => {
      const { restoreBundle } = await import("./browser.js");
      return restoreBundle(globalThis.bundle);
    })()`);
    assert.equal(lines.length, 1, "one window was restored");
    assert.match(lines[0], /3 tab\(s\), 1 pinned, 1 group\(s\)/);

    const after = await evaluate(windows);
    assert.equal(after.length, 2, "the restored window is a new one");
    const restored = after.find((tabs) => tabs !== before[0]);
    const open = restored.filter((tab) => tab.url.startsWith("https://example."));
    assert.deepEqual(
      open.map((tab) => [tab.url, tab.pinned]),
      [
        ["https://example.com/", true],
        ["https://example.org/", false],
        ["https://example.net/", false],
      ],
      "the restored window keeps the order and the pinned tab",
    );
    const groups = new Set(open.filter((tab) => tab.groupId !== -1).map((tab) => tab.groupId));
    assert.equal(groups.size, 1, "the two grouped tabs came back in one group");
    assert.ok(!open[0].groupId || open[0].groupId === -1, "the pinned tab is not in the group");

    console.log("e2e: ok");
  } finally {
    // The browser runs in its own process group, so killing it takes its children.
    try {
      process.kill(-child.pid, "SIGTERM");
    } catch {
      // It already exited.
    }
    await pause(500);
    await rm(profile, { recursive: true, force: true });
  }
}

await main();
