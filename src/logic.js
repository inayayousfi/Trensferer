// What travels: one bundle holding a section per kind of data. This file knows the
// shape of a bundle and nothing about the browser, so it runs under a plain test
// runner. src/page.js is the part that asks the browser for tabs and opens them.
//
// A bundle:
//
//   {
//     "format": "trensferer/bundle",
//     "version": 1,
//     "exported_at": "2026-12-10T15:00:00.000Z",
//     "source": { "browser": "Google Chrome 158.0.8127.107", "platform": "linux" },
//     "sections": {
//       "tabs": {
//         "windows": [
//           {
//             "state": "maximized",
//             "groups": [{ "key": "g0", "title": "Work", "color": "pink", "collapsed": false }],
//             "tabs": [
//               { "url": "https://…", "title": "…", "pinned": true, "active": false, "group": null },
//               { "url": "https://…", "title": "…", "pinned": false, "active": true, "group": "g0" }
//             ]
//           }
//         ]
//       }
//     }
//   }
//
// A new kind of data becomes another key of `sections`, with its own version under
// `sections.<name>.version` when its shape changes.
export const FORMAT = "trensferer/bundle";
export const VERSION = 1;

// The schemes a browser lets a script open a tab with. Everything else is reported
// as skipped rather than opened as an error page.
const OPENABLE = ["http:", "https:", "file:", "ftp:"];

export function openable(url) {
  try {
    return OPENABLE.includes(new URL(url).protocol);
  } catch {
    return false;
  }
}

// The `tabs` section, from the windows that `chrome.windows.getAll` returns.
export function buildTabsSection(windows) {
  return {
    version: 1,
    windows: windows.map((window) => {
      const groups = (window.groups ?? []).map((group, index) => ({
        key: `g${index}`,
        title: group.title ?? "",
        color: group.color ?? "grey",
        collapsed: Boolean(group.collapsed),
      }));
      const keys = new Map((window.groups ?? []).map((group, index) => [group.id, `g${index}`]));
      return {
        state: window.state ?? "normal",
        groups,
        tabs: (window.tabs ?? []).map((tab) => ({
          url: tab.url ?? "",
          title: tab.title ?? "",
          pinned: Boolean(tab.pinned),
          active: Boolean(tab.active),
          // A pinned tab is never in a group, and neither is one whose group the
          // browser no longer knows.
          group: tab.pinned ? null : (keys.get(tab.groupId) ?? null),
        })),
      };
    }),
  };
}

export function buildBundle({ source, windows, exportedAt = new Date().toISOString() }) {
  return {
    format: FORMAT,
    version: VERSION,
    exported_at: exportedAt,
    source: source ?? {},
    sections: { tabs: buildTabsSection(windows) },
  };
}

// Throws an Error carrying the reason when `text` is not a bundle this version reads.
export function readBundle(text) {
  let bundle;
  try {
    bundle = JSON.parse(text);
  } catch {
    throw new Error("This file is not JSON.");
  }
  if (bundle?.format !== FORMAT) {
    throw new Error(`This file is not a ${FORMAT} file.`);
  }
  if (bundle.version > VERSION) {
    throw new Error(
      `This file was written by a newer version (${bundle.version}) than this extension reads (${VERSION}).`,
    );
  }
  if (typeof bundle.sections !== "object" || bundle.sections === null) {
    throw new Error("This file holds no sections.");
  }
  return bundle;
}

// What the page shows before restoring anything, and what an empty bundle looks like.
export function summarize(bundle) {
  const windows = bundle.sections?.tabs?.windows ?? [];
  const tabs = windows.flatMap((window) => window.tabs ?? []);
  const groups = windows.flatMap((window) => window.groups ?? []);
  return {
    sections: Object.keys(bundle.sections ?? {}),
    windows: windows.length,
    tabs: tabs.filter((tab) => openable(tab.url)).length,
    pinned: tabs.filter((tab) => tab.pinned && openable(tab.url)).length,
    groups: groups.length,
    skipped: tabs.filter((tab) => !openable(tab.url)).length,
  };
}

// One window of the `tabs` section, as the sequence of steps that recreates it.
// Pinned tabs come first because a browser keeps them at the front, and a group
// only holds the tabs that are still there.
export function planWindow(window) {
  const groups = new Map((window.groups ?? []).map((group) => [group.key, { ...group, urls: [] }]));
  const pinned = [];
  const tabs = [];
  const skipped = [];
  let active = null;
  for (const tab of window.tabs ?? []) {
    if (!openable(tab.url)) {
      skipped.push(tab.url ?? "");
      continue;
    }
    if (tab.pinned) {
      pinned.push(tab.url);
    } else {
      tabs.push(tab.url);
      const group = groups.get(tab.group);
      if (group) {
        group.urls.push(tab.url);
      }
    }
    if (tab.active) {
      active = tab.url;
    }
  }
  return {
    state: window.state ?? "normal",
    pinned,
    tabs,
    groups: [...groups.values()].filter((group) => group.urls.length > 0),
    active,
    skipped,
    // A window whose every tab was skipped still opens, empty.
    empty: pinned.length + tabs.length === 0,
  };
}

export function planRestore(bundle) {
  return (bundle.sections?.tabs?.windows ?? []).map(planWindow);
}
