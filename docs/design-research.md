# Design research: map, search and bottom sheet

Written 2026-10-20 after the first design kit was rejected ("nothing is clickable",
"looks like a generic template"). Purpose: learn from products that already do
map → search → place → route well, then decide what LPU Campus Navigator borrows
and what it avoids.

**How this was gathered, and how sure each point is:**
- **Seen:** I walked through it myself on a 375 px phone viewport in the browser
  (Mappedin's public School Demo, Google Maps mobile web on LPU).
- **Source:** written down in a public article or document (links at the end).
- **From use:** how the app behaves in everyday use, as I know it. It is not
  measured from a screenshot, and current versions may differ. Treat numbers marked
  this way as starting points to tune on a real phone, not as facts.

## 1. Apple Maps (iOS)

| Topic | What it does | How sure |
|---|---|---|
| Sheet heights | Three resting heights ("detents"): small (search bar plus a row), medium (about half), large (nearly full). | Source: Apple's sheet API docs and WWDC21 session; Expo write-up |
| Floating sheet | In iOS 26 the low and middle heights **float** with a gap from the screen edges and fully rounded corners. At the top height the gap closes and the sheet becomes a normal full sheet. | Source: Expo blog |
| Map stays live | At the low and middle heights the map can still be panned and tapped. There is no dark scrim. | Source (VP0); from use |
| Search opens | Tapping the search field moves the sheet to the top height, brings up the keyboard, and shows recents and suggestions before you type. Cancel returns the sheet to where it was. | From use |
| Place card | A large bold name, then one line of category and distance. Next comes a row of equal-width action buttons, with Directions filled in the accent colour, then hours and photos. Close is an ✕ in a circle, top right. | From use |
| Motion | The sheet follows the finger exactly, then settles with a spring. A quick flick carries it to the next height. Camera moves to a place are smooth and short. | From use |
| Grabber | A short rounded bar at the top says "drag me". UIKit sheets don't show it unless the app turns it on. | Source: Donny Wals, Apple forum |

## 2. Google Maps (Android, mobile web)

| Topic | What it does | How sure |
|---|---|---|
| Sheet heights | Peek (name, rating, a little basic info), half (photos and the actions Directions, Start, Save), full (everything). Tapping a place opens it at **half**. Tapping the map hides it. | Source: Kotlin Slack, ProAndroidDev |
| Non-modal | The map stays usable behind the sheet. Material's standard modal sheet is called unsuitable for maps because its scrim blocks the map. | Source: ProAndroidDev |
| 2025 redesign | Place pages became sheets. Fully expanded, they still leave **a sliver of map visible at the top**, so you never lose your place. | Source: 9to5Google |
| Actions | A horizontal row of pills: **Directions filled**, the others outlined (Start, Save, Share…). The row scrolls sideways when it doesn't fit. | Seen (mobile web, LPU place page) |
| Labels | Around LPU the place labels are in English with **Punjabi and Hindi** underneath. Local users read the map that way. | Seen |
| Interruptions | Mobile web opens with a modal pushing "Open the app". It blocks the map until it is dismissed. | Seen (to avoid) |

## 3. Citymapper

| Topic | What it does | How sure |
|---|---|---|
| Entry point | One clear question, "Get me somewhere". Home, work and recent trips are one tap away. | Source: screensdesign, Pratt critiques |
| Route list | Every option shows total time, modes, and effort or cost side by side. Filters like "Walk less" or "Step-free" re-sort the list instantly. | Source |
| Legs in colour | Walking, waiting and riding legs are drawn in different colours, so you can read the journey at a glance. | Source (Pratt 2017) |
| Human units | Zoom levels follow walking distance, and effort is shown in relatable terms. | Source (Anthony Hobday; screensdesign) |
| Personality | Its own type (Proxima Nova Soft at launch) and simple line drawings matched to the type strokes. Copy is a little witty but always useful. | Source (Fonts In Use) |
| Report on the spot | A "Report issue" action sits on the route screen itself. | Source |

## 4. Mappedin (airport, mall and campus wayfinding)

| Topic | What it does | How sure |
|---|---|---|
| Loading | The first frame is a **faded outline of the building's floor plan with a spinner over it**. You see the shape of the place before it is ready. There's no blank screen. | Seen |
| Map look | 3D: walls are extruded with soft grey sides, rooms are flat tinted floors, and amenities are coloured pins with labels. It feels physical rather than a flat diagram. | Seen |
| Search | One rectangular field at the top with an attached search button. Focusing it shows a category list (Amenity). Typing "lib" gives instant results with the typed letters highlighted (Library, Lab). | Seen |
| Select | The camera **zooms in and tilts** to the place, and **the whole room fills with the highlight colour**, plus a pin and label. A compact floating card at the bottom shows only the name, a close ✕ and a full-width **Directions →** button. | Seen |
| Directions | To/From fields replace the search. "From" suggests nearby places. Once chosen, the camera **reframes to fit the whole route**. The route is a thick tube with a darker edge, with a flag at the end and a person icon at the start. Steps can be tapped, and travel time is included. | Seen; Source (Mappedin blog) |
| Landmark directions | Turns are told at recognisable landmarks, because walking distances are hard to judge without line of sight. | Source (Mappedin) |

## 5. Signage-led wayfinding systems

| System | Lesson | How sure |
|---|---|---|
| UK road signs (Kinneir and Calvert, Transport typeface) | Started from what a driver must read at speed. **Mixed case reads faster than capitals.** Low stroke contrast. Shape carries meaning (rectangles inform, triangles warn). Tested at speed in bad conditions. | Source (Design Museum, Design Week) |
| Legible London | **Heads-up maps** turned to the way you face. **Walking-time circles** (5 and 15 minutes). Landmarks drawn in. The pilot cut journey times by about 16% and raised confidence. | Source (SEGD, ICoD, The City Fix) |
| Campus systems (Calgary, Ulster, LCC/Pentagram) | A **hierarchy** from the campus edge, to the building, to the room. One consistent typeface, colour and naming scheme. Inconsistent, piecemeal signs are the main failure. LCC uses colour coding for its areas, on physical plates. | Source (design standards PDFs, Pentagram) |
| High-contrast signage (HFF Munich) | White on black for reading from a distance and at angles. | Source (Dwell, secondary) |

## What we borrow

1. **A non-modal sheet with three heights** (peek, half, full). Tapping a place opens it at half; full leaves a strip of map visible (Google). The sheet tracks the finger, settles with a spring, and a flick carries it one step (Apple). The handle can be tapped and works with the keyboard, for accessibility.
2. **Search takes over the sheet**: tapping search raises it to full and focuses the field. Before typing it shows recent and suggested chips; while typing, results update instantly with the typed letters highlighted (Mappedin).
3. **Selecting flies the camera there and highlights the whole building**, not just a pin. That's the strongest "this is it" signal seen anywhere in this research (Mappedin). The block plate becomes the pin.
4. **The place card leads with identity, then one filled action**: block plate and name, then one line of category, open status and walk time, then **Directions filled** with secondary actions outlined (Apple, Google).
5. **The route preview reframes to fit the whole route.** It shows a person at the start and a marked entrance at the end, with walking minutes first and distance second (Mappedin, Citymapper). It always says where directions end: "Ends at Block 34 main entrance".
6. **The loading state shows campus outlines**, never a blank screen or a lone spinner (Mappedin). This matches the spec's "static campus placeholder".
7. **Signage rules for type**: mixed case, low-contrast strokes, condensed numerals for plates (Kinneir and Calvert). Walking minutes are shown as a human measure (Legible London).
8. **Report on the spot**: a "Report a problem" action on the place card and the route (Citymapper).
9. **Landmarks in route text** later (R2 turn-by-turn), as Mappedin and Legible London do.

## What we avoid

- **"Open the app" interruptions** or any modal over the map on first open (Google mobile web).
- **A dark scrim behind the sheet**, which hides the map you're trying to use.
- **Many accent colours.** Citymapper's per-mode colours suit transit but would fight our single sarson route. Only the route is yellow; categories get pictograms, not colours.
- **Generic pins as the main marker.** Our identity is the block plate, so plates sit on the map in place of teardrop pins.
- **A spinner as the only loading signal.** Use skeletons and the campus outline.
- **Cards that look like a component library**: identical rounded boxes with grey shadows and badges everywhere. A place card should feel like one sign, not a dashboard.
- **Claiming precision we don't have.** Mappedin shows confident routes everywhere. We keep dashed lines for unverified stretches, and "approximate" in words.

## Numbers to start from (tune on a real phone)

| Item | Start value | Basis |
|---|---|---|
| Peek height | 112–132 px (search bar plus one line) | From use; existing kit |
| Half height | 50–55% of screen | Apple "medium" ≈ half (source) |
| Full height | screen minus 56–72 px of visible map | Google "sliver of map" (source) |
| Floating inset at peek and half | 8–12 px from the edges, radius about 24–28 px; docked at full | Apple iOS 26 behaviour (source); values from use |
| Flick threshold | about 0.5 px/ms | From use; existing kit |
| Sheet spring | stiffness 380–420, damping 34–38 (settles in about 300–350 ms, no visible bounce) | From use (iOS-like feel); the only motion allowed past 250 ms |
| Camera fly-to | 600–900 ms with easing; instant jump when reduced motion is on | MapLibre `flyTo`; from use |
| 3D camera | pitch 45–55°, buildings extruded with darker sides (vertical gradient) | MapLibre 3D buildings example (source) |

## Sources

- [Expo: Apple Maps style liquid glass sheets](https://expo.dev/blog/how-to-create-apple-maps-style-liquid-glass-sheets)
- [Apple WWDC21: Customize and resize sheets in UIKit](https://developer.apple.com/videos/play/wwdc2021/10063/)
- [Donny Wals: UISheetPresentationController](https://donnywals.com/presenting-a-bottom-sheet-in-uikit-with-uisheetpresentationcontroller)
- [Sarun W.: SwiftUI bottom sheet detents](https://sarunw.com/posts/swiftui-bottom-sheet/)
- [VP0: draggable bottom sheet map modal](https://vp0.com/blogs/draggable-bottom-sheet-map-modal)
- [ProAndroidDev: Google Maps style bottom sheet](https://proandroiddev.com/building-a-google-maps-style-bottom-sheet-with-jetpack-compose-eccc1f3cf578)
- [Kotlin Slack: Google Maps sheet states](https://slack-chats.kotlinlang.org/t/5087869/in-google-maps-the-bottom-sheet-has-4-distinct-states-and-th)
- [9to5Google: Google Maps redesign with sheets](https://9to5google.com/2025/01/21/google-maps-redesign-sheets/)
- [Android Authority: Google Maps sheets](https://www.androidauthority.com/google-maps-sheets-3548003/)
- [Mapbox: Place Card component](https://docs.mapbox.com/android/ja/search/guides/search-ui/place-card.md)
- [screensdesign: Citymapper](https://screensdesign.com/showcase/citymapper-all-live-transit)
- [Pratt IxD: Citymapper critique (2026)](https://ixd.prattsi.org/2026/02/design-critique-citymapper-ios-app/)
- [Pratt IxD: Citymapper critique (2017)](https://ixd.prattsi.org/2017/09/design-critique-citymapper-transit-navigation/)
- [Anthony Hobday: Citymapper attention to detail](https://anthonyhobday.com/sideprojects/attentiontodetail/citymapper.html)
- [Fonts In Use: Citymapper identity 2013](https://www.fontsinuse.com/uses/11754/citymapper-identity-2013)
- [Mappedin: Airport web app](https://www.mappedin.com/resources/blog/product-101-airport-web-app/)
- [Mappedin: turn-by-turn indoor directions](https://www.mappedin.com/resources/news/mappedin-gives-you-turn-by-turn-directions-for-indoor-spaces/)
- [Mappedin School Demo (walked through)](https://app.mappedin.com/map/65c12d9b30b94e3fabd5bb91)
- [Design Museum: Kinneir and Calvert](https://designmuseum.org/designers/jock-kinneir-and-margaret-calvert)
- [Design Week: 50 years of Calvert and Kinneir's road signs](https://www.designweek.co.uk/50-years-of-calvert-kinneirs-road-signs/)
- [SEGD: Legible London](https://segd.org/?p=762)
- [ICoD: Walk This Way](https://www.theicod.org/resources/news-archive/walk-this-way)
- [The City Fix: Legible London maps encourage walking](https://thecityfix.com/blog/legible-london-maps-encourage-walking/)
- [University of Calgary: Signage and Wayfinding standards](https://ucalgary.ca/sites/default/files/teams/223/Design%20Standards/5.13%20Signage%20%26%20Wayfinding%20Version%201.0%20August%202023.pdf)
- [Ulster University: Way-finding strategy](https://www.ulster.ac.uk/__data/assets/pdf_file/0005/743630/Way-Finding-Strategy-Signage-Protocol.pdf)
- [Pentagram: London College of Communication](https://www.pentagram.com/work/london-college-of-communication?setKey=9)
- [MapLibre: Display buildings in 3D](https://maplibre.org/maplibre-gl-js/docs/examples/3d-buildings/)
- [Stadia Maps: 3D buildings with MapLibre](https://docs.stadiamaps.com/tutorials/adding-3d-buildings-to-your-maps-with-maplibre/)
