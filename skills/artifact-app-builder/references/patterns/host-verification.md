# Host verification: what only the real page can tell you

**When to use:** after publish and seeding, before saying "it works". Also when deciding what to
claim in the hand-off.

## What the stub cannot prove

| Question | Why only the host answers it |
|---|---|
| Do the modules, relative CSS and fonts load? | The host rewrites paths and applies its own CSP. |
| Which sandbox rung did it land on? | CSP decides; the stub always says `worker` (`sandbox.md`). |
| Does `mcp` return the shape you coded for? | The stub returns what you imagined. |
| Do `sample`, `downloads` and `user.search` get granted? | They depend on the viewer's account, org settings and consent. |
| Does the layout survive the host's frame at phone width? | The frame adds its own chrome and sizing. |

Confirmed on the real host so far (Patchbay, `examples/README.md`): multi-file ES modules, relative
CSS, Google Fonts, `db` subscriptions, hash routing, canvas rendering.

## How to look

| Fact | Consequence |
|---|---|
| Boot takes 6 to 12 s: `claude.use()` resolves late | Wait **10 s** before judging. A blank shell at 3 s is normal; design the loading line for it. |
| The app runs in a **cross-origin iframe** | The accessibility tree, `find`, page text and console reads stop at the frame. Screenshots are the evidence. |
| Mouse clicks from browser automation are not delivered into the frame | Drive it with the **keyboard**: Tab, Enter, Space, arrows. One more reason every control is keyboard-reachable. |
| Console reads return nothing | Put a visible status chip and a boot-failure notice in the page (`#bootfail` in the starter). |
| A signed-out browser shows a sign-in wall | Use the browser that is already signed in. **Never sign in on the person's behalf.** If none is, ask them to open it. |

## A five-minute pass

1. Open the URL, wait 10 s, screenshot. The loading line is gone, seeded docs show, the status chip is quiet.
2. Tab to the first control: a visible focus ring. Add one item with the keyboard; it survives a reload.
3. Toggle the person's theme if the host offers it, or check both screenshots from the local suite.
4. If the app has a sandbox, read the mode note on screen and record the rung.
5. If it calls `mcp` or `sample`, run it once and compare the real shape to what the code expects.

## What to say

✓ "Tested locally against a stub (191 checks); rules checked on the live artifact at interact and admin; opened on the host and added an item by keyboard."
✓ Name what was **not** observed: "the Notion response shape is unverified", "not opened on the host".
✗ "Verified" for anything only the stub has seen.
✗ Asking the person to test what you could have checked yourself; ask them only for what needs their hands (mouse gestures, a second account, consent prompts).

**VERIFY:** the hand-off has three lists: observed on the host, proved locally only, not checked.

**See also:** `testing.md`, `seeding-and-rule-checks.md`.
