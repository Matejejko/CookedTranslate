// The window behind the toolbar icon (settings.html).
import { setting, show } from "./form";

document.querySelector("h1")!.after(setting("level"), setting("english"), setting("meanings"), setting("scale"), setting("waits"));
const refresh = () => chrome.storage.local.get().then(show);
chrome.storage.local.onChanged.addListener(refresh);
refresh();
