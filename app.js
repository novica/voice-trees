"use strict";

const W = 2100, H = 1500;
const N_BINS = 450, TIERS = 4, HALF_WIDTH = 0.42, TREE_BASE = 0.25;
const GREENS = ["#90EE90", "#3CB371", "#2E8B57", "#31a354", "#74c476", "#c7e9c0"];
const ORNAMENTS = ["#d7263d", "#f4c430", "#e0e0ff", "#ff7f11"];
const INK = "#0b1d3a";
const FONT = '"Noto Serif Display", Georgia, serif';
const BACKGROUNDS = {
  night: {
    sky: INK, snow: "rgba(255,255,255,0.6)", ground: "#eef3fb",
    title: "#ffd23f", label: INK, quote: "#8b1e2d", subtitle: "#5a6b85",
    empty: "rgba(255,255,255,0.75)",
  },
  "winter-dawn": {
    sky: ["#a9d8f2", "#f7d9b5"], snow: "rgba(255,255,255,0.7)", ground: "#f6f7ed",
    title: "#183653", label: "#183653", quote: "#8b1e2d", subtitle: "#52657a",
    empty: "rgba(24,54,83,0.75)",
  },
  aurora: {
    sky: ["#081b3a", "#25345d"], snow: "rgba(255,255,255,0.6)", ground: "#eef3fb",
    title: "#ffd23f", label: INK, quote: "#8b1e2d", subtitle: "#5a6b85",
    empty: "rgba(255,255,255,0.75)",
  },
  "snowy-day": {
    sky: ["#d9efff", "#9fc9e8"], snow: "rgba(255,255,255,0.85)", ground: "#ffffff",
    title: "#183653", label: "#183653", quote: "#8b1e2d", subtitle: "#52657a",
    empty: "rgba(24,54,83,0.75)",
  },
};

const canvas = document.getElementById("card");
const ctx = canvas.getContext("2d");
// Macedonian letter forms (italic г, д, п, т) for Cyrillic; Latin text is unaffected
if ("lang" in ctx) ctx.lang = "mk";
const titleInput = document.getElementById("title");
const subtitleInput = document.getElementById("subtitle");
const shapedInput = document.getElementById("shaped");
const backgroundInput = document.getElementById("background");
const treesBox = document.getElementById("trees");

// Each tree: { label, text, bins ({ lo, hi } | null), el (row element) }
const trees = [];

// Seeded PRNG so snow and ornaments don't jump around on every redraw
function rng(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// AudioBuffer -> per-bin min/max of the waveform, scaled so the loudest sample is 1
function waveBins(buffer) {
  const n = buffer.length;
  const s = new Float32Array(n);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const d = buffer.getChannelData(c);
    for (let i = 0; i < n; i++) s[i] += d[i] / buffer.numberOfChannels;
  }
  let mean = 0;
  for (let i = 0; i < n; i++) mean += s[i];
  mean /= n; // recordings can carry a DC offset

  const lo = new Float32Array(N_BINS), hi = new Float32Array(N_BINS);
  let peak = 0;
  for (let b = 0; b < N_BINS; b++) {
    const from = Math.floor((b * n) / N_BINS), to = Math.max(from + 1, Math.floor(((b + 1) * n) / N_BINS));
    let l = Infinity, h = -Infinity;
    for (let i = from; i < to && i < n; i++) {
      const v = s[i] - mean;
      if (v < l) l = v;
      if (v > h) h = v;
    }
    lo[b] = l;
    hi[b] = h;
    peak = Math.max(peak, -l, h);
  }
  for (let b = 0; b < N_BINS; b++) {
    lo[b] /= peak || 1;
    hi[b] /= peak || 1;
  }
  return { lo, hi };
}

// Branch extents (in tree half-widths, left negative) for each bin.
// shaped = false: the waveform as recorded.
// shaped = true: symmetric loudness, lifted and fitted into a fir silhouette.
function branches(bins, shaped) {
  if (!shaped) {
    return { left: Array.from(bins.lo, (v) => v * HALF_WIDTH), right: Array.from(bins.hi, (v) => v * HALF_WIDTH) };
  }
  const env = Array.from(bins.lo, (l, b) => (bins.hi[b] - l) / 2);
  // Normalise by the 99th percentile so one loud click doesn't flatten the rest
  const sorted = [...env].sort((a, b) => a - b);
  const q = sorted[Math.floor(0.99 * (sorted.length - 1))] || 1;
  const right = env.map((e, b) => treeWidth((b + 0.5) / N_BINS) * (0.25 + 0.75 * Math.sqrt(Math.min(e / q, 1))));
  return { left: right.map((w) => -w), right };
}

// Silhouette: widens from top to bottom, with a sawtooth per tier
function treeWidth(p) {
  return HALF_WIDTH * (0.1 + 0.9 * p) * (0.45 + 0.55 * ((p * TIERS) % 1));
}

