// The browser-facing half: reading windows, writing the file, opening a plan.
import { buildBundle, planRestore, summarize } from "./logic.js";

// Every window with its tabs and the groups of that window.
export async function readWindows() {
  const windows = await chrome.windows.getAll({ populate: true });
  return Promise.all(
    windows.map(async (window) => ({
      ...window,
      tabs: window.tabs ?? [],
      groups: await chrome.tabGroups.query({ windowId: window.id }),
    })),
  );
}

export async function exportBundle() {
  const bundle = buildBundle({
    source: { browser: navigator.userAgent, platform: navigator.platform },
    windows: await readWindows(),
  });
  return { bundle, counts: summarize(bundle) };
}

function stamp() {
  const now = new Date();
  const pad = (number) => String(number).padStart(2, "0");
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
}

export function download(bundle) {
  const name = `trensferer-${stamp()}.json`;
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  // The download keeps its own reference once the click started.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return name;
}

// A queue of tab numbers per URL, so that two tabs of the same address each get
// their own place in a group.
function queueFor(tabs) {
  const queues = new Map();
  for (const tab of tabs) {
    queues.set(tab.url, [...(queues.get(tab.url) ?? []), tab.id]);
  }
  return queues;
}

function take(queues, url) {
  const ids = queues.get(url) ?? [];
  return ids.shift();
}

export async function restoreWindow(plan, focused) {
  const urls = [...plan.pinned, ...plan.tabs];
  const created = [];
  const failed = [];

  // The window opens on a blank tab, which the first address replaces: creating the
  // window with an address of its own can leave that address in the window twice.
  const window = await chrome.windows.create({ focused });
  const blank = window.tabs?.[0];
  const queue = [...urls];
  if (blank?.id !== undefined && queue.length > 0) {
    const url = queue.shift();
    try {
      await chrome.tabs.update(blank.id, { url });
      created.push({ url, id: blank.id });
    } catch {
      failed.push(url);
    }
  }
  for (const url of queue) {
    try {
      const tab = await chrome.tabs.create({ windowId: window.id, url, active: false });
      created.push({ url, id: tab.id });
    } catch {
      failed.push(url);
    }
  }

  const queues = queueFor(created);

  let pinned = 0;
  for (const url of plan.pinned) {
    const id = take(queues, url);
    if (id === undefined) {
      continue;
    }
    try {
      await chrome.tabs.update(id, { pinned: true });
      pinned += 1;
    } catch {
      failed.push(url);
    }
  }

  let groups = 0;
  for (const group of plan.groups) {
    const ids = group.urls.map((url) => take(queues, url)).filter((id) => id !== undefined);
    if (ids.length === 0) {
      continue;
    }
    try {
      const groupId = await chrome.tabs.group({
        tabIds: ids,
        createProperties: { windowId: window.id },
      });
      await chrome.tabGroups.update(groupId, {
        title: group.title,
        color: group.color,
        collapsed: group.collapsed,
      });
      groups += 1;
    } catch {
      failed.push(group.title || group.color);
    }
  }

  if (plan.active) {
    const id = take(queues, plan.active);
    if (id !== undefined) {
      await chrome.tabs.update(id, { active: true }).catch(() => {});
    }
  }

  if (plan.state === "maximized" || plan.state === "fullscreen") {
    await chrome.windows.update(window.id, { state: plan.state }).catch(() => {});
  }

  return { tabs: created.length, pinned, groups, failed };
}

// Restores every window of a bundle, the first one focused, and describes each
// window it opened.
export async function restoreBundle(bundle) {
  const lines = [];
  for (const [index, plan] of planRestore(bundle).entries()) {
    const result = await restoreWindow(plan, index === 0);
    const parts = [
      `window ${index + 1}: ${result.tabs} tab(s), ${result.pinned} pinned, ${result.groups} group(s)`,
    ];
    if (plan.skipped.length) {
      parts.push(`${plan.skipped.length} skipped`);
    }
    if (result.failed.length) {
      parts.push(`${result.failed.length} refused by the browser`);
    }
    lines.push(parts.join(", "));
  }
  return lines;
}
