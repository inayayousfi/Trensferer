// The bundle shape and the restore plan, on data that needs no browser.
import test from "node:test";
import assert from "node:assert/strict";

import {
  FORMAT,
  VERSION,
  buildBundle,
  buildTabsSection,
  openable,
  planRestore,
  planWindow,
  readBundle,
  summarize,
} from "../src/logic.js";

const chromeTabs = {
  id: 3,
  state: "maximized",
  tabs: [
    { url: "https://mail.example/", title: "Mail", pinned: true, active: false, groupId: -1 },
    // A pinned tab keeps its pinned state even if the browser reported a group.
    { url: "https://news.example/", title: "News", pinned: true, active: false, groupId: 7 },
    { url: "https://work.example/1", title: "One", pinned: false, active: true, groupId: 7 },
    { url: "https://work.example/2", title: "Two", pinned: false, active: false, groupId: 7 },
    { url: "chrome://newtab/", title: "New tab", pinned: false, active: false, groupId: -1 },
    { url: "https://loose.example/", title: "Loose", pinned: false, active: false, groupId: -1 },
  ],
  groups: [{ id: 7, title: "Work", color: "pink", collapsed: false }],
};

test("a bundle carries the format, the version and one section per kind of data", () => {
  const bundle = buildBundle({
    source: { browser: "Helium 157", platform: "linux" },
    windows: [chromeTabs],
    exportedAt: "2026-12-10T15:00:00.000Z",
  });
  assert.equal(bundle.format, FORMAT);
  assert.equal(bundle.version, VERSION);
  assert.deepEqual(Object.keys(bundle.sections), ["tabs"]);
  assert.equal(bundle.sections.tabs.windows.length, 1);
  assert.equal(readBundle(JSON.stringify(bundle)).format, FORMAT);
});

test("pinned tabs are first in the browser's order and never in a group", () => {
  const section = buildTabsSection([chromeTabs]);
  const [window] = section.windows;
  assert.deepEqual(
    window.tabs.map((tab) => [tab.url, tab.pinned, tab.group]),
    [
      ["https://mail.example/", true, null],
      ["https://news.example/", true, null],
      ["https://work.example/1", false, "g0"],
      ["https://work.example/2", false, "g0"],
      ["chrome://newtab/", false, null],
      ["https://loose.example/", false, null],
    ],
  );
  assert.deepEqual(window.groups, [{ key: "g0", title: "Work", color: "pink", collapsed: false }]);
  assert.equal(window.state, "maximized");
});

test("the summary counts only what a browser can open, and reports the rest", () => {
  const bundle = buildBundle({ source: {}, windows: [chromeTabs] });
  assert.deepEqual(summarize(bundle), {
    sections: ["tabs"],
    windows: 1,
    tabs: 5,
    pinned: 2,
    groups: 1,
    skipped: 1,
  });
});

test("the plan recreates the order, the pinned tabs and the groups", () => {
  const bundle = buildBundle({ source: {}, windows: [chromeTabs] });
  const [plan] = planRestore(bundle);
  assert.deepEqual(plan, {
    state: "maximized",
    pinned: ["https://mail.example/", "https://news.example/"],
    tabs: ["https://work.example/1", "https://work.example/2", "https://loose.example/"],
    groups: [
      {
        key: "g0",
        title: "Work",
        color: "pink",
        collapsed: false,
        urls: ["https://work.example/1", "https://work.example/2"],
      },
    ],
    active: "https://work.example/1",
    skipped: ["chrome://newtab/"],
    empty: false,
  });
});

test("a group whose tabs were all skipped is not recreated", () => {
  const plan = planWindow({
    state: "normal",
    groups: [{ key: "g0", title: "Gone", color: "blue", collapsed: false }],
    tabs: [{ url: "chrome://settings/", pinned: false, active: false, group: "g0" }],
  });
  assert.deepEqual(plan.groups, []);
  assert.deepEqual(plan.skipped, ["chrome://settings/"]);
  assert.equal(plan.empty, true);
});

test("only http, https, file and ftp tabs can be opened again", () => {
  for (const url of ["https://a.example/", "http://a.example/", "file:///home/x", "ftp://a.example/"]) {
    assert.equal(openable(url), true, url);
  }
  for (const url of ["chrome://newtab/", "chrome-extension://abc/page.html", "about:blank", "javascript:1", "", "not a url"]) {
    assert.equal(openable(url), false, url);
  }
});

test("a file this extension cannot read says why", () => {
  assert.throws(() => readBundle("not json"), /not JSON/);
  assert.throws(() => readBundle('{"format":"other/bundle"}'), /not a trensferer\/bundle/);
  assert.throws(
    () => readBundle(JSON.stringify({ format: FORMAT, version: VERSION + 1, sections: {} })),
    /newer version/,
  );
  assert.throws(() => readBundle(JSON.stringify({ format: FORMAT, version: VERSION })), /no sections/);
});

test("a bundle without a tabs section restores nothing and breaks nothing", () => {
  const bundle = readBundle(JSON.stringify({ format: FORMAT, version: VERSION, sections: {} }));
  assert.deepEqual(planRestore(bundle), []);
  assert.deepEqual(summarize(bundle), {
    sections: [],
    windows: 0,
    tabs: 0,
    pinned: 0,
    groups: 0,
    skipped: 0,
  });
});
