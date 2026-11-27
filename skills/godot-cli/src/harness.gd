extends Node
## gdcli harness: replays inputs, captures screenshots and dumps game state.
## It does nothing unless the GDCLI_PLAN environment variable points at a plan
## JSON file, so it is safe to leave registered as an autoload in shipped builds.

var _plan: Dictionary = {}
var _frame := 0
var _total := 60
var _inputs := {}
var _shots := {}
var _state_frames := {}
var _state_every := 0
var _probes := {}
var _max_nodes := 400
var _done := false
var _headless := false
var _result := {"frames": 0, "states": [], "shots": [], "harness_errors": []}


class Tail extends Node:
	var harness
	func _process(_delta: float) -> void:
		harness._end_of_frame()


func _enter_tree() -> void:
	set_process(false)
	var path := OS.get_environment("GDCLI_PLAN")
	if path.is_empty():
		return
	var f := FileAccess.open(path, FileAccess.READ)
	if f == null:
		push_error("gdcli: cannot open plan %s" % path)
		return
	var parsed = JSON.parse_string(f.get_as_text())
	if typeof(parsed) != TYPE_DICTIONARY:
		push_error("gdcli: plan is not a JSON object")
		return
	_plan = parsed
	_total = int(_plan.get("frames", 60))
	_max_nodes = int(_plan.get("max_nodes", 400))
	_state_every = int(_plan.get("state_every", 0))
	_probes = _plan.get("probes", {})
	_headless = DisplayServer.get_name() == "headless"
	for e in _plan.get("inputs", []):
		var fr := int(e.get("frame", 1))
		if not _inputs.has(fr):
			_inputs[fr] = []
		_inputs[fr].append(e)
	for s in _plan.get("shots", []):
		_shots[int(s.get("frame", 1))] = str(s.get("path", ""))
	for fr in _plan.get("state_frames", []):
		_state_frames[int(fr)] = true
	seed(int(_plan.get("seed", 0)))
	process_mode = Node.PROCESS_MODE_ALWAYS
	process_priority = -100000
	set_process(true)


func _ready() -> void:
	if _plan.is_empty():
		return
	var t := Tail.new()
	t.name = "Tail"
	t.harness = self
	t.process_mode = Node.PROCESS_MODE_ALWAYS
	t.process_priority = 100000
	add_child(t)


# Runs before every other node each frame: inject this frame's inputs.
func _process(_delta: float) -> void:
	if _done:
		return
	_frame += 1
	for e in _inputs.get(_frame, []):
		_apply(e)


# Runs after every other node each frame: capture, then finish if done.
func _end_of_frame() -> void:
	if _done or _frame == 0:
		return
	var fr := _frame
	var last := fr >= _total
	if last:
		_done = true
	if _state_frames.has(fr) or (_state_every > 0 and fr % _state_every == 0):
		_result["states"].append(_state(fr))
	if _shots.has(fr):
		if _headless:
			_err("frame %d: screenshots need a renderer (run without --headless)" % fr)
		else:
			await RenderingServer.frame_post_draw
			var img := get_viewport().get_texture().get_image()
			var code := ERR_CANT_CREATE
			if img != null:
				code = img.save_png(_shots[fr])
			if code == OK:
				_result["shots"].append({"frame": fr, "path": _shots[fr]})
			else:
				_err("frame %d: screenshot failed (%d)" % [fr, code])
	if last:
		_finish(fr)


func _finish(fr: int) -> void:
	_result["frames"] = fr
	var out := str(_plan.get("out", ""))
	if not out.is_empty():
		var f := FileAccess.open(out, FileAccess.WRITE)
		if f != null:
			f.store_string(JSON.stringify(_result))
			f.close()
	get_tree().quit(0)


func _err(msg: String) -> void:
	_result["harness_errors"].append(msg)


func _win(e: Dictionary) -> Vector2:
	var p := Vector2(float(e.get("x", 0)), float(e.get("y", 0)))
	return get_tree().root.get_final_transform() * p


func _apply(e: Dictionary) -> void:
	var ev: InputEvent = null
	var pressed := bool(e.get("pressed", true))
	match str(e.get("type", "")):
		"action":
			var a := InputEventAction.new()
			a.action = str(e.get("name", ""))
			if not InputMap.has_action(a.action):
				_err("unknown input action '%s'" % a.action)
				return
			a.pressed = pressed
			a.strength = float(e.get("strength", 1.0)) if pressed else 0.0
			ev = a
		"key":
			var k := InputEventKey.new()
			k.keycode = OS.find_keycode_from_string(str(e.get("key", "")))
			if k.keycode == KEY_NONE:
				_err("unknown key '%s'" % str(e.get("key", "")))
				return
			k.physical_keycode = k.keycode
			k.pressed = pressed
			ev = k
		"touch":
			var t := InputEventScreenTouch.new()
			t.index = int(e.get("index", 0))
			t.position = _win(e)
			t.pressed = pressed
			ev = t
		"drag":
			var d := InputEventScreenDrag.new()
			d.index = int(e.get("index", 0))
			d.position = _win(e)
			d.relative = Vector2(float(e.get("dx", 0)), float(e.get("dy", 0)))
			ev = d
		"mouse_button":
			var b := InputEventMouseButton.new()
			b.button_index = int(e.get("button", 1))
			b.position = _win(e)
			b.global_position = b.position
			b.pressed = pressed
			ev = b
		"mouse_move":
			var m := InputEventMouseMotion.new()
			m.position = _win(e)
			m.global_position = m.position
			m.relative = Vector2(float(e.get("dx", 0)), float(e.get("dy", 0)))
			ev = m
		_:
			_err("unknown input type '%s'" % str(e.get("type", "")))
			return
	Input.parse_input_event(ev)


