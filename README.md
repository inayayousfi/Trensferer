# Trensferer

Trensferer carries the open tabs of a Chromium browser to another browser or another computer. One file holds the windows, the order of the tabs, the pinned ones and the groups, and opens them again elsewhere.

It is an extension because only the browser's own interfaces can recreate what a tab really is: a script can open an address, but pinning a tab and rebuilding a named, coloured group need `chrome.tabs` and `chrome.tabGroups`.

## Install

In each browser that should send or receive tabs:

1. Open the extensions page: `chrome://extensions` in Chrome, `helium://extensions` in Helium.
2. Turn on **Developer mode**.
3. **Load unpacked**, and choose this folder.

The toolbar button opens the Trensferer page. The page holds **Export**, which writes one file, and **Restore**, which reads one.

## Use

**On the computer that has the tabs**: open the page, press *Write the file*. The file lands in Downloads as `trensferer-YYYYMMDD-HHMM.json`.

**On the other side**: copy the file over, open the page, choose it, check the preview, then press *Restore these tabs*. The tabs of the browser you are in stay as they are; the restored ones open in new windows, the first of them focused.

What comes back: the windows, the order of the tabs, the pinned tabs, the groups with their titles, colours and collapsed state, the active tab of each window, and whether a window was maximised or fullscreen. Pages no script may open (`chrome://`, `about:`, other extensions' pages) are counted and skipped rather than opened as errors.

## The file

```json
{
  "format": "trensferer/bundle",
  "version": 1,
  "exported_at": "2026-12-10T15:00:00.000Z",
  "source": { "browser": "…user agent…", "platform": "Linux x86_64" },
  "sections": {
    "tabs": {
      "version": 1,
      "windows": [
        {
          "state": "maximized",
          "groups": [{ "key": "g0", "title": "Work", "color": "pink", "collapsed": false }],
          "tabs": [
            { "url": "https://…", "title": "…", "pinned": true, "active": false, "group": null },
            { "url": "https://…", "title": "…", "pinned": false, "active": true, "group": "g0" }
          ]
        }
      ]
    }
  }
}
```

`sections` is the extension point: another kind of data becomes another key, with its own `version` when its shape changes. `src/logic.js` reads and writes the shape; `src/browser.js` is the only file that touches the browser.

## Helium's persistent pins

Helium has a setting, `helium.browser.persistent_pins`, on by default, that shows a pinned tab of one window in every window. A bundle exported from Helium with it on lists that tab in each window, and a restore recreates it in each window, which is what Helium shows. The end-to-end test turns the setting off in its throwaway profile so that it measures the restore alone.

## Tests

```sh
node test/logic.test.mjs   # the bundle shape and the restore plan, no browser
node test/e2e.mjs          # export and restore in a real browser, headless
```

The end-to-end test starts a browser from `HELIUM` (default `/opt/helium-browser-bin/helium`) on a throwaway profile, drives it over its debugging port, and kills it afterwards.
