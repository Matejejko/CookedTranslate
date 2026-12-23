// The window behind the toolbar icon (settings.html). Every menu is one value in chrome.storage.local, saved under the
// menu's name. Open videos pick up a change by themselves: apply() in content.ts.
chrome.storage.local.get().then((saved) => {
  for (const menu of document.querySelectorAll("select")) {
    if (menu.name in saved) menu.value = JSON.stringify(saved[menu.name]);
    menu.addEventListener("change", () => chrome.storage.local.set({ [menu.name]: JSON.parse(menu.value) }));
  }
});
