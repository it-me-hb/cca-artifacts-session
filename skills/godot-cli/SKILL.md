---
name: godot-cli
description: Build, run, test and export Godot 4 games entirely from the command line with the bundled `gdcli` tool, with no editor and no GPU. Use this whenever the user wants a video game, game prototype, playable demo or interactive 3D/2D scene made, changed or debugged, when they mention Godot, GDScript, .tscn files, an APK of a game, or a game they can play on their phone or as an artifact, and when a three.js or browser game is hitting performance limits and a real engine would serve better. Covers installing Godot in a fresh sandbox, scripted input replay, screenshots, game state dumps, web export packed for artifacts, and debug Android APK export.
---

# godot-cli

`gdcli` wraps Godot 4 so a game can be written as text files, run without a window, inspected, and shipped, all from a shell. It exists because the hard part of building games as an agent is the feedback loop: you need to see and measure what the game does without an editor or a person at a PC.

Every `gdcli` command prints one JSON object and exits 0 on success. Read the JSON instead of scraping Godot's raw output.

## Setup (once per sandbox)

Sandboxes do not keep Godot between sessions, so start by checking and installing:

```bash
gdcli doctor || bash <this-skill-dir>/install/install.sh
```

The installer takes one to three minutes on a clean machine. It installs Godot, the web and Android export templates (only the ones needed, about 250 MB, not the full 1.3 GB archive), a virtual display with software OpenGL, Android signing tools, a debug keystore, and `gdcli` itself. It is safe to re-run. Flags: `--no-android`, `--no-web`, `--no-apt`. Set `GODOT_VERSION` (for example `4.6-stable`) to pin a different release.

It needs network access to GitHub release downloads and the Ubuntu package archive. `gdcli doctor` reports a `can` map showing which commands will work; if something is false, read the installer's warnings.

## The loop

```bash
gdcli new mygame --kind 2d          # or 3d; default viewport 720x1280 (portrait phone)
# ...write scenes and scripts as text files...
gdcli check mygame                  # import assets, run 3 frames, report script/load errors
gdcli run mygame --frames 120 --input 30:tap:360,900 --shot last
# Read the screenshot path from the JSON with the Read tool to look at the game.
gdcli export web mygame             # playable artifact
gdcli export apk mygame             # sideloadable Android build
```

Work in small steps: change something, `check`, `run` with a screenshot, look at it. A run takes about a second, so use it freely. Look at screenshots yourself before telling the user something works; state dumps tell you numbers, screenshots tell you whether it looks right.

For an existing Godot project, `gdcli init PROJECT` adds the harness and export presets (`run` and `export` also do this automatically).

## Commands

| Command | Purpose |
|---|---|
| `gdcli doctor` | What is installed and what can work |
| `gdcli new DIR [--kind 2d\|3d] [--size WxH] [--name N]` | Scaffold a project |
| `gdcli init [PROJECT]` | Add harness and presets to an existing project |
| `gdcli check [PROJECT]` | Import, run a few frames headless, list errors with file and line |
| `gdcli run [PROJECT] ...` | Run N frames with scripted input; state, screenshots, logs |
| `gdcli export web [PROJECT] [-o DIR] [--raw]` | Web build, packed for artifact hosting by default |
| `gdcli export apk [PROJECT] [-o FILE]` | Debug-signed arm64 APK |
| `gdcli webtest DIR [--tap X,Y]` | Load a web build in headless Chrome and screenshot it |
| `gdcli docs [CLASS] [MEMBER]` | Exact API signatures for the installed Godot version |

PROJECT defaults to the current directory.

### run

`run` is the core of the loop. The simulation uses a fixed timestep (`--fps`, default 60) and a seeded random generator (`--seed`, default 0), so the same inputs always give the same result, headless or rendered. Frame numbers start at 1.

- `--frames N`: how long to run (default 60).
- `--input FRAME:KIND:ARGS[:HOLD]` (repeatable):
  - `30:tap:360,900` touch press, released 2 frames later
  - `30:click:360,900` left mouse click
  - `30:action:jump:10` press an InputMap action, release after 10 frames
  - `30:key:Space:5` press a key (Godot key names: `Space`, `Left`, `A`, `Escape`)
  - `30:swipe:100,900,600,900:12` touch drag over 12 frames
  
  Coordinates are in the game's viewport space (the size in project settings), not screen pixels.
