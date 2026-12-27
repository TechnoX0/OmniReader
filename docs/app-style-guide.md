# App style guide

One family of apps, each with its own face. Every app keeps the **core** (sections 1 to 4) and picks its own
**dials** (section 5). Values assume React, Tailwind 4, lucide-react and fontsource, but the colours and rules
work anywhere CSS does.

[app-style-mixes.html](app-style-mixes.html) shows the four ready-made mixes side by side; open it in a browser.

**Using it on a new app:** copy this file into the project's `docs/`, then ask: *"Style this app following
docs/app-style-guide.md. Before changing anything, propose a setting for each dial in section 5 and show me a
mockup."*

## 1. The feel

A quiet, well-kept handbook. Pages near-black or off-white, panels barely a shade off the page, 1px hairlines,
one accent colour, and small monospaced labels.

Never changes:

- **Flat.** No gradient fills or glows. Shadows only under things that float (menus, dialogs, sheets, toasts).
- **One accent.** It marks where you are and what to do next. It is not decoration.
- **Lines, not boxes in boxes.** A card has one border; its rows are split by hairlines.
- **Two voices.** A sans for everything you read, a mono for labels, counts, dates and codes.
- **Colour means something**, and always comes with words.
- **Light and dark** are both first-class, and follow the device by default.

## 2. Colour roles

Components use these names only, never hex values. Dials change what the names hold.

| Token | What it is for |
| --- | --- |
| `--background` | The page |
| `--panel` | Sidebar, tab bar, card header strips |
| `--card`, `--popover` | Cards, menus, dialogs |
| `--secondary`, `--accent` | Hover, and stronger hover (`--accent` is not the accent colour) |
| `--hairline`, `--border` | Dividers and card edges, and control edges |
| `--foreground`, `--muted-foreground`, `--faint` | Text, secondary text, labels |
| `--primary`, `--primary-foreground` | The accent as a **fill**, and the text on it |
| `--brand` | The accent as **text and lines** |
| `--tint`, `--edge` | Fill and border of whatever is selected |

```css
:root, .dark {
    --tint: color-mix(in srgb, var(--primary) 13%, transparent);
    --edge: color-mix(in srgb, var(--brand) 55%, transparent);
}
```

The pale `--primary` is never text or a 1px line on a light page. Use `--brand` for those.

**Meaning colours** stay the same in every app, whatever its accent:

| Token | Means | Light | Dark |
| --- | --- | --- | --- |
| `--destructive` | Late, failed, delete | `#c01c1c` | `#f87171` |
| `--warn` | Soon, needs a look | `#855d00` | `#f5c451` |
| `--ok` | Done, healthy, money in | `#1f6b45` | `#74c69d` |
| `--info` | A note, a property | `#2c5c99` | `#8cb4e8` |
| `--lav`, `--rose` | Free for the app to define, once | `#5c46a0`, `#933a61` | `#b9a4e8`, `#e09cb8` |

## 3. Parts

Radii and control height come from the dials, so these recipes don't change from app to app.

```css
@utility eyebrow {
    font-family: var(--font-mono);
    font-size: 12px;
    line-height: 1.4;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--faint);
}
```

| Part | Recipe |
| --- | --- |
| Card | `overflow-hidden rounded-(--r-card) border border-hairline bg-card` |
| Card header | an `eyebrow` on the left, a badge, note or link on the right (look: see dials) |
| Section heading | `text-[15px] font-bold` title, then `h-px flex-1 bg-hairline` |
| Primary button | `bg-primary text-primary-foreground font-bold`, filled. **One per view.** |
| Secondary button | `border border-border bg-card font-medium hover:border-faint` |
| Icon button | square, transparent, `hover:bg-secondary` |
| Selected | `border border-edge bg-tint text-brand`. Nav items, segmented controls, toggles, chosen cards: all the same |
| Input, select | `border border-hairline bg-card px-3`, `focus-within:border-edge`, height `--h-control` |
| Segmented control | hairline track with the selected look on the chosen part. For switching the parts of one page |
| Chips (filters) | small buttons with the selected look when on. For narrowing a list, not for switching pages |
| Status chip | mono 12px, a 6px dot and words, border 38% of its colour, fill 10% |
| Notice | a card tinted like a status chip (fill 8%): icon and title in the colour, one sentence, one action |
| Stat tile | card, `eyebrow` label, figure 25px bold, one line of context |
| Timeline | a 1px line down the left with an 11px dot per entry; the current one filled and ringed |
| Empty state | `border border-dashed border-border`, centred: what goes here, and the button that adds it |
| Dialog | card on a `bg-black/45` overlay, X at top right, main button bottom right. A bottom sheet on phones |
| Side panel | same as a dialog: X at top right, main button at the bottom |
| Toast | inverted (`bg-foreground text-background`), mono 12px |
| Chart | card with a header; dashed hairline grid lines, mono axis labels, flat fills |

