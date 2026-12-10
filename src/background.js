// The toolbar button opens the page, which needs a whole tab of its own.
chrome.action.onClicked.addListener(() => {
  chrome.tabs.create({ url: chrome.runtime.getURL("src/page.html") });
});
