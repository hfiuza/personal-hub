# Design

An old fantasy map: initiatives are lands, projects are places, and a dotted red road joins what is overdue or due in the next 7 days. The drawings are our own. Never copy artwork, maps, scripts or names from books or films.

## Preferences
- **White paper, not parchment.** An all-over warm background looked like a phone's night filter. Tan is only for drawings.
- **No pink.**
- Tasks should feel as quick as Linear: keyboard first, few clicks.
- No tabs for things that are empty or not built yet.
- All text in English. Quick add also understands Portuguese.
- Instructions on screen say exactly what to press.

## Pieces
- **Fonts**, served by the hub itself (licences in `public/font-license.txt`): IM Fell English for titles (`--title`), Alegreya for everything else.
- **Colours** are variables in `:root` of `public/app.css`, each with a light and a dark value: `--bg` paper, `--side` sidebar, `--ink` text, `--soft` quieter text, `--ac` links and today, `--late` overdue, `--fill`/`--on` main buttons, `--art` drawings, `--sea` water. Initiative colours are `DARK` and `COL` in `public/ui/look.js`.
- **Drawings** are in `ART` in `public/map.js`, chosen from the initiative's name by `EMBLEM` in `public/ui/look.js`. A travel or leisure initiative is drawn across the sea.
- **App icon:** mountains, the road and a shore. If it changes, use new file names, or installed phones won't notice.

## Screens
- **Today** (due, overdue, in progress, events), **Upcoming** (next 7 days), **Overview** (map, then the whole tree), **Calendar**, **Journey** (finished tasks as a road: week, month or since the start, for everything or one project). Beside the road, a list that scrolls by itself: tasks due in the period, then those done in it, crossed out. A project's row opens its page; the road button beside it shows that project on the map. On phones the Journey opens from its line on Today, not from the bar.
- The sidebar always shows the tree on wide screens. With a mouse it can be resized, hidden, and its items dragged.
- Under 900 px wide: the sidebar becomes a drawer, with a bar at the bottom. The map starts hidden there and is swiped sideways.
- Initiatives, projects and pages can also be reordered with Alt + up or down. Anything can be moved from its own edit window.
- The map shows up to six places per land, those with something due first, then "and N more".
