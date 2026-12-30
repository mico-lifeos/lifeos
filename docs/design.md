# Design

LifeOS answers two questions: what now, and does it fit. The free time of the day is drawn as light that falls on a material: poured
copper, cut sapphire, satin. Where the day is taken the wall stays dark or plain, where it is open the material shows itself. The light is
therefore information first and atmosphere second.

## Structure

| Page | Question | Holds |
|---|---|---|
| Today | What now? | One sentence, the next piece of work, the day as a lit column, the morning briefing |
| Tasks | What is there? | Everything open by when it comes up, Inbox, projects |
| Calendar | When? | Day, week, month and agenda; work that still needs a time |
| Study | How does each subject stand? | Marks against the target, requirements, recall, classes, the syllabus |
| Review | Does it fit, and what happened? | Two weeks of load, measures, habits, goals, areas, closing the week |

- **The navigation stands at the top**; what belongs to the current page is in that page's own menu. On phones the pages stand at the thumb.
- **One field adds and finds** (`/` or Ctrl+K). It reads days, times, effort, priority, subject, project and money, shows what it understood
  before anything is saved, and answers nine questions from the records without any model.
- **A task opens in a panel beside the page.** Fields save on their own; the full form is one press away. Longer forms slide in from the right.
- **Every section headline is a sentence** that states the finding, made from the records: “Saturday is 1 h 30 min too full.”

## Meaning

| Sign | Means | Never used for |
|---|---|---|
| Light on the material, or the sky colour | Free time | Decoration elsewhere |
| Accent | The present moment, what is chosen, the target | Text on the light |
| Late colour, always with a word | Late, over, lost | Categories |
| Solid block | Fixed: a class, an event | |
| Outlined block | Your own work, with a time | |
| Dashed block | A suggestion, not saved | Anything that is saved |

Every sign has a second cue (words, shape or pattern), so nothing depends on colour. Subject colours stand beside a name, never alone.

## Look

- **Themes** (`src/app/themes.ts`, materials in `src/light/materials.ts`). Dark: Molten Copper (default at night), Deep Sapphire, Obsidian,
  Cosmic Violet, Malachite. Light: Liquid Titanium (default by day), Champagne, Mother of Pearl. Each is a material of its own with its own
  light, not another accent colour. `themes.test.ts` holds every pair of colours to its contrast; `e2e/contrast.spec.ts` measures text against
  the pixels that are really behind it, on nine pages in every theme.
- **Background** (`src/light`, own WebGL shaders). It moves slowly, and is drawn only when something changes on slow machines. Settings offers
  Moving, Still and Plain; without a graphics card or with reduced movement it stands still by itself. Pages for longer work quiet it.
- **Type**: Inter 4.1 (SIL Open Font License, `src/assets/fonts`), one variable file cut to the characters in use. Large headings are set tight,
  small text open; figures have equal width. Nothing is fetched from elsewhere.
- **Time** is always 12-hour with AM or PM, also on the axis of the day.
- Rules, not cards. Sections are a line, a heading and content.
- **The grade instrument** (`src/light/gauge.ts`) shows earned, needed, spare and lost marks in true proportion with the target as a line of
  light. The same figures stand beside it as text; the target is an ordinary slider.

## Behaviour

- Feedback takes 100 to 160 ms, controls stay under 300, panels and pages at most 500. What was typed is never animated. Reduced movement, on
  the device or in Settings, removes all of it. No sound, no loading show, no scroll hijacking.
- Nothing important needs dragging or hovering: every move can also be made in a panel, by keyboard and by touch.
- Every change shows at once, reports failure in words and offers Undo where it can be taken back.
- Touch targets are 44 px. Fields use 16 px text so phones do not zoom. Focus is always visible, and panels give it back.
- A second click on the same spot within 0.4 seconds is swallowed, so a double press cannot do two things.
- When a record cannot be read, the page says so and Settings with the backup keep working; when not even the frame can be drawn, a page with
  *Save a full backup* remains.
- Widths: phone layout below 760 px, the day's column beside the page from 1000 px.