- `--shot FRAME[:PATH]` (repeatable; `last` works): screenshot after that frame. Any `--shot` switches from headless to the software renderer, which is slower but still about a second for short runs.
- `--state`: when to dump the scene tree. `last` (default), `none`, `30,60`, or `every:10`.
- `--probe NAME=EXPR` (repeatable): evaluate a GDScript expression on the current scene at each state frame, for example `--probe 'hp=get_node("Player").hp'`. Expressions cannot use `$`; use `get_node()`.
- `--scene res://levels/2.tscn`: run a specific scene.
- `--plan FILE`: a JSON plan for long scripted sessions, with the same fields the flags build: `{"frames": 600, "seed": 1, "inputs": [{"frame": 10, "type": "touch", "x": 360, "y": 900, "pressed": true}, ...], "shots": [{"frame": 300}], "state_frames": [300, 600], "probes": {"score": "score"}}`. Input types: `action` (name), `key` (key), `touch`, `drag` (dx, dy), `mouse_button` (button), `mouse_move`.
- `--no-import`: skip the asset import pass when only scripts changed (saves a second or two).

The result has `ok`, `errors` and `warnings` (each with `message`, `at`, and a script `trace` when available), `log` (the game's own `print` output), `shots`, and `states`. Each state lists nodes with path, type, position, rotation, text, velocity and visibility, plus a `perf` block.

To expose game-specific values, give any node a method and it appears under that node as `state`:

```gdscript
func gdcli_state() -> Dictionary:
	return {"score": score, "lives": lives, "phase": phase}
```

This is the best way to assert on gameplay: script inputs, then check `state` values instead of guessing from pixels.

### Performance

There is no GPU here, so frame times are meaningless and should not be reported to the user as real performance. What is meaningful is in `perf` when running rendered (`--render` or any `--shot`): `draw_calls`, `primitives`, `nodes`, `objects`. Use those to compare approaches (for example, MultiMesh versus thousands of nodes).

## Shipping

### Web build as an artifact

`gdcli export web` prints a `publish` list of `{as, path}` pairs. Pass that list unchanged to the artifact tool that publishes from files (`index.html` is the entry). The files are already shaped for artifact hosting: hosts refuse `.wasm` and `.pck` and cap files at 20 MiB, so the engine and game data are gzipped, base64 encoded into `gd_data_N.js` chunks, and fed back to Godot's loader by a small `fetch` shim in `index.html`.

Limits worth knowing before promising anything:

- The engine alone is about 13 MiB of the 64 MiB artifact total, leaving roughly 50 MiB for game content after compression. The command adds a `notes` entry if a limit is exceeded.
- The web build is single-threaded and uses the Compatibility (WebGL 2) renderer. Threads need cross-origin isolation headers an artifact cannot set.
- Browsers only start audio after a tap or click.

Run `gdcli webtest DIR` before publishing when Chrome is available; it confirms the engine boots and returns a screenshot. Use `--raw` for a normal Godot web export meant for a regular web server.

### Android APK

`gdcli export apk` produces an arm64 APK signed with a debug key and verifies the signature. Send the file to the user. It is for sideloading onto their own phone (they must allow installs from unknown sources); a Play Store release needs their own release keystore and is outside what this tool does. It cannot be run here, so say it is untested on a device unless the user confirms.

## Writing Godot projects as text

- Scenes are `.tscn` text files and scripts are `.gd`. Both are easy to write by hand. For anything dynamic or repetitive, building nodes in `_ready()` from code is often simpler and less error-prone than a large hand-written `.tscn`.
- Use `gdcli docs CLASS` (and `gdcli docs CLASS member`) before using an API you are not sure about. It reads the installed engine's own reference, so signatures are exact for this version. Godot's API changes between releases and remembered signatures go stale.
- Keep the renderer on `gl_compatibility` (what `gdcli new` sets). It is the only renderer that works for web export and for screenshots here.
- For phone play, handle `InputEventScreenTouch` and `InputEventScreenDrag`, or use Control nodes such as `Button` and `TouchScreenButton`. Godot emulates mouse events from touch by default, so mouse handlers also fire on taps.
- Input actions are easiest to define in code at startup (`InputMap.add_action("jump")`, then `InputMap.action_add_event(...)`), because the serialized `[input]` format in `project.godot` is awkward to write by hand. Built-in actions such as `ui_accept` and `ui_left` always exist. `--input F:action:NAME` drives any of them.
- New projects stretch with `canvas_items` and `expand`, so a 720x1280 layout fills any phone screen. Anchor UI to edges instead of assuming exact size.
- The harness lives at `addons/gdcli/harness.gd` and is registered as the `GdcliHarness` autoload. It does nothing unless `gdcli run` starts the game, so leave it in shipped builds. Working files go in `.gdcli/` inside the project, which Godot ignores.
- Imported assets (images, audio, models) need the import pass, which `check`, `run` and `export` do automatically.

## Touch controls and camera for 3D on phones

A third-person or first-person game on a phone usually has three fingers down at once: a move stick, a fire button, and a look drag. The player reported one symptom ("the camera wigs out when I move, shoot and aim together"), and all of these needed fixing:

- **Track fingers by position, not by `event.index`.** In web builds a finger's index can be handed to a different finger when another finger lifts, lands, or moves hard. A stick-thumb drag then gets read as the look finger, so the camera snaps across the screen and back. Keep a map of role -> last position (`stick`, `look`, `fire`, ...). On press, assign the role from where the finger landed (button rect, left zone, right zone). On drag and release, match the event to the nearest known role within about 200 px. Ignore events that match nothing.
- **Compute look deltas yourself and clamp them.** Use `event.position - last_position` for that role instead of `InputEventScreenDrag.relative`, and `limit_length()` each step (about 70 px at 720p). One glitched event can then never spin the camera.
- **Let only one finger turn the camera.** If the fire button also works as an aim pad (slide your thumb on it to aim), apply that only when no dedicated look finger is down, and ignore movement under about 2 px of jitter.
- **Make the stick follow the thumb.** When the thumb runs past the ring, drag the stick's centre along behind it, instead of letting the vector flip as the thumb wanders.

These camera problems look the same but are not touch-specific:

- **Shake that adds up from repeated small sources.** Footsteps plus gunfire, each adding a little trauma with a slow fixed decay, climb to maximum shake while running and firing. Use a fast decay that scales with trauma (for example `trauma -= dt * (0.9 + trauma * 3.0)`), keep per-shot and per-step amounts tiny, and save big shake for explosions and landings.
- **Mixed update rates.** If the player moves in `_physics_process` (60 Hz) but the camera updates in `_process` (the display rate, often 90-120 Hz on phones), the character steps while the camera glides, and the view judders or looks doubled. Move the player and camera together in `_process` (clamp `delta`), give the camera a higher `process_priority` so it runs after the player, and don't let the camera lag behind the target sideways.

Godot emulates a mouse from touch index 0 by default. Keep that on so `Button` taps work in menus, but ignore mouse motion and clicks for gameplay while in touch mode, and skip pointer-lock requests. On desktop inside an artifact frame, pointer lock may be refused. Then aim at the cursor's screen position (draw the reticle there and hide the system cursor) and turn the camera only near the screen edges. Never show a cursor and a separate centre crosshair at the same time.

Testing: plan inputs take an `index` on `touch` and `drag`, for example `{"frame": 10, "type": "drag", "index": 1, "x": 900, "y": 500, "dx": 4, "dy": 0}`. Simulate a stick circling past its ring and a held fire thumb sliding, and inject a fake index swap (a stick-position drag sent with the other finger's index). Then assert in `gdcli_state()` that camera yaw changes smoothly and fire stays held. The headless window may not match the project size (one run was 1280x1280), so compute button positions from the canvas size, not from hard-coded coordinates.

## When something fails

- `ok: false` with `errors`: fix the first error first; later ones are often consequences. `at` gives `file:line`.
- `hint: the game exited before the harness finished`: a script error at load, or the game called `get_tree().quit()` itself.
- `timed_out`: an infinite loop or a very heavy scene on the software renderer. Lower `--frames`, or run headless without `--shot`.
- `harness_errors`: a bad input spec, such as an action name that is not in the InputMap.
- Screenshot is blank or grey: for 3D, check there is a Camera3D and a light; for 2D, check node positions against the viewport size in the state dump.
- A download fails during install: the sandbox's network allowlist is blocking it. Tell the user which host was refused instead of retrying other routes.
