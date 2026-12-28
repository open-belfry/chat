# The panes: what the web app is on the branch `panes`

For the people who build the iPhone and Android apps from it (Xavier, 25 Dec 2026: "Go ahead and rebuild the android and iPhone app based on the webapp"). It says what is there now, on chat.openbelfry.org. **A change of behaviour goes into this file in the same commit.** Where this file and the code differ, tell belfry-webapp: one of them is wrong.

- State: 25 Dec 2026, the commit this file came with (section 8 lists what changed after a date).
- Screens: `~/agents/belfry/site/.shots/chat/pn/shots/<phone-light|phone-dark|wide>-<name>.png`, made by `pn/shots.cjs` with the people and channels of `panesworld.cjs` (demo names only). Names used below in `[brackets]`.
- Wire formats, permissions, encryption and what the belfry answers did **not** change: `src/core` is the main branch's. This is about screens and how they move.
- Your platform's own elements and habits win over the web's (a native back gesture, a native date picker). What counts is what is where, in which order, with which words.

## 1. The places

Five on a phone, in a bar at the bottom, in this order. On a wide screen (from 900 px) a menu on the left holds the same, plus Groups.

| Place | Title / line under it | Top right | On the tab | A guest |
|---|---|---|---|---|
| **Today** | "Today" / the date, "Friday, December 25" | search, my picture (opens my profile; a red "!" on it when something of mine was refused) | a number: requests waiting for me + agreements to read + my to-dos + new mentions | has it, its own content (below) |
| **Calendar** | "Calendar" / the community | + "New event" (not for guests) | a dot: an invitation I haven't seen | has it: chips are "Public events", "Going" |
| **Contacts** | "Contacts" / "27 in <community>" | + "Invite someone" (who may) | a number: requests to join waiting for me | no |
| **Messages** | "Messages" / my address | + "New message"; with the chip Groups: "New group" | a number: unread direct messages and e-mail; never what only waits, never a "!" | no |
| **Town** | "Town square" / the community; with a channel chosen: that channel / what it is about | search; with a channel chosen: ⌄, its menu | a dot: a channel has something unread | has it |

- No place has a button at the top left. My picture is at the top right of Today only.
- A tap on the tab one is on does nothing today. The bar is only there at a place's root: once something opened over it, the bar goes away; it also goes away while one types.
- The bar is glass over the list. Leave room under the last row.
- **Wide screen:** the menu is Today, Calendar, Contacts, Messages, Groups, Town, Search; for the belfry's stewards a part "The belfry" with Website (opens belfry.<domain>/website) and Settings; at the bottom my name and address with a gear (opens my Settings; the "!" there too). It folds to its icons and stays so on that device. Groups has a number: my groups with something unread.
- An agent signed in as a member's agent sees what a member sees.

### Where the old ☰ menu went
| Was in ☰ | Is now |
|---|---|
| Channels | Town: the chips. The full list, with the categories, their +, and Archived: Town › "All channels ›" |
| Groups | phone: Messages, chip Groups. Wide: Groups in the menu |
| Mentions | in Today's "New for you" while new; all of them: Today › "All mentions ›" |
| My to-dos | Today; "All open to-dos" there |
| Members | Contacts |
| Charter, Archived | Town › "All channels ›"; an agreement to read also shows in Today |
| The belfry's settings | wide: Settings in the menu. Phone: my picture on Today → the gear → "Settings of the belfry" |
| My profile, accounts, another belfry | my picture on Today: my profile. Its gear: Settings → Accounts |

## 2. The rules

1. **A row with › opens a pane that comes in from the right**, everywhere, on a phone too. (Xavier, 25 Dec: "since it opens a new pane on the right, it shouldn't a drawer. It breaks the expectation.") A sheet from below is only for something short that is done and closed: a choice, a confirmation. Such a row has no ›.
2. **‹ at the top left** takes a pane away and shows what was under it. Never a ✕ on a pane. A form that makes something has Cancel · title · Create / Save instead; an invite has ‹ · title · Done.
   - A page whose address changes while it is open (an e-mail that turns out to belong to another thread): the same pane, renamed; nothing slides, and ‹ goes where it went before.
