# Design

LifeOS answers two questions: what now, and does it fit. The interface is built around time, so the picture of the day and of the
coming days is the navigation, the status and the place where things are changed.

## Structure

| Place | Question | Holds |
|---|---|---|
| Now | What now? | One sentence, today as a road, work for today, deadlines, habits, inbox |
| Ahead | Does it fit? | Load per day for two weeks and *Level the load*; the timetable |
| Areas | How does each part stand? | Subjects, projects and goals on one three-week line; all work, inbox, study, projects, goals and habits, money, notes |
| Review | What happened? | The week in steps; measures with their definitions |

- **One line adds and finds.** A bar at the bottom on wide screens, a sheet behind + on phones. It reads days, times, effort, priority, subject,
  project and money, shows what it understood, and never saves a guess without showing it.
- **A task opens beside the page**, which stays usable. On phones it is a sheet. Fields save on their own; the full form is one press away.
- **The thin road** under the header keeps the rest of today in sight on every page except Now.

## Meaning

| Sign | Means | Never used for |
|---|---|---|
| Yellow fill with dark text | Now, or the one thing chosen | Decoration, links, text on a light ground |
| Red, with a hatch where it is an area | Late, or more than the day can take | Categories |
| Green line | What a day can take; saved | Decoration |
| Solid block | Fixed: a class, an event | |
| Outlined block | Your own work, with a time | |
| Dashed block | A suggestion, not saved | Anything that is saved |

Every sign has a second cue (words, shape or pattern), so nothing depends on colour. Subject colours are small squares next to the subject's code.

## Look

- Ground: concrete by day, asphalt by night. Themes: Road, Plain (white or black, strongest contrast), Guide sign (expressway green). Values are in
  `src/app/themes.ts`; `themes.test.ts` checks the contrast of every pair in every theme.
- Type: Barlow, drawn after Californian road signs and number plates. Text in Barlow, headings and labels in Semi Condensed, times and figures in Condensed with
  equal-width digits. Files are part of the build; nothing is fetched from elsewhere.
- Rules, not cards. Sections are a line, a heading and content. Square corners, no shadows, no gradients, no blur.
- Titles are sentences generated from the records where a page has something to say, plain names where it has not.

## Behaviour

- Movement shows where something went (a suggestion slides onto the road, bars settle, sheets rise). 200 to 380 ms, transform only, nothing loops,
  nothing delays reading. Reduced motion, on the device or in Settings, removes all of it.
- Nothing important needs dragging or hovering. The timetable can be dragged; every move there can also be made in a form.
- Every change is optimistic, reports failure in words and offers Undo where it can be taken back.
- Touch targets are 44 px for main controls, and at least 34 px high in dense rows with a pointer. Fields use 16 px text so phones do not zoom.
- Focus is always visible. Dialogs and the panel give focus back to what opened them. Charts have a text or table equivalent.
- Widths: one column below 900 px with the places at the thumb; the panel sits beside the page from 1180 px; Now uses three columns from 1340 px.
