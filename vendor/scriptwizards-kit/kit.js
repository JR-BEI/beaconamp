(() => {
  const sound = (name, opts) => window.kitSound?.play(name, opts);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  function emit(el, type, detail, bubbles = false) {
    el.dispatchEvent(new CustomEvent(type, { detail, bubbles }));
  }

  const flashes = new WeakMap();
  function flash(el, cls, ms) {
    clearTimeout(flashes.get(el));
    el.classList.add(cls);
    flashes.set(el, setTimeout(() => el.classList.remove(cls), ms));
  }

  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
  const ARROWS = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 };

  // Keyboard clicks have no pointer events to trigger the sound.
  document.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    const key = e.target.closest(".key");
    if (key) sound(key.disabled ? "refuse" : "press");
  });
  document.addEventListener("pointerup", (e) => {
    if (e.button === 0 && e.target.closest(".key:enabled")) sound("release");
  });
  document.addEventListener("click", (e) => {
    if (e.detail !== 0 || !e.target.closest(".key:enabled")) return;
    sound("press");
    setTimeout(() => sound("release"), 60);
  });

  // A cancelled drag must stop repeats without registering a tap.
  function drag(el, start, move, end) {
    let id = null;
    el.addEventListener("pointerdown", (e) => {
      if (id !== null || e.button !== 0 || el.disabled) return;
      id = e.pointerId;
      el.setPointerCapture(id);
      window.addEventListener("blur", finish);
      start(e);
    });
    el.addEventListener("pointermove", (e) => {
      if (id === e.pointerId) move?.(e);
    });
    function finish(e) {
      if (e.type !== "blur" && id !== e.pointerId) return;
      window.removeEventListener("blur", finish);
      id = null;
      end?.(e.type === "pointerup");
    }
    for (const event of ["pointerup", "pointercancel", "lostpointercapture"]) {
      el.addEventListener(event, finish);
    }
  }

  const symbols = {
    record: '<circle cx="12" cy="8" r="6"/>',
    rewind: '<path d="M1 8 11 1v14z M12 8 22 1v14z"/>',
    forward: '<path d="M23 8 13 1v14z M12 8 2 1v14z"/>',
    stop: '<path d="M6 2h12v12H6z"/>',
    play: '<path d="M6 1v14l13-7z"/>',
    pause: '<path d="M5 2h5v12H5z M14 2h5v12h-5z"/>',
  };

  function transport(bank) {
    const keys = bank.dataset.transport.trim().split(/\s+/).filter(name => Object.hasOwn(symbols, name));
    const start = keys.includes(bank.dataset.selected) ? bank.dataset.selected : keys[0];
    bank.classList.add("key-row");
    bank.innerHTML = keys.map(name =>
      `<button type="button" class="key transport-key lamp" aria-label="${name}" value="${name}" aria-checked="${name === start}">
        <svg viewBox="0 0 24 16" aria-hidden="true">${symbols[name]}</svg>
      </button>`).join("");
    if (keys.length === 1) {
      const key = bank.firstElementChild;
      key.removeAttribute("aria-checked");
      key.setAttribute("aria-pressed", start === key.value);
      latch(key);
    } else radios(bank);
  }

  function radios(group) {
    const slide = group.hasAttribute("data-switch");
    const items = () => $$("button:enabled", group);
    const selected = (key) => key.getAttribute("aria-checked") === "true";
    function sync() {
      const keys = items();
      const current = keys.find(selected) ?? keys[0];
      for (const key of keys) {
        key.setAttribute("role", "radio");
        key.tabIndex = key === current ? 0 : -1;
      }
      if (slide) group.classList.toggle("right", selected(group.lastElementChild));
    }
    function choose(key) {
      if (!key || key.disabled || selected(key)) return;
      for (const item of $$("button", group)) item.setAttribute("aria-checked", item === key);
      sync();
      key.focus({ preventScroll: true });
      if (slide) sound("slide");
      emit(group, "pick", key);
    }
    group.setAttribute("role", "radiogroup");
    sync();
    let dragged = false;
    if (slide) {
      let origin;
      drag(group, (e) => {
        origin = e.clientX;
        dragged = false;
      }, (e) => {
        const dx = e.clientX - origin;
        if (Math.abs(dx) < 12) return;
        dragged = true;
        choose(dx > 0 ? group.lastElementChild : group.firstElementChild);
        origin = e.clientX;
      });
    }
    group.addEventListener("click", (e) => {
      if (slide && dragged && e.detail) return;
      const key = e.target.closest("button");
      if (slide && (!key || selected(key))) choose(items().find(item => !selected(item)));
      else choose(key);
    });
    group.addEventListener("keydown", (e) => {
      const keys = items();
      const index = keys.indexOf(e.target);
      if (index < 0) return;
      const next = rangeKey(e, index, keys.length - 1);
      if (next === undefined) return;
      choose(keys[(next + keys.length) % keys.length]);
      if (!slide) sound("press");
    });
  }

  function rangeKey(e, value, max, step = 1) {
    if (e.key in ARROWS) value += ARROWS[e.key] * step;
    else if (e.key === "Home") value = 0;
    else if (e.key === "End") value = max;
    else return;
    e.preventDefault();
    return value;
  }

  function rangeInput(el, max, step, wheel, change) {
    el.setAttribute("role", "slider");
    el.tabIndex = 0;
    el.setAttribute("aria-valuemin", 0);
    el.setAttribute("aria-valuemax", step < 1 ? 100 : max);
    el.addEventListener("wheel", (e) => {
      if (!e.deltaY || e.ctrlKey) return;
      e.preventDefault();
      change(el.kit.value - Math.sign(e.deltaY) * wheel);
    }, { passive: false });
    el.addEventListener("keydown", (e) => {
      const next = rangeKey(e, el.kit.value, max, step);
      if (next !== undefined) change(next);
    });
  }

  // Black key offsets are fractions of a white key width.
  const sharps = { 1: -.07, 3: .07, 6: -.1, 8: 0, 10: .1 };
  const notes = ["c", "c#", "d", "d#", "e", "f", "f#", "g", "g#", "a", "a#", "b"];
  const noteName = n => notes[n % 12] + (Math.floor(n / 12) - 1);

  function keybed(bed) {
    const first = Number(bed.dataset.first ?? 60);
    const count = Number(bed.dataset.count ?? 13);
    if (!Number.isInteger(first) || !Number.isInteger(count) || first < 0 || count < 1 ||
        first + count > 128 || first % 12 in sharps || (first + count - 1) % 12 in sharps) {
      console.warn("Keybed must start and end on natural MIDI notes within 0 to 127.", bed);
      return;
    }
    bed.setAttribute("role", "group");
    let whites = 0;
    const keys = Array.from({ length: count }, (_, i) => {
      const key = document.createElement("button");
      key.type = "button";
      key.className = "piano";
      key.tabIndex = i ? -1 : 0;
      const pitch = (first + i) % 12;
      if (pitch in sharps) {
        key.classList.add("sharp");
        key.style.setProperty("--offset", whites - .3 + sharps[pitch]);
      } else whites++;
      return key;
    });
    bed.style.setProperty("--whites", whites);
    bed.replaceChildren(...keys);

    // Release a note only after the last finger lifts.
    const held = new Map();
    const voices = new Map();
    function play(id, key) {
      const old = held.get(id);
      if (old === key) return;
      held.delete(id);
      if (old && ![...held.values()].includes(old)) {
        old.classList.remove("held");
        voices.get(old)?.();
        voices.delete(old);
        emit(bed, "noteoff", +old.dataset.midi);
      }
      if (!key) return;
      held.set(id, key);
      if (key.classList.contains("held")) return;
      key.classList.add("held");
      const midi = +key.dataset.midi;
      if (bed.hasAttribute("data-tone")) voices.set(key, window.kitSound?.note?.(midi));
      emit(bed, "noteon", midi);
    }
    function release() {
      for (const id of held.keys()) play(id);
    }
    function transpose(semitones) {
      if (!Number.isInteger(semitones) || first + semitones < 0 || first + count + semitones > 128) return false;
      release();
      keys.forEach((key, i) => {
        const midi = first + semitones + i;
        key.dataset.midi = midi;
        key.setAttribute("aria-label", noteName(midi));
      });
      return true;
    }
    bed.kit = { transpose, release };
    transpose(0);
    bed.addEventListener("pointerdown", e => {
      if (e.button !== 0 || !e.target.matches(".piano")) return;
      bed.setPointerCapture(e.pointerId);
      play(e.pointerId, e.target);
    });
    bed.addEventListener("pointermove", e => {
      if (!bed.hasPointerCapture(e.pointerId)) return;
      const key = document.elementFromPoint(e.clientX, e.clientY);
      play(e.pointerId, key?.parentElement === bed ? key : undefined);
    });
    for (const event of ["pointerup", "pointercancel", "lostpointercapture"]) {
      bed.addEventListener(event, e => play(e.pointerId));
    }
    bed.addEventListener("keydown", e => {
      if (e.key === " " || e.key === "Enter") {
        e.preventDefault();
        if (!e.repeat) play("keyboard", e.target);
        return;
      }
      const next = rangeKey(e, keys.indexOf(e.target), count - 1);
      if (next !== undefined) keys[clamp(next, 0, count - 1)].focus();
    });
    bed.addEventListener("keyup", e => {
      if (e.key === " " || e.key === "Enter") play("keyboard");
    });
    bed.addEventListener("focusin", e => {
      for (const key of keys) key.tabIndex = key === e.target ? 0 : -1;
    });
    bed.addEventListener("focusout", () => play("keyboard"));
    bed.addEventListener("click", e => {
      if (e.detail || !e.target.matches(".piano")) return;
      const id = Symbol();
      play(id, e.target);
      setTimeout(() => play(id), 180);
    });
  }

  function knob(el) {
    const n = Math.max(2, Math.trunc(+el.dataset.knob) || 2);
    const dial = el.closest(".dial");
    const fill = dial?.hasAttribute("data-fill");
    const arc = dial?.classList.contains("arc");
    const smooth = arc || (!dial && el.matches(".jog, .encoder"));
    const angle = i => `${-135 + 270 * i / (n - 1)}deg`;
    const ticks = [];
    if (dial && !arc) {
      for (let i = 0; i < n; i++) {
        const tick = document.createElement("b");
        tick.style.setProperty("--t", angle(i));
        ticks.push(tick);
      }
      dial.prepend(...ticks);
    }
    let v;
    function set(x, quiet = false) {
      const next = clamp(Math.round(x), 0, n - 1);
      if (next === v && !quiet) return;
      v = next;
      if (!quiet) {
        if (smooth) sound("friction");
        else sound("detent", { pitch: 0.85 + (v / n) * 0.3 });
      }
      el.style.setProperty("--a", angle(v));
      ticks.forEach((b, i) => b.classList.toggle("on", fill ? i <= v : i === v));
      el.setAttribute("aria-valuenow", v);
      if (arc) dial.style.setProperty("--p", v / (n - 1));
      emit(el, "turn", v);
    }
    let startY, initial, moved;
    drag(el, (e) => {
      startY = e.clientY;
      initial = v;
      moved = false;
    }, (e) => {
      const delta = Math.round((startY - e.clientY) / (smooth ? 1.5 : 10));
      if (delta) moved = true;
      set(initial + delta);
    }, (released) => {
      if (released && !moved && !el.hasAttribute("data-nowrap")) set((v + 1) % n);
    });
    el.kit = { get value() { return v; }, set };
    rangeInput(el, n - 1, 1, 1, set);
    set(+(el.dataset.value ?? Math.floor(n / 3)), true);
  }

  function shuttle(el) {
    el.tabIndex = 0;
    el.setAttribute("role", "slider");
    el.setAttribute("aria-valuemin", -3);
    el.setAttribute("aria-valuemax", 3);
    el.setAttribute("aria-valuenow", 0);
    el.innerHTML = '<div class="speed" aria-hidden="true">' +
      ["−3", "−2", "−1", "0", "+1", "+2", "+3"].map(n => `<span>${n}</span>`).join("") +
      '</div><div class="slot"><i class="grip"></i></div>';
    const slot = el.querySelector(".slot");
    let speed = 0, timer;
    function run(rate) {
      if (rate === speed) return;
      clearInterval(timer);
      speed = rate;
      el.setAttribute("aria-valuenow", speed);
      el.style.setProperty("--speed", speed);
      if (!speed) return sound("release");
      sound("detent");
      const step = () => emit(el, "scan", Math.sign(speed));
      timer = setInterval(() => el.isConnected ? step() : stop(), [0, 250, 100, 40][Math.abs(speed)]);
      step();
    }
    function steer(e) {
      const r = slot.getBoundingClientRect();
      run(clamp(Math.round((e.clientX - r.left) / r.width * 6) - 3, -3, 3));
    }
    const stop = () => run(0);
    el.kit = { stop };
    drag(el, steer, steer, stop);
    el.addEventListener("keydown", e => {
      if (!(e.key in ARROWS)) return;
      e.preventDefault();
      if (!e.repeat) run(ARROWS[e.key] * (e.shiftKey ? 3 : 1));
    });
    el.addEventListener("keyup", e => { if (e.key in ARROWS) stop(); });
    el.addEventListener("blur", stop);
  }

  function slider(el) {
    const fader = el.hasAttribute("data-fader");
    const vertical = fader || el.dataset.touch === "y";
    if (vertical) el.setAttribute("aria-orientation", "vertical");
    if (!fader) el.innerHTML = "<i></i>".repeat(+(el.dataset.leds || 24));
    const leds = $$("i", el);
    const fill = el.hasAttribute("data-fill");
    let v;
    function set(x) {
      v = clamp(x, 0, 1);
      if (fader) el.style.setProperty("--v", v);
      else {
        const active = Math.round(v * (leds.length - 1));
        leds.forEach((led, i) => {
          led.classList.toggle("on", fill ? i <= active : i === active);
          led.classList.toggle("near", Math.abs(i - active) === 1);
        });
      }
      el.setAttribute("aria-valuenow", Math.round(v * 100));
      emit(el, "level", v);
    }
    function change(value) {
      set(value);
      sound("friction");
    }
    function at(e) {
      const r = el.getBoundingClientRect();
      change(vertical ? 1 - (e.clientY - r.top - 9) / (r.height - 18) : (e.clientX - r.left) / r.width);
    }
    el.kit = { get value() { return v; }, set };
    drag(el, at, at);
    rangeInput(el, 1, 0.05, 0.04, change);
    set(fader ? +(getComputedStyle(el).getPropertyValue("--v") || 0.5) : +(el.dataset.at ?? 0.3));
  }

  function repeatWhileHeld(el, delay, interval, action) {
    function repeat() {
      if (el.isConnected && action() !== false) timer = setTimeout(repeat, interval);
    }
    let timer = setTimeout(repeat, delay);
    return () => clearTimeout(timer);
  }

  function stepper(el) {
    const out = el.querySelector(".val");
    const min = Number(el.dataset.min);
    const max = Number(el.dataset.max);
    const pad = Number(el.dataset.pad || 0);
    let value, cancel;

    function set(input, { quiet = false } = {}) {
      const next = clamp(input, min, max);
      if (next === value) {
        if (!quiet) sound("refuse");
        return false;
      }
      value = next;
      out.textContent = String(value).padStart(pad, "0");
      if (!quiet) emit(el, "step", value);
      return true;
    }

    for (const key of $$("[data-d]", el)) {
      const step = () => set(value + Number(key.dataset.d));
      drag(key, () => {
        cancel?.();
        if (!step()) return;
        cancel = repeatWhileHeld(key, 450, 70, () => {
          if (!step()) return false;
          sound("detent");
        });
      }, null, () => cancel?.());
      key.addEventListener("click", e => {
        if (!e.detail) step();
      });
    }
    el.kit = { get value() { return value; }, set };
    set(Number(el.dataset.value), { quiet: true });
  }

  function meter(m) {
    const n = +m.dataset.segs || 12;
    m.innerHTML = Array.from({ length: n }, (_, i) => `<i class="${i >= n - 1 ? "peak" : i >= n * 0.7 ? "warn" : ""}"></i>`).join("");
    m.setAttribute("role", "meter");
    m.setAttribute("aria-valuemin", 0);
    m.setAttribute("aria-valuemax", 100);
    const segments = $$("i", m);
    m.kit = {
      set(level) {
        const v = clamp(level, 0, 1);
        m.setAttribute("aria-valuenow", Math.round(v * 100));
        segments.forEach((segment, i) => segment.classList.toggle("on", i < Math.round(v * n)));
      },
    };
    const live = m.hasAttribute("data-live");
    m.kit.set(+(m.dataset.level ?? (live ? 0.5 : 0)));
    if (live) {
      let level = 0.4;
      const timer = setInterval(() => {
        if (!m.isConnected) return clearInterval(timer);
        if (reduced.matches) return;
        const gain = +(m.dataset.gain ?? 1);
        level = clamp(level * 0.82 + Math.random() * 0.34 * gain, 0, 1);
        m.kit.set(level * gain);
      }, 70);
    }
  }

  const digits = Array.from("0123456789", digit => `<b>${digit}</b>`).join("");

  function drums(d) {
    const n = Math.max(0, Math.trunc(+d.dataset.drums));
    d.innerHTML = `<span class="wheel"><span class="reel">${digits}</span></span>`.repeat(n);
    const reels = $$(".reel", d);
    const limit = 10 ** n;
    let v;
    function set(x) {
      v = ((Math.trunc(x) % limit) + limit) % limit;
      const text = String(v).padStart(n, "0");
      d.setAttribute("aria-label", text);
      reels.forEach((reel, i) => reel.style.setProperty("--d", text[i]));
    }
    d.setAttribute("role", "img");
    set(+(d.dataset.value ?? 0));
    d.kit = { get value() { return v; }, set };
  }

  function lid(wrap) {
    const panel = wrap.querySelector(".lid");
    const face = wrap.querySelector(".face");
    let opener = null;
    const set = (open) => {
      if (open) opener = document.activeElement;
      wrap.classList.toggle("open", open);
      panel.classList.toggle("open", open);
      panel.inert = !open;
      panel.setAttribute("aria-hidden", !open);
      if (face) face.inert = open;
      sound("lid", { open });
      if (open) panel.querySelector("button:enabled:not([tabindex='-1']), [tabindex='0']")?.focus();
      else opener?.focus?.();
    };
    panel.setAttribute("aria-modal", "true");
    panel.inert = true;
    panel.setAttribute("aria-hidden", "true");
    $$("[data-lid-open]", wrap).forEach((b) => b.addEventListener("click", () => set(true)));
    $$("[data-lid-close]", wrap).forEach((b) => b.addEventListener("click", () => set(false)));
    panel.addEventListener("keydown", (e) => {
      if (!panel.classList.contains("open")) return;
      if (e.key === "Escape") return set(false);
      if (e.key !== "Tab") return;
      const f = $$("button:not([tabindex='-1']), [tabindex='0'], input", panel).filter((x) => !x.disabled);
      if (!f.length) return;
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f.at(-1).focus(); }
      else if (!e.shiftKey && document.activeElement === f.at(-1)) { e.preventDefault(); f[0].focus(); }
    });
  }

  function glist(listbox) {
    listbox.setAttribute("role", "listbox");
    const rows = () => $$("li", listbox);
    function sync() {
      const options = rows();
      const current = options.find(li => li.classList.contains("cur")) ?? options[0];
      for (const li of options) {
        li.setAttribute("role", "option");
        li.setAttribute("aria-selected", li.classList.contains("cur"));
        li.tabIndex = li === current ? 0 : -1;
      }
    }
    const pick = li => {
      if (!li) return;
      rows().forEach((x) => x.classList.toggle("cur", x === li));
      sync();
      li.focus();
      sound("detent");
      emit(listbox, "pick", li);
    };
    listbox.addEventListener("click", (e) => pick(e.target.closest("li")));
    listbox.addEventListener("keydown", (e) => {
      const list = rows(), i = list.indexOf(document.activeElement);
      if (i < 0) return;
      const next = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: list.length - 1 }[e.key];
      if (next === undefined) return;
      e.preventDefault();
      pick(list[clamp(next, 0, list.length - 1)]);
    });
    new MutationObserver(sync).observe(listbox, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
    sync();
  }

  function stick(el) {
    const cap = el.querySelector(".cap");
    const radius = 16;
    const directions = { n: [0, -1], s: [0, 1], w: [-1, 0], e: [1, 0] };
    const keys = { ArrowUp: "n", ArrowDown: "s", ArrowLeft: "w", ArrowRight: "e" };
    const lights = {};
    for (const dir in directions) lights[dir] = el.querySelector(`.dir.${dir}`);
    let current, cancel, startX, startY, moved;

    function place(x, y) {
      el.style.setProperty("--x", `${x}px`);
      el.style.setProperty("--y", `${y}px`);
      el.style.setProperty("--d", `${Math.hypot(x, y) / 6}px`);
    }

    function nudge(dir) {
      if (lights[dir]) flash(lights[dir], "on", 140);
      emit(el, "nudge", dir);
    }

    function enter(dir) {
      if (dir === current) return;
      cancel?.();
      lights[current]?.classList.remove("hold");
      current = dir;
      if (!dir) return;
      lights[dir]?.classList.add("hold");
      sound("detent", { pitch: 1.1 });
      nudge(dir);
      cancel = repeatWhileHeld(el, 420, 140, () => nudge(dir));
    }

    function center() {
      el.classList.remove("held");
      place(0, 0);
      if (current) sound("release");
      enter(null);
    }

    function push() {
      flash(cap, "pushed", 120);
      sound("press");
      emit(el, "push", null);
    }

    drag(cap, e => {
      el.classList.add("held");
      startX = e.clientX;
      startY = e.clientY;
      moved = false;
    }, e => {
      const x = e.clientX - startX;
      const y = e.clientY - startY;
      const distance = Math.hypot(x, y);
      if (distance > 4) moved = true;
      const scale = distance > radius ? radius / distance : 1;
      place(x * scale, y * scale);
      if (distance < radius * 0.6) enter(null);
      else if (Math.abs(x) > Math.abs(y)) enter(x > 0 ? "e" : "w");
      else enter(y > 0 ? "s" : "n");
    }, released => {
      center();
      if (released && !moved) push();
    });

    cap.addEventListener("blur", center);
    cap.addEventListener("keydown", e => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        if (!e.repeat) push();
        return;
      }
      const dir = keys[e.key];
      if (!dir) return;
      e.preventDefault();
      const [x, y] = directions[dir];
      place(x * radius, y * radius);
      if (!e.repeat) sound("detent", { pitch: 1.1 });
      nudge(dir);
    });
    cap.addEventListener("keyup", e => {
      if (!keys[e.key]) return;
      place(0, 0);
      sound("release");
    });
  }

  function mute(key) {
    if (!window.kitSound) {
      key.disabled = true;
      return;
    }
    function sync(button) {
      button.setAttribute("aria-pressed", !kitSound.on);
      button.classList.toggle("hot", !kitSound.on);
    }
    sync(key);
    key.addEventListener("click", () => {
      kitSound.on = !kitSound.on;
      $$("[data-mute]").forEach(sync);
    });
  }

  function latch(key) {
    const cls = key.hasAttribute("data-hot") ? "hot" : "on";
    function set(active) {
      key.classList.toggle(cls, active);
      key.setAttribute("aria-pressed", active);
    }
    key.kit = { get value() { return key.classList.contains(cls); }, set };
    set(key.hasAttribute("aria-pressed") ? key.getAttribute("aria-pressed") === "true" : key.classList.contains(cls));
    key.addEventListener("click", () => {
      set(!key.classList.contains(cls));
      if (key.matches(".rocker, .lever")) sound("slide");
    });
  }

  function acknowledge(key, duration = 1600) {
    flash(key, "ack", duration);
    setTimeout(() => sound("relay"), 60);
  }

  async function copy(key, text) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      key.classList.remove("ack");
      flash(key, "hot", 180);
      sound("refuse");
      return false;
    }
    key.classList.remove("hot");
    acknowledge(key);
    return true;
  }

  function latchPad(pad, i) {
    if (!pad.hasAttribute("aria-label")) pad.setAttribute("aria-label", `pad ${i + 1}`);
    const states = ["false", "true", "mixed"];
    let state = pad.classList.contains("lit") ? 1 : pad.classList.contains("dim") ? 2 : 0;
    pad.setAttribute("aria-pressed", states[state]);
    pad.addEventListener("click", () => {
      state = (state + 1) % states.length;
      pad.classList.toggle("lit", state === 1);
      pad.classList.toggle("dim", state === 2);
      pad.setAttribute("aria-pressed", states[state]);
      sound("pad", { velocity: 0.6 });
    });
  }

  // Play on contact for latency. Dispatch on click for keyboard support.
  function playPad(pad) {
    let velocity;
    drag(pad, (e) => {
      const r = pad.getBoundingClientRect();
      velocity = 1 - 1.1 * Math.abs((e.clientY - r.top) / r.height - 0.5);
      pad.classList.add("hit");
      pad.style.filter = `brightness(${0.75 + velocity * 0.4})`;
      sound("pad", { velocity });
    }, null, () => {
      pad.classList.remove("hit");
      pad.style.filter = "";
    });
    pad.addEventListener("click", (e) => {
      if (!e.detail) {
        velocity = 0.8;
        sound("pad", { velocity });
        flash(pad, "hit", 120);
      }
      emit(pad, "hit", velocity, true);
    });
  }

  const messages = new WeakMap();
  function message(line, text, error = false) {
    const state = messages.get(line) ?? { rest: [...line.childNodes] };
    clearTimeout(state.timer);
    line.textContent = text;
    line.classList.toggle("err", error);
    sound(error ? "refuse" : "relay");
    state.timer = setTimeout(() => {
      line.replaceChildren(...state.rest);
      line.classList.remove("err");
      messages.delete(line);
    }, 2200);
    messages.set(line, state);
  }

  function hints(hint) {
    const frame = hint.closest(".chassis") ?? document;
    const rest = [...hint.childNodes];
    let current;
    function show(target) {
      const control = target?.closest?.("[data-hint]");
      const next = frame.contains(control) ? control : null;
      if (next === current) return;
      current = next;
      if (current) hint.textContent = current.dataset.hint;
      else hint.replaceChildren(...rest);
    }
    frame.addEventListener("pointerover", e => show(e.target));
    frame.addEventListener("pointerleave", () => show(null));
    frame.addEventListener("focusin", e => show(e.target));
    frame.addEventListener("focusout", e => show(e.relatedTarget));
  }

  window.addEventListener("blur", () => {
    $$("[data-keybed]").forEach(bed => bed.kit?.release());
    $$("[data-shuttle]").forEach(el => el.kit?.stop());
  });

  const parts = {
    "[data-mute]": mute,
    "[data-radio], [data-switch]": radios,
    "[data-toggle], [data-hot]": latch,
    "[data-copy-link]": key => key.addEventListener("click", () => {
      copy(key, new URL(key.dataset.copyLink, location.href).href);
    }),
    "[data-ack]": key => key.addEventListener("click", () => acknowledge(key)),
    "[data-hot-flash]": key => key.addEventListener("click", () => flash(key, "hot", 180)),
    "[data-grid]": key => key.addEventListener("click", () => {
      key.setAttribute("aria-pressed", document.documentElement.classList.toggle("show-grid"));
    }),
    "[data-keybed]": keybed,
    "[data-shuttle]": shuttle,
    "[data-transport]": transport,
    "[data-knob]": knob,
    "[data-fader], [data-touch]": slider,
    "[data-pads] .pad": latchPad,
    "[data-play] .pad": playPad,
    "[data-drums]": drums,
    "[data-stepper]": stepper,
    "[data-meter]": meter,
    "[data-stick]": stick,
    "[data-lid]": lid,
    "[data-glist]": glist,
    "[data-msg]": key => key.addEventListener("click", () => {
      message(document.getElementById(key.dataset.msg), key.dataset.text, key.hasAttribute("data-err"));
    }),
    ".hintbar .hint": hints,
  };

  const initialized = new WeakMap();
  function init(root = document) {
    for (const [selector, setup] of Object.entries(parts)) {
      $$(selector, root).forEach((el, i) => {
        const wired = initialized.get(el) ?? new Set();
        if (wired.has(setup)) return;
        setup(el, i);
        wired.add(setup);
        initialized.set(el, wired);
      });
    }
  }

  window.kit = { init, acknowledge, copy, message, noteName };
  init();
})();
