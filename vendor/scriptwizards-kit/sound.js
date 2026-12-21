window.kitSound = (() => {
  const KEY = "kit:sound";
  let on = true;
  try {
    on = localStorage.getItem(KEY) !== "off";
  } catch {}
  let ctx, bus, lastFriction = -Infinity;

  function ready() {
    if (!on || !window.AudioContext) return false;
    if (!ctx) {
      const act = navigator.userActivation;
      if (act && !act.hasBeenActive) return false;
      ctx = new AudioContext();
      bus = ctx.createGain();
      bus.gain.value = 0.7;
      const shelf = ctx.createBiquadFilter();
      shelf.type = "highshelf";
      shelf.frequency.value = 7000;
      shelf.gain.value = -6;
      bus.connect(shelf).connect(ctx.destination);
    }
    return true;
  }

  function envelope(output, at, gain, attack, decay) {
    const node = output.context.createGain();
    node.gain.setValueAtTime(0.0001, at);
    node.gain.linearRampToValueAtTime(gain, at + attack);
    node.gain.exponentialRampToValueAtTime(0.0001, at + attack + decay);
    node.connect(output);
    return node;
  }

  const buffers = new WeakMap();
  function whiteNoise(context) {
    if (buffers.has(context)) return buffers.get(context);
    const buffer = context.createBuffer(1, context.sampleRate, context.sampleRate);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    buffers.set(context, buffer);
    return buffer;
  }

  function noise(output, at, { freq, q = 1, type = "bandpass", gain, attack = 0.0005, decay }) {
    const source = output.context.createBufferSource();
    source.buffer = whiteNoise(output.context);
    const filter = output.context.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    filter.Q.value = q;
    const level = envelope(output, at, gain, attack, decay);
    source.connect(filter).connect(level);
    const duration = attack + decay + 0.02;
    source.start(at, Math.random() * (1 - duration), duration);
    return level;
  }

  function tone(output, at, { freq, to = freq, cutoff, gain, attack = 0.001, decay, glide = decay, type = "sine" }) {
    const oscillator = output.context.createOscillator();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(freq, at);
    oscillator.frequency.exponentialRampToValueAtTime(to, at + attack + glide);
    const level = envelope(output, at, gain, attack, decay);
    if (cutoff) {
      const filter = output.context.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = cutoff;
      filter.Q.value = 0.8;
      oscillator.connect(filter).connect(level);
    } else oscillator.connect(level);
    oscillator.start(at);
    oscillator.stop(at + attack + decay + 0.02);
  }

  const jitter = (x, amt = 0.06) => x * (1 + (Math.random() * 2 - 1) * amt);

  const sounding = new Set();
  function note(midi) {
    if (!ready()) return;
    if (ctx.state !== "running") ctx.resume();
    const at = ctx.currentTime;
    const frequency = 440 * 2 ** ((midi - 69) / 12);
    const damper = ctx.createGain();
    damper.connect(bus);
    const partials = [];
    for (const [ratio, gain, decay] of [[1, .16, 5], [2, .038, 1.7], [3.01, .022, .6]]) {
      if (frequency * ratio >= ctx.sampleRate / 2) continue;
      const oscillator = ctx.createOscillator();
      oscillator.frequency.value = frequency * ratio;
      oscillator.connect(envelope(damper, at, gain, .006, decay));
      oscillator.start(at);
      oscillator.stop(at + decay + .02);
      partials.push(oscillator);
    }
    function stop() {
      if (!sounding.delete(stop)) return;
      damper.gain.setTargetAtTime(0, ctx.currentTime, .035);
      for (const partial of partials) partial.stop(ctx.currentTime + .18);
    }
    sounding.add(stop);
    partials[0].onended = () => sounding.delete(stop);
    return stop;
  }

  const voices = {
    press(at) {
      noise(bus, at, { freq: jitter(3800), q: 1.4, gain: 0.22, decay: 0.006 });
      tone(bus, at, { freq: jitter(210), to: 140, gain: 0.12, decay: 0.03 });
    },
    release(at) { noise(bus, at, { freq: jitter(5200), q: 2, gain: 0.07, decay: 0.004 }); },
    detent(at, { pitch = 1 } = {}) {
      noise(bus, at, { freq: jitter(6200 * pitch, 0.03), q: 3, gain: 0.1, decay: 0.0025 });
      noise(bus, at, { freq: 1400 * pitch, q: 9, gain: 0.03, decay: 0.012 });
    },
    slide(at) {
      noise(bus, at, { freq: 2200, q: 0.8, gain: 0.05, attack: 0.01, decay: 0.03 });
      voices.press(at + 0.04);
    },
    pad(at, { velocity = 0.8 } = {}) {
      noise(bus, at, { freq: 500 + velocity * 900, type: "lowpass", q: 0.7, gain: 0.35 * velocity, decay: 0.05 });
      tone(bus, at, { freq: jitter(95), to: 70, gain: 0.22 * velocity, decay: 0.07 });
    },
    relay(at) {
      noise(bus, at, { freq: 4400, q: 4, gain: 0.12, decay: 0.003 });
      noise(bus, at + 0.035, { freq: 3600, q: 4, gain: 0.09, decay: 0.003 });
    },
    lid(at, { open = true } = {}) {
      tone(bus, at, { freq: open ? 85 : 70, to: 50, gain: 0.25, decay: 0.12 });
      noise(bus, at, { freq: 380, type: "lowpass", gain: 0.25, decay: 0.08 });
      noise(bus, at + 0.09, { freq: 3000, q: 3, gain: 0.08, decay: 0.004 });
    },
    friction(at) { noise(bus, at, { freq: jitter(1300, 0.2), q: 1.2, gain: 0.025, attack: 0.004, decay: 0.03 }); },
    feed(at) {
      tone(bus, at, { type: "square", freq: jitter(150, 0.03), cutoff: 1400, gain: 0.07, decay: 0.014 });
      noise(bus, at, { freq: jitter(2400, 0.05), q: 1.6, gain: 0.022, decay: 0.006 });
      tone(bus, at, { freq: 62, to: 55, gain: 0.05, decay: 0.018 });
    },
    cut(at) {
      tone(bus, at, { freq: 110, to: 70, gain: 0.12, decay: 0.06, type: "triangle" });
      noise(bus, at + 0.03, { freq: 1600, q: 0.9, gain: 0.06, attack: 0.004, decay: 0.05 });
      noise(bus, at + 0.09, { freq: 4000, q: 3, gain: 0.05, decay: 0.003 });
    },
    refuse(at) {
      tone(bus, at, { freq: 120, to: 90, gain: 0.14, decay: 0.05, type: "triangle" });
      noise(bus, at, { freq: 900, q: 1, gain: 0.08, decay: 0.02 });
    },
  };

  return {
    tone,
    noise,
    note,
    get on() { return on; },
    set on(v) {
      on = v;
      if (!on) for (const stop of sounding) stop();
      try { localStorage.setItem(KEY, v ? "on" : "off"); } catch {}
    },
    play(name, opts) {
      if (name === "friction") {
        const now = performance.now();
        if (now - lastFriction < 45) return;
        lastFriction = now;
      }
      if (!Object.hasOwn(voices, name) || !ready()) return;
      if (ctx.state === "running") return voices[name](ctx.currentTime + 0.002, opts);
      ctx.resume().then(() => {
        if (on) voices[name](ctx.currentTime + 0.002, opts);
      });
    },
  };
})();
