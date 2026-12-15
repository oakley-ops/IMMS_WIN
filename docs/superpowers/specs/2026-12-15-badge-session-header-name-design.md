# The tech's name across the header: design

**Date:** 2026-12-15
**Status:** Approved. The user said "yes build it that way" to the sketch below.
**Builds on:**
- `2026-12-14-badge-login-parts-checkout-design.md`
- `2026-12-15-badge-only-tech-sessions-design.md`

## Why

Techs share the computers on the floor. The user asked for "the tech name across the header so its clear who is logged on".

The next person to walk up should see at a glance whose name is on the session. Then nobody checks out parts under someone else's name: they tap "Not you? Log out" or swipe their own badge.

The name is already in the header today, but it's easy to miss:
- it's small grey text on the right ("Checking out as Jane Smith");
- it's hidden entirely on narrow screens (`frontend/src/components/Navigation.tsx:205-207`).

## The approved design

```
┌───────────────────────────────────────────────────────────────────────────┐
│ ▣ IMMS            🪪 Checking out as  Jane Smith            ⎋ Not you? Log out │
└───────────────────────────────────────────────────────────────────────────┘
```

1. **The name, centred.** During a badge session, the tech's name sits in the middle of the top bar.
   - It is large, bold and white, so it can be read from a few steps back.
   - An orange badge icon and a small "Checking out as" come before it.
2. **Every screen size.** The name shows at every width.
   - On narrow screens, the "IMMS" word drops away so the name fits.
   - The log-out button loses its words but keeps its icon, and its name stays "Not you? Log out" for screen readers.
3. **The next swipe.** When the next tech swipes, the header shows their name right away. Swipe-to-switch already exists, and the header follows the session.
4. **Log out.** "Not you? Log out" stays on the right.

## Non-goals

- **Admin and purchasing headers:** unchanged. The username stays small on the right, next to "Sign Out".
- **Tech password sessions (badge login off):** unchanged. The shared account has no person's name to show.
- **MCS:** out of scope. The user can ask for it as a follow-up.
  - Its header shows the account name, which for a badge session is "tech".
  - Showing the person there would mean changing both apps. The IMMS `#user=` hand-off carries only id, username and role, so it would need the name, and the MCS header would need to show it.

## Anti-goals

- A long name never overlaps the log-out button or pushes it off the bar. It is cut short with "…" instead.
- No page moves: the top bar keeps its 56px height.

## Approaches considered

| Approach | Trade-off | Verdict |
|---|---|---|
| Name centred in the existing top bar | Clear, and nothing else moves | **Picked** by the user |
| A coloured strip under the top bar | Even louder, but pushes every page down | Not picked |
| The whole top bar turns orange during badge sessions | Hard to miss, but loud for techs all day | Not picked |

## Left to the builder

- Exact sizes and spacing inside the 56px bar.
- On narrow screens, whether "Checking out as" sits above the name or beside it, as long as the name keeps priority.
- Which MUI badge or ID icon to use, in the app's orange.
