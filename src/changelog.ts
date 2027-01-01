// What changed in Story Desk, newest first. Add an entry with each release; the footer shows the top version.
export interface Release { version: string; date: string; title: string; items: string[] }
export const RELEASES: Release[] = [
  { version: '1.29', date: '2027-01-01', title: 'Worlds and life stories, moved from AI Director Studio', items: [
    'Worlds: a new page (and a World page in each story) for places, peoples and cultures, groups and families, beliefs and curses, science, events, timelines, maps, pictures and lore sheets, with the characters who live there.',
    'Each character has a Life story: hometown, family and siblings, school, college, life now, appearance (with hair, height and clothes over the years) and a line in their own words. All of it is optional.',
    'Import from AI Director Studio on the Characters and Worlds pages brings over what the studio\'s Export saves. A character or world with the same name is only filled in where it is empty.',
    'World notes above the chapter editor show the story\'s world rules and places. The Story Assistant now knows the life stories and the world too.',
    'Each chapter has a Film file download and, on the web version, Send to video studio.',
  ] },
  { version: '1.28', date: '2026-12-20', title: 'Fix issues, clear a draft, start from a skeleton', items: [
    'Story options on each story\'s Overview: Fix issues, Clear draft and timeline, and Reset to empty chapter skeleton.',
    'Fix issues goes through the open issues one at a time. Fix with Claude puts each one in the Story Assistant, which offers the fix as cards to Apply; then Mark fixed moves you on. Every open issue also has Fix with Claude.',
    'Clear draft and timeline moves the chapters and drafts you pick into the Archive and clears the timeline. Reset to skeleton does the same and adds empty chapters with the old titles, summaries and scene titles; open issues move with their chapter.',
    'Nothing is deleted: old parts stay in the Archive with all their versions, and Undo on the Overview brings the last clear or reset back, timeline included.',
  ] },
  { version: '1.27', date: '2026-12-20', title: 'A two-way Story Assistant', items: [
    "Apply on an issue card puts it in that story's Issues list (it now says Added to Issues), and Apply all issues adds a whole batch in one press.",
    'Type your own suggestion in the chat: Claude says whether it works, sharpens it if it can, and turns it into cards you can apply or skip. It also offers its own suggestions as cards.',
  ] },
  { version: '1.26', date: '2026-12-20', title: 'Each story its own timeline, and books as books', items: [
    "Every story's Timeline is its own: Build from the story lays out its periods, places and events with chapters pinned. The five lands template is only for Five Lands.",
    'Open the book on a Home card shows the collection as a book: the title story first, then the others and the planned ones, up to its target.',
    'வரம்பு is now one chapter (its 12 parts as scenes), and My Tara is one chapter with English and Tamil side by side.',
    "Inside a story, Characters shows just that story's people with a small Add button.",
  ] },
  { version: '1.25', date: '2026-12-20', title: 'Image prompts that match the story', items: [
    "A character's image prompt is now written from the character card and the story's own passages about them, so the job, place, era and look match the story.",
  ] },
  { version: '1.24', date: '2026-12-20', title: 'All your characters', items: [
    'The Characters page now holds 50 characters from your stories, grouped by story, each with role, look, nature, notes, other names and the image prompt where one exists.',
    'Each card shows its picture once you add one, and the image prompt can be copied or edited.',
    'Story Play heroines (and the heroes Claude names) go to Characters when you save a scene as a story, or with Save to Characters.',
  ] },
  { version: '1.23', date: '2026-12-20', title: 'Story Play as a chat', items: [
    'Surprise me starts a scene in one press: Claude invents the place, the hero you play (with a name that fits the story), her, and her first words. You can still name the hero yourself.',
    'The scene is a chat: you write as him, she answers every time, and it goes on as long as you like.',
    'The affinity change sits quietly under each of your lines; tap it for the craft note.',
  ] },
  { version: '1.22', date: '2026-12-20', title: 'A better Listen player', items: [
    'Listen now opens from a small 🔊 Listen link and plays in a slim bar at the foot of the screen; close it any time and it remembers.',
    'It picks the most natural voice it can find (Edge has free natural Tamil and English voices), with a voice list and a Preview.',
    'Optional Azure neural voices with your own Azure Speech key, kept only in this browser.',
  ] },
  { version: '1.21', date: '2026-12-20', title: 'Writing tools and book reviews', items: [
    "Continuity check on each story: your own spelling rules, names spelt two ways, and, with Claude, timeline slips and dropped threads. Each finding can become an issue.",
    'Listen: any chapter can be read aloud in Tamil or English with your browser voices, following along paragraph by paragraph.',
    'Contests: each contest with its deadline and word limit, a live word count of the story you pick, and a clean entry file (Word, PDF or text).',
    'Timeline: the eras and lands of a story, with each chapter pinned to its land and year.',
    'Manuscript for a publisher: a book you are making as one Word file or PDF, with a title page, contents and each story on a new page.',
    'Book reviews: write reviews from any book on your shelf, keep drafts, and browse, sort and search them all on the Reviews page.',
  ] },
  { version: '1.20', date: '2026-12-20', title: 'Story Play', items: [
    'Story Play: scene-writing practice as a game. Claude invents a woman with her own life and a place; you play your hero and try to win her over.',
    'An affinity meter moves with every move, with her reason in a line and a short note on your dialogue, tension and subtext.',
    'Each scene saves as you play, and turns into a new story or a chapter of an existing one.',
  ] },
  { version: '1.19', date: '2026-12-20', title: "Today's one hour, and the books you're making", items: [
    "Home opens with one writing task for today that fits in about an hour, on your weekly rhythm (novel Monday to Wednesday, short stories Thursday and Friday, Saturday rest). Skip it, find another, or ask Claude for one.",
    'Books you are making: வரம்பு (Boundaries) and Rain meetings as short story collections, and Nilavin Maraivil as the novel, each with its stories, progress and the month it would be done at one hour a day.',
    'Edit a book to move stories in or out, set its target, days and aim date, and list planned stories.',
    'Writing notes no longer show as stories in progress.',
    "Today's task comes only from stories with good progress: the next part of a short chapter, or one open issue. An issue shows what is wrong, with the chapter around it and Ask in chat.",
  ] },
  { version: '1.18', date: '2026-12-20', title: 'Chat from Claude, on your phone too', items: [
    'The Claude page is now Story Desk chat: pick a story, ask or discuss with Claude there, including in the Claude app on your phone.',
    "Send to Story Desk puts Claude's answer and its changes in that story's Story Assistant as cards to Apply or Skip; nothing changes until you press Apply.",
    'The chat page keeps the story as it last saw it, so it works even when Story Desk is not open.',
  ] },
  { version: '1.17', date: '2026-12-20', title: 'Home', items: [
    'Story Desk opens on Home: pick up the chapter you were last in, your own to-do list, open issues and sync items across stories, the stories you are writing and the books you are reading.',
    'For the chapter in hand: its words, how long your chapters usually run, the time left at your writing pace, and next steps from Claude on how to finish it.',
    'Reading now: update your page and see roughly how many days are left at your reading pace.',
    'Night theme is the default. My stories moved to its own link.',
  ] },
  { version: '1.16', date: '2026-12-20', title: 'Sort and filter books; phone layout', items: [
    'Sort books by date added, date finished, title, author, rating or pages, ascending or descending.',
    'Filter by author, rating and language, beside the status chips and search. Story Desk remembers your last choice.',
    'Story Desk fits a phone: links in a second row, full-screen chat, a smaller shelf and popups that slide up.',
  ] },
  { version: '1.15', date: '2026-12-20', title: 'Catch me up', items: [
    'Each story opens with Catch me up: the story so far, where each person stands, open threads, where you left off and the next step. Claude writes it on request and with every Sync story.',
    'It also lists what changed since your last visit.',
    'A new Ask mode in the Story Assistant reads the whole story, its issues and pending items to answer your questions.',
    'Ask in chat on any issue or sync item puts it straight into the Story Assistant.',
    'Books open in a popup to edit, and Add book uses the same popup.',
    'An optional cover lookup key for Google Books, kept only in your browser.',
  ] },
  { version: '1.14', date: '2026-12-20', title: 'Import from Bookmory', items: [
    'Import from Bookmory on the Books page takes a Bookmory CSV export (or a books JSON) from Drive or this computer.',
    'You see every new book and every change before it saves; matching books are updated, new ones added, covers and notes kept.',
    'Each import saves the list as it was, so you can go back to it.',
    'Plain covers fit their text: shorter titles without edition notes, Tamil letters never cut.',
  ] },
  { version: '1.13', date: '2026-12-20', title: 'A bookshelf with covers', items: [
    'Books shows as a shelf of covers, with a List view beside it.',
    'Covers are found by title and author from Google Books and Open Library; books with none get a plain printed-style cover with title and author.',
    'Open a book to upload your own cover, find one online again or remove it. The rest of the book stays as it is.',
  ] },
  { version: '1.12', date: '2026-12-20', title: 'Ways to fix each sync item', items: [
    'Each item from Sync story now shows the problem and, apart from it, one to three ways to fix it.',
    'Use this fix: Claude rewrites the chapter with that fix and you see every changed line before you apply it. Applying keeps the old chapter under Versions.',
    'Ask Claude for more ways, and a box for your own idea, which Claude builds on.',
    'Sync story now brings more story-improvement suggestions, not only problems.',
  ] },
  { version: '1.11', date: '2026-12-20', title: 'Pictures in the page', items: [
    'A picture you upload for a scene now shows at the start of that scene in Read and Write, like an illustration in a printed book. Click it to see it larger.',
    'Other parts in the chapter list stay folded until you open them.',
  ] },
  { version: '1.10', date: '2026-12-20', title: 'Inbox for roleplay chapters', items: [
    'An Inbox page: chapters your Story writing chat saves to the "00 Story Desk inbox" folder in Drive come in here to accept into the right story or skip.',
    'Accepting adds new scenes, replaces the chapter or makes a new chapter, keeps the old text under Versions and logs it in History.',
    'Pictures: choose 2D Tamil book line drawing or Photo-real before Claude writes the prompt.',
    'Characters open inside the story, beside the chapter list and the assistant.',
    'The Careful checkbox sits on one line with its label.',
  ] },
  { version: '1.9', date: '2026-12-20', title: 'Versions for every change', items: [
    'Each story has a History page: every save, Story Assistant change, sync, accepted or dismissed suggestion, issue change and plan change, with date and time.',
    'Chapter versions now say what replaced them, such as "Before: rewritten by Story Assistant".',
    'The Story plan keeps every earlier plan under Plan versions, ready to compare, copy or restore.',
    'This What\'s new page, and the version number in the footer.',
  ] },
  { version: '1.8', date: '2026-12-20', title: 'Sync story with Claude', items: [
    'Sync story on the Story plan reads the whole story and brings back a refreshed plan plus issues and suggestions to accept or dismiss.',
    'The story overview shows the last sync and what is still pending.',
  ] },
  { version: '1.7', date: '2026-12-20', title: 'Books, and the move from Life Quest', items: [
    'A Books page for your reading list, with status, progress and search.',
    'My writing and Story cast moved here from Life Quest; the import brings characters, issues, chapter notes and books.',
  ] },
  { version: '1.6', date: '2026-12-20', title: 'Five themes', items: ['Studio, Studio dark, Editorial, Paper and Ink, from the theme picker in the top bar.', 'Light themes stay light even when the browser forces dark pages.'] },
  { version: '1.5', date: '2026-12-20', title: 'AI Director Studio layout', items: [
    'The chapter list on the left and the Story Assistant on the right both fold away.',
    'A lighter, animated look; the assistant can be resized and minimised.',
    'Fixes from a full check: the chat scrolls, tables and lists show properly.',
  ] },
  { version: '1.4', date: '2026-12-20', title: 'Story Assistant and pre-production', items: [
    'A Story Assistant for each story with Discuss, Plan, Play and Review modes; every change it suggests waits for Apply or Skip.',
    'Story plan, Issues and to-do, unique Characters across stories, and image prompts with uploads for scenes and characters.',
  ] },
  { version: '1.3', date: '2026-12-20', title: 'Claude link', items: [
    'Translate with Claude through the Claude translator page instead of Gemini.',
    'The link state shows in the top bar, with a way to relink when it is lost.',
  ] },
  { version: '1.2', date: '2026-12-20', title: 'Printed-page writing', items: ['The Write view reads as one printed page, with paragraph tools floating beside the side you edit.'] },
  { version: '1.1', date: '2026-12-20', title: 'Chapters and scenes', items: [
    'Chapters split into scenes, each scene into English and Tamil paragraph rows.',
    'Translation, archive and restore for chapters.',
  ] },
  { version: '1.0', date: '2026-12-20', title: 'Story Desk', items: ['Read and edit every story in one place, kept in your own Firebase database, loaded from your Google Drive.'] },
]
export const VERSION = RELEASES[0].version