Every control has a hover, a focus (2px outline in `--brand`, drawn outside) and a disabled look.

## 4. Behaviour and words

**Behaviour**

- Each action and each fact appears once on a screen.
- Tabbed pages keep one title; the tab says which part you are on.
- Dialogs close with the X, Esc or a swipe. No Cancel button, except on a confirmation that has no X.
- Deleting asks first, or offers Undo. Undo is better.
- A state that needs attention looks the same everywhere it appears.
- Every list can be started from its own empty state.
- On phones, touch targets are at least 44px and inputs at least 16px text.
- Motion is short (150 to 220ms), ease-out, and only explains a change. Honour reduced motion.

**Words**

- Sentence case everywhere: "Add account", not "Add Account".
- A button says what it does ("Delete expense"), not "OK" or "Submit".
- Empty states and errors say what to do next.
- Nothing is smaller than 12px.

## 5. Dials

Pick one of each. **To look like a sibling and not a copy, change at least three from your last app, one of
them the accent or the paper.**

### Accent

`fill` is `--primary` in both themes and `--brand` in dark. `ink` is `--brand` in light. Text on a fill is
`--primary-foreground: #19150a`. Avoid red: it already means late.

| Name | fill | ink |
| --- | --- | --- |
| Amber | `#f5c451` | `#855d00` |
| Sage | `#74c69d` | `#1f6b45` |
| Teal | `#6fccc3` | `#0f655d` |
| Ice | `#8cb4e8` | `#2c5c99` |
| Lavender | `#b9a4e8` | `#57419b` |
| Rose | `#e09cb8` | `#933a61` |
| Terracotta | `#e39b6d` | `#8a4217` |

With an amber or terracotta accent, "soon" looks close to "selected", so the words on the chip must carry it.

### Paper

The temperature of the greys.

```css
/* Warm */
:root { --background:#fbfbfa; --panel:#f4f4f2; --card:#ffffff; --popover:#ffffff; --secondary:#f0efec; --accent:#ebeae6; --hairline:#e3e2de; --border:#cfcdc7; --foreground:#1b1a18; --muted-foreground:#585650; --faint:#6b6861; --dot:#d9d7d1; }
.dark { --background:#0d0d0d; --panel:#111111; --card:#141413; --popover:#1a1a19; --secondary:#1a1a19; --accent:#222221; --hairline:#262523; --border:#393734; --foreground:#e9e7e2; --muted-foreground:#a19e96; --faint:#86837b; --dot:#2a2927; }

/* Slate */
:root { --background:#f8f9fb; --panel:#f0f2f5; --card:#ffffff; --popover:#ffffff; --secondary:#eaedf1; --accent:#e2e6ec; --hairline:#dde1e8; --border:#c5ccd6; --foreground:#151a21; --muted-foreground:#4b5563; --faint:#5f6977; --dot:#d2d7df; }
.dark { --background:#0b0d10; --panel:#0f1216; --card:#12161b; --popover:#181d23; --secondary:#181d23; --accent:#1f252d; --hairline:#232a33; --border:#343d49; --foreground:#e4e8ee; --muted-foreground:#9aa4b2; --faint:#808a99; --dot:#262e38; }

/* Plain */
:root { --background:#fafafa; --panel:#f3f3f3; --card:#ffffff; --popover:#ffffff; --secondary:#eeeeee; --accent:#e8e8e8; --hairline:#e2e2e2; --border:#cccccc; --foreground:#171717; --muted-foreground:#525252; --faint:#686868; --dot:#d6d6d6; }
.dark { --background:#0c0c0c; --panel:#101010; --card:#141414; --popover:#1a1a1a; --secondary:#1a1a1a; --accent:#222222; --hairline:#262626; --border:#383838; --foreground:#e8e8e8; --muted-foreground:#a0a0a0; --faint:#858585; --dot:#2a2a2a; }
```

