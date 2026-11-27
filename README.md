# Claude Artifacts session

Skills from the Claude Artifacts session, packaged as a plugin.

## Skills

| Skill | What it does |
|---|---|
| `artifact-app-builder` | Builds multi-file, multiplayer artifact apps with shared data, presence and Ask Claude, then packages the finished app as a reusable artifact type. |
| `godot-cli` | Builds, runs, tests and exports Godot 4 games from the command line, with no editor or GPU. Exports a web build packed to play as an artifact. |

## Artifact types

| Type | What it makes |
|---|---|
| [`types/flashcards`](types/flashcards) | A deck of question-and-answer cards, mobile first: flip, swipe right for got it, left for again, score, and quiz yourself on the ones you missed. Viewers can paste text or upload a file to make a new deck: "Test me" (Claude writes questions) or "Word for word" (learn a speech in order). Built with `artifact-app-builder`. |

Each type is a `SKILL.md` (how Claude fills an instance), the page and its code under `artifact-type/`, and the instance's content under `project/`.

## Install

**Claude Code**

```
/plugin marketplace add it-me-hb/cca-artifacts-session
/plugin install cca-artifacts-session@cca-artifacts-session
```

**Claude app:** download a skill folder from `skills/`, zip it, and upload it under Settings › Capabilities › Skills.

## Try it

> Build me a flashcards app: tap to flip, swipe to mark right or wrong, show my score. Then package it as an artifact type.

> Make me a small Godot platformer I can play as an artifact.