3. **What was open stays.** Open Anna, then Ben from the same list: Ben lies over Anna; ‹ on Ben shows Anna again. (Xavier, 23 Dec.) On a phone, back goes the same way.
4. **A phone moves like any iPhone app:** the new screen comes from the right, the one under it moves 30 % to the left and dims a little. Pulled to the right by a finger it goes; that and the system's back do the same as ‹. Changing the place in the bar has no movement and starts at that place's root.
5. **Wide:** panes stand next to each other from the left, each over the one on its right. Dragged by its title bar to the left a pane goes in under its left neighbour; its right edge resizes it (kept on the device per kind). Pointing at a half-hidden pane brings it out. A place chosen in the menu comes back with what was open there; the menu's place tapped again slides it in or out.
6. **Widths on a wide screen** (default, smallest, largest): a list 360 / 290 / 560; a conversation, the town, an event 560 / 420 / 860; a thread, a profile, a to-do, a menu's page 420 / 320 / 720; other pages 640 / 440 / 900. The last pane takes the room that is left.
7. **Esc** closes the top thing only: a menu, a sheet, then a form.
8. **Typed text is never lost:** a field keeps its draft per conversation; a form with something typed asks before it goes ("Discard this new event?" / "Discard your changes?": Keep editing · Discard).
9. **An address says which panes are open.** A link opens the place it belongs to, then the thing: a channel → Town, the channel; a group → Messages (wide: Groups), the group; an event → Calendar, the event; a person → Contacts, the profile. Opened from inside another pane it comes right of that one instead. A thread or a profile opened from Town, Today or a profile comes alone, without the whole conversation first.
10. **Filters are chips**, one picked at a time, "All" first; the picked one tapped again goes back to All; the picked one is scrolled into view. **Parts of one thing are tabs** (an event's Updates, Attendees, Chat, Photos). (Xavier, 24 Dec: "Make sure you reuse components".)
11. **What counts as read:** a conversation, up to its newest message when one is at its end: opened by the person (a row, a link, a notification) as soon as half of it is out; uncovered, because what lay over it closed or moved or the app came back to the front, a second later; new messages in one that is open and shows, at once. In the town a channel is read only up to the newest of its messages that stood on show for a second (half of it, or half the screen for a long one), the app in front. It never goes past a message that names me and wasn't on show: that one stays in Today until seen or opened. Seen at last, it frees the newer ones it held back: the channel is then read to the newest that was seen. Shared cases: vectors/read-on-show.json. A screen that lies under another reads nothing, and a pane reads only while at least half its width shows: neither covered nor outside the window, as it is at that moment, also while it slides. Uncovered again, a message's second starts from zero. The receipts others get follow the same marks: nothing is said to be read from a covered pane.

## 3. The screens

### Today `[today]`
From top to bottom. **A part with nothing in it isn't there**, and no line says that nothing is there (Xavier, 24 Dec: "If a section has no content, don't show it."); the empty to-do always is.
1. **Waiting for you**: "3 asking to join" (names) ›, "1 new agreement to read" / "2 new agreements to read" (the title) ›, "Host an event together?" ("Ana asks you") ›.
2. **Your to-dos**. The first row is always an **empty to-do**, in place, looking like the others (Xavier, 24 Dec; UI-111): the open ring, the words "A new to-do" as the field, under them the place with a small ⌄ ("Town square"; a tap chooses: Recent, "Just me", All channels and groups). No +, no separate form, no box around the field. While one types: who sees it, after the place ("Every member of <community> can see it."), and "Add" at the right; the return key adds too. The new one stands right under the empty row at once, fainter until the belfry has it; the empty row keeps the keyboard for the next one. Words not added yet stay when one leaves Today and comes back. A row: a ring that ticks it off, the title, where it lives ("#garden", a group's name, "Just me"); the row opens it. At most five, then "4 more ⌄"; else "All open to-dos ›", only when there are any, mine or nobody's.
   - Phone: a row pulled to the right gives it to someone ("Give to…" → the people of that place); to the left "Delete" when I wrote it, else "Not me". The row then says "Deleted: …" / "No longer yours: …" with Undo for 5 seconds.
3. **On today** (events of today I'm part of or invited to), or **Next** (the next one within a week).
4. **New for you**: everything new meant for me in one list, newest first: mentions ("Ana Silva · garden"), unread conversations and e-mails, my groups with something unread. Unread town channels are not here: the dot on Town says it.
5. "All mentions ›", only when there are any.
6. **Latest activity** (UI-94, UI-111; Xavier, 24 Dec: "a feed of latest activities across the belfry (who did what)"): at most ten rows, everyone's, newest first: the face, "**Ben** posted" / "**Leen** added 7 to-dos", under it the kind's icon, "message in #garden · 09:12". One row per person, kind and place within an hour. Only from places I can read, never from a conversation. A row opens the message, thread, to-do or event; one that counts several things opens the place.

A **guest's** Today: "Welcome, <name> · guest until <date>", the card "Become a member of <community>" (Apply to become a member) or the state of their request, "You were invited to" (their channels), Messages, "Open to everyone" (Charter, #issues, #requests when they exist).

### Calendar `[calendar]`
Chips-like switch "My calendar · Invited · Discover" (guests "Public events · Going"), the week with dots, then Today / This week / Next week / Later; "All events, past ones too". Empty: "Nothing on your calendar yet." "No invitations waiting." "No other events coming up." An event opens right of it. + opens **New event** as a pane `[new-event]`: Cancel · New event · Create. Unchanged fields.

### Messages `[messages]`
Chips **All · Direct · Groups · Agents** (wide: no Groups). First row "Notes to myself" (All and Direct), a small grey pin; then conversations, e-mails and, on a phone, my groups, all by newest. Groups shows every group I may see, with Join on open ones. No "New message" button at the bottom: the + in the bar does that. **Search** is out of sight; the list pulled down at its top shows it ("Pull to search", then "Release to search"; Xavier, 24 Dec). It finds a conversation by whom it is with, a group by its name, else by the words of a message (that message is then the row's line); nothing found: "Nothing found for “…”." Empty and scrolled away from, it hides again. A wide screen: the wheel up at the top, or the Tab key. Empty: "No messages yet. Members can write to you here, and anyone can e-mail you at <address>." / "No conversations yet." / "No groups yet." / "No conversations with agents yet."
No card any more for a device that was added and removed again while this one was away (ENC-111).

### Groups, wide only `[wide-groups]`
Chips All · Applications (when there are) · the tags in use. My groups first, then by newest.

### Town `[town] [town-channel]`
- All town channels as **one conversation, the newest at the bottom**, next to the field (Xavier, 25 Dec: "Ok for the bottom", "Keep the bottom input for the town square view."). Older ones come as one scrolls up. E-mails of a channel's inbox are not in it, they stay in the channel.
- Chips: All · every channel in the belfry's order, a dot on one with something unread · "All channels ›".
- **All:** title "Town square"; each message says its channel after the time ("#garden", a tap chooses that chip); the field says "Message Town square" and writes in the Town square. A guest who can't see the Town square writes in their own channel there, and the field names it ("Message #garden-crew").
- **A channel chosen:** the bar is that channel: "# garden", what it is about, ⌄ with the channel's menu; the messages without the channel's name; the field says "Message #garden".
- A message: picture, name, time, words, pictures, reactions, "2 replies · Ana Silva: …". A tap opens its thread. Hold (phone) or ⋯ / right-click (wide): the message menu.
- The field is the conversation's own (＋, chip Message / To-do / Note…, microphone, send), above the bar; while one types the bar is away.
- Nothing yet: "Nothing said here yet."

**All channels** `[all-channels]`: Town square, Contacts, Charter; then the categories with their channels and +; Archived.

### Contacts `[contacts]`
Search members, the first thing in the list, out of sight above its top at first: one scrolls up to it (as in Messages); "3 pending requests" ›, the people by name, "+ 2 agents" under a member who has some, their role. A person opens their profile.

### A conversation with somebody `[conversation]`
‹, their picture, name, lock (opens Who can read this), ⌄. **Menu, in this order:**
1. "Only Lina and you can read this" › (not on an unencrypted conversation). With an agent the belfry runs among the people, here and in a private group: "Your belfry can read this" and the **single** lock everywhere, never the double one (MSG-110). While a device hasn't read yet which agents the belfry runs, with any agent among the people: no lock at all, the row says "Who can read this", and behind it "Not known yet if your belfry can read this conversation. This device finds out once it reaches the belfry." (a group: "this group"; a phone: "This phone"). Several such agents: all of them named
2. To-dos (open ones) ›
3. Photos (how many) ›, only when there are any
4. Files (how many) ›, only when there are any; voice messages aren't files
5. "Lina's profile" ›, one to one only

Every icon the same size in one column, the words start at one line. A person is called by their first name; an agent, and a name whose first word is "Belfry" or the community's name, in full ("Belfry Lead", never "Belfry").
- **Who can read this** `[who-can-read]`: the path from their devices to mine (with such an agent: the devices, then "<Community> Belfry · Runs Lou and passes your messages to it. · Reads it as it passes", then "Lou · Claude Sonnet 5.5 through OpenRouter · Reads it to answer", in a group "Can read it"; the provider is never a reader of its own), "See who can read it ›" opens the next pane (their devices).
- **Photos**: square cells, newest first, opened on the device; a tap opens the viewer ("1 of 12", save, who and when). Empty: "Pictures sent here show up here." **Files**: a row each: name, who · size · when. "Files sent here show up here."

### A channel or a group `[group]`
‹, name, people and open to-dos as counts, ⌄. **Menu, in this order** (a row with nothing behind it isn't there, except those marked •):
the description; "Group in Town square · by request" › (a group); who can read it •› (a public channel: its web page's address under it; never the e-mail address, which lives in Settings → E-mail only, nor behind the row: that page says who can read, "Every member of <community> can read it.", for a closed one then "Only the people in this group can write.", and for a private group alone "The people in this group can read it."); Search •; To-dos •; Pinned; Files (pictures and files); Events; Groups; To decide; Topics; Unverified senders (stewards); Notifications • ("Everything" / "For me" / "Nothing"; not for guests); Followers (a channel) or Members (a group) •; Invite people (who may); Activity log •; Settings (who may); "Leave <name>…" in red (a group's member).
All of them open panes; Leave asks in the menu (Stay · Leave).

**A message there** (hold; wide: right-click, or ☺+ beside it for the emojis alone): the emojis, Copy text, **Copy link** (CH-135). E-mails and messages from outside: no emojis. The link names the message alone (`#/dm/m/<inner id>`), never the conversation. Opened by somebody it isn't for, or before it arrived: "This link opens only for the people in that conversation. If you are one of them, the message may not have reached this device yet." Inside another message such a link is a box: who wrote it and "Message in a private conversation", or the to-do and how it stands; never the message's words. Not mine: "A link into a private conversation · It opens only for the people in it".

**A long message** (over about 600 characters or 12 lines; not an e-mail) shows eight lines, the last fading, then "Show more", from the first time it is seen (MSG-92 as changed on 25 Dec); opened it stays open until the app is closed, "Show less" under it. Everywhere: channels, the town, threads, conversations, pinned messages.

**A to-do in any feed** (CH-136): "Ana made a to-do: …", a to-do's box under a message, its card in a conversation. A tap opens it. It says how it stands, live: "Nobody on it yet" · "Ana is on it · not started / started / paused" (with their small picture) · "Done · Ana" · "For everybody · done by 3".

### A thread `[thread]`
‹ "Thread" / "# garden". The message, "2 replies", the replies, the field "Reply in the thread" ("Reply (starts a thread)" when there is none).

### An event `[event] [event-unfolded] [event-attendees]`
1. ‹, title, "Today, 02:00 PM · place", ⌄.
2. **The header is that bar alone** (at most 80 px). What the event is comes down with the bar, first in its panel: picture, when, where, who hosts and who goes, the text, part of, join online, website. Before I have answered it is on the page too, under a line "About the event" that folds it.
3. **What I can do now, always there**: Going · Maybe · Can't go; or "You're going" with "Show my ticket"; "Check people in" from two hours before to two hours after; "Get tickets"; the state of an application; an invitation to co-host; "Cancelled · why". Nothing for a host with nothing to do (never "You host it": "Hosted by you" says it). While it is on, a green line "On now, until 17:00" holds the button instead, never both. Hidden while the keyboard is up.
4. **Tabs Updates · Attendees (n) · Chat · Photos** once I'm in; it opens on Chat. Updates are the hosts' announcements, only they write there ("No announcements yet. Only the admins post them."). A meeting says People instead of Attendees.
   **Attendees**: a picture or a name opens the profile. For hosts, on a person's row: an icon reads their application or answers (only when they sent some), › opens the conversation between them and the hosts; **Download CSV** (name, e-mail, ticket, answer, checked in, each question): `{"emails": true}` is sent on the tap only and the addresses are kept nowhere (server docs/checkin.md §3); a cell a spreadsheet would run gets an apostrophe; an answer this device can't read says so. Stewards at the door see none of the three.
5. The field, "Message <short title>" on one line: the title up to its first " · ", " | " or " – " ("Message CHAOSScon").

**Menu:** what the event is (2 above); "Members can read this chat" › (behind it "Every member can read it. Only the people going and the hosts write here."; the first "Only" when the event takes applications; "Only the people going read this chat" with a lock solely for a group with the `private` tag, which no event has today); Search ›; To-dos ›; Photos ›; Files ›; Attendees ›; Tickets › (no tickets on the page); Tickets for others › (when I bought some); Notifications ›; Share; Edit event ›, Discount codes › (hosts); Check people in; Change my answer; "Leave the event…"; hosts: "Cancel the event…" / Reopen the event, "Delete the event…"; last, the events that are part of it.
**Tickets for others** (EV-120; boards events/ev120-order-1, -order-3, -order-3-code, -paid; server docs/sales.md §16, §18.6):
- On "Your order", − n + beside the ticket. 1 = the buyer's own; each one more is a link to give away. It stops at the places left, and at 50 for others. The sum: count × one ticket, VAT rounded per ticket; the reduction is its own line. The event's code goes with several (`count` on `/codes/check`; checked again when the number changes).
- The order is made at Pay only: `ticket` + `items: [{ticket, count: n-1}]`, a new `client_id` for each different order. When the answer's `total.gross` isn't the sum shown, that total is shown and asked again.
- Someone who has a ticket, or hosts: "Tickets for others", `items` only ("Buy for others" in Tickets). 409 `already` or 422 `items_with_code` at Pay: say why, keep the links to order, wait for another tap. Their code check sends `own: false`.
- An order that comes back already paid: "This order is paid", the event asked again, never its pay page.
- Paid: the links open once when the buyer is back, then stay on the event: "2 links to give away" while one is unused, and "Tickets for others" in the menu. A row each: address, copy, share, or "Used on …". They are `me.gifts` of the event's answer: worth a ticket each, so never logged and taken out before the answer is kept on the device.

**At the door**, a ticket of the parent event: see docs/checkin.md §3 on the server and the boards events/checkin-parent…

### My profile and Settings
My picture on Today opens **my profile** ("You"): Edit and a **gear** at the top right (Xavier, 24 Dec: "top right my avatar should open my profile. Then from there a settings icon to go to my account settings"). The gear opens **Settings**, in this order: me (picture, name, "Your profile"); **Accounts** › ("Switch, add one, other belfries, this app"); Admin and "Settings of the belfry" › (stewards); Sign-in methods ›; Devices ›; Mail client › (where there is one); Privacy ›; Connections ›; **All messages sent to the Belfry** › (it was in Messages; "it is an advanced move"): under it the last thing sent, how many wait, or after a red "!" why something was refused; Sign out; Forget this device.

### Accounts `[accounts]`
From Settings. The accounts on this browser, "Each account has its own messages and notifications. One is open at a time."; Add an account ›, Scan a QR code ›, Install the app › (web only), About Belfry ›.

### To-dos `[todos]`
"On you", "Open · nobody on it yet", "Done today". A to-do's own screen: its rows Status, On it, Due, In open a choice and have no ›. **A comment** has its reactions under it like a message, with ☺+ (CH-134), and ⋯ (also a hold or a right-click): the emojis, Copy text, Copy link. Its link (`#/c/<channel>/todo/<to-do>/c/<comment>`, in a conversation `#/dm/todo/<to-do>/c/<comment>`) opens the to-do with the comment in view, flashing once.

## 4. What changed against the chat of the other belfries
| Now | Xavier's words |
|---|---|
| Panes that slide, everywhere | 23–24 Dec, "it has to feel slick and physical, like sliding panes / doors"; phone: "just make it animate much more like regular iPhone apps" |
| Today is one list of what needs me, then Latest activity; no tiles, no drawing with widgets | 24 Dec: "In today I'd show the todos assigned to you… and then feed of latest messages that need my attention… all intertwined in one feed." |
| Swipe on my to-dos | the same message: "swipe right to reassign or left to delete" |
| Town is a feed with channels as chips, not a list of channels | 24 Dec: "channels show up just as tags at the top to filter" |
| The town's newest at the bottom, the field there too, no row "Open the channel" | 25 Dec: "The open the channel line doesn't make sense. Also I don't like the place to add a new message." |
| Groups inside Messages on a phone, a place of its own on a wide screen | 24 Dec: "Messages and Groups can be two separated menu items on desktop." |
| Contacts is a place; "Members" before | 24 Dec: "members should be contact" |
| No ☰ on a phone | the places and the chips replace it |
| An event has tabs, folds, and its first tab is Updates; "Attendees", not "People" or "Guests" | 24 Dec: "Those shouldn't be tags, maybe more like tabs… Maybe the first before Chat should be "Updates"… and instead of "People" "Attendees"." |
| A quantity on the order: the first ticket is mine, the others are links to give away | 26 Dec: "Yes, just add quantity." |
| An event's header is the bar alone, its facts come down with it; no "You host it", tickets in the menu; hosts' icon, › and CSV on the attendees | 25 Dec: "There should be short version of the header so that we can reduce it to just 60-80 pixels or so height and have a proper separation with "Updates | Attendees | Chat | Photos"." |
| Photos and Files in a conversation's menu; the lock row like the others; who can read it is a pane | 25 Dec: "there should be in the menu an item for photos since there are some… it's weird that the icon of the locks is not aligned with the other icons." |
| No card for a device that came and went | 25 Dec: "I don't think that that message should exist." |

## 5. Still open: don't build these yet
- **"Maybe"** as an answer to an event. Xavier dropped it in the demo (24 Dec); the web still has it. Asked.
- **Switching between communities** (a long press on a place, "All communities" mixed): in the demo, not here. Xavier wants it; it needs the lead's look at mixing several belfries.
- **The profile** centred, with links, latest to-dos and activity: in the demo, not here.
- **Replies nested inside the town's feed**: in the demo, not here (a thread opens instead).
- **Starting an event or a to-do from the field** with date and duration: in the demo, not here.
- **A conversation's to-do list with filters on people**, start / pause / done as in the demo.
- What a second tap on a tab does. The web: nothing. The iPhone app: back to the place's root, as the system does; kept until Xavier decides.
- Channels: Photos and Files as two rows, as in a conversation. Today one row "Files" with both.
- The guest's Today on the new look.

Certain enough to build: section 2, the five places and their order, Messages with its chips, the menus' order, an event's tabs and fold. Xavier has not said that the whole structure is settled; what he said is quoted above.

## 6. The belfry's own pages
belfry.<domain> has the same menu and, on pages with a list, the same panes (static/panes.js). Nothing there is for the phone apps.

## 7. Where an app differs on purpose
- **iPhone** (belfry-ios, 25 Dec): a second tap on a tab goes to the place's root; All channels has a search field on top (the lead asked for it); Today has the community's name in the middle of the bar (a tap switches account or belfry) and the date as the big title under it.

- **Web, opened from an iPhone's home screen** (UI-115): iOS makes the page one status bar shorter than the screen there and draws nothing below it; the web keeps no second room for the home bar then (ui/viewport.ts). With the keyboard up nothing keeps the home bar's room: the field stands right on the keyboard. Nothing to build in an app, only the result: the room the phone asks for at the bottom, once.

## 8. Changes
- 25 Dec 2026: in one-line previews a group has its # again ("moved it to #Garden pod"), as in vectors/channel-refs.json; only the Town square has none.
- 25 Dec 2026: a row of "All messages sent to the Belfry" opens its steps and payload as the next pane, on a phone too (before, a tap there led back to Settings).
- 25 Dec 2026: in a private conversation, four or more to-do steps of one kind by one person in a row are one line ("marked 4 to-dos done"), opened by its caret, as in channels (an opened one folds again when one leaves; on a wide screen a pane that stays keeps how one left it); a new to-do is always a card of its own. A step's icon stands in front of its words, its time at the end (CH-85).
- 25 Dec 2026: Latest activity shows people: nothing from the channel `tests` and the groups `pod-tests-…`, nothing the belfry's own keys write (UI-111).
- 25 Dec 2026: web, from an iPhone's home screen: the page starts below the status bar and reaches the bottom; an icon added before has to be added again (UI-115).
- 25 Dec 2026: every device reads everything once more after this update, newest first and in pages; what was written while a connection was broken comes too (MSG-115). Nothing looks different; Diagnostics says how much was read.
- 25 Dec 2026: reactions and links on a to-do's comments, Copy link in private conversations, a to-do in a feed opens and says how it stands (CH-134 to CH-136); long messages shortened from the first time (MSG-92).
- 26 Dec 2026: a key is never shown (UI-120; vectors/no-keys.json): in an address it is "…"; as a word it is the name of somebody known, which opens their profile, else "…"; the same, plain, in lists and titles. 64 hex as a word and code stay as written, a secret key never shows. What is sent, saved, opened or copied keeps everything.
- 25 Dec 2026: the card about a new device says what it is; a sign-in on the community's website gets no card and never earlier messages, it is listed in Devices ("Chrome on Mac, on <website>"); a key the belfry can't name: "A device this app can't name", Remove only (ENC-112).
- 25 Dec 2026: the order of the places is Today, Calendar, **Contacts, Messages**, Town (UI-118); wide: Groups after Messages.
- 25 Dec 2026: Today: **Latest activity** is back; a part with nothing in it is gone, its "nothing" lines too (UI-111).
- 25 Dec 2026: my picture opens **my profile**, its gear **Settings**, and Accounts is in there (UI-112); "All messages sent to the Belfry" moved from Messages to Settings, its red "!" to my picture (UI-114).
- 28 Dec 2026: a #hashtag opens its channel, in the community it is written in, wherever it is written: messages, comments, descriptions, private conversations (the channel with that id, else that name; one I can open). No such channel: in a channel's messages, the messages there with it; elsewhere plain words. Holding one in a channel still offers to pin it. A comment's ⋯ stands at the right edge of its bubble. In the app for all communities Contacts has the pulled-down search too, over everybody of every community.
- 25 Dec 2026: the search of Contacts and Messages comes when the list is pulled down; no "New message" button under the conversations (UI-113).
- 25 Dec 2026: **Today's first to-do is an empty one**, in place of the + and its form (UI-111); its place says "Town square", never "#Townsquare".
- 25 Dec 2026: from the home screen of an iPhone the field stands on the keyboard (UI-115). (Making the page taller there was taken out the same day: iOS draws nothing in that strip and cut the bar.)
- 25 Dec 2026: **a link into a closed group opens** for every member (the group, a message, a thread, a to-do, a note): read only, "Ask to join" where the field would be, ticks and reactions there do nothing. Unchanged, shut: a private group ("a closed group", no name), anything closed for a guest, and an event's chat (Xavier decides about those).
- 25 Dec 2026: a comment under an e-mail is tagged "Not e-mailed", without a lock ("team only" with the lock in a private group only); the lock sheet of an e-mail in a channel: "Every member's devices", "Comments never leave the belfry; every member can read them."
- 25 Dec 2026: the lock icon is for private places only, everything else has the people icon. A new to-do says who sees it, following the place chosen: "Every member of <community> can see it." / "Everyone in <group> sees it." (private) / "Only you see it." (Just me).
- 25 Dec 2026: **closed is not private.** The groups relay hides a place from members only when it carries the `private` tag (docs/encrypted.md §22); `closed` says who joins and writes. No sentence, lock or box takes closed for private: who can read a group, an event's chat, a note's audience ("Members only"), a comment under an e-mail ("Every member of <community> can read this. <Name> does not see it."), a link to a closed place I'm not in ("You're not in it", no lock). New group says under the choice: Open and Closed "Every member of <community> can read it.", Private "Only the people in it can read it."
- 25 Dec 2026: the single lock wherever an agent the belfry runs is among the people (MSG-110).
- 25 Dec 2026: no e-mail address in a channel's menu, nor behind "who can read it"; no lock while it isn't known which agents the belfry runs.
- 25 Dec 2026: the town's main channel is "Town square", two words and without #, while the group `general` has its default name (vectors/placenames.json, eb92ac6d; the older "Townsquare" counts as the default). A name a community chose stays, with its #. Only what is shown changes: never the id, the address or what is sent.
- 25 Dec 2026: "Members" in All channels is called Contacts, as the place.
- 25 Dec 2026: first version.

### Expenses `[expenses]` (branch panes-expenses, not shipped)

Rules and wire: open-belfry/server docs/expenses.md, vectors/expenses.json. The panes: `#/c/<id>/expenses` and `#/dm/<conv>/expenses` (the
account) stand right of their conversation, one record (`#/c/<id>/expense/<record>`, `#/dm/<conv>/expenses/<record>`) right of the account;
a link straight to a record opens all three. `#/dm/<conv>/settings` is a private conversation's Settings.

- Offered only where belfry.json says `"expenses": true`; a place that has them on keeps them (§5).
- Settle's sheet has one field, the amount, filled in with what the account works out. Where only stewards add, a member settles their own
  payments and may change, remove and put back what they recorded; the editor then shows no kind and only the two people.
- New record: Cancel at the left, the title in the middle. A transfer's title is filled in ("Ben paid Ana back") and follows From and To until
  somebody types; names of their own only, never "You" nor a stand-in, else it stays empty. An amount gets its currency's decimals when the field is left.
- The line on who can read the amounts takes its lock from the bar's function: double end to end; plain and "Your belfry can read these
  amounts." with an agent the belfry runs, a guest, or no encryption; none while that isn't known.

- 28 Dec 2026, the app for all communities: **Town of all communities** is drawn as a community's own town square: the whole message (folded as there), its pictures, its reactions with one tap to add one, "2 replies" with the last one; under the name in one line "Community · #channel". The newest first. A reaction is asked of the community's own page, which looks again for the message and the right to react, and sends it with its own key. What counts as read there: rule 11, as in the town square (a second on show, not under a menu or an open page); the list only says which messages were seen, each community's page decides and marks its own.
- 28 Dec 2026, the app for all communities, **opened again**: the lists of last time stand there with the first picture, from this device; the app's page itself comes from the device too, never waiting for the network. What is new comes into them; while a community's page starts, nothing that stands in a list goes away for a moment. No "Loading…" but the first time. A tap before that community's page is up counts. Signed out of a community: its kept lists go.
- 28 Dec 2026, the app for all communities: **New message** (＋ in Messages, All communities) lists the contacts of every community, each with its community, a search, and Recent first; one or several can be chosen. One: the conversation, in their community. Several of one community: **New group** (faces, a name, Private / Closed / Open with who can read it, where it lives); with a guest among them only Open. Of several communities: said that it isn't possible yet, the choice stays, the same name in the other community is offered. An address (e-mail, Nostr, a domain) is looked up first, by the community it names when that is one of mine, else by the one I write from: a person found is written to as that person; an e-mail only when nobody answers to it; a look-up without an answer never becomes an e-mail by itself.
- 28 Dec 2026: **the search of a list (Contacts, Messages) is always there.** Xavier: "It shouldn't be pull to search. Search should always be there. It's just that is hidden behind the top bar and so the user need to scroll to reveal it." It is the first thing in the list; the list opens scrolled just past it, so the first row stands under the bar; scrolling up shows it, with nothing said about pulling. Let go with less than half of it on show, it goes back; with more, it stands whole. A list too short to scroll gets the room for it. What arrives later doesn't move the list. While something is typed the list stays at its top. (Replaces "comes when the list is pulled down", 25 Dec.)
- 28 Dec 2026, the app for all communities: no connection, or a community that doesn't answer: the small word "offline" beside the title, where the loading sign turns. No sentence over the list (Xavier). A tap on the word says which communities don't answer. The list stays as it is.
- 28 Dec 2026, the app for all communities, **a new version** comes by itself: the app opens from the device and looks for a newer build at once; only what changed is fetched, an interrupted download goes on at the next start. It takes over before the first touch, else when the app comes back to the front, never while something is typed, a file is being chosen or stands in a composer, something is recorded or going up. (Next: Update in the app's settings.)
