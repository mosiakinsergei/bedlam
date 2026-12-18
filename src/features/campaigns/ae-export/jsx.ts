import type { AePackage } from "./types";

/**
 * The package's data as an ExtendScript literal: JSON is a valid ES3
 * expression; everything outside ASCII is escaped so the file reads the same
 * whatever encoding After Effects assumes.
 */
export function scriptLiteral(value: unknown) {
	return JSON.stringify(value).replace(
		/[\u007f-￿]/g,
		(c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`,
	);
}

/** What the script needs: files to import, comps to build, fonts to check. */
function scriptData(pkg: AePackage) {
	return {
		name: pkg.name,
		fps: pkg.fps,
		open: pkg.open,
		files: pkg.files
			.filter((f) => f.importable)
			.map((f) => ({ id: f.id, path: f.path })),
		// Footage left out because AE can't read it: listed with the reason.
		unreadable: pkg.files
			.filter((f) => f.unreadable)
			.map((f) => `${f.path} (${f.unreadable})`),
		comps: pkg.comps,
	};
}

/**
 * `Import to After Effects.jsx`: builds the project from the package's
 * description. ExtendScript is ES3: no let/const, arrow functions, JSON,
 * Array#forEach/indexOf, trailing commas or reserved words as property
 * names; the tests parse the result as ES3.
 */
export function buildJsx(pkg: AePackage) {
	return `// Bedlam -> After Effects: ${pkg.name}
// In After Effects: File > Scripts > Run Script File..., then choose this file.
// Keep it next to the Sources folder it came with. Read README.txt first
// (fonts to install, what is and isn't rebuilt).
(function () {
	var D = ${scriptLiteral(scriptData(pkg))};
	var root = File($.fileName).parent;
	var missing = [];
	var warnings = [];
	var held = [];
	var fontsMissing = {};
	for (var u = 0; u < D.unreadable.length; u++) missing.push(D.unreadable[u]);

	function isArray(v) {
		return v instanceof Array;
	}
	function warn(where, e) {
		warnings.push(where + ": " + (e && e.toString ? e.toString() : e));
	}

	app.beginUndoGroup("Import Bedlam package");
	var proj = app.project || app.newProject();
	function folder(name, parent) {
		var f = proj.items.addFolder(name);
		if (parent) f.parentFolder = parent;
		return f;
	}
	var top = folder(D.name, null);
	var sources = folder("Sources", top);
	var FOLDERS = {
		Elements: folder("Elements", top),
		Sections: folder("Sections", top),
		Resizes: folder("Resizes", top)
	};
	var SUB = {};
	function sourceFolder(path) {
		var parts = path.split("/");
		var name = parts.length > 2 ? parts[1] : "Sources";
		if (!SUB[name]) SUB[name] = folder(name, sources);
		return SUB[name];
	}

	// Sources --------------------------------------------------------------
	var ITEMS = {};
	for (var i = 0; i < D.files.length; i++) {
		var f = D.files[i];
		var file = new File(root.fsName + "/" + f.path);
		if (!file.exists) {
			missing.push(f.path + " (not found next to the script)");
			continue;
		}
		try {
			var item = proj.importFile(new ImportOptions(file));
			item.parentFolder = sourceFolder(f.path);
			if (/\\.png$/i.test(f.path)) {
				try {
					item.mainSource.alphaMode = AlphaMode.STRAIGHT;
				} catch (e1) {}
			}
			ITEMS[f.id] = item;
		} catch (e) {
			missing.push(f.path + " (" + e.toString() + ")");
		}
	}

	// Helpers ----------------------------------------------------------------
	function isKeyed(v) {
		return v !== null && typeof v === "object" && !isArray(v) && !!v.keys;
	}
	// A value inside the property's own range (opacity 0-100...): AE refuses
	// anything outside it, and eased or spring-sampled values can overshoot.
	function bound(prop, v) {
		if (typeof v !== "number") return v;
		try {
			if (prop.hasMin && v < prop.minValue) v = prop.minValue;
			if (prop.hasMax && v > prop.maxValue) v = prop.maxValue;
		} catch (e) {}
		return v;
	}
	function ownerName(prop) {
		try {
			return prop.propertyGroup(prop.propertyDepth).name + " / " + prop.name;
		} catch (e) {
			return prop.name;
		}
	}
	function setKeyed(prop, v) {
		if (v === undefined || v === null) return;
		if (isKeyed(v)) {
			// A property that can't be animated keeps its first value.
			if (!prop.canVaryOverTime) {
				prop.setValue(bound(prop, v.keys[0].v));
				held.push(ownerName(prop));
				return;
			}
			for (var k = 0; k < v.keys.length; k++) prop.setValueAtTime(v.keys[k].t, bound(prop, v.keys[k].v));
			if (v.hold) {
				for (var h = 1; h <= prop.numKeys; h++)
					prop.setInterpolationTypeAtKey(h, KeyframeInterpolationType.HOLD);
			}
		} else {
			prop.setValue(bound(prop, v));
		}
	}
	function mapKeyed(v, fn) {
		if (isKeyed(v)) {
			var out = [];
			for (var k = 0; k < v.keys.length; k++) out.push({ t: v.keys[k].t, v: fn(v.keys[k].v) });
			return { keys: out, hold: v.hold };
		}
		return fn(v);
	}
	function fxProp(fx, names) {
		for (var n = 0; n < names.length; n++) {
			try {
				var p = fx.property(names[n]);
				if (p) return p;
			} catch (e) {}
		}
		throw new Error("no property " + names[0] + " on " + fx.matchName);
	}
	function rgba(c) {
		return [c[0], c[1], c[2], 1];
	}

	// CSS brightness() multiplies. Levels does that at one strength (output
	// white below 1, input white above), but its levels can't be keyframed
	// one by one (canVaryOverTime is false; they live in its histogram), so
	// each direction gets one Levels at the strongest value, mixed in through
	// the effect's own Compositing Options > Effect Opacity, which every
	// effect has and which animates: a linear mix of a multiplier is the
	// multiplier in between. Two effects when the amount crosses 1.
	function addBrightness(layer, amount) {
		var keys = isKeyed(amount) ? amount.keys : [{ t: 0, v: amount }];
		var hi = 1;
		var lo = 1;
		for (var b = 0; b < keys.length; b++) {
			if (keys[b].v > hi) hi = keys[b].v;
			if (keys[b].v < lo) lo = keys[b].v;
		}
		if (hi > 1)
			addLevels(layer, "Brighten", hi, amount, function (k) {
				return k > 1 ? (100 * (k - 1)) / (hi - 1) : 0;
			});
		if (lo < 1)
			addLevels(layer, "Darken", lo, amount, function (k) {
				return k < 1 ? (100 * (1 - k)) / (1 - lo) : 0;
			});
	}
	function addLevels(layer, name, K, amount, mix) {
		var fx = layer.property("ADBE Effect Parade").addProperty("ADBE Easy Levels2");
		fx.name = name;
		var white =
			K > 1
				? fxProp(fx, ["ADBE Easy Levels2-0004", "Input White"])
				: fxProp(fx, ["ADBE Easy Levels2-0007", "Output White"]);
		white.setValue(K > 1 ? white.value / K : white.value * K);
		if (!isKeyed(amount)) return;
		var mixProp = fx.property("ADBE Effect Built In Params").property("ADBE Effect Mask Opacity");
		setKeyed(mixProp, mapKeyed(amount, mix));
	}
	function setTimes(layer, from, to) {
		if (from >= layer.outPoint) {
			layer.outPoint = to;
			layer.inPoint = from;
		} else {
			layer.inPoint = from;
			layer.outPoint = to;
		}
	}

	function applyTransform(layer, T) {
		var g = layer.property("ADBE Transform Group");
		if (T.anchor) g.property("ADBE Anchor Point").setValue(T.anchor);
		setKeyed(g.property("ADBE Position"), T.position);
		setKeyed(g.property("ADBE Scale"), T.scale);
		setKeyed(g.property("ADBE Rotate Z"), T.rotation);
		setKeyed(g.property("ADBE Opacity"), T.opacity);
	}

	function applyMasks(layer, masks) {
		if (!masks) return;
		var parade = layer.property("ADBE Mask Parade");
		for (var m = 0; m < masks.length; m++) {
			var M = masks[m];
			var mask = parade.addProperty("ADBE Mask Atom");
			if (M.name) mask.name = M.name;
			var r = M.rect;
			var shape = new Shape();
			shape.vertices = [[r[0], r[1]], [r[0] + r[2], r[1]], [r[0] + r[2], r[1] + r[3]], [r[0], r[1] + r[3]]];
			shape.closed = true;
			mask.property("ADBE Mask Shape").setValue(shape);
			if (M.feather) mask.property("ADBE Mask Feather").setValue(M.feather);
			mask.maskMode = M.mode === "intersect" ? MaskMode.INTERSECT : MaskMode.ADD;
		}
	}

	function applyEffects(layer, list, origin) {
		if (!list) return;
		var parade = layer.property("ADBE Effect Parade");
		for (var e = 0; e < list.length; e++) {
			var E = list[e];
			try {
				var fx;
				if (E.type === "blur") {
					fx = parade.addProperty("ADBE Gaussian Blur 2");
					setKeyed(fxProp(fx, ["ADBE Gaussian Blur 2-0001", "Blurriness"]), E.amount);
				} else if (E.type === "brightness") {
					addBrightness(layer, E.amount);
				} else if (E.type === "shadow") {
					fx = parade.addProperty("ADBE Drop Shadow");
					fxProp(fx, ["ADBE Drop Shadow-0001", "Shadow Color"]).setValue(rgba(E.color));
					var op = fxProp(fx, ["ADBE Drop Shadow-0002", "Opacity"]);
					op.setValue(E.opacity * (op.hasMax ? op.maxValue : 100));
					fxProp(fx, ["ADBE Drop Shadow-0003", "Direction"]).setValue(E.direction);
					fxProp(fx, ["ADBE Drop Shadow-0004", "Distance"]).setValue(E.distance);
					fxProp(fx, ["ADBE Drop Shadow-0005", "Softness"]).setValue(E.softness);
				} else if (E.type === "gradient") {
					fx = parade.addProperty("ADBE Ramp");
					fxProp(fx, ["ADBE Ramp-0001", "Start of Ramp"]).setValue([E.start[0] + origin[0], E.start[1] + origin[1]]);
					fxProp(fx, ["ADBE Ramp-0002", "Start Color"]).setValue(rgba(E.from));
					fxProp(fx, ["ADBE Ramp-0003", "End of Ramp"]).setValue([E.end[0] + origin[0], E.end[1] + origin[1]]);
					fxProp(fx, ["ADBE Ramp-0004", "End Color"]).setValue(rgba(E.to));
					var matte = parade.addProperty("ADBE Set Matte3");
					fxProp(matte, ["ADBE Set Matte3-0001", "Take Matte From Layer"]).setValue(layer.index);
				}
			} catch (err) {
				warn(layer.name + " (" + E.type + ")", err);
			}
		}
	}

	function addText(comp, T) {
		var layer = T.box ? comp.layers.addBoxText([T.box[0], T.box[1]], T.text) : comp.layers.addText(T.text);
		var prop = layer.property("ADBE Text Properties").property("ADBE Text Document");
		var td = prop.value;
		try {
			td.resetCharStyle();
		} catch (e0) {}
		try {
			td.font = T.font;
		} catch (e1) {}
		td.fontSize = T.size;
		td.applyFill = T.applyFill;
		if (T.applyFill) td.fillColor = T.fill;
		if (T.stroke) {
			td.applyStroke = true;
			td.strokeColor = T.stroke.color;
			td.strokeWidth = T.stroke.width;
			td.strokeOverFill = false;
		} else {
			td.applyStroke = false;
		}
		td.tracking = T.tracking;
		td.justification = T.justify === "left" ? ParagraphJustification.LEFT_JUSTIFY : ParagraphJustification.CENTER_JUSTIFY;
		if (T.leading) {
			try {
				td.autoLeading = false;
				td.leading = T.leading;
			} catch (e2) {}
		}
		prop.setValue(td);
		try {
			if (prop.value.font !== T.font) fontsMissing[T.font] = T.fontLabel;
		} catch (e3) {}
		if (T.expression) {
			try {
				prop.expression = T.expression;
			} catch (e4) {
				warn(T.text, e4);
			}
		}
		// Paragraph text: the description places the box's top left corner.
		var origin = [0, 0];
		if (T.box) {
			try {
				var pos = prop.value.boxTextPos;
				origin = [pos[0], pos[1]];
			} catch (e5) {
				origin = [-T.box[0] / 2, -T.box[1] / 2];
			}
			layer.property("ADBE Transform Group").property("ADBE Anchor Point").setValue(origin);
		}
		return { layer: layer, origin: origin };
	}

	function addGuides(comp, rects) {
		var layer = comp.layers.addShape();
		var contents = layer.property("ADBE Root Vectors Group");
		for (var r = 0; r < rects.length; r++) {
			var R = rects[r];
			var g = contents.addProperty("ADBE Vector Group");
			g.name = R.name;
			var inner = g.property("ADBE Vectors Group");
			var rect = inner.addProperty("ADBE Vector Shape - Rect");
			rect.property("ADBE Vector Rect Size").setValue([R.rect[2], R.rect[3]]);
			rect.property("ADBE Vector Rect Position").setValue([R.rect[0] + R.rect[2] / 2, R.rect[1] + R.rect[3] / 2]);
			var stroke = inner.addProperty("ADBE Vector Graphic - Stroke");
			stroke.property("ADBE Vector Stroke Color").setValue(rgba(R.color));
			stroke.property("ADBE Vector Stroke Width").setValue(4);
		}
		var t = layer.property("ADBE Transform Group");
		t.property("ADBE Anchor Point").setValue([0, 0]);
		t.property("ADBE Position").setValue([0, 0]);
		return layer;
	}

	function addLayer(comp, L) {
		var layer = null;
		var origin = [0, 0];
		if (L.type === "footage") {
			var item = ITEMS[L.file];
			if (item) {
				layer = comp.layers.add(item);
				if (L.stretch) layer.stretch = L.stretch;
				layer.startTime = L.start;
			} else {
				layer = comp.layers.addSolid([1, 0, 1], L.name, comp.width, comp.height, 1, comp.duration);
				L = { name: L.name + " (missing: " + L.file + ")", from: L.from, to: L.to, transform: {}, comment: "Placeholder for " + L.file + ", which did not import. " + (L.comment || "") };
			}
		} else if (L.type === "audio") {
			// A sound has no picture: only its times and its Audio Levels are set.
			var sound = ITEMS[L.file];
			if (!sound) return null;
			layer = comp.layers.add(sound);
			layer.startTime = L.start;
			layer.name = L.name;
			// A file shorter than its cue ends where the file does.
			try {
				setTimes(layer, L.from, L.to);
			} catch (eT) {}
			if (L.comment) layer.comment = L.comment;
			try {
				layer.audioEnabled = true;
				setKeyed(
					layer.property("ADBE Audio Group").property("ADBE Audio Levels"),
					mapKeyed(L.level, function (d) {
						return [d, d];
					})
				);
			} catch (eA) {
				warn(L.name + " (audio level)", eA);
			}
			return layer;
		} else if (L.type === "comp") {
			layer = comp.layers.add(COMPS[L.comp]);
			layer.startTime = L.start;
		} else if (L.type === "solid") {
			layer = comp.layers.addSolid(L.color, L.name, L.size[0], L.size[1], 1, comp.duration);
		} else if (L.type === "null") {
			layer = comp.layers.addNull(comp.duration);
		} else if (L.type === "text") {
			var made = addText(comp, L.text);
			layer = made.layer;
			origin = made.origin;
		} else if (L.type === "guides") {
			layer = addGuides(comp, L.rects);
		}
		layer.name = L.name;
		setTimes(layer, L.from, L.to);
		if (L.comment) layer.comment = L.comment;
		if (L.blend === "screen") layer.blendingMode = BlendingMode.SCREEN;
		applyMasks(layer, L.masks);
		applyTransform(layer, L.transform);
		applyEffects(layer, L.effects, origin);
		if (L.guide) layer.guideLayer = true;
		if (L.visible === false) layer.enabled = false;
		return layer;
	}

	// Comps: elements and sections first, then the resizes that use them.
	var COMPS = {};
	for (var c = 0; c < D.comps.length; c++) {
		var C = D.comps[c];
		var comp = proj.items.addComp(C.name, C.width, C.height, 1, Math.max(C.duration, 1 / D.fps), D.fps);
		comp.parentFolder = FOLDERS[C.folder];
		if (C.comment) comp.comment = C.comment;
		COMPS[C.id] = comp;
		for (var l = 0; l < C.layers.length; l++) {
			try {
				addLayer(comp, C.layers[l]);
			} catch (err) {
				warn(C.name + " / " + C.layers[l].name, err);
			}
		}
	}
	// A package without sections or elements (the slot alone) leaves no empty folders.
	for (var fk in FOLDERS) {
		try {
			if (FOLDERS[fk].numItems === 0) FOLDERS[fk].remove();
		} catch (e2) {}
	}
	if (COMPS[D.open]) COMPS[D.open].openInViewer();
	app.endUndoGroup();

	var message = "Imported " + D.name + ".";
	var fonts = [];
	for (var ps in fontsMissing) fonts.push(fontsMissing[ps] + " (" + ps + ")");
	if (fonts.length)
		message += "\\n\\nInstall these fonts (see the Fonts folder and README.txt), then set them on the text layers:\\n" + fonts.join("\\n");
	if (missing.length) message += "\\n\\nNot imported (magenta placeholders stand in):\\n" + missing.join("\\n");
	if (held.length)
		message += "\\n\\nHeld at their first value (this After Effects can't animate them):\\n" + held.slice(0, 10).join("\\n");
	if (warnings.length) message += "\\n\\nWarnings:\\n" + warnings.slice(0, 15).join("\\n") + (warnings.length > 15 ? "\\n..." : "");
	alert(message);
})();
`;
}
