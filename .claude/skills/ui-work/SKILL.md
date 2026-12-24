---
name: ui-work
description: Design, build or polish any RightThere screen, component, icon, copy or animation. Picks which installed design skills to load and the RightThere rules they must respect.
---

# UI work

Load only the skills for the step you are on, at most three at once.

| Step                          | Skills                                      |
| ----------------------------- | ------------------------------------------- |
| Direction, layout, new screen | `ui-ux-pro-max`, `impeccable`               |
| Polish surfaces and icons     | `better-ui`                                 |
| Audit an existing screen      | `improve-ui`, `design:accessibility-review` |
| Add motion                    | `web-animation-design`                      |
| Audit motion                  | `improve-animations`                        |
| Words in the interface        | `design:ux-copy`                            |

RightThere rules win over any skill:

- Layout: bots on the left, chat in the middle, details or artifacts on the right.
- Our own look. Rakazo's is near-monochrome with coloured bots; do not land there by accident.
- The owner picks one of three directions before the first real screen is built. Record the choice
  in `docs/decisions.md` and the tokens in code.
- Approvals show the exact action, who asked and what will change. Deny is as easy as allow.
- Recording, listening and speaking are always visible while they happen.
- Every screen has loading, empty, error, offline and signed-out states.
- Keyboard first, WCAG 2.2 AA contrast, reduced motion respected, light and dark.

Finish by looking at the running screen at 1280 and 900 px wide, in light and dark.
