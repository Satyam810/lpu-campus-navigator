# Positioning: LPU Campus Navigator vs Scholix

Checked 2026-10-19 by looking at scholix.app directly. Only what the site itself
shows is stated as fact; anything not checked is marked **not checked**. Our own
features are marked **built** (tested in code) or **planned for R1** (not built yet).
Revisit before any pitch: both products change.

## What Scholix is (as observed)

- A free, ad-supported **student hub** for LPU and IIT Madras: notes, previous-year
  papers, CGPA and attendance tools, mess menu, quizzes, placement prep. Run by the
  "Scholix team" (not an official LPU service, as far as the site shows). It reports
  "340+ total users" and "9528+ unique visitors".
- It has a **Campus Map** page titled "3D Block Finder & Navigation", described as an
  "interactive 3D map" to "find blocks, lecture halls, hostels, and facilities".
- That map is an **embedded 3D walkthrough hosted by a third party** (iviewd.com).
  The embed could not be opened for inspection (bot check), so its features are
  **not checked**: whether it offers walking routes, live location, offline use,
  room-number search, or entrance-level directions.

## Where we differ

| | LPU Campus Navigator | Scholix campus map |
|---|---|---|
| Focus | Getting a first-time visitor to the right **door** | One feature inside a broad student hub |
| Walking routes | **Built:** routes to the best usable **entrance** (turn-by-turn instructions come in R2), with distance, minutes, closures and access rules (visitor/student/vehicle gates) | Not checked |
| "Where directions end" | **Built in the data core:** every search result carries it; the app shows it as "Block 34 main entrance, room 201 is on floor 2" from M5 | Not checked |
| Room-number search | **Built:** `34-201`, `34201`, `b34-201` → block and floor (confirmed LPU format) | Not checked |
| Live location | **Planned for R1:** GPS dot with honest accuracy ("±12 m"); position never leaves the phone | Not checked |
| QR "You are here" boards | **Planned for R1:** scan a board → exact start point and facing | Not offered on the page as observed |
| Offline | **Planned for R1:** works offline after the first visit (data core **built**) | Not checked |
| Honest data | **Built:** every item carries a verification status; unverified results say "approximate"; volunteers verify on the ground (two agreeing answers) | Not checked |
| Privacy | No ads or trackers planned; location stays on the device; anonymous daily counts only | Ad-supported (Google ads observed on the page) |
| Who it serves | Visitors, parents and freshers first; no sign-in needed | Mainly enrolled students (accounts for uploads) |

## How to talk about it

- **Complementary, not competing:** Scholix is a study hub; we are a wayfinding tool.
  A natural partnership is a link from their Campus Map page to our directions.
- Lead with the moment Scholix does not cover (as far as observed): *"I'm at Gate 1
  with my parents, where is the Block 34 main entrance and how long is the walk?"*
- Never claim features we have not built or field-verified. Today: the data core,
  routing and search are built and tested; the app screens, live location, QR boards
  and offline use arrive in M5; real LPU data needs the boundary, the import and
  volunteer verification first.