func _state(fr: int) -> Dictionary:
	var nodes := []
	var truncated := false
	for c in get_tree().root.get_children():
		if c == self:
			continue
		if not _walk(c, nodes):
			truncated = true
	var s := {"frame": fr, "nodes": nodes, "perf": _perf()}
	if truncated:
		s["truncated"] = true
	if not _probes.is_empty():
		s["probes"] = _run_probes()
	return s


func _walk(n: Node, out: Array) -> bool:
	if out.size() >= _max_nodes:
		return false
	out.append(_describe(n))
	for c in n.get_children():
		if not _walk(c, out):
			return false
	return true


func _describe(n: Node) -> Dictionary:
	var d := {"path": str(n.get_path()), "type": n.get_class()}
	var sc = n.get_script()
	if sc != null and not sc.resource_path.is_empty():
		d["script"] = sc.resource_path
	if n is Node2D:
		d["pos"] = _j(n.position)
		if n.rotation != 0.0:
			d["rot_deg"] = _j(n.rotation_degrees)
	elif n is Node3D:
		d["pos"] = _j(n.position)
		if n.rotation != Vector3.ZERO:
			d["rot_deg"] = _j(n.rotation_degrees)
	elif n is Control:
		d["pos"] = _j(n.position)
		d["size"] = _j(n.size)
	if (n is CanvasItem or n is Node3D) and not n.visible:
		d["visible"] = false
	if "text" in n and typeof(n.get("text")) == TYPE_STRING and not n.get("text").is_empty():
		d["text"] = n.get("text")
	if n is CharacterBody2D or n is CharacterBody3D:
		d["vel"] = _j(n.velocity)
	elif n is RigidBody2D or n is RigidBody3D:
		d["vel"] = _j(n.linear_velocity)
	if n.has_method("gdcli_state"):
		d["state"] = _j(n.call("gdcli_state"))
	return d


func _perf() -> Dictionary:
	return {
		"nodes": int(Performance.get_monitor(Performance.OBJECT_NODE_COUNT)),
		"objects": int(Performance.get_monitor(Performance.OBJECT_COUNT)),
		"draw_calls": int(Performance.get_monitor(Performance.RENDER_TOTAL_DRAW_CALLS_IN_FRAME)),
		"primitives": int(Performance.get_monitor(Performance.RENDER_TOTAL_PRIMITIVES_IN_FRAME)),
		"process_ms": _j(Performance.get_monitor(Performance.TIME_PROCESS) * 1000.0),
		"physics_ms": _j(Performance.get_monitor(Performance.TIME_PHYSICS_PROCESS) * 1000.0),
		"static_mem_mb": _j(Performance.get_monitor(Performance.MEMORY_STATIC) / 1048576.0),
	}


func _run_probes() -> Dictionary:
	var out := {}
	for name in _probes:
		var ex := Expression.new()
		if ex.parse(str(_probes[name])) != OK:
			out[name] = {"error": ex.get_error_text()}
			continue
		var val = ex.execute([], get_tree().current_scene, false)
		if ex.has_execute_failed():
			out[name] = {"error": ex.get_error_text()}
		else:
			out[name] = _j(val)
	return out


# Convert any Variant into something JSON can hold.
func _j(v):
	match typeof(v):
		TYPE_NIL, TYPE_BOOL, TYPE_INT, TYPE_STRING:
			return v
		TYPE_FLOAT:
			if is_nan(v) or is_inf(v):
				return str(v)
			return snappedf(v, 0.0001)
		TYPE_VECTOR2, TYPE_VECTOR2I:
			return [_j(float(v.x)), _j(float(v.y))]
		TYPE_VECTOR3, TYPE_VECTOR3I:
			return [_j(float(v.x)), _j(float(v.y)), _j(float(v.z))]
		TYPE_COLOR:
			return "#" + v.to_html()
		TYPE_ARRAY:
			var a := []
			for x in v:
				a.append(_j(x))
			return a
		TYPE_DICTIONARY:
			var d := {}
			for k in v:
				d[str(k)] = _j(v[k])
			return d
		_:
			return str(v)