### Type

Bundled, so it works offline: `npm install @fontsource-variable/<name>`, then import it.

| Name | Sans | Mono | Character |
| --- | --- | --- | --- |
| Editorial | `dm-sans` | `jetbrains-mono` | Friendly, a little bookish |
| Technical | `ibm-plex-sans` | `source-code-pro` | Precise, engineering |
| Modern | `manrope` | `geist-mono` | Rounder, calmer |
| Crisp | `geist` | `geist-mono` | Tight and neutral |

Scale for all of them: page title 23px (27px from 768px up), card title 18px, section heading 15px, body and
controls 13px, labels 12px mono.

### Corners

| Name | `--r-card` | `--r-control` | `--r-badge` | Dialog |
| --- | --- | --- | --- | --- |
| Sharp | 3px | 2px | 2px | 4px |
| Standard | 9px | 7px | 5px | 12px |
| Soft | 14px | 10px | 8px | 18px |

### Density

| Name | `--h-control` | Row | Page padding (desktop) |
| --- | --- | --- | --- |
| Compact | 32px | 40px | 24px 24px |
| Standard | 36px | 52px | 28px 36px |
| Roomy | 40px | 60px | 40px 48px |

Phones keep 44px targets and 16px side padding whichever you pick.

### Title mark

The one flourish, on the page title only.

| Name | Recipe |
| --- | --- |
| Bar | `border-l-[3px] border-primary pl-3`, eyebrow below |
| Underline | a 32 by 3px `bg-primary` block under the title |
| Square | a 10px `bg-primary` square before the title |
| Index | an eyebrow above in `text-brand`: "03 / Reports" |

### Card header

| Name | Look |
| --- | --- |
| Strip | `min-h-9 border-b border-hairline bg-panel px-3.5` |
| Line | the same without the fill |
| Open | no line: the eyebrow sits inside the card's own padding |

### Ground

The texture behind charts, canvases and blank space, never behind words.

```css
.ground-dots  { background-image: radial-gradient(var(--dot) 1px, transparent 1.2px); background-size: 18px 18px; }
.ground-grid  { background-image: linear-gradient(var(--hairline) 1px, transparent 1px), linear-gradient(90deg, var(--hairline) 1px, transparent 1px); background-size: 24px 24px; }
.ground-ruled { background-image: linear-gradient(var(--hairline) 1px, transparent 1px); background-size: 100% 28px; }
```

Or none.

### Navigation

| Shape | Good for | On a phone |
| --- | --- | --- |
| Labelled sidebar, 204px (icons only below 1024px) | 5 to 10 sections | Bottom tabs, the rest under More |
| Top tabs | 2 to 4 sections | Bottom tabs |
| Icon rail, 56px | A tool with a large canvas or editor | Bottom tabs |
| List and detail | Notes, mail, a library | List first, detail pushed over it |

## 6. Ready-made mixes

Start from one, then change what suits the app.

| Dial | Handbook | Blueprint | Studio | Archive |
| --- | --- | --- | --- | --- |
| Accent | Amber | Ice | Lavender | Terracotta |
| Paper | Warm | Slate | Plain | Warm |
| Type | Editorial | Technical | Modern | Editorial |
| Corners | Standard | Sharp | Soft | Sharp |
| Density | Standard | Compact | Roomy | Standard |
| Title mark | Bar | Index | Square | Underline |
| Card header | Strip | Strip | Open | Line |
| Ground | Dots | Grid | None | Ruled |
| Navigation | Labelled sidebar | Icon rail | Top tabs | List and detail |
| Suits | Money, reading (OmniApp, OmniReader) | Developer and data tools | Creative and media | Notes and records |

## 7. Before calling it done

Walk **every** screen, not only the main ones.

- [ ] Light and dark, desktop width and 375px.
- [ ] Every dialog, side panel, menu and tab.
- [ ] Every empty, loading, error and locked state.
- [ ] No second filled button in any view.
- [ ] Every late, due or failed item uses the same status chip.
- [ ] Every card has the same header look.
- [ ] Titles, buttons and labels in sentence case.
- [ ] Keyboard focus visible everywhere.
- [ ] No leftover colours, radii or fonts from the old style.
