// The page: three buttons and their reports. Everything that touches the browser
// lives in browser.js, and the shape of a bundle in logic.js.
import { download, exportBundle, restoreBundle } from "./browser.js";
import { planRestore, readBundle, summarize } from "./logic.js";

const errorBox = document.getElementById("error");
const exportButton = document.getElementById("export");
const exportReport = document.getElementById("export-report");
const fileInput = document.getElementById("file");
const preview = document.getElementById("preview");
const restoreButton = document.getElementById("restore");
const restoreReport = document.getElementById("restore-report");

let bundle = null;

function fail(error) {
  errorBox.hidden = false;
  errorBox.textContent = String(error?.message ?? error);
}

function clearError() {
  errorBox.hidden = true;
  errorBox.textContent = "";
}

exportButton.addEventListener("click", async () => {
  clearError();
  exportButton.disabled = true;
  try {
    const { bundle: written, counts } = await exportBundle();
    const name = download(written);
    exportReport.textContent = `${name}: ${counts.windows} window(s), ${counts.tabs} tab(s), ${counts.pinned} pinned, ${counts.groups} group(s).`;
  } catch (error) {
    fail(error);
  } finally {
    exportButton.disabled = false;
  }
});

fileInput.addEventListener("change", async () => {
  clearError();
  restoreButton.disabled = true;
  preview.textContent = "";
  restoreReport.textContent = "";
  bundle = null;
  const file = fileInput.files?.[0];
  if (!file) {
    return;
  }
  try {
    bundle = readBundle(await file.text());
    showPreview(bundle);
    restoreButton.disabled = !bundle.sections.tabs;
  } catch (error) {
    fail(error);
  }
});

function showPreview(loaded) {
  const counts = summarize(loaded);
  const skipped = counts.skipped ? `, ${counts.skipped} tab(s) this browser cannot reopen` : "";
  const heading = document.createElement("p");
  heading.textContent = `${counts.windows} window(s), ${counts.tabs} tab(s), ${counts.pinned} pinned, ${counts.groups} group(s)${skipped}.`;
  const rows = document.createElement("div");
  rows.className = "rows";
  planRestore(loaded).forEach((plan, index) => {
    const number = document.createElement("span");
    number.className = "index";
    number.textContent = String(index + 1);
    const description = document.createElement("span");
    const groups = plan.groups.map((group) => group.title || group.color).join(", ");
    const parts = [
      `${plan.pinned.length + plan.tabs.length} tab(s)`,
      `${plan.pinned.length} pinned`,
    ];
    if (groups) {
      parts.push(`groups: ${groups}`);
    }
    if (plan.skipped.length) {
      parts.push(`${plan.skipped.length} skipped`);
    }
    description.textContent = parts.join(", ");
    rows.append(number, description);
  });
  preview.replaceChildren(heading, rows);
}

restoreButton.addEventListener("click", async () => {
  if (!bundle) {
    return;
  }
  clearError();
  restoreButton.disabled = true;
  restoreReport.textContent = "Opening…";
  try {
    restoreReport.className = "done";
    restoreReport.textContent = (await restoreBundle(bundle)).join("\n");
  } catch (error) {
    fail(error);
  } finally {
    restoreButton.disabled = false;
  }
});
