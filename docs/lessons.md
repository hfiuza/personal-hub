# Lessons

| What happened | What to do |
|---|---|
| The phone kept showing the old version | The app now updates itself (`renew` in `app.js`), but only if `CACHE` in `sw.js` was raised |
| The installed app kept its old icon | Android checks about once a day. Icons need new file names |
| A push went out although a test had just failed | Run the tests, read the result, and only then push. Don't chain them with `;` |
| One test failed once, then passed 16 times | Cause unknown. If it returns, keep the whole log |
| Notion export looked empty | Notion puts zips inside the zip. `notion.js` reads all of them; the test covers it |
| Moving tasks in bulk failed halfway | A move renumbers the task and its subtasks. List them again before the next batch |
| New connector tools or fields don't appear in Claude | Claude keeps the list from when it connected. Reconnect the connector |
| Reordering would have changed initiative colours | `side.js` saves each one's colour before moving |
| Files edited while the test server runs aren't served at once | Wait a few seconds, and check what is really served |
| A sandbox could not open the live site with `curl` | Use a browser tool, or check the build status on GitHub |
| Claude replaced a page the owner had just edited, and no copy was kept | Read a page again right before replacing its text. The server now always keeps the other person's version |
| A new list field failed on the live hub, but not in the tests | A client with an old tool list sends the list as text. `save_initiative` accepts both |
| Tapping a link in a page started editing its line instead of opening it | Focus came on the way down and moved the link before the click. `app.js` now stops `mousedown` on links. Test taps with a touch screen, not only a mouse |
| After Back from Calendar, the Add button made events instead of tasks | Only one way of changing screens set the type. `draw()` now sets it for every way |
| The Add button did nothing on an empty box, and lost text it couldn't add | Always answer a press, and clear a box only once its text is saved |
| A task link opened on a device with no data left an empty page | Anything that needs data at the start must wait for it: see the end of `app.js` |
| A change made right after another could wait up to 30 seconds before it was sent | It arrived while `send()` was refreshing, when nothing looked at the queue. `send()` now checks again before it ends |
| An opened group closed by itself when the page updated | `draw()` rebuilds the screen. Give anything that opens or scrolls inside it a `data-keep` name |