function wrap(text, maxWidth) {
  const words = text.split(/\s+/).filter(Boolean);
  const lines = [];
  let line = "";
  for (const w of words) {
    const next = line ? line + " " + w : w;
    if (ctx.measureText(next).width > maxWidth && line) {
      lines.push(line);
      line = w;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function drawStar(cx, cy, r) {
  ctx.beginPath();
  for (let k = 0; k < 10; k++) {
    const a = -Math.PI / 2 + (k * Math.PI) / 5;
    const rr = k % 2 ? r * 0.42 : r;
    ctx.lineTo(cx + rr * Math.cos(a), cy + rr * Math.sin(a));
  }
  ctx.closePath();
  ctx.fill();
}

function draw() {
  const grown = trees.filter((t) => t.bins);
  const n = grown.length;
  const slots = Math.max(n, 3);
  const xr = [0.4, slots + 0.6], yr = [-0.5, 1.75];
  const X = (x) => ((x - xr[0]) / (xr[1] - xr[0])) * W;
  const Y = (y) => H - ((y - yr[0]) / (yr[1] - yr[0])) * H;
  const unitX = W / (xr[1] - xr[0]);
  const centre = grown.map((_, i) => i + 1 + (slots - n) / 2);
  const rand = rng(2026);
  const background = BACKGROUNDS[backgroundInput.value];

  // Sky and snowfall
  if (background.sky instanceof Array) {
    const gradient = ctx.createLinearGradient(0, 0, 0, H);
    gradient.addColorStop(0, background.sky[0]);
    gradient.addColorStop(1, background.sky[1]);
    ctx.fillStyle = gradient;
  } else {
    ctx.fillStyle = background.sky;
  }
  ctx.fillRect(0, 0, W, H);
  if (backgroundInput.value === "winter-dawn") {
    const glow = ctx.createRadialGradient(W / 2, H * 0.53, 10, W / 2, H * 0.53, W * 0.48);
    glow.addColorStop(0, "rgba(255,228,175,0.65)");
    glow.addColorStop(1, "rgba(255,228,175,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);
  } else if (backgroundInput.value === "aurora") {
    for (const [x, color] of [[W * 0.32, "rgba(50,220,165,0.28)"], [W * 0.68, "rgba(170,105,240,0.25)"]]) {
      const glow = ctx.createRadialGradient(x, H * 0.25, 10, x, H * 0.25, W * 0.35);
      glow.addColorStop(0, color);
      glow.addColorStop(1, "rgba(20,80,130,0)");
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, W, H);
    }
  }
  ctx.fillStyle = background.snow;
  for (let i = 0; i < 500; i++) {
    const r = 1.5 + 9 * Math.min(-Math.log(1 - rand()) / 3, 1);
    ctx.beginPath();
    ctx.arc(rand() * W, rand() * H, r, 0, 2 * Math.PI);
    ctx.fill();
  }

  // Trunks
  ctx.fillStyle = "#6b4226";
  for (const c of centre) {
    ctx.fillRect(X(c - 0.035), Y(TREE_BASE), X(c + 0.035) - X(c - 0.035), Y(0.1) - Y(TREE_BASE));
  }

  // Snowy ground
  ctx.fillStyle = background.ground;
  ctx.beginPath();
  for (let k = 0; k <= 200; k++) {
    const x = xr[0] + ((xr[1] - xr[0]) * k) / 200;
    ctx.lineTo(X(x), Y(0.13 + 0.03 * Math.sin(x * 3.1) + 0.02 * Math.sin(x * 7.3)));
  }
  ctx.lineTo(W, H);
  ctx.lineTo(0, H);
  ctx.closePath();
  ctx.fill();

  // Trees, ornaments and stars
  const binH = Y(0) - Y(1 / N_BINS);
  grown.forEach((t, i) => {
    const c = centre[i];
    const { left, right } = branches(t.bins, shapedInput.checked);

    ctx.fillStyle = GREENS[trees.indexOf(t) % GREENS.length];
    left.forEach((l, b) => {
      const y = Y(TREE_BASE + 1 - (b + 0.5) / N_BINS);
      ctx.fillRect(X(c + l), y - binH / 2, Math.max((right[b] - l) * unitX, 1), binH + 0.6);
    });

    // Ornaments on the loudest moment of each stretch of the tree, at the tips
    const zones = 9, first = Math.floor(0.12 * N_BINS), last = Math.floor(0.97 * N_BINS);
    for (let z = 0; z < zones; z++) {
      const from = first + Math.floor(((last - first) * z) / zones);
      const to = first + Math.floor(((last - first) * (z + 1)) / zones);
      let best = from;
      for (let b = from; b < to; b++) if (right[b] - left[b] > right[best] - left[best]) best = b;
      const x = c + (z % 2 ? right[best] : left[best]) * 0.97;
      const y = TREE_BASE + 1 - (best + 0.5) / N_BINS;
      ctx.fillStyle = ORNAMENTS[Math.floor(rand() * ORNAMENTS.length)];
      ctx.strokeStyle = "white";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(X(x), Y(y), 13, 0, 2 * Math.PI);
      ctx.fill();
      ctx.stroke();
    }

    ctx.fillStyle = "#ffd23f";
    drawStar(X(c), Y(TREE_BASE + 1.04), 0.07 * unitX * 0.85);
  });

  // Text
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = background.title;
  ctx.font = `700 150px ${FONT}`;
  ctx.fillText(titleInput.value, W / 2, Y(1.58), W * 0.94);

  grown.forEach((t, i) => {
    const x = X(centre[i]);
    ctx.fillStyle = background.label;
    ctx.font = `400 64px ${FONT}`;
    ctx.fillText(t.label, x, Y(0.0), unitX * 0.95);

    if (t.text.trim()) {
      ctx.fillStyle = background.quote;
      ctx.font = `italic 400 44px ${FONT}`;
      const lines = wrap(`“${t.text.trim()}”`, unitX * 0.92);
      lines.forEach((line, k) => ctx.fillText(line, x, Y(-0.12) + k * 50, unitX * 0.95));
    }
  });

  ctx.fillStyle = background.subtitle;
  ctx.font = `italic 400 44px ${FONT}`;
  ctx.fillText(subtitleInput.value, W / 2, Y(-0.43), W * 0.94);

  if (!n) {
    ctx.fillStyle = background.empty;
    ctx.font = `italic 400 56px ${FONT}`;
    ctx.fillText("Record a voice to grow a tree", W / 2, Y(0.8));
  }
}

let audioCtx;
async function decode(arrayBuffer) {
  audioCtx ??= new AudioContext();
  return audioCtx.decodeAudioData(arrayBuffer);
}

function addTree(label = "") {
  const el = document.getElementById("tree-row").content.firstElementChild.cloneNode(true);
  const tree = { label, text: "", bins: null, el };
  trees.push(tree);
  treesBox.appendChild(el);

  const status = el.querySelector(".status");
  const labelInput = el.querySelector(".label");
  labelInput.value = label;
  labelInput.addEventListener("input", () => { tree.label = labelInput.value; draw(); });
  const textInput = el.querySelector(".text");
  textInput.addEventListener("input", () => { tree.text = textInput.value; draw(); });

  async function useAudio(arrayBuffer, source) {
    try {
      const buffer = await decode(arrayBuffer);
      tree.bins = waveBins(buffer);
      status.textContent = `${source}, ${buffer.duration.toFixed(1)} s.`;
      draw();
    } catch (err) {
      status.textContent = `Could not read that audio: ${err.message}`;
    }
  }

  el.querySelector("input[type=file]").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    if (file) await useAudio(await file.arrayBuffer(), file.name);
  });

  const recordBtn = el.querySelector(".record");
  let recorder = null;
  recordBtn.addEventListener("click", async () => {
    if (recorder) {
      recorder.stop();
      return;
    }
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      status.textContent = `Microphone not available: ${err.message}`;
      return;
    }
    const chunks = [];
    recorder = new MediaRecorder(stream);
    recorder.ondataavailable = (e) => chunks.push(e.data);
    recorder.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      recorder = null;
      recordBtn.textContent = "Record";
      recordBtn.classList.remove("rec");
      const blob = new Blob(chunks, { type: chunks[0]?.type });
      await useAudio(await blob.arrayBuffer(), "Recorded");
    };
    recorder.start();
    recordBtn.textContent = "Stop";
    recordBtn.classList.add("rec");
    status.textContent = "Recording… press Stop when done.";
  });

  el.querySelector(".remove").addEventListener("click", () => {
    if (recorder) recorder.stop();
    trees.splice(trees.indexOf(tree), 1);
    el.remove();
    draw();
  });
}

document.getElementById("add").addEventListener("click", () => addTree());
titleInput.addEventListener("input", draw);
subtitleInput.addEventListener("input", draw);
shapedInput.addEventListener("change", draw);
backgroundInput.addEventListener("change", draw);
document.getElementById("download").addEventListener("click", () => {
  canvas.toBlob((blob) => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "voice-tree-card.png";
    a.click();
    URL.revokeObjectURL(a.href);
  });
});

addTree("Mom");
// Draw now, and again once the web font has arrived
draw();
Promise.all([
  document.fonts.load(`700 150px "Noto Serif Display"`, "Среќни гласови"),
  document.fonts.load(`italic 400 44px "Noto Serif Display"`, "Среќни гласови"),
  document.fonts.load(`400 64px "Noto Serif Display"`, "Среќни гласови"),
]).then(draw, () => {});
