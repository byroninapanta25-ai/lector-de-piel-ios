const $ = (id) => document.getElementById(id);
const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const lerp = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
const clamp = (v) => Math.max(0, Math.min(100, Math.round(v)));
const median = (arr) => {
  if (!arr.length) return 0;
  const a = Float64Array.from(arr).sort();
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
};
const avg = (...v) => v.reduce((a, b) => a + b, 0) / v.length;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ZONES = [
  { key: "frente", name: "Frente", color: "--z1" },
  { key: "nariz", name: "Nariz", color: "--z2" },
  { key: "mejI", name: "Mejilla izq.", color: "--z3" },
  { key: "mejD", name: "Mejilla der.", color: "--z4" },
  { key: "menton", name: "Ment\xF3n", color: "--z5" }
];
const METRICS = ["shine", "red", "texture", "spots"];
const FACE_OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];
const CHEEK_D = [117, 118, 101, 36, 203, 206, 216, 207, 187, 123];
const CHEEK_I = [346, 347, 330, 266, 423, 426, 436, 427, 411, 352];
const NOSE = [168, 351, 419, 248, 281, 275, 1, 45, 51, 3, 196, 122];
const CHIN = [200, 421, 428, 396, 175, 171, 208, 201];
const BROW = [105, 66, 107, 9, 336, 296, 334], FMID = [104, 69, 108, 151, 337, 299, 333], FTOP = [103, 67, 109, 10, 338, 297, 332];
const LID_D = [7, 163, 144, 145, 153, 154, 155], LID_I = [249, 390, 373, 374, 380, 381, 382];
function eyePolys(P) {
  const mk = (ids, a, b) => {
    const ew = dist(P[a], P[b]);
    const up = ids.map((i) => ({ x: P[i].x, y: P[i].y + 0.14 * ew })), lo = ids.map((i) => ({ x: P[i].x, y: P[i].y + 0.5 * ew }));
    return up.concat(lo.reverse());
  };
  return { ojoD: mk(LID_D, 33, 133), ojoI: mk(LID_I, 263, 362) };
}
function zonePolys(P) {
  const bottom = BROW.map((b, i) => lerp(P[b], P[FMID[i]], 0.32));
  const top = FMID.map((m, i) => lerp(P[m], P[FTOP[i]], 0.45));
  const shrink = (ids, k) => {
    const pts = ids.map((i) => P[i]);
    const c = { x: avg(...pts.map((p) => p.x)), y: avg(...pts.map((p) => p.y)) };
    return pts.map((p) => lerp(c, p, k));
  };
  return {
    frente: bottom.concat(top.reverse()),
    nariz: shrink(NOSE, 0.92),
    mejI: shrink(CHEEK_I, 0.9),
    mejD: shrink(CHEEK_D, 0.9),
    menton: shrink(CHIN, 0.92)
  };
}
const EXAMPLE = {
  zones: {
    frente: { shine: 58, red: 34, texture: 41, spots: 22 },
    nariz: { shine: 71, red: 39, texture: 55, spots: 18 },
    mejI: { shine: 24, red: 46, texture: 37, spots: 31 },
    mejD: { shine: 21, red: 44, texture: 35, spots: 29 },
    menton: { shine: 33, red: 30, texture: 30, spots: 15 }
  },
  spread: {},
  frames: 8,
  quality: 91,
  stability: 94,
  ojeras: 38,
  ita: 24
};
const EXAMPLE_ANSWERS = { q1: "zonaT", q2: "aveces", q3: "medio", q4: "joven", q5: "nariz", q6: "aveces", q7: "nunca", q8: "aveces", safePreg: false, safeMed: false, safeDerm: false };
let landmarker = null, stream = null, lastTs = 0, mode = "VIDEO";
let state = { metrics: null, example: false };
const nextTs = () => {
  const t = Math.max(performance.now(), lastTs + 1);
  lastTs = t;
  return t;
};
async function setMode(m) {
  if (mode !== m && landmarker) {
    await landmarker.setOptions({ runningMode: m });
    mode = m;
  }
}
function setStatus(text, kind = "") {
  $("status").className = "status " + kind;
  $("statusText").textContent = text;
}
const store = {
  get(k, d) {
    try {
      const v = localStorage.getItem(k);
      return v ? JSON.parse(v) : d;
    } catch {
      return d;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(k, JSON.stringify(v));
      return true;
    } catch {
      return false;
    }
  }
};
const DB_STORES = ["perfiles", "analisis", "voluntarios", "fotos"];
const DB = {
  idb: null,
  mode: "indexeddb",
  cache: Object.fromEntries(DB_STORES.map((s) => [s, /* @__PURE__ */ new Map()])),
  async init() {
    try {
      this.idb = await new Promise((res, rej) => {
        const r = indexedDB.open("lectorPiel", 1);
        r.onupgradeneeded = () => {
          for (const s of DB_STORES) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s, { keyPath: "id" });
        };
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
        r.onblocked = () => rej(new Error("bloqueada"));
      });
      for (const s of DB_STORES) {
        const rows = await new Promise((res, rej) => {
          const q = this.idb.transaction(s).objectStore(s).getAll();
          q.onsuccess = () => res(q.result);
          q.onerror = () => rej(q.error);
        });
        rows.forEach((r) => this.cache[s].set(r.id, r));
      }
    } catch (e) {
      console.warn("IndexedDB no disponible; uso almacenamiento simple", e);
      this.mode = "local";
      this.idb = null;
      for (const s of DB_STORES) (store.get("lectorPiel.db." + s, []) || []).forEach((r) => this.cache[s].set(r.id, r));
    }
    this.migrate();
  },
  list(s) {
    return [...this.cache[s].values()];
  },
  get(s, id) {
    return this.cache[s].get(id);
  },
  put(s, obj) {
    this.cache[s].set(obj.id, obj);
    return this._write(s, (os) => os.put(obj));
  },
  del(s, id) {
    this.cache[s].delete(id);
    return this._write(s, (os) => os.delete(id));
  },
  clear(s) {
    this.cache[s].clear();
    return this._write(s, (os) => os.clear());
  },
  _write(s, fn) {
    if (!this.idb) return Promise.resolve(store.set("lectorPiel.db." + s, this.list(s)));
    return new Promise((res) => {
      try {
        const tx = this.idb.transaction(s, "readwrite");
        fn(tx.objectStore(s));
        tx.oncomplete = () => res(true);
        tx.onerror = () => {
          console.warn(tx.error);
          res(false);
        };
      } catch (e) {
        console.warn(e);
        res(false);
      }
    });
  },
  migrate() {
    if (store.get("lectorPiel.migrado2", false)) return;
    if (!this.cache.perfiles.size) this.put("perfiles", { id: "p_yo", nombre: "Yo", creado: Date.now() });
    const h = store.get("lectorPiel.historial", []);
    h.forEach((e, i) => this.put("analisis", { id: "a_" + e.t + "_" + i, perfil: "p_yo", t: e.t, type: e.type, photoType: e.photoType, sensible: e.sensible, scores: e.scores, quality: e.q, thumb: e.thumb }));
    const v = store.get("lectorPiel.validacion", []), ph = store.get("lectorPiel.fotos", {});
    v.forEach((e, i) => {
      const id = "v_" + Date.parse(e.t) + "_" + i;
      this.put("voluntarios", { ...e, id });
      const u = ph[e.code + "|" + e.t];
      if (u) this.put("fotos", { id, data: u });
    });
    store.set("lectorPiel.migrado2", true);
  },
  exportAll() {
    return { app: "Lector de Piel", version: 2, exportado: (/* @__PURE__ */ new Date()).toISOString(), datos: Object.fromEntries(DB_STORES.map((s) => [s, this.list(s)])) };
  },
  async importAll(j) {
    if (!j || !j.datos) throw new Error("El archivo no es una copia de Lector de Piel");
    let n = 0;
    for (const s of DB_STORES) for (const r of j.datos[s] || []) if (r && r.id) {
      await this.put(s, r);
      n++;
    }
    return n;
  }
};
const newId = (p) => p + "_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
let perfilId = store.get("lectorPiel.perfil", "p_yo");
const perfil = () => DB.get("perfiles", perfilId) || DB.list("perfiles")[0];
function showPerfil() {
  const n = perfil().nombre;
  $("profileName").textContent = n;
  $("profileAv").textContent = n.slice(0, 1).toUpperCase();
}
function setPerfil(id) {
  perfilId = id;
  store.set("lectorPiel.perfil", id);
  showPerfil();
  renderHistory();
}
function renderProfiles() {
  const list = DB.list("perfiles").sort((a, b) => a.creado - b.creado);
  $("profileList").innerHTML = list.map((p) => {
    const n = DB.list("analisis").filter((a) => a.perfil === p.id).length;
    return `<div class="prow${p.id === perfilId ? " on" : ""}"><button type="button" class="pick" data-id="${p.id}"><span class="av">${esc(p.nombre).slice(0, 1).toUpperCase()}</span><span><b>${esc(p.nombre)}</b><small>${n} an\xE1lisis</small></span></button>${list.length > 1 ? `<button type="button" class="btn link del" data-id="${p.id}">Borrar</button>` : ""}</div>`;
  }).join("");
}
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
let delArmed = null;
function goStep(n) {
  for (let i = 1; i <= 4; i++) $("step" + i).hidden = i !== n;
  [...$("stepper").children].forEach((li, i) => {
    li.className = i + 1 < n ? "done" : i + 1 === n ? "now" : "";
  });
  if (n !== 1) stopCamera();
  if (n === 3) {
    autoLocate();
    prefillAnswers();
    say("Ahora responde ocho preguntas r\xE1pidas sobre c\xF3mo sientes tu piel.");
  }
  if (n === 1) shutUp();
  if (n === 2 && !state.example) setTimeout(() => say(speechResult()), 350);
  if (n === 4 && lastDecision) setTimeout(() => say(speechRoutine(lastDecision)), 350);
  window.scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}
function showView(v, focus) {
  for (const [k, id] of [["main", "viewMain"], ["hist", "viewHist"], ["rep", "viewRep"], ["prod", "viewProd"], ["lab", "viewLab"]]) $(id).hidden = v !== k;
  document.querySelectorAll("[data-view]").forEach((b) => b.classList.toggle("on", b.dataset.view === v));
  if (v !== "main") stopCamera();
  if (v === "lab") renderLab();
  shutUp();
  if (v === "hist") {
    renderHistory();
    setTimeout(() => say(speechHistory()), 300);
  }
  if (v === "rep") renderReport();
  if (v === "prod") renderProducts(focus);
  window.scrollTo({ top: 0 });
}
function setLoad(pct, text, err) {
  const p = Math.max(0, Math.min(100, Math.round(pct)));
  $("loadBar").style.width = p + "%";
  $("loadPct").textContent = err ? "" : p + " %";
  $("loadText").textContent = text;
  $("load").className = "load" + (err ? " err" : "");
}
const embedded = (id) => {
  const el = document.getElementById(id);
  return el ? el.textContent.trim() : null;
};
const b64bytes = (b64) => {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};
let modelPromise = null;
function loadModel() {
  if (modelPromise) return modelPromise;
  setStatus("Cargando analizador\u2026", "busy");
  modelPromise = (async () => {
    if (!window.__MP) throw new Error("falta el detector de rostro");
    setLoad(10, "Preparando el analizador\u2026");
    await sleep(30);
    let wasm, loader, buf;
    if (embedded("mp-wasm")) {
      wasm = b64bytes(embedded("mp-wasm"));
      setLoad(45, "Preparando el analizador\u2026");
      await sleep(30);
      loader = b64bytes(embedded("mp-loader"));
      buf = b64bytes(embedded("mp-model"));
    } else {
      const get = async (u) => {
        const r = await fetch(u);
        if (!r.ok) throw new Error(u + " respondi\xF3 " + r.status);
        return new Uint8Array(await r.arrayBuffer());
      };
      let simd = true;
      try {
        simd = WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]));
      } catch (e) {
        simd = false;
      }
      const mpName = simd ? "vision_wasm_internal" : "vision_wasm_nosimd_internal";
      [wasm, loader, buf] = await Promise.all([get("modelos/" + mpName + ".wasm"), get("modelos/" + mpName + ".js"), get("modelos/face_landmarker.task")]);
    }
    setLoad(70, "Iniciando el detector de rostro\u2026");
    await sleep(30);
    const fileset = {
      wasmLoaderPath: URL.createObjectURL(new Blob([loader], { type: "text/javascript" })),
      wasmBinaryPath: URL.createObjectURL(new Blob([wasm], { type: "application/wasm" }))
    };
    landmarker = await window.__MP.FaceLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetBuffer: buf, delegate: "CPU" },
      runningMode: "VIDEO",
      numFaces: 1,
      outputFacialTransformationMatrixes: true,
      minFaceDetectionConfidence: 0.6,
      minTrackingConfidence: 0.6
    });
    mode = "VIDEO";
    setLoad(100, "Analizador listo");
    setTimeout(() => {
      $("load").hidden = true;
    }, 600);
    setStatus("Analizador listo", "ok");
    if (stream && !burst) showHint("Centra tu rostro en el \xF3valo");
    return landmarker;
  })();
  modelPromise.catch((e) => {
    console.error(e);
    setLoad(0, "No se pudo iniciar el analizador: " + String(e && e.message || e).slice(0, 140), true);
    setStatus("Analizador sin cargar", "err");
  });
  return modelPromise;
}
const BURST_N = 8, HOLD_MS = 500, DETECT_INTERVAL_MS = 58;
let holdStart = 0, burst = null, prevPts = null, liveN = 0, lightInfo = null, sharpInfo = 0, lastDetectMs = 0;
async function startCamera() {
  $("camNotice").hidden = true;
  $("photoError").hidden = true;
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return camFail("Este navegador no permite usar la c\xE1mara desde esta p\xE1gina. Usa Chrome o Edge, o sube una foto.");
  try {
    clearTimeout(camOffTimer);
    const live = stream && stream.getVideoTracks().some((t) => t.readyState === "live");
    if (!live) stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
    const v = $("video");
    v.srcObject = stream;
    v.hidden = false;
    await v.play();
    $("stage").style.aspectRatio = v.videoWidth + " / " + v.videoHeight;
    const ov = $("overlay");
    ov.width = v.videoWidth;
    ov.height = v.videoHeight;
    ov.hidden = false;
    $("placeholder").hidden = true;
    $("shot").hidden = true;
    $("hint").hidden = false;
    $("btnCam").hidden = true;
    $("btnShoot").hidden = false;
    holdStart = 0;
    burst = null;
    prevPts = null;
    say("Hola. Mira a la c\xE1mara y centra tu rostro en el \xF3valo. Yo te voy guiando.");
    showHint(landmarker ? "Centra tu rostro en el \xF3valo" : "Cargando el analizador\u2026");
    await setMode("VIDEO");
    requestAnimationFrame(liveLoop);
  } catch (e) {
    console.warn(e);
    camFail(e && e.name === "NotFoundError" ? "No encontramos una c\xE1mara conectada." : e && e.name === "NotAllowedError" ? "El permiso de c\xE1mara fue rechazado. Haz clic en el \xEDcono de c\xE1mara junto a la direcci\xF3n y elige \u201CPermitir\u201D." : "La c\xE1mara est\xE1 ocupada o bloqueada. Cierra otras apps que la usen (Zoom, Meet) y vuelve a intentar, o sube una foto.");
  }
}
function camFail(msg) {
  $("camNotice").hidden = false;
  $("camNoticeText").textContent = msg;
}
let camOffTimer = 0;
function releaseCamera() {
  clearTimeout(camOffTimer);
  if (stream) {
    stream.getTracks().forEach((t) => t.stop());
    stream = null;
  }
}
function stopCamera(now) {
  try {
    $("video").pause();
  } catch {
  }
  clearTimeout(camOffTimer);
  if (now) releaseCamera();
  else if (stream) camOffTimer = setTimeout(releaseCamera, 10 * 60 * 1e3);
  $("video").hidden = true;
  $("hint").hidden = true;
  $("overlay").hidden = true;
  $("burst").hidden = true;
  burst = null;
}
function showHint(msg, kind = "") {
  const h = $("hint");
  if (h.textContent !== msg) h.textContent = msg;
  h.className = "hint " + kind;
  sayHint(msg);
}
function oval(W, H) {
  const ry = 0.38 * H;
  return { cx: W / 2, cy: 0.5 * H, rx: Math.min(ry * 0.76, 0.45 * W), ry };
}
const sampleCanvas = document.createElement("canvas");
function sampleFace(src, lm, W, H) {
  const xs = [lm[234].x, lm[454].x], x0 = Math.max(0, Math.min(...xs) * W), x1 = Math.min(W, Math.max(...xs) * W);
  const y0 = Math.max(0, lm[10].y * H), y1 = Math.min(H, lm[152].y * H);
  const w = 64, h = 80;
  sampleCanvas.width = w;
  sampleCanvas.height = h;
  const c = sampleCanvas.getContext("2d", { willReadFrequently: true });
  c.drawImage(src, x0, y0, Math.max(1, x1 - x0), Math.max(1, y1 - y0), 0, 0, w, h);
  const d = c.getImageData(0, 0, w, h).data;
  const Y = new Float32Array(w * h);
  let sum = 0, clip = 0, left = 0, right = 0, nl = 0, nr = 0, rs = 0, bs = 0;
  for (let p = 0, i = 0; p < w * h; p++, i += 4) {
    const y = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
    Y[p] = y;
    const x = p % w, yy = p / w | 0;
    if (yy > h * 0.3 && yy < h * 0.75) {
      if (x > w * 0.12 && x < w * 0.4) {
        left += y;
        nl++;
      } else if (x > w * 0.6 && x < w * 0.88) {
        right += y;
        nr++;
      }
    }
    sum += y;
    if (y > 250) clip++;
    rs += d[i];
    bs += d[i + 2];
  }
  let lap = 0, lap2 = 0, n = 0;
  for (let yy = 1; yy < h - 1; yy++) for (let x = 1; x < w - 1; x++) {
    const p = yy * w + x;
    const v = Y[p - 1] + Y[p + 1] + Y[p - w] + Y[p + w] - 4 * Y[p];
    lap += v;
    lap2 += v * v;
    n++;
  }
  const mean = sum / (w * h), L = left / nl, R = right / nr;
  return { mean, clip: clip / (w * h), uneven: Math.abs(L - R) / Math.max(1, (L + R) / 2), sharp: lap2 / n - (lap / n) ** 2, warm: (rs - bs) / (w * h) };
}
function poseOf(res, lm) {
  let yaw = 0, pitch = 0, roll = 0;
  const m = res.facialTransformationMatrixes && res.facialTransformationMatrixes[0] && res.facialTransformationMatrixes[0].data;
  if (m) {
    const deg = 180 / Math.PI;
    yaw = Math.asin(Math.max(-1, Math.min(1, m[8]))) * deg;
    pitch = Math.asin(Math.max(-1, Math.min(1, m[9]))) * deg;
    roll = Math.atan2(m[1], m[0]) * deg;
  } else {
    const fw2 = Math.abs(lm[454].x - lm[234].x);
    yaw = (lm[1].x - (lm[234].x + lm[454].x) / 2) / fw2 * 120;
    roll = Math.atan2(lm[263].y - lm[33].y, lm[263].x - lm[33].x) * 180 / Math.PI;
  }
  const fw = Math.abs(lm[454].x - lm[234].x);
  const turn = (lm[1].x - (lm[234].x + lm[454].x) / 2) / fw;
  return { yaw: Math.abs(yaw), pitch: Math.abs(pitch), roll: Math.abs(roll), turn };
}
function evaluate(res, v) {
  const W = v.videoWidth, H = v.videoHeight;
  const out = { face: false, checks: {}, msg: "Centra tu rostro en el \xF3valo" };
  if (!res.faceLandmarks || !res.faceLandmarks.length) return out;
  const lm = res.faceLandmarks[0];
  out.face = true;
  out.lm = lm;
  const o = oval(W, H), P = (i) => ({ x: lm[i].x * W, y: lm[i].y * H });
  const top = P(10), chin = P(152), l = P(234), r = P(454);
  const cx = (l.x + r.x) / 2, cy = (top.y + chin.y) / 2, fh = dist(top, chin), fw = dist(l, r);
  const dx = -(cx - o.cx) / o.rx, dy = (cy - o.cy) / o.ry;
  const off = Math.hypot(dx, dy), size = fh / (2 * o.ry);
  const pose = poseOf(res, lm);
  if (liveN % 3 === 0 || !lightInfo) lightInfo = sampleFace(v, lm, W, H);
  const pts = [1, 10, 152, 234, 454, 33, 263].map(P);
  const motion = prevPts ? avg(...pts.map((p, i) => dist(p, prevPts[i]))) / fw : 1;
  prevPts = pts;
  out.motionS = out.motionS || 0;
  const L = lightInfo;
  const c = out.checks;
  c.face = { ok: true, v: "478 pts" };
  c.pos = { ok: off < 0.2, v: Math.round(off * 100) + " %" };
  c.dist = { ok: size >= 0.6 && size <= 0.95 && fw >= 170, v: Math.round(fw) + " px" };
  c.pose = { ok: pose.yaw < 10 && pose.pitch < 14 && pose.roll < 7, v: `${Math.round(Math.max(pose.yaw, pose.roll))}\xB0` };
  c.light = { ok: L.mean >= 70 && L.mean <= 215 && L.clip < 0.06, v: Math.round(L.mean) + "" };
  c.even = { ok: L.uneven < 0.2, v: Math.round(L.uneven * 100) + " %" };
  c.still = { ok: motion < 0.012 && L.sharp > 14, v: motion < 0.012 ? L.sharp > 14 ? "ok" : "borroso" : "mov." };
  if (!c.pos.ok) {
    if (off > 0.6) out.msg = "Centra tu rostro en el \xF3valo";
    else if (Math.abs(dy) >= Math.abs(dx)) out.msg = dy > 0 ? "Sube un poco el rostro" : "Baja un poco el rostro";
    else out.msg = dx > 0 ? "Mu\xE9vete un poco a tu izquierda" : "Mu\xE9vete un poco a tu derecha";
  } else if (!c.dist.ok) out.msg = size < 0.6 || fw < 170 ? "Ac\xE9rcate un poco a la c\xE1mara" : "Al\xE9jate un poco de la c\xE1mara";
  else if (!c.pose.ok) out.msg = pose.roll >= 7 ? "Endereza la cabeza (no la inclines)" : pose.yaw >= 10 ? pose.turn > 0 ? "Gira un poco la cara hacia tu derecha" : "Gira un poco la cara hacia tu izquierda" : "Mira de frente, ni arriba ni abajo";
  else if (!c.light.ok) out.msg = L.mean < 70 ? "Necesitas m\xE1s luz frente a ti" : "Demasiada luz: al\xE9jate de la ventana o del foco";
  else if (!c.even.ok) out.msg = "La luz llega de un lado: ponte de frente a la luz";
  else if (!c.still.ok) out.msg = L.sharp <= 14 ? "La imagen est\xE1 borrosa: limpia la c\xE1mara" : "Qu\xE9date quieto un momento";
  else {
    out.msg = "\xA1Perfecto! No te muevas\u2026";
    out.ok = true;
  }
  out.pose = pose;
  out.light = L;
  out.fw = fw;
  return out;
}
function renderChecks(g) {
  const keys = ["face", "pos", "dist", "pose", "light", "even", "still"];
  for (const k of keys) {
    const el = $("c-" + k), c = g.checks[k];
    el.className = "chk" + (!g.face ? k === "face" ? " bad" : "" : c ? c.ok ? " ok" : " bad" : "");
    el.querySelector(".ic").textContent = !g.face ? k === "face" ? "\u2715" : keys.indexOf(k) + 1 : c && c.ok ? "\u2713" : "!";
    el.querySelector(".v").textContent = g.face && c ? c.v : "";
  }
}
function drawOverlay(g, W, H, progress) {
  const ov = $("overlay"), ctx = ov.getContext("2d");
  ctx.clearRect(0, 0, W, H);
  const o = oval(W, H);
  ctx.save();
  ctx.fillStyle = "rgba(0,0,0,.42)";
  ctx.beginPath();
  ctx.rect(0, 0, W, H);
  ctx.ellipse(o.cx, o.cy, o.rx, o.ry, 0, 0, Math.PI * 2);
  ctx.fill("evenodd");
  ctx.restore();
  ctx.lineWidth = Math.max(2, H / 200);
  ctx.setLineDash([H / 50, H / 60]);
  ctx.strokeStyle = g.ok ? "#ffb37a" : "rgba(255,255,255,.85)";
  ctx.beginPath();
  ctx.ellipse(o.cx, o.cy, o.rx, o.ry, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  if (progress > 0) {
    ctx.strokeStyle = "#ffb37a";
    ctx.lineWidth = Math.max(4, H / 90);
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.ellipse(o.cx, o.cy, o.rx, o.ry, 0, -Math.PI / 2, -Math.PI / 2 + progress * Math.PI * 2);
    ctx.stroke();
  }
  if (!g.face) return;
  const P = g.lm.map((p) => ({ x: p.x * W, y: p.y * H }));
  ctx.lineWidth = Math.max(1.5, H / 360);
  ctx.strokeStyle = "rgba(255,255,255,.55)";
  ctx.beginPath();
  FACE_OVAL.forEach((i, k) => k ? ctx.lineTo(P[i].x, P[i].y) : ctx.moveTo(P[i].x, P[i].y));
  ctx.closePath();
  ctx.stroke();
  const polys = zonePolys(P);
  for (const z of ZONES) {
    const pts = polys[z.key], col = css(z.color);
    ctx.beginPath();
    pts.forEach((p, k) => k ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
    ctx.closePath();
    ctx.globalAlpha = 0.18;
    ctx.fillStyle = col;
    ctx.fill();
    ctx.globalAlpha = 0.95;
    ctx.strokeStyle = col;
    ctx.lineWidth = Math.max(2, H / 260);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  ctx.fillStyle = "rgba(255,255,255,.6)";
  const r = Math.max(1, H / 500);
  for (let i = 0; i < 468; i += 4) ctx.fillRect(P[i].x - r, P[i].y - r, 2 * r, 2 * r);
}
function grabFrame(v) {
  const c = document.createElement("canvas");
  const scale = Math.min(1, 1280 / Math.max(v.videoWidth, v.videoHeight));
  c.width = Math.round(v.videoWidth * scale);
  c.height = Math.round(v.videoHeight * scale);
  c.getContext("2d").drawImage(v, 0, 0, c.width, c.height);
  return c;
}
function liveLoop() {
  if (!stream) return;
  const v = $("video");
  const now = performance.now();
  if (v.readyState >= 2 && landmarker && v.videoWidth && now - lastDetectMs >= DETECT_INTERVAL_MS) {
    if (mode !== "VIDEO") {
      setMode("VIDEO").then(() => requestAnimationFrame(liveLoop));
      return;
    }
    if (burst && burst.manual) {
      requestAnimationFrame(liveLoop);
      return;
    }
    lastDetectMs = now;
    liveN++;
    try {
      const res = landmarker.detectForVideo(v, nextTs());
      const g = evaluate(res, v);
      renderChecks(g);
      let progress = 0;
      if (burst) {
        if (g.ok || g.face && g.checks.pos.ok && g.checks.pose.ok && g.checks.still.ok) {
          if (now - burst.last > 110) {
            const c = grabFrame(v);
            burst.frames.push({ canvas: c, lm: g.lm.map((p) => ({ x: p.x * c.width, y: p.y * c.height })), pose: g.pose, light: g.light, fw: g.fw * c.width / v.videoWidth });
            burst.last = now;
            burst.bad = 0;
          }
        } else if (++burst.bad > 35) {
          burst = null;
          $("burst").hidden = true;
          showHint("Te moviste: volvamos a empezar");
        }
        if (burst) {
          const n = burst.frames.length;
          progress = n / BURST_N;
          $("burstN").textContent = `${n}/${BURST_N}`;
          $("burstBar").style.width = progress * 100 + "%";
          showHint("Tomando fotos\u2026 no te muevas", "ok");
          if (n >= BURST_N) {
            finishBurst();
            drawOverlay(g, v.videoWidth, v.videoHeight, 1);
            return;
          }
        }
      } else if (g.ok) {
        if (!holdStart) holdStart = now;
        progress = Math.min(1, (now - holdStart) / HOLD_MS) * 0.15;
        showHint(g.msg, "ok");
        if (now - holdStart >= HOLD_MS) {
          burst = { frames: [], last: 0, bad: 0, manual: false };
          $("burst").hidden = false;
          $("burstText").textContent = "Tomando 8 fotos para promediar";
          say("Perfecto. Qu\xE9date quieto mientras tomo las fotos.");
        }
      } else {
        holdStart = 0;
        showHint(g.msg);
      }
      drawOverlay(g, v.videoWidth, v.videoHeight, progress);
    } catch (e) {
      console.warn("Frame omitido en detecci\xF3n en vivo:", e);
    }
  }
  requestAnimationFrame(liveLoop);
}
function shootNow() {
  const v = $("video");
  if (!v.videoWidth || !landmarker || burst) return;
  burst = { frames: [], last: 0, bad: 0, manual: true };
  $("burst").hidden = false;
  $("burstText").textContent = "Capturando r\xE1faga manual\u2026";
  showHint("Mant\xE9n la posici\xF3n\u2026", "ok");
  const take = () => {
    if (!stream || !burst || !burst.manual) return;
    try {
      const res = landmarker.detectForVideo(v, nextTs());
      if (res.faceLandmarks && res.faceLandmarks.length) {
        const c = grabFrame(v), lm = res.faceLandmarks[0];
        const g = evaluate(res, v);
        burst.frames.push({ canvas: c, lm: lm.map((p) => ({ x: p.x * c.width, y: p.y * c.height })), pose: poseOf(res, lm), light: sampleFace(v, lm, v.videoWidth, v.videoHeight), fw: Math.abs(lm[454].x - lm[234].x) * c.width });
        drawOverlay(g, v.videoWidth, v.videoHeight, burst.frames.length / BURST_N);
      }
    } catch (e) {
      console.warn("Error en toma manual:", e);
    }
    $("burstN").textContent = `${burst.frames.length}/${BURST_N}`;
    $("burstBar").style.width = burst.frames.length / BURST_N * 100 + "%";
    if (burst.frames.length >= BURST_N || ++burst.bad > 28) finishBurst();
    else setTimeout(take, 115);
  };
  take();
}
async function finishBurst() {
  const frames = burst ? burst.frames : [];
  burst = null;
  if (!frames.length) {
    showHint("No encontramos tu rostro; intenta de nuevo");
    return;
  }
  const best = frames.reduce((a, f) => f.light.sharp > a.light.sharp ? f : a, frames[0]);
  stopCamera();
  showShot(best.canvas);
  $("burst").hidden = true;
  setStatus("Analizando " + frames.length + " fotos\u2026", "busy");
  await sleep(30);
  try {
    runAnalysis(frames, best);
  } catch (e) {
    console.error(e);
    showPhotoError("Fall\xF3 el an\xE1lisis. Intenta otra vez.");
    resetCapture();
  }
  setStatus("Analizador listo", "ok");
}
async function fromFile(f) {
  try {
    const bmp = await (async () => {
      try {
        return await createImageBitmap(f, { imageOrientation: "from-image" });
      } catch (e) {
      }
      try {
        return await createImageBitmap(f);
      } catch (e) {
      }
      const u = URL.createObjectURL(f);
      try {
        const im = new Image();
        im.src = u;
        await im.decode();
        return im;
      } finally {
        setTimeout(() => URL.revokeObjectURL(u), 1e3);
      }
    })();
    const scale = Math.min(1, 1280 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * scale);
    c.height = Math.round(bmp.height * scale);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    stopCamera();
    showShot(c);
    if (!landmarker) {
      setStatus("Terminando de cargar el analizador\u2026", "busy");
      try {
        await loadModel();
      } catch {
        showPhotoError("El analizador no carg\xF3. Mira el aviso arriba.");
        return;
      }
    }
    await setMode("IMAGE");
    const res = landmarker.detect(c);
    if (!res.faceLandmarks || !res.faceLandmarks.length) {
      resetCapture();
      showPhotoError("No encontramos un rostro. Prueba con m\xE1s luz y mirando de frente.");
      return;
    }
    const lm0 = res.faceLandmarks[0];
    const frame = { canvas: c, lm: lm0.map((p) => ({ x: p.x * c.width, y: p.y * c.height })), pose: poseOf(res, lm0), light: sampleFace(c, lm0, c.width, c.height), fw: Math.abs(lm0[454].x - lm0[234].x) * c.width };
    if (frame.fw < 120) {
      resetCapture();
      showPhotoError("El rostro se ve muy peque\xF1o. Usa una foto m\xE1s cercana.");
      return;
    }
    if (frame.pose.yaw > 15) {
      resetCapture();
      showPhotoError("El rostro est\xE1 girado. Usa una foto de frente.");
      return;
    }
    if (frame.light.mean < 50) {
      resetCapture();
      showPhotoError("La foto est\xE1 muy oscura. Busca luz natural de frente.");
      return;
    }
    runAnalysis([frame], frame);
  } catch (e) {
    console.error(e);
    showPhotoError("No se pudo leer esa imagen. Prueba con una foto JPG o PNG.");
  }
}
function showShot(c) {
  const s = $("shot");
  s.width = c.width;
  s.height = c.height;
  s.getContext("2d").drawImage(c, 0, 0);
  s.hidden = false;
  $("stage").style.aspectRatio = c.width + " / " + c.height;
  $("placeholder").hidden = true;
  $("photoError").hidden = true;
}
function resetCapture() {
  stopCamera();
  $("shot").hidden = true;
  $("placeholder").hidden = false;
  $("stage").style.aspectRatio = "";
  $("btnCam").hidden = false;
  $("btnShoot").hidden = true;
  $("photoError").hidden = true;
  renderChecks({ face: false, checks: {} });
  $("c-face").className = "chk";
  $("c-face").querySelector(".ic").textContent = "1";
}
function showPhotoError(msg) {
  $("photoError").hidden = false;
  $("photoErrorText").textContent = msg;
}
const AW = 400, AH = 560, FW_T = 300, EYE_Y = 235;
const LIN = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  const u = i / 255;
  LIN[i] = u <= 0.04045 ? u / 12.92 : Math.pow((u + 0.055) / 1.055, 2.4);
}
const fLab = (t) => t > 8856e-6 ? Math.cbrt(t) : 7.787 * t + 16 / 116;
function alignFrame(frame) {
  const lm = frame.lm, eL = lm[33], eR = lm[263];
  const th = Math.atan2(eR.y - eL.y, eR.x - eL.x), s = FW_T / dist(lm[234], lm[454]);
  const mid = { x: (eL.x + eR.x) / 2, y: (eL.y + eR.y) / 2 };
  const c = document.createElement("canvas");
  c.width = AW;
  c.height = AH;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, AW, AH);
  ctx.translate(AW / 2, EYE_Y);
  ctx.rotate(-th);
  ctx.scale(s, s);
  ctx.translate(-mid.x, -mid.y);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(frame.canvas, 0, 0);
  const cos = Math.cos(-th), sin = Math.sin(-th);
  const P = lm.map((p) => {
    const x = (p.x - mid.x) * s, y = (p.y - mid.y) * s;
    return { x: AW / 2 + x * cos - y * sin, y: EYE_Y + x * sin + y * cos };
  });
  return { canvas: c, P, scale: s };
}
function grayWorldGains(src) {
  const t = document.createElement("canvas");
  t.width = 48;
  t.height = 36;
  const c = t.getContext("2d", { willReadFrequently: true });
  c.drawImage(src, 0, 0, 48, 36);
  const d = c.getImageData(0, 0, 48, 36).data;
  let rn = 0, gn = 0, bn = 0, nn = 0, ra = 0, ga = 0, ba = 0;
  for (let i = 0; i < d.length; i += 4) {
    const rl = LIN[d[i]], gl = LIN[d[i + 1]], bl = LIN[d[i + 2]];
    ra += rl;
    ga += gl;
    ba += bl;
    const mx = Math.max(rl, gl, bl), mn = Math.min(rl, gl, bl);
    const y2 = 0.2126 * rl + 0.7152 * gl + 0.0722 * bl;
    if (y2 > 0.06 && y2 < 0.9 && mx > 0.02 && (mx - mn) / mx < 0.32) {
      rn += rl;
      gn += gl;
      bn += bl;
      nn++;
    }
  }
  const useNeutral = nn >= 80;
  const r = Math.max(1e-4, useNeutral ? rn : ra), g = Math.max(1e-4, useNeutral ? gn : ga), b = Math.max(1e-4, useNeutral ? bn : ba);
  const m = (r + g + b) / 3;
  let gr = Math.pow(m / r, 0.45), gg = Math.pow(m / g, 0.45), gb = Math.pow(m / b, 0.45);
  const y = 0.2126 * gr + 0.7152 * gg + 0.0722 * gb;
  gr /= y;
  gg /= y;
  gb /= y;
  const lim = (v) => Math.max(0.8, Math.min(1.25, v));
  return [lim(gr), lim(gg), lim(gb)];
}
function boxBlur(src, W, H, r) {
  const I = new Float64Array((W + 1) * (H + 1));
  for (let y = 0; y < H; y++) {
    let row = 0;
    for (let x = 0; x < W; x++) {
      row += src[y * W + x];
      I[(y + 1) * (W + 1) + x + 1] = I[y * (W + 1) + x + 1] + row;
    }
  }
  const out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    const ya = Math.max(0, y - r), yb = Math.min(H, y + r + 1);
    for (let x = 0; x < W; x++) {
      const xa = Math.max(0, x - r), xb = Math.min(W, x + r + 1);
      out[y * W + x] = (I[yb * (W + 1) + xb] - I[ya * (W + 1) + xb] - I[yb * (W + 1) + xa] + I[ya * (W + 1) + xa]) / ((xb - xa) * (yb - ya));
    }
  }
  return out;
}
function zoneMasks(P) {
  const polys = zonePolys(P), m = document.createElement("canvas");
  m.width = AW;
  m.height = AH;
  const ctx = m.getContext("2d", { willReadFrequently: true });
  const mask = new Uint8Array(AW * AH);
  ZONES.forEach((z, zi) => {
    ctx.clearRect(0, 0, AW, AH);
    ctx.fillStyle = "#fff";
    ctx.beginPath();
    polys[z.key].forEach((p, k) => k ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
    ctx.closePath();
    ctx.fill();
    const d = ctx.getImageData(0, 0, AW, AH).data;
    for (let p = 0; p < AW * AH; p++) if (d[p * 4 + 3] > 160 && !mask[p]) mask[p] = zi + 1;
  });
  const eyes = eyePolys(P), eyeMask = new Uint8Array(AW * AH);
  ["ojoD", "ojoI"].forEach((k, j) => {
    ctx.clearRect(0, 0, AW, AH);
    ctx.fillStyle = "#fff";
    ctx.beginPath();
    eyes[k].forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
    ctx.closePath();
    ctx.fill();
    const d = ctx.getImageData(0, 0, AW, AH).data;
    for (let p = 0; p < AW * AH; p++) if (d[p * 4 + 3] > 160) eyeMask[p] = j + 1;
  });
  return { mask, polys, eyes, eyeMask };
}
function analyzeFrame(frame, keepLayers) {
  const al = alignFrame(frame), { mask, polys, eyes, eyeMask } = zoneMasks(al.P);
  const N = AW * AH, d = al.canvas.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, AW, AH).data;
  const gains = grayWorldGains(frame.canvas);
  const Ys = [];
  for (let p = 0; p < N; p += 2) if (mask[p]) {
    const i = p * 4;
    Ys.push(0.2126 * LIN[d[i]] * gains[0] + 0.7152 * LIN[d[i + 1]] * gains[1] + 0.0722 * LIN[d[i + 2]] * gains[2]);
  }
  const medY = median(Ys) || 0.2, k = Math.max(0.4, Math.min(3, 0.3 / medY));
  const g0 = gains[0] * k, g1 = gains[1] * k, g2 = gains[2] * k;
  const L = new Float32Array(N), A = new Float32Array(N), C = new Float32Array(N);
  for (let p = 0; p < N; p++) {
    const i = p * 4, R = Math.min(1, LIN[d[i]] * g0), G = Math.min(1, LIN[d[i + 1]] * g1), B = Math.min(1, LIN[d[i + 2]] * g2);
    const X = (0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047, Y = 0.2126 * R + 0.7152 * G + 0.0722 * B, Z = (0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883;
    const fx = fLab(X), fy = fLab(Y), fz = fLab(Z);
    L[p] = 116 * fy - 16;
    if (mask[p]) {
      A[p] = 500 * (fx - fy);
      C[p] = Math.hypot(A[p], 200 * (fy - fz));
    }
  }
  const allL = [];
  for (let p = 0; p < N; p += 3) if (mask[p]) allL.push(L[p]);
  const faceL = median(allL), valid = new Uint8Array(N);
  const bad = new Float32Array(N);
  for (let p = 0; p < N; p++) {
    if (!mask[p]) continue;
    if (L[p] > faceL - 22) valid[p] = mask[p];
    else bad[p] = 1;
  }
  const badNear = boxBlur(bad, AW, AH, 2);
  for (let p = 0; p < N; p++) if (valid[p] && badNear[p] > 1e-3) valid[p] = 0;
  const b1 = boxBlur(L, AW, AH, 1), b4 = boxBlur(L, AW, AH, 4), b10 = boxBlur(L, AW, AH, 10);
  const layers = keepLayers ? new Uint8Array(N) : null;
  const out = {};
  ZONES.forEach((z, zi) => {
    const id = zi + 1, idx = [];
    for (let p = 0; p < N; p++) if (valid[p] === id) idx.push(p);
    if (idx.length < 40) {
      out[z.key] = { shine: 0, red: 0, texture: 0, spots: 0, n: idx.length, bad: true };
      return;
    }
    const Ls = idx.map((p) => L[p]).sort((a, b) => a - b), Cs = idx.map((p) => C[p]).sort((a, b) => a - b), As = idx.map((p) => A[p]).sort((a, b) => a - b);
    const q = (arr, f) => arr[Math.min(arr.length - 1, Math.floor(arr.length * f))];
    const Rs = idx.map((p) => L[p] - b10[p]).sort((a, b) => a - b);
    const medL = q(Ls, 0.5), medC = q(Cs, 0.5), medA = q(As, 0.5), r97 = q(Rs, 0.97), r50 = q(Rs, 0.5), r25 = q(Rs, 0.25);
    const gainNoise = Math.max(0, k - 1);
    const hiThr = r50 + Math.max(3.5, (r50 - r25) * 2.2) * Math.sqrt(Math.max(1, k));
    let shineN = 0, spotN = 0, redN = 0, aSum = 0, dSum = 0, dSq = 0;
    for (const p of idx) {
      let f = 0;
      if (L[p] - b10[p] > hiThr && C[p] <= medC * 1.05) {
        shineN++;
        f |= 1;
      }
      if (L[p] < b10[p] - Math.max(3.5, 0.06 * b10[p])) {
        spotN++;
        f |= 2;
      }
      if (A[p] > medA + 6) {
        redN++;
        f |= 4;
      }
      aSum += A[p];
      const dg = b1[p] - b4[p];
      dSum += dg;
      dSq += dg * dg;
      if (layers) layers[p] = f | id << 4;
    }
    const n = idx.length, dStd = Math.sqrt(Math.max(0, dSq / n - (dSum / n) ** 2));
    const texFloor = 0.35 + gainNoise * 0.28;
    const texSpan = 2.2 + gainNoise * 0.35;
    out[z.key] = {
      hiPart: Math.min(1, Math.max(0, r97 - r50 - (3 + gainNoise * 0.8)) / 9),
      areaPart: Math.min(1, shineN / n / 0.05),
      medL,
      medC,
      aMean: aSum / n,
      redFrac: redN / n,
      n,
      texture: clamp((dStd - texFloor) / texSpan * 100),
      spots: clamp((spotN / n - 4e-3) / 0.1 * 100),
      _raw: { hi: +(r97 - r50).toFixed(1), shineFrac: +(shineN / n).toFixed(3), aMean: +(aSum / n).toFixed(2), dStd: +dStd.toFixed(2), spotFrac: +(spotN / n).toFixed(3), redFrac: +(redN / n).toFixed(3) }
    };
  });
  const vals = Object.values(out).filter((v) => !v.bad);
  const base = median(vals.map((v) => v.aMean)), refL = median(vals.map((v) => v.medL)), refC = median(vals.map((v) => v.medC));
  for (const v of vals) {
    v.red = clamp(30 + (v.aMean - base) * 9 + Math.max(0, v.redFrac - 0.05) * 120);
    const rel = Math.max(0, v.medL - refL + 0.8 * (refC - v.medC));
    v.shine = clamp(Math.min(1, rel / 10) * 50 + v.hiPart * 30 + v.areaPart * 20);
    v._raw.rel = +rel.toFixed(1);
  }
  const under = [], cheekTop = [];
  for (let p = 0; p < N; p++) {
    if (eyeMask[p] && L[p] > faceL - 32) under.push(L[p]);
    const z = valid[p];
    if ((z === 3 || z === 4) && (p / AW | 0) < al.P[1].y) cheekTop.push(L[p]);
  }
  const dEye = under.length > 60 && cheekTop.length > 60 ? median(cheekTop) - median(under) : null;
  const ojeras = dEye == null ? null : clamp((dEye - 4) / 14 * 100);
  const sL = [], sB = [];
  for (let p = 0; p < N; p += 3) {
    const z = valid[p];
    if (z !== 1 && z !== 3 && z !== 4) continue;
    const i = p * 4, R = Math.min(1, LIN[d[i]] * gains[0]), G = Math.min(1, LIN[d[i + 1]] * gains[1]), B = Math.min(1, LIN[d[i + 2]] * gains[2]);
    const fy = fLab(0.2126 * R + 0.7152 * G + 0.0722 * B), fz = fLab((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883);
    sL.push(116 * fy - 16);
    sB.push(200 * (fy - fz));
  }
  const ita = sL.length ? Math.atan2(median(sL) - 50, Math.max(1, median(sB))) * 180 / Math.PI : null;
  if (layers) {
    for (let p = 0; p < N; p++) if (eyeMask[p] && !layers[p]) layers[p] = 8;
  }
  return { zones: out, extra: { ojeras, ita, dEye }, aligned: al, layers, polys, eyes, exposure: k, gains };
}
function frameQuality(f) {
  let q = 100;
  q -= Math.max(0, 230 - f.fw) / 4;
  q -= Math.abs(f.light.mean - 145) / 80 * 18;
  q -= f.light.uneven * 60;
  q -= Math.max(0, f.pose.yaw - 3) * 1.5 + Math.max(0, f.pose.roll - 2) * 1.5;
  q -= f.light.clip * 150;
  q -= Math.max(0, 25 - f.light.sharp) * 0.6;
  return Math.max(20, Math.min(100, Math.round(q)));
}
function runAnalysis(frames, best) {
  const results = frames.map((f) => analyzeFrame(f, f === best));
  const bestRes = results[frames.indexOf(best)];
  const zones = {}, spread = {};
  for (const z of ZONES) {
    zones[z.key] = {};
    spread[z.key] = {};
    for (const m of METRICS) {
      const vs = results.map((r) => r.zones[z.key][m]).filter((v) => v !== void 0);
      zones[z.key][m] = Math.round(median(vs));
      const sorted = [...vs].sort((a, b) => a - b), lo = sorted[Math.floor((sorted.length - 1) * 0.25)], hi = sorted[Math.ceil((sorted.length - 1) * 0.75)];
      spread[z.key][m] = frames.length > 1 ? Math.round((hi - lo) / 2) : null;
    }
    zones[z.key].n = bestRes.zones[z.key].n;
  }
  const medOf = (key) => {
    const vs = results.map((r) => r.extra[key]).filter((v) => v != null);
    return vs.length ? median(vs) : null;
  };
  const ojeras = medOf("ojeras"), ita = medOf("ita");
  const ojerasS = frames.length > 1 && ojeras != null ? (() => {
    const vs = results.map((r) => r.extra.ojeras).filter((v) => v != null).sort((a, b) => a - b);
    return Math.round((vs[Math.ceil((vs.length - 1) * 0.75)] - vs[Math.floor((vs.length - 1) * 0.25)]) / 2);
  })() : null;
  const spreads = Object.values(spread).flatMap((o) => Object.values(o)).filter((v) => v != null);
  const stability = spreads.length ? Math.max(0, Math.round(100 - avg(...spreads) * 4)) : null;
  const quality = Math.round(median(frames.map(frameQuality)));
  const warnings = [];
  if (median(frames.map((f) => f.light.warm)) > 55) warnings.push("La luz es muy amarilla; la app corrigi\xF3 el color, pero la luz natural da resultados m\xE1s parecidos entre d\xEDas.");
  if (frames.length === 1) warnings.push("Con una foto subida no se puede promediar; la c\xE1mara en vivo da resultados m\xE1s estables.");
  const crop = faceCrop(bestRes.aligned);
  window.__dbg = { raw: Object.fromEntries(Object.entries(bestRes.zones).map(([k, v]) => [k, v._raw])), exposure: bestRes.exposure, gains: bestRes.gains, perFrame: results.map((r) => Object.fromEntries(Object.entries(r.zones).map(([k, v]) => [k, METRICS.map((m) => v[m])]))) };
  state = { metrics: { zones, spread, frames: frames.length, quality, stability, ojeras: ojeras == null ? null : Math.round(ojeras), ojerasS, ita: ita == null ? null : Math.round(ita) }, best: bestRes, crop, example: false, warnings, saved: false, layer: "mapa" };
  renderAnalysis();
  goStep(2);
}
function faceCrop(al) {
  const P = al.P, cx = (P[234].x + P[454].x) / 2, cy = (P[10].y + P[152].y) / 2;
  const side = 1.12 * Math.max(dist(P[10], P[152]), dist(P[234], P[454]));
  const c = document.createElement("canvas");
  c.width = c.height = 224;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, 224, 224);
  ctx.drawImage(al.canvas, cx - side / 2, cy - side / 2, side, side, 0, 0, 224, 224);
  return c;
}
const TYPES = ["Seca", "Normal", "Mixta", "Grasa"];
function photoSummary(m) {
  const z = m.zones;
  const T = avg(z.frente.shine, z.nariz.shine), Ck = avg(z.mejI.shine, z.mejD.shine);
  const photoType = T > 40 && Ck > 30 ? "Grasa" : T > 28 ? "Mixta" : T < 8 && Ck < 5 ? "Seca" : "Normal";
  const redness = avg(z.mejI.red, z.mejD.red);
  const sp = (keys, met) => {
    if (!m.spread || !m.spread.frente) return null;
    const v = keys.map((k) => m.spread[k] && m.spread[k][met]).filter((x) => x != null);
    return v.length ? Math.round(avg(...v)) : null;
  };
  const concerns = [
    { k: "brillo", name: "Brillo / grasa", v: Math.round(avg(T, T, Ck)), s: sp(["frente", "nariz", "mejI", "mejD"], "shine") },
    { k: "rojez", name: "Enrojecimiento", v: Math.round(redness), s: sp(["mejI", "mejD"], "red") },
    { k: "textura", name: "Textura / poros", v: Math.round(avg(z.nariz.texture, z.mejI.texture, z.mejD.texture)), s: sp(["nariz", "mejI", "mejD"], "texture") },
    { k: "manchas", name: "Tono irregular", v: Math.round(avg(z.frente.spots, z.mejI.spots, z.mejD.spots)), s: sp(["frente", "mejI", "mejD"], "spots") }
  ];
  if (m.ojeras != null) concerns.push({ k: "ojeras", name: "Ojeras", v: m.ojeras, s: m.ojerasS });
  concerns.sort((a, b) => b.v - a.v);
  const W = { brillo: 0.28, rojez: 0.24, textura: 0.2, manchas: 0.16, ojeras: 0.12 };
  const wsum = concerns.reduce((a, c) => a + W[c.k], 0);
  const score = Math.max(0, Math.min(100, Math.round(100 - concerns.reduce((a, c) => a + W[c.k] * c.v, 0) / wsum)));
  return { photoType, redness, concerns, score, tone: itaCat(m.ita) };
}
function itaCat(ita) {
  if (ita == null) return null;
  const c = ita > 55 ? "Muy clara" : ita > 41 ? "Clara" : ita > 28 ? "Intermedia" : ita > 10 ? "Trigue\xF1a" : ita > -30 ? "Morena" : "Oscura";
  return { ita, cat: c, burnsFast: ita > 41 };
}
const QS = ["q1", "q2", "q3", "q4", "q5", "q6", "q7", "q8"];
const SAFE_QS = ["safePreg", "safeMed", "safeDerm"];
function questionnaireType(a) {
  const p = { Seca: 0, Normal: 0, Mixta: 0, Grasa: 0 };
  if (a.q1) p[{ tirante: "Seca", comoda: "Normal", zonaT: "Mixta", todo: "Grasa" }[a.q1]] += 3;
  if (a.q5 === "pocos") {
    p.Seca += 1;
    p.Normal += 1;
  } else if (a.q5 === "nariz") {
    p.Mixta += 1;
    p.Normal += 0.5;
  } else if (a.q5 === "todo") p.Grasa += 1.5;
  if (a.q6 === "frecuente") {
    p.Grasa += 0.8;
    p.Mixta += 0.5;
  } else if (a.q6 === "aveces") {
    p.Mixta += 0.4;
  } else if (a.q6 === "nunca") {
    p.Normal += 0.25;
    p.Seca += 0.25;
  }
  if (a.q7 === "seguido") p.Seca += 1.5;
  else if (a.q7 === "aveces") {
    p.Seca += 0.6;
    p.Mixta += 0.4;
  }
  return Object.entries(p).sort((x, y) => y[1] - x[1])[0][0];
}
function answers() {
  const a = {};
  for (const q of QS) {
    const el = document.querySelector(`input[name=${q}]:checked`);
    a[q] = el ? el.value : null;
  }
  for (const k of SAFE_QS) {
    const el = $(k);
    a[k] = !!(el && el.checked);
  }
  return a;
}
function hasCoreAnswers(a) {
  return QS.some((q) => !!a[q]);
}
function decide(m, a) {
  const p = photoSummary(m);
  const qType = questionnaireType(a);
  const sensible = a.q2 === "frecuente" || a.safeDerm || a.q2 === "aveces" && p.redness > 60;
  const net = netPredict(m, a), cnn2 = state.cnnPred || null;
  const rulesType = qType;
  const useNet = $("netUse").checked && net;
  const type = useNet ? net.type : rulesType;
  return { ...p, type, rulesType, net, cnn: cnn2, usedNet: !!useNet, agree: qType === p.photoType, sensible, safePreg: !!a.safePreg, safeMed: !!a.safeMed, safeDerm: !!a.safeDerm };
}
function buildRoutine(d, a) {
  const minor = a.q4 === "menor", sun = a.q3, acne = a.q6 === "frecuente" ? 2 : a.q6 === "aveces" ? 1 : 0;
  const preg = !!a.safePreg, med = !!a.safeMed, derm = !!a.safeDerm;
  const gentleOnly = preg || med || derm;
  const top = d.concerns.filter((c) => c.v >= 40).slice(0, 2).map((c) => c.k);
  const am = [], pm = [];
  const cleanser = gentleOnly ? ["Limpiador syndet ultra suave", "Sin sulfatos, sin fragancia ni \xE1cidos exfoliantes; respeta la barrera cut\xE1nea."] : {
    Grasa: ["Limpiador en gel", "Con \xE1cido salic\xEDlico al 0,5\u20132 % o zinc. Agua tibia, 30 segundos."],
    Mixta: ["Limpiador suave en gel", "Sin sulfatos fuertes; insiste en frente y nariz."],
    Seca: ["Limpiador en crema o leche", "Sin sulfatos ni alcohol; por la ma\xF1ana basta con agua."],
    Normal: ["Limpiador suave", "Gel o espuma de pH balanceado."]
  }[d.type];
  const moist = med || derm ? ["Crema reparadora de barrera", "Con ceramidas, pantenol y centella asi\xE1tica, libre de fragancia."] : {
    Grasa: ["Hidratante ligera en gel", "Oil-free, no comedog\xE9nica; con niacinamida o \xE1cido hialur\xF3nico."],
    Mixta: ["Hidratante ligera", "Gel-crema; un poco m\xE1s en mejillas si las sientes secas."],
    Seca: ["Crema nutritiva", "Con ceramidas, glicerina y escualano."],
    Normal: ["Hidratante ligera", "Con \xE1cido hialur\xF3nico o glicerina."]
  }[d.type];
  am.push(!gentleOnly && acne === 2 && d.type !== "Seca" ? ["Limpiador con \xE1cido salic\xEDlico", "0,5\u20132 %, ma\xF1ana y noche; ayuda a desobstruir poros y prevenir granitos."] : cleanser);
  if (med) {
    am.push(["S\xE9rum calmante de pantenol o centella", "Apoya la hidrataci\xF3n sin interferir con tu medicaci\xF3n dermatol\xF3gica."]);
  } else if (derm) {
    am.push(["S\xE9rum calmante", "Centella asi\xE1tica, pantenol o niacinamida suave (2\u20134 %) sin fragancia."]);
  } else if (top.includes("manchas") && !minor) {
    am.push(["S\xE9rum de vitamina C", preg ? "Derivado suave o \xE1cido asc\xF3rbico 10 %, bien tolerado en embarazo y lactancia." : "\xC1cido asc\xF3rbico 10\u201315 %, o un derivado m\xE1s suave si tu piel es sensible."]);
  } else if (top.includes("rojez") || d.sensible) {
    am.push(["S\xE9rum calmante", "Niacinamida 4\u20135 % o centella asi\xE1tica."]);
  } else if (d.type === "Grasa" || d.type === "Mixta") {
    am.push(["S\xE9rum de niacinamida", "4\u20135 %: equilibra el sebo y suaviza la apariencia de poros."]);
  }
  am.push(moist);
  if (top.includes("ojeras") && !med) am.push(["Contorno de ojos con cafe\xEDna", "Una gota con toques suaves del dedo anular. Dormir 7\u20138 horas ayuda m\xE1s que cualquier crema."]);
  am.push([
    "Protector solar FPS 50+",
    (preg ? "Prefiere filtros minerales (\xF3xido de zinc / di\xF3xido de titanio). " : d.type === "Grasa" || d.type === "Mixta" || acne ? "Fluido de toque seco, no comedog\xE9nico. " : "En crema suave. ") + (a.q8 && a.q8 !== "diario" ? "Es el paso m\xE1s importante de toda la rutina: \xFAsalo todos los d\xEDas, aunque est\xE9 nublado. " : "") + sunAdvice(sun)
  ]);
  pm.push(d.type === "Seca" || gentleOnly ? cleanser : ["Doble limpieza si usaste protector o maquillaje", "Aceite o b\xE1lsamo limpiador y luego tu limpiador habitual."]);
  if (med) {
    pm.push(["Sigue tu tratamiento dermatol\xF3gico indicado", "Aplica tu medicaci\xF3n seg\xFAn la pauta de tu m\xE9dico; no agregues exfoliantes ni retinoides cosm\xE9ticos."]);
  } else if (preg) {
    if (top.includes("manchas") || top.includes("rojez") || top.includes("brillo") || acne >= 1) {
      pm.push(["\xC1cido azelaico al 10 %", "Alternativa cosm\xE9tica considerada segura en embarazo y lactancia para tono irregular, rojez y brotes (omite retinol y BHA)."]);
    } else {
      pm.push(["S\xE9rum de reparaci\xF3n de barrera", "Ceramidas, \xE1cido hialur\xF3nico o pantenol; evita retinoides en embarazo y lactancia."]);
    }
  } else if (derm) {
    pm.push(["\xC1cido azelaico suave o reparaci\xF3n de barrera", "Ceramidas y centella a diario; si tu dermat\xF3logo lo aprueba, \xE1cido azelaico 10 % en noches alternas."]);
  } else {
    if (acne === 2) pm.push(["Per\xF3xido de benzoilo 2,5 % focalizado", "Solo sobre cada granito, en capa fina. Si hay n\xF3dulos dolorosos o marcas, consulta a un dermat\xF3logo."]);
    if (minor) pm.push(["Sin activos fuertes", "Para menores de 16 basta limpiar, hidratar y proteger del sol."]);
    else if (d.sensible) pm.push(["Introduce activos de a uno", "Prueba cada producto nuevo detr\xE1s de la oreja por 3 d\xEDas antes de usarlo en el rostro."]);
    else if (top.includes("textura")) pm.push(["Retinol suave o \xE1cido glic\xF3lico", "Retinol 0,2\u20130,3 % dos o tres noches por semana. Ev\xEDtalo en embarazo."]);
    else if (top.includes("brillo") || acne === 1) pm.push(["\xC1cido salic\xEDlico (BHA)", "T\xF3nico o s\xE9rum al 2 %, tres noches por semana en zona T."]);
    else if (top.includes("manchas")) pm.push(["\xC1cido azelaico", "10 % cosm\xE9tico, noches alternas; ayuda con el tono irregular."]);
    else if (top.includes("rojez")) pm.push(["S\xE9rum de reparaci\xF3n de barrera", "Ceramidas, pantenol o centella; evita fragancias."]);
  }
  pm.push(d.type === "Seca" || a.q7 === "seguido" || med ? ["Crema de noche reparadora", "Ceramidas y escualano; insiste en las zonas m\xE1s secas o sensibles."] : moist);
  return { am, pm, top };
}
const CITIES = {
  quito: ["Quito", -0.18, -78.47, 2850],
  guayaquil: ["Guayaquil", -2.19, -79.89, 4],
  cuenca: ["Cuenca", -2.9, -79, 2560],
  ambato: ["Ambato", -1.25, -78.62, 2580],
  ibarra: ["Ibarra", 0.35, -78.12, 2220],
  urcuqui: ["Urcuqu\xED", 0.42, -78.2, 2380],
  riobamba: ["Riobamba", -1.67, -78.65, 2750],
  latacunga: ["Latacunga", -0.93, -78.62, 2780],
  loja: ["Loja", -3.99, -79.2, 2060],
  santodomingo: ["Santo Domingo", -0.25, -79.17, 550],
  manta: ["Manta", -0.95, -80.73, 6],
  portoviejo: ["Portoviejo", -1.05, -80.45, 50],
  machala: ["Machala", -3.26, -79.96, 6],
  esmeraldas: ["Esmeraldas", 0.97, -79.65, 15],
  tena: ["Tena", -0.99, -77.81, 510],
  puyo: ["Puyo", -1.49, -77.99, 950],
  tulcan: ["Tulc\xE1n", 0.81, -77.72, 2950],
  babahoyo: ["Babahoyo", -1.8, -79.53, 8],
  galapagos: ["Puerto Ayora (Gal\xE1pagos)", -0.74, -90.31, 10]
};
const LKEY = "lectorPiel.ubicacion";
let uv = { value: null, place: "", source: "", estimated: false };
function fillCities() {
  const sel = $("city");
  sel.innerHTML = '<option value="geo" hidden>Mi ubicaci\xF3n detectada</option>' + Object.entries(CITIES).map(([k, c]) => `<option value="${k}">${c[0]}</option>`).join("");
  const saved = store.get(LKEY, null);
  if (saved && Date.now() - saved.t < 7 * 864e5) {
    sel.value = "geo";
    showLocation(saved, true);
  } else {
    sel.value = store.get("lectorPiel.ciudad", "quito");
    if (!CITIES[sel.value]) sel.value = "quito";
  }
}
const haversine = (a, b, c, d) => {
  const r = Math.PI / 180, x = Math.sin((c - a) * r / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin((d - b) * r / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(x));
};
function nearestCity(lat, lon) {
  let best = null;
  for (const c of Object.values(CITIES)) {
    const km = haversine(lat, lon, c[1], c[2]);
    if (!best || km < best.km) best = { name: c[0], km };
  }
  return best;
}
function showLocation(loc, cached) {
  const near = nearestCity(loc.lat, loc.lon);
  $("locTitle").textContent = loc.name || (near.km < 25 ? "Cerca de " + near.name : `${loc.lat.toFixed(3)}\xB0, ${loc.lon.toFixed(3)}\xB0`);
  const bits = [`${loc.lat.toFixed(4)}\xB0, ${loc.lon.toFixed(4)}\xB0`];
  if (loc.acc) bits.push(`precisi\xF3n \xB1${loc.acc < 1e3 ? Math.round(loc.acc) + " m" : (loc.acc / 1e3).toFixed(1) + " km"}`);
  if (loc.elev != null) bits.push(`altitud ${Math.round(loc.elev).toLocaleString("es-EC")} m`);
  if (near && near.km >= 3) bits.push(`a ${Math.round(near.km)} km de ${near.name}`);
  $("locText").textContent = (cached ? "\xDAltima ubicaci\xF3n detectada \xB7 " : "") + bits.join(" \xB7 ");
}
let locating = false;
async function locate(auto) {
  if (!navigator.geolocation) {
    if (!auto) $("locText").textContent = "Este navegador no permite usar tu ubicaci\xF3n; elige tu ciudad en la lista.";
    return;
  }
  if (locating) return;
  locating = true;
  $("locTitle").textContent = "Buscando tu ubicaci\xF3n\u2026";
  $("locText").textContent = "Acepta el permiso del navegador si aparece.";
  navigator.geolocation.getCurrentPosition(async (p) => {
    locating = false;
    const loc = { lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy, elev: p.coords.altitude, t: Date.now() };
    $("city").value = "geo";
    showLocation(loc);
    store.set(LKEY, loc);
    updateUV(loc);
    const name = await reverseName(loc.lat, loc.lon);
    if (name) {
      loc.name = name;
      store.set(LKEY, loc);
      showLocation(loc);
      renderUV(false);
    }
  }, (e) => {
    locating = false;
    $("locTitle").textContent = "No se pudo detectar tu ubicaci\xF3n";
    $("locText").textContent = e && e.code === 1 ? "El permiso fue rechazado. Puedes activarlo en el \xEDcono junto a la direcci\xF3n, o elegir tu ciudad en la lista." : "No hubo se\xF1al de ubicaci\xF3n. Elige tu ciudad en la lista.";
  }, { enableHighAccuracy: true, timeout: 12e3, maximumAge: 3e5 });
}
async function autoLocate() {
  try {
    const st = await navigator.permissions.query({ name: "geolocation" });
    if (st.state === "granted") locate(true);
  } catch {
  }
}
async function reverseName(lat, lon) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 6e3);
  try {
    const r = await fetch(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}&localityLanguage=es`, { signal: ctrl.signal });
    const j = await r.json();
    const parts = [j.locality || j.city, j.principalSubdivision].filter(Boolean);
    return parts.length ? [...new Set(parts)].join(", ") : null;
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}
const uvCat = (v) => v >= 11 ? ["Extremo", "#7a3ea1"] : v >= 8 ? ["Muy alto", "#c4231c"] : v >= 6 ? ["Alto", "#e46c0a"] : v >= 3 ? ["Moderado", "#c99700"] : ["Bajo", "#3a9d23"];
function sunAdvice(sun) {
  const v = uv.value ?? 11;
  const tone = state.metrics && itaCat(state.metrics.ita);
  if (tone && tone.burnsFast && v >= 8) return `\xCDndice UV ${Math.round(v)}: tu tono de piel se quema r\xE1pido; reaplica cada 2 horas y usa sombrero al mediod\xEDa.`;
  if (v >= 11) return `\xCDndice UV ${uv.value != null ? Math.round(v) : "11+"} (extremo): reaplica cada 2 horas${sun === "mucho" ? ", usa sombrero y busca sombra entre 10:00 y 15:00" : " si est\xE1s al aire libre"}.`;
  if (v >= 8) return `\xCDndice UV ${Math.round(v)} (muy alto): reaplica cada 2 o 3 horas al aire libre.`;
  if (v >= 3) return `\xCDndice UV ${Math.round(v)}: apl\xEDcalo cada ma\xF1ana y reaplica a mediod\xEDa si sales.`;
  return "Apl\xEDcalo cada ma\xF1ana; el sol de Ecuador sube r\xE1pido aunque est\xE9 nublado.";
}
const estimateUV = (alt) => Math.min(16, Math.round(11 + (alt || 0) / 1e3 * 1.2));
async function fetchUV(lat, lon) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 6e3);
  try {
    const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(3)}&longitude=${lon.toFixed(3)}&daily=uv_index_max&timezone=auto&forecast_days=1`, { signal: ctrl.signal });
    const j = await r.json();
    const v = j && j.daily && j.daily.uv_index_max && j.daily.uv_index_max[0];
    return { v: typeof v === "number" ? v : null, elev: typeof j.elevation === "number" ? j.elevation : null };
  } catch {
    return { v: null, elev: null };
  } finally {
    clearTimeout(t);
  }
}
async function updateUV(loc) {
  let lat, lon, alt, place;
  if (loc) {
    ({ lat, lon } = loc);
    alt = loc.elev;
    place = loc.name || "tu ubicaci\xF3n";
  } else {
    const c = CITIES[$("city").value] || CITIES.quito;
    [place, lat, lon, alt] = c;
  }
  uv = { value: null, place, source: "", estimated: false };
  renderUV(true);
  const r = await fetchUV(lat, lon);
  if (loc && r.elev != null && loc.elev == null) {
    loc.elev = r.elev;
    store.set(LKEY, loc);
    showLocation(loc);
  }
  if (r.v != null) uv = { value: r.v, place, source: "Pron\xF3stico de hoy, Open-Meteo", estimated: false };
  else uv = { value: estimateUV(alt ?? r.elev), place, source: "Estimado por la altitud (sin conexi\xF3n al pron\xF3stico)", estimated: true };
  renderUV(false);
  if (!$("step4").hidden && state.metrics) renderRoutineOnly();
}
function renderUV(loading) {
  if (loading || uv.value == null) {
    $("uvNum").textContent = "\u2026";
    $("uvText").textContent = "Consultando el \xEDndice UV de " + uv.place + "\u2026";
    return;
  }
  const [cat, col] = uvCat(uv.value);
  const saved = store.get(LKEY, null);
  if ($("city").value === "geo" && saved && saved.name) uv.place = saved.name;
  $("uvCard").style.setProperty("--uvc", col);
  $("uvNum").textContent = (uv.estimated ? "\u2248" : "") + Math.round(uv.value);
  $("uvTitle").textContent = `\xCDndice UV hoy en ${uv.place}: ${cat}`;
  $("uvText").textContent = (uv.value >= 8 ? "Una piel sin protecci\xF3n puede quemarse en menos de 15 minutos. " : "") + uv.source + ".";
}
const SERIES = [["score", "Puntaje de piel", "--ink"], ["brillo", "Brillo", "--z1"], ["rojez", "Rojez", "--z4"], ["textura", "Textura", "--z2"], ["manchas", "Tono irregular", "--z3"], ["ojeras", "Ojeras", "--z5"]];
function thumbOf() {
  try {
    const c = document.createElement("canvas");
    c.width = c.height = 96;
    c.getContext("2d").drawImage(state.crop, 0, 0, 96, 96);
    return c.toDataURL("image/jpeg", 0.75);
  } catch {
    return "";
  }
}
const myAnalyses = () => DB.list("analisis").filter((a) => a.perfil === perfilId).sort((a, b) => a.t - b.t);
function saveHistory(d) {
  if (state.example || state.saved) return;
  const m = state.metrics, id = newId("a");
  const rec = {
    id,
    perfil: perfilId,
    t: Date.now(),
    type: d.type,
    photoType: d.photoType,
    sensible: d.sensible,
    scores: { score: d.score, ...Object.fromEntries(d.concerns.map((c) => [c.k, c.v])) },
    score: d.score,
    hyd: hydOf(Object.fromEntries(d.concerns.map((c) => [c.k, c.v])).textura, answers()),
    tone: d.tone ? d.tone.cat : null,
    ita: m.ita,
    zones: m.zones,
    quality: m.quality,
    stability: m.stability,
    frames: m.frames,
    answers: answers(),
    uv: uv.value,
    place: uv.place,
    thumb: thumbOf()
  };
  DB.put("analisis", rec);
  const p = perfil();
  if (p) DB.put("perfiles", { ...p, respuestas: answers() });
  state.saved = id;
}
const fmtDate = (t) => new Date(t).toLocaleDateString("es-EC", { day: "numeric", month: "short" });
const fmtDateTime = (t) => new Date(t).toLocaleString("es-EC", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
function lineChart(h, W = 640, H = 260) {
  const L = 52, R = 18, T = 14, B = 40, n = h.length;
  const x = (i) => L + (n === 1 ? 0 : i * (W - L - R) / (n - 1)), y = (v) => T + (100 - v) * (H - T - B) / 100;
  let g = "";
  for (const v of [0, 50, 100]) g += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="${css("--line")}" stroke-width="1"/><text x="${L - 10}" y="${y(v) + 6}" text-anchor="end" font-size="16" fill="${css("--muted")}" font-family="Outfit, system-ui">${v}</text>`;
  const step = Math.ceil(n / 6);
  h.forEach((e, i) => {
    if (i % step === 0 || i === n - 1) g += `<text x="${x(i)}" y="${H - 12}" text-anchor="middle" font-size="16" fill="${css("--muted")}">${fmtDate(e.t)}</text>`;
  });
  for (const [k, , col] of SERIES) {
    if (!h.some((e) => e.scores && e.scores[k] != null)) continue;
    const c = css(col);
    const pts = h.map((e, i) => e.scores[k] == null ? null : `${x(i).toFixed(1)},${y(e.scores[k]).toFixed(1)}`).filter(Boolean);
    g += `<polyline points="${pts.join(" ")}" fill="none" stroke="${c}" stroke-width="${k === "score" ? 5 : 3}" stroke-linejoin="round" stroke-linecap="round"${k === "score" ? "" : ' opacity=".85"'}/>`;
    const last = h[n - 1].scores[k];
    if (last != null) g += `<circle cx="${x(n - 1)}" cy="${y(last)}" r="6" fill="${c}"/>`;
  }
  return `<div class="chartbox"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Evoluci\xF3n de tus puntajes">${g}</svg></div>`;
}
function legendOf(h) {
  const n = h.length;
  return `<div class="legend">${SERIES.filter(([k]) => h.some((e) => e.scores && e.scores[k] != null)).map(([k, name, col]) => {
    const a = h[0].scores[k] ?? null, b = h[n - 1].scores[k] ?? null;
    const dlt = a != null && b != null ? b - a : 0;
    const better = k === "score" ? dlt > 0 : dlt < 0;
    return `<span><i style="background:var(${col})"></i>${name} ${b ?? "\u2013"} <span style="color:${dlt === 0 ? css("--muted") : better ? css("--ok") : css("--warn")}">(${dlt > 0 ? "+" : ""}${dlt})</span></span>`;
  }).join("")}</div>`;
}
function renderEvolution() {
  const h = myAnalyses();
  $("histCount").textContent = h.length ? `${h.length} an\xE1lisis de ${perfil().nombre}` : "";
  if (state.example) {
    $("evo").innerHTML = '<p class="small muted">Con tus propias fotos, aqu\xED ver\xE1s c\xF3mo cambian tus puntajes semana a semana.</p>';
    return;
  }
  if (h.length < 2) {
    $("evo").innerHTML = '<p class="small muted">Este es el primer an\xE1lisis guardado de este perfil. Repite en una o dos semanas, en el mismo lugar y con luz parecida, para ver la evoluci\xF3n.</p>';
    return;
  }
  $("evo").innerHTML = progressSummary(h) + trendChart(h, "score") + '<button type="button" class="btn link" data-goto="hist">Ver historial completo</button>';
}
function compareText(d) {
  const h = myAnalyses().filter((a) => a.id !== state.saved);
  const prev = h[h.length - 1];
  if (!prev || state.example) return "";
  const names = { brillo: "Brillo", rojez: "Rojez", textura: "Textura", manchas: "Tono irregular", ojeras: "Ojeras" };
  const rows = d.concerns.filter((c) => prev.scores[c.k] != null).map((c) => {
    const dl = c.v - prev.scores[c.k];
    return `<span class="delta ${Math.abs(dl) < 5 ? "" : dl < 0 ? "good" : "bad"}">${names[c.k]} ${prev.scores[c.k]} \u2192 ${c.v}</span>`;
  }).join("");
  const ds = prev.score != null ? d.score - prev.score : null;
  return `<div class="cmp"><b>Comparado con tu an\xE1lisis del ${fmtDate(prev.t)}</b>${ds != null ? `<span class="small">Puntaje de piel ${prev.score} \u2192 ${d.score} (${ds > 0 ? "+" : ""}${ds})</span>` : ""}<div class="deltas">${rows}</div><span class="tiny muted">Cambios menores de 5 puntos est\xE1n dentro de la variaci\xF3n normal de la c\xE1mara.</span></div>`;
}
async function exportBackup() {
  const blob = new Blob([JSON.stringify(DB.exportAll())], { type: "application/json" });
  await downloadFile(`lector_piel_copia_${(/* @__PURE__ */ new Date()).toISOString().slice(0, 10)}.json`, blob);
  $("dbMsg").textContent = "Copia de seguridad descargada. Gu\xE1rdala en tu correo o en Drive; con ella pasas tus datos al celular.";
}
async function importBackup(f) {
  try {
    const n = await DB.importAll(JSON.parse(await f.text()));
    $("dbMsg").textContent = `Listo: se cargaron ${n} registros.`;
    renderHistory();
    renderProfiles();
    showPerfil();
  } catch (e) {
    $("dbMsg").textContent = "No se pudo leer la copia: " + String(e.message || e).slice(0, 120);
  }
}
const ui = { mapMetric: "brillo", histKey: "score" };
const IND = [
  { k: "hidratacion", name: "Hidrataci\xF3n", short: "Hidrataci\xF3n", tip: "Hidratante con ceramidas o \xE1cido hialur\xF3nico ma\xF1ana y noche, y suficiente agua durante el d\xEDa." },
  { k: "brillo", name: "Control de grasa", short: "Grasa", tip: "Limpiador suave dos veces al d\xEDa, niacinamida e hidratante ligera en gel." },
  { k: "textura", name: "Poros y textura", short: "Poros", tip: "\xC1cido salic\xEDlico 2 o 3 noches por semana en la zona T." },
  { k: "manchas", name: "Tono uniforme", short: "Tono", tip: "Protector solar todos los d\xEDas y vitamina C en la ma\xF1ana." },
  { k: "rojez", name: "Calma (poca rojez)", short: "Calma", tip: "Productos sin fragancia, con ceramidas, y evitar el agua muy caliente." },
  { k: "ojeras", name: "Zona de ojos", short: "Ojos", tip: "Dormir bien, protector solar y un contorno con cafe\xEDna o vitamina C." }
];
const IND_BY = Object.fromEntries(IND.map((i) => [i.k, i]));
function hydOf(textura, a) {
  let h = 88 - 0.3 * (textura ?? 30);
  if (a) {
    h += { tirante: -28, comoda: 0, zonaT: -4, todo: -2 }[a.q1] ?? 0;
    h += { seguido: -18, aveces: -8, nunca: 0 }[a.q7] ?? 0;
    h += { mucho: -6, medio: -2, poco: 0 }[a.q3] ?? 0;
  }
  return Math.round(Math.max(5, Math.min(100, h)));
}
function healthOf(rec) {
  const s = rec.scores || {}, o = {};
  for (const i of IND) {
    if (i.k === "hidratacion") o.hidratacion = rec.hyd ?? (s.textura != null ? hydOf(s.textura, rec.answers) : null);
    else o[i.k] = s[i.k] != null ? 100 - s[i.k] : null;
  }
  return o;
}
const verdictOf = (v) => v >= 75 ? "Bien" : v >= 50 ? "Cuidar" : "Atender";
const scoreTitle = (v) => v >= 80 ? "\xA1Piel saludable!" : v >= 65 ? "Piel en buen estado" : v >= 50 ? "Tu piel pide cuidado" : "Tu piel necesita atenci\xF3n";
function healthBars(h, spread) {
  return IND.filter((i) => h[i.k] != null).map((i) => {
    const v = h[i.k], s = spread && spread[i.k];
    const band = s ? `<u style="left:${Math.max(0, v - s)}%;width:${Math.min(100, v + s) - Math.max(0, v - s)}%"></u>` : "";
    return `<div class="concern"><div class="row"><span>${i.name} <span class="lvl lv-${verdictOf(v)}">${verdictOf(v)}</span></span><b>${v}${s ? `<small>\xB1${s}</small>` : ""}</b></div><div class="meter"><i style="width:${v}%"></i>${band}</div></div>`;
  }).join("");
}
const MAP_METRIC = { brillo: ["shine", "Brillo / grasa", [255, 186, 60]], rojez: ["red", "Rojez", [255, 92, 92]], textura: ["texture", "Poros y textura", [255, 160, 90]], manchas: ["spots", "Tono irregular", [200, 120, 255]] };
function gauge(v, o = {}) {
  const track = o.track || "rgba(255,255,255,.28)", fill = o.fill || "#fff", ink = o.ink || "#fff", sub = o.sub || "Puntaje general", lv = o.levels !== false && !o.track;
  const cx = 130, cy = 140, r = 100, t = Math.max(4e-3, Math.min(1, v / 100));
  const P = (q, rr = r) => [cx - rr * Math.cos(Math.PI * q), cy - rr * Math.sin(Math.PI * q)];
  const arc = (q0, q1, rr = r) => {
    const [x0, y0] = P(q0, rr), [x1, y1] = P(q1, rr);
    return `M${x0.toFixed(1)} ${y0.toFixed(1)} A${rr} ${rr} 0 0 1 ${x1.toFixed(1)} ${y1.toFixed(1)}`;
  };
  let deco = "";
  if (lv) {
    for (let i = 0; i < 5; i++) {
      const q0 = i / 5 + 0.012, q1 = (i + 1) / 5 - 0.012;
      deco += `<path d="${arc(q0, q1, r + 17)}" fill="none" stroke="${(i + 0.5) / 5 <= t ? "rgba(255,255,255,.75)" : "rgba(255,255,255,.25)"}" stroke-width="2.2" stroke-linecap="round"/>`;
      const [lx, ly] = P((i + 0.5) / 5, r + 33);
      deco += `<text x="${lx.toFixed(1)}" y="${(ly + 4).toFixed(1)}" text-anchor="middle" font-size="11" fill="rgba(255,255,255,.8)" font-family="Outfit, system-ui">N${i + 1}</text>`;
    }
  }
  const [kx, ky] = P(t);
  return `<svg class="gauge" viewBox="${lv ? "-14 -30 288 182" : "0 20 260 132"}" role="img" aria-label="${sub}: ${v} de 100"><defs><linearGradient id="gArc${lv ? 1 : 0}" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#efa375"/><stop offset="1" stop-color="${fill}"/></linearGradient></defs>${deco}<path d="${arc(0, 1)}" fill="none" stroke="${track}" stroke-width="15" stroke-linecap="round"/><path d="${arc(0, t)}" fill="none" stroke="url(#gArc${lv ? 1 : 0})" stroke-width="15" stroke-linecap="round"/><circle cx="${kx.toFixed(1)}" cy="${ky.toFixed(1)}" r="5" fill="${lv ? "#fff" : css("--surface")}" opacity=".95"/><text x="${cx}" y="${cy - 58}" text-anchor="middle" font-size="12.5" letter-spacing=".3" fill="${ink}" opacity=".85" font-family="Outfit, system-ui">${sub}</text><text x="${cx}" y="${cy - 6}" text-anchor="middle" font-size="58" font-weight="600" fill="${ink}" font-family="Outfit, system-ui" letter-spacing="-1">${v}</text></svg>`;
}
function radar(series, keys, compact) {
  keys = keys || IND.map((i) => i.k).filter((k) => series.some((s) => s.vals[k] != null));
  const n = keys.length;
  if (n < 3) return "";
  const cx = 170, cy = 150, R = compact ? 92 : 100, ang = (i) => -Math.PI / 2 + i * 2 * Math.PI / n;
  const pt = (i, v) => [cx + R * v / 100 * Math.cos(ang(i)), cy + R * v / 100 * Math.sin(ang(i))];
  const ln = css("--line");
  let g = "";
  for (const lv of [20, 40, 60, 80, 100]) g += `<polygon points="${keys.map((_, i) => pt(i, lv).map((x) => x.toFixed(1)).join(",")).join(" ")}" fill="none" stroke="${ln}" stroke-width="${lv === 100 ? 1.2 : 0.8}" stroke-dasharray="${lv === 100 ? "" : "2 3"}"/>`;
  keys.forEach((k, i) => {
    const [x, y] = pt(i, 100);
    g += `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="${ln}" stroke-width=".8"/>`;
  });
  series.forEach((s, si) => {
    const top = si === series.length - 1, pts = keys.map((k, i) => pt(i, s.vals[k] ?? 0));
    g += `<polygon points="${pts.map((p) => p.map((x) => x.toFixed(1)).join(",")).join(" ")}" fill="${s.color}" fill-opacity="${top ? 0.32 : 0.08}" stroke="${s.color}" stroke-width="${top ? 2 : 1.6}"${s.dash ? ' stroke-dasharray="5 4"' : ""} stroke-linejoin="round"/>`;
    if (top) pts.forEach((p) => {
      g += `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="3.6" fill="${s.color}" stroke="${css("--surface")}" stroke-width="1.6"/>`;
    });
  });
  const main = series[series.length - 1];
  keys.forEach((k, i) => {
    const [x, y] = pt(i, compact ? 124 : 128), c = Math.cos(ang(i));
    const anchor = Math.abs(c) < 0.2 ? "middle" : c > 0 ? "start" : "end";
    const v = main.vals[k];
    g += `<text x="${x.toFixed(1)}" y="${(y - 4).toFixed(1)}" text-anchor="${anchor}" font-size="12.5" fill="${css("--muted")}" font-family="Outfit, system-ui">${IND_BY[k].short}</text><text x="${x.toFixed(1)}" y="${(y + 14).toFixed(1)}" text-anchor="${anchor}" font-size="16" font-weight="600" fill="${css("--ink")}" font-family="Outfit, system-ui">${v ?? "\u2013"}</text>`;
  });
  const legend = series.length > 1 ? `<div class="legend">${series.map((s) => `<span><i style="background:${s.color}"></i>${s.label}</span>`).join("")}</div>` : "";
  return `<svg class="radar" viewBox="0 0 340 300" role="img" aria-label="Gr\xE1fica de radar de tus indicadores">${g}</svg>${legend}`;
}
function listRows(h, spread, prelimHyd) {
  return IND.filter((i) => h[i.k] != null).map((i) => {
    const lbl = i.k === "hidratacion" && prelimHyd ? `${i.name} <span class="prelim">(prelim.)</span>` : i.name;
    return `<div class="irow"><span>${lbl}</span><div class="ibar"><i style="width:${h[i.k]}%"></i></div><b>${h[i.k]}${spread && spread[i.k] ? `<small>\xB1${spread[i.k]}</small>` : ""}</b></div>`;
  }).join("");
}
const RECO = { hidratacion: ["hialuronico", "S\xE9rum hidratante", "drop"], brillo: ["niacinamida", "S\xE9rum equilibrante", "drop"], textura: ["salicilico", "T\xF3nico exfoliante suave", "bottle"], manchas: ["vitc", "S\xE9rum iluminador", "drop"], rojez: ["ceramidas", "Crema calmante", "tube"], ojeras: ["cafeina", "Contorno de ojos", "tube"] };
function prodIcon(kind, i) {
  const c = [["#d98657", "#c46273"], ["#b83d65", "#7a2748"], ["#8b6ad6", "#5a4499"]][i % 3];
  const body = kind === "drop" ? `<rect x="15" y="16" width="18" height="24" rx="5" fill="url(#pg${i})"/><rect x="19" y="9" width="10" height="8" rx="2" fill="#3b2a30"/><rect x="21" y="4" width="6" height="6" rx="3" fill="#3b2a30"/><rect x="18" y="22" width="12" height="7" rx="2" fill="#fff" opacity=".75"/>` : kind === "tube" ? `<path d="M16 8h16l-2 30a3 3 0 0 1-3 3h-6a3 3 0 0 1-3-3z" fill="url(#pg${i})"/><rect x="18" y="38" width="12" height="6" rx="1.5" fill="#3b2a30"/><rect x="19" y="16" width="10" height="9" rx="2" fill="#fff" opacity=".75"/>` : `<rect x="14" y="14" width="20" height="28" rx="4" fill="url(#pg${i})"/><rect x="18" y="6" width="12" height="9" rx="2" fill="#3b2a30"/><rect x="17" y="22" width="14" height="9" rx="2" fill="#fff" opacity=".75"/>`;
  return `<svg viewBox="0 0 48 48" aria-hidden="true"><defs><linearGradient id="pg${i}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c[0]}"/><stop offset="1" stop-color="${c[1]}"/></linearGradient></defs>${body}</svg>`;
}
function recoItems(hv) {
  const used = /* @__PURE__ */ new Set();
  const weak = IND.filter((i) => hv[i.k] != null).sort((a, b) => hv[a.k] - hv[b.k]);
  const out = [];
  for (const i of weak) {
    const [key, label, kind] = RECO[i.k];
    if (used.has(key) || !ING[key]) continue;
    used.add(key);
    out.push([key, label, kind, i]);
    if (out.length === 2) break;
  }
  out.push(["fps", "Todos los d\xEDas", "tube", null]);
  return out.map(([key, label, kind, i], j) => `<button type="button" class="pitem ilink" data-ing="${key}"><span class="pimg">${prodIcon(kind, j)}</span><span class="ptxt"><b>${ING[key].n}</b><small>${label}${i ? " \xB7 para " + i.name.toLowerCase() : ""}</small></span><svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M9 6l6 6-6 6"/></svg></button>`).join("");
}
function smoothPath(ctx, pts) {
  const n = pts.length;
  if (n < 3) return;
  const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  let m = mid(pts[n - 1], pts[0]);
  ctx.moveTo(m.x, m.y);
  for (let i = 0; i < n; i++) {
    const p = pts[i], q = pts[(i + 1) % n], mm = mid(p, q);
    ctx.quadraticCurveTo(p.x, p.y, mm.x, mm.y);
  }
  ctx.closePath();
}
function drawGlowMap(ctx, polys, zones, k) {
  const [field, , rgb] = MAP_METRIC[ui.mapMetric || "brillo"];
  const W = ctx.canvas.width;
  ctx.save();
  ctx.globalCompositeOperation = "source-over";
  try {
    ctx.filter = `blur(${Math.round(W / 40)}px)`;
  } catch {
  }
  for (const z of ZONES) {
    const pts = polys[z.key];
    if (!pts || !zones[z.key]) continue;
    const v = zones[z.key][field] ?? 0, xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
    const cx = avg(...xs), cy = avg(...ys), rad = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) * 0.62;
    const a = 0.38 + 0.62 * Math.min(1, v / 45);
    const gr = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
    gr.addColorStop(0, `rgba(255,240,190,${(a * 0.9).toFixed(2)})`);
    gr.addColorStop(0.4, `rgba(${rgb.join(",")},${(a * 0.62).toFixed(2)})`);
    gr.addColorStop(1, `rgba(${rgb.join(",")},0)`);
    ctx.fillStyle = gr;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rad * (xs.length && Math.max(...xs) - Math.min(...xs) > Math.max(...ys) - Math.min(...ys) ? 1 : 0.7), rad * (Math.max(...xs) - Math.min(...xs) > Math.max(...ys) - Math.min(...ys) ? 0.6 : 1), 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  ctx.save();
  ctx.strokeStyle = "rgba(255,255,255,.78)";
  ctx.lineWidth = Math.max(1.2, W / 420);
  ctx.lineJoin = "round";
  ctx.shadowColor = "rgba(255,255,255,.6)";
  ctx.shadowBlur = 4;
  for (const z of ZONES) {
    const pts = polys[z.key];
    if (!pts) continue;
    ctx.beginPath();
    smoothPath(ctx, pts);
    ctx.stroke();
  }
  ctx.restore();
}
function areaRatio(metric) {
  const bit = { brillo: 1, manchas: 2, rojez: 4 }[metric];
  const lay = state.best && state.best.layers;
  if (!bit || !lay) return null;
  let inz = 0, hit = 0;
  for (let i = 0; i < lay.length; i++) {
    const f = lay[i];
    if (f >> 4) {
      inz++;
      if (f & bit) hit++;
    }
  }
  return inz ? hit / inz * 100 : null;
}
function mapInfo() {
  const m = state.metrics;
  if (!m || !m.zones) return "";
  const met = ui.mapMetric || "brillo", [field, label] = MAP_METRIC[met];
  const vals = ZONES.map((z) => [z, m.zones[z.key] ? m.zones[z.key][field] ?? 0 : 0]).sort((a, b) => b[1] - a[1]);
  const mean = Math.round(avg(...vals.map((v) => v[1]))), ar = areaRatio(met);
  return `<span>${ar != null ? "\xC1rea marcada" : "Zona m\xE1s marcada"}<b>${ar != null ? ar.toFixed(1).replace(".", ",") + " %" : vals[0][0].name}</b></span><span>Intensidad<b>${mean} %</b></span><span>M\xE1s marcada<b>${vals[0][0].name}</b></span>`;
}
function trendOf(h, key) {
  const get = (a) => key === "score" ? a.score : healthOf(a)[key];
  const v = h.map(get).filter((x) => x != null);
  if (v.length < 2) return null;
  const k = v.length >= 4 ? 2 : 1;
  const first = Math.round(avg(...v.slice(0, k))), last = Math.round(avg(...v.slice(-k)));
  return { first, last, d: last - first };
}
const trendWord = (d) => d >= 5 ? "Mejor\xF3" : d <= -5 ? "Empeor\xF3" : "Se mantiene";
const trendCls = (d) => d >= 5 ? "good" : d <= -5 ? "bad" : "";
function trendChart(h, key, W = 640, H = 240) {
  const get = (a) => key === "score" ? a.score : healthOf(a)[key];
  const pts = h.map((a, i) => [i, get(a)]).filter((p) => p[1] != null);
  if (pts.length < 2) return '<p class="small muted">Este indicador necesita dos o m\xE1s an\xE1lisis guardados.</p>';
  const L = 44, R = 16, T = 16, B = 36, n = h.length;
  const x = (i) => L + (n === 1 ? 0 : i * (W - L - R) / (n - 1)), y = (v) => T + (100 - v) * (H - T - B) / 100;
  const ac = css("--accent");
  let g = `<defs><linearGradient id="tg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${ac}" stop-opacity=".32"/><stop offset="1" stop-color="${ac}" stop-opacity="0"/></linearGradient></defs>`;
  for (const v of [0, 50, 75, 100]) g += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="${css("--line")}" stroke-width="1"${v === 75 ? ' stroke-dasharray="4 4"' : ""}/><text x="${L - 8}" y="${y(v) + 5}" text-anchor="end" font-size="14" fill="${css("--muted")}" font-family="Outfit, system-ui">${v}</text>`;
  const step = Math.ceil(n / 6);
  h.forEach((e, i) => {
    if (i % step === 0 || i === n - 1) g += `<text x="${x(i)}" y="${H - 10}" text-anchor="${i === 0 ? "start" : i === n - 1 ? "end" : "middle"}" font-size="14" fill="${css("--muted")}">${fmtDate(e.t)}</text>`;
  });
  const line = pts.map(([i, v]) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  g += `<polygon points="${x(pts[0][0]).toFixed(1)},${y(0)} ${line} ${x(pts[pts.length - 1][0]).toFixed(1)},${y(0)}" fill="url(#tg)"/>`;
  g += `<polyline points="${line}" fill="none" stroke="${ac}" stroke-width="3.5" stroke-linejoin="round" stroke-linecap="round"/>`;
  pts.forEach(([i, v], j) => {
    g += `<circle cx="${x(i).toFixed(1)}" cy="${y(v).toFixed(1)}" r="${j === pts.length - 1 ? 6.5 : 4.5}" fill="${css("--surface")}" stroke="${ac}" stroke-width="3"/>`;
  });
  const lp = pts[pts.length - 1];
  g += `<text x="${x(lp[0]) - 10}" y="${y(lp[1]) - 12}" text-anchor="end" font-size="16" font-weight="700" fill="${css("--ink")}" font-family="Outfit, system-ui">${lp[1]}</text>`;
  return `<div class="chartbox"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Evoluci\xF3n">${g}</svg></div>`;
}
function progressSummary(h) {
  const t = trendOf(h, "score");
  if (!t) return `<div class="verdict"><div class="vbig">\u2013</div><div><b>A\xFAn no se puede comparar</b><p class="small muted">${h.length ? "Ya tienes un an\xE1lisis guardado. Haz otro en una o dos semanas, en el mismo lugar y con luz parecida, para saber si tu piel mejora." : "Haz tu primer an\xE1lisis en \u201CAnalizar\u201D. Cada resultado se guarda aqu\xED autom\xE1ticamente."}</p></div></div>`;
  const days = Math.max(1, Math.round((h[h.length - 1].t - h[0].t) / 864e5));
  const rows = IND.map((i) => [i, trendOf(h, i.k)]).filter((r) => r[1]);
  const better = rows.filter((r) => r[1].d >= 5).map((r) => r[0].name.toLowerCase()), worse = rows.filter((r) => r[1].d <= -5).map((r) => r[0].name.toLowerCase());
  const msg = t.d >= 5 ? `Tu puntaje subi\xF3 de ${t.first} a ${t.last} en ${days} d\xEDa${days > 1 ? "s" : ""}. \xA1Tu rutina est\xE1 funcionando!` : t.d <= -5 ? `Tu puntaje baj\xF3 de ${t.first} a ${t.last} en ${days} d\xEDa${days > 1 ? "s" : ""}. Revisa la rutina y el protector solar, o si las fotos se tomaron con otra luz.` : `Tu puntaje se mantiene (${t.first} \u2192 ${t.last}) en ${days} d\xEDa${days > 1 ? "s" : ""}. Los cambios en la piel suelen verse despu\xE9s de 4 a 6 semanas.`;
  return `<div class="verdict ${trendCls(t.d)}"><div class="vbig">${t.d > 0 ? "+" : ""}${t.d}</div><div><b>${trendWord(t.d)}</b><p class="small">${msg}</p>${better.length ? `<p class="small"><span class="delta good">Mejor</span> ${better.join(", ")}</p>` : ""}${worse.length ? `<p class="small"><span class="delta bad">A cuidar</span> ${worse.join(", ")}</p>` : ""}</div></div>`;
}
function renderHistory() {
  const h = myAnalyses();
  $("histTitle").textContent = "Historial de " + perfil().nombre;
  $("histVerdict").innerHTML = progressSummary(h);
  const keys = [["score", "Puntaje general"], ...IND.map((i) => [i.k, i.name])];
  const sel = ui.histKey || "score";
  $("histKeys").innerHTML = h.length >= 2 ? keys.map(([k, n]) => `<button type="button" class="chip${k === sel ? " on" : ""}" data-hkey="${k}">${n}</button>`).join("") : "";
  $("histChart").innerHTML = h.length >= 2 ? trendChart(h, sel) : '<p class="small muted">Con dos o m\xE1s an\xE1lisis ver\xE1s aqu\xED la gr\xE1fica de evoluci\xF3n.</p>';
  $("histRadar").innerHTML = h.length >= 2 ? radar([{ vals: healthOf(h[0]), color: css("--muted"), label: "Primer an\xE1lisis (" + fmtDate(h[0].t) + ")", dash: true }, { vals: healthOf(h[h.length - 1]), color: css("--accent"), label: "\xDAltimo (" + fmtDate(h[h.length - 1].t) + ")" }]) : h.length ? radar([{ vals: healthOf(h[0]), color: css("--accent"), label: "" }]) : "";
  $("histList").innerHTML = h.length ? [...h].reverse().map((a, j, arr) => {
    const prev = arr[j + 1];
    const d = prev && prev.score != null && a.score != null ? a.score - prev.score : null;
    const hv = healthOf(a);
    return `<article class="hitem"><img src="${a.thumb || ""}" alt=""><div><b>${fmtDateTime(a.t)}</b><span>${a.type || "\u2013"}${a.tone ? " \xB7 piel " + a.tone.toLowerCase() : ""}${a.quality ? " \xB7 calidad " + a.quality : ""}</span><span class="mini">${IND.filter((i) => hv[i.k] != null).map((i) => `${i.short} ${hv[i.k]}`).join(" \xB7 ")}</span></div><div class="hscore">${a.score ?? "\u2013"}<small>${d == null ? "puntaje" : `<span class="delta ${trendCls(d)}">${d > 0 ? "+" : ""}${d}</span>`}</small></div><button type="button" class="btn link hdel" data-id="${a.id}">Borrar</button></article>`;
  }).join("") : '<p class="small muted">Este perfil todav\xEDa no tiene an\xE1lisis. Ve a \u201CAnalizar\u201D para hacer el primero.</p>';
  $("dbInfo").textContent = `${DB.list("perfiles").length} perfiles \xB7 ${DB.list("analisis").length} an\xE1lisis guardados \xB7 ${DB.list("fotos").length} fotos \xB7 guardado en ${DB.mode === "indexeddb" ? "la base de datos del dispositivo (IndexedDB)" : "el almacenamiento simple del navegador"}.`;
}
function renderReport() {
  const h = myAnalyses(), p = perfil();
  $("repName").textContent = p ? p.nombre : "";
  if (!h.length) {
    $("repBody").innerHTML = '<p class="muted">Todav\xEDa no hay an\xE1lisis guardados en este perfil. Haz uno en \u201CAnalizar\u201D y aqu\xED aparecer\xE1 tu reporte.</p>';
    $("repActions").hidden = true;
    return;
  }
  $("repActions").hidden = false;
  const last = h[h.length - 1], first = h[0], hl = healthOf(last), hf = healthOf(first), t = trendOf(h, "score");
  const ac = css("--accent");
  const rows = IND.filter((i) => hl[i.k] != null).map((i) => {
    const tr = trendOf(h, i.k);
    return `<tr><td>${i.name}</td><td class="num">${h.length > 1 && hf[i.k] != null ? hf[i.k] : "\u2013"}</td><td class="num"><b>${hl[i.k]}</b></td><td class="num">${tr ? `<span class="delta ${trendCls(tr.d)}">${tr.d > 0 ? "+" : ""}${tr.d}</span>` : "\u2013"}</td><td><span class="lvl lv-${verdictOf(hl[i.k])}">${verdictOf(hl[i.k])}</span></td></tr>`;
  }).join("");
  const weak = IND.filter((i) => hl[i.k] != null).sort((a, b) => hl[a.k] - hl[b.k]).slice(0, 3);
  $("repBody").innerHTML = `
    <div class="repstats">
      <div><span>An\xE1lisis guardados</span><b>${h.length}</b></div>
      <div><span>Periodo</span><b>${h.length > 1 ? fmtDate(first.t) + " \u2013 " + fmtDate(last.t) : fmtDate(last.t)}</b></div>
      <div><span>Tipo de piel</span><b>${last.type || "\u2013"}</b></div>
      <div><span>Cambio del puntaje</span><b>${t ? `${t.d > 0 ? "+" : ""}${t.d} \xB7 ${trendWord(t.d)}` : "\u2013"}</b></div>
    </div>
    <div class="repgrid">
      <div class="hero mini">${gauge(last.score ?? 0)}<p class="small">${scoreTitle(last.score ?? 0)} \xB7 ${fmtDateTime(last.t)}</p></div>
      <div class="softcard"><h3>Indicadores</h3>${radar(h.length > 1 ? [{ vals: hf, color: css("--muted"), label: "Primer an\xE1lisis", dash: true }, { vals: hl, color: ac, label: "\xDAltimo an\xE1lisis" }] : [{ vals: hl, color: ac, label: "" }])}</div>
    </div>
    <div class="tablebox"><table><thead><tr><th>Indicador</th><th>Primero</th><th>\xDAltimo</th><th>Cambio</th><th>Estado</th></tr></thead><tbody>${rows}</tbody></table></div>
    ${h.length > 1 ? `<div class="softcard repchart"><h3>Evoluci\xF3n del puntaje general</h3>${trendChart(h, "score")}</div>` : ""}
    <div class="softcard"><h3>Qu\xE9 cuidar primero</h3><ol class="tips">${weak.map((i) => `<li><b>${i.name} (${hl[i.k]}/100)</b><span>${i.tip}</span></li>`).join("")}</ol></div>
    <p class="tiny muted">Indicadores de 0 a 100: m\xE1s alto es mejor. La hidrataci\xF3n es una estimaci\xF3n a partir de la textura de la foto y de tus respuestas. Cambios menores de 5 puntos est\xE1n dentro de la variaci\xF3n normal de la c\xE1mara. Lector de Piel es un prototipo cosm\xE9tico para una feria de ciencias; no reemplaza a un dermat\xF3logo.</p>`;
}
async function collectReportCss() {
  let styles = [...document.querySelectorAll("style")].map((s) => s.textContent).filter((t) => t.length < 25e4).join("\n");
  if (styles.trim().length > 500) return styles;
  try {
    const r = await fetch("app.css");
    if (r.ok) return await r.text();
  } catch {
  }
  try {
    return [...document.styleSheets].map((ss) => {
      try {
        return [...ss.cssRules].map((r) => r.cssText).join("\n");
      } catch {
        return "";
      }
    }).join("\n");
  } catch {
    return "";
  }
}
async function downloadReport() {
  const styles = await collectReportCss();
  const themeAttr = document.documentElement.dataset.theme ? ` data-theme="${document.documentElement.dataset.theme}"` : "";
  const html = `<!doctype html><html lang="es"${themeAttr}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Reporte de piel \u2013 ${esc(perfil().nombre)}</title><style>${styles}</style></head><body><main class="wrap"><section class="card">${$("repDoc").innerHTML.replace(/<div class="actions" id="repActions"[\s\S]*?<\/div>/, "")}</section></main></body></html>`;
  await downloadFile(`reporte_piel_${perfil().nombre.replace(/\W+/g, "_")}_${(/* @__PURE__ */ new Date()).toISOString().slice(0, 10)}.html`, new Blob([html], { type: "text/html" }));
}
const VKEY = "lectorPiel.voz";
const voz = {
  on: store.get(VKEY, true) !== false,
  voice: null,
  last: "",
  lastT: 0,
  speaking: false,
  hintCur: "",
  hintSince: 0,
  native: !!(window.AndroidApp && window.AndroidApp.speak)
};
function pickVoice() {
  if (!("speechSynthesis" in window)) return null;
  const vs = speechSynthesis.getVoices().filter((v) => /^es([-_]|$)/i.test(v.lang));
  if (!vs.length) return null;
  const score = (v) => {
    const n = v.name.toLowerCase();
    let s = 0;
    if (/natural|neural|online|premium|enhanced|mejorada|wavenet/.test(n)) s += 50;
    if (/google/.test(n)) s += 25;
    if (/es[-_](ec)/i.test(v.lang)) s += 16;
    else if (/es[-_](co|pe|mx|us|419|cl|ar)/i.test(v.lang)) s += 12;
    else if (/es[-_]es/i.test(v.lang)) s += 6;
    if (!v.localService) s += 5;
    if (/espeak|robot|compact/.test(n)) s -= 60;
    return s;
  };
  return vs.sort((a, b) => score(b) - score(a))[0];
}
if ("speechSynthesis" in window) {
  voz.voice = pickVoice();
  speechSynthesis.addEventListener && speechSynthesis.addEventListener("voiceschanged", () => {
    voz.voice = pickVoice();
  });
}
const canSpeak = () => voz.native || "speechSynthesis" in window;
function cleanSpeech(t) {
  return String(t).replace(/…/g, ".").replace(/\s*\(([^)]*)\)/g, ", $1,").replace(/(\d+)\/100/g, "$1 de 100").replace(/±\s*\d+/g, "").replace(/\bfps\s*50\+/gi, "factor cincuenta o m\xE1s").replace(/\bfps\b/gi, "factor").replace(/\bUV\b/g, "U V").replace(/%/g, " por ciento").replace(/\s+/g, " ").trim();
}
function say(text, o = {}) {
  if (!voz.on || !text || !canSpeak()) return;
  const now = Date.now();
  voz.last = text;
  voz.lastT = now;
  const t = cleanSpeech(text);
  if (voz.native) {
    try {
      window.AndroidApp.speak(t, o.queue ? 1 : 0);
    } catch {
    }
    return;
  }
  try {
    if (!o.queue) speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(t);
    if (voz.voice) {
      u.voice = voz.voice;
      u.lang = voz.voice.lang;
    } else u.lang = "es-US";
    u.rate = o.rate || 0.97;
    u.pitch = 1.03;
    u.volume = 1;
    u.onstart = () => {
      voz.speaking = true;
    };
    u.onend = u.onerror = () => {
      voz.speaking = false;
    };
    speechSynthesis.speak(u);
  } catch {
  }
}
function shutUp() {
  try {
    if (voz.native) window.AndroidApp.stopSpeaking();
    else if ("speechSynthesis" in window) speechSynthesis.cancel();
  } catch {
  }
  voz.speaking = false;
}
function sayHint(msg) {
  const now = Date.now();
  if (msg !== voz.hintCur) {
    voz.hintCur = msg;
    voz.hintSince = now;
    return;
  }
  if (now - voz.hintSince < 650) return;
  if (msg === voz.last && now - voz.lastT < 9e3) return;
  if (now - voz.lastT < 2600) return;
  say(msg);
}
function renderVozBtn() {
  const b = $("vozBtn");
  if (!b) return;
  b.hidden = !canSpeak();
  b.setAttribute("aria-pressed", voz.on ? "true" : "false");
  b.title = voz.on ? "Voz activada: toca para silenciar" : "Voz apagada: toca para activar";
  b.classList.toggle("off", !voz.on);
  $("vozLbl").textContent = voz.on ? "Voz" : "Silencio";
}
const SPK_BEST = { hidratacion: "la hidrataci\xF3n", brillo: "el control de la grasa", textura: "los poros", manchas: "el tono uniforme", rojez: "la calma de tu piel", ojeras: "la zona de los ojos" };
const SPK_CARE = { hidratacion: "la hidrataci\xF3n", brillo: "el exceso de grasa", textura: "los poros y la textura", manchas: "las manchas", rojez: "el enrojecimiento", ojeras: "las ojeras" };
function speechResult() {
  const m = state.metrics;
  if (!m) return "";
  const p = photoSummary(m), sc = Object.fromEntries(p.concerns.map((c) => [c.k, c.v])), hv = healthOf({ scores: sc });
  const best = IND.filter((i) => hv[i.k] != null).sort((a, b) => hv[b.k] - hv[a.k]), worst = best[best.length - 1];
  const title = scoreTitle(p.score).replace(/[¡!]/g, "");
  return `Listo. Tu puntaje de piel es ${p.score} de 100. ${title}. Lo mejor de tu piel: ${SPK_BEST[best[0].k]} y ${SPK_BEST[best[1].k]}. ` + (hv[worst.k] < 75 ? `Lo que conviene cuidar es ${SPK_CARE[worst.k]}. Te recomiendo: ${worst.tip.charAt(0).toLowerCase() + worst.tip.slice(1)} ` : "No hay nada marcado que cuidar. ") + "Cuando quieras, responde las preguntas y te armo tu rutina.";
}
function speechRoutine(d) {
  const a = answers(), r = buildRoutine(d, a);
  const list = (arr) => {
    const x = arr.map((s) => s[0].replace(/\s*\(.*?\)/g, "").toLowerCase());
    return x.length > 1 ? x.slice(0, -1).join(", ") + " y " + x[x.length - 1] : x.join("");
  };
  return `Tu tipo de piel es ${d.type.toLowerCase()}. En la ma\xF1ana: ${list(r.am)}. En la noche: ${list(r.pm)}. Y lo m\xE1s importante: protector solar todos los d\xEDas.`;
}
function speechHistory() {
  const h = myAnalyses(), t = trendOf(h, "score");
  if (!t) return h.length ? "Ya tienes tu primer an\xE1lisis guardado. Repite en una o dos semanas para ver si tu piel mejora." : "";
  return t.d >= 5 ? `\xA1Buenas noticias! Tu piel mejor\xF3. Tu puntaje subi\xF3 de ${t.first} a ${t.last}.` : t.d <= -5 ? `Tu puntaje baj\xF3 de ${t.first} a ${t.last}. Revisemos la rutina y el protector solar.` : `Tu piel se mantiene estable, con un puntaje de ${t.last}. Los cambios suelen verse despu\xE9s de cuatro a seis semanas.`;
}
const level = (v) => v >= 60 ? "Alto" : v >= 35 ? "Moderado" : "Bajo";
function renderAnalysis() {
  const m = state.metrics, p = photoSummary(m);
  $("example2").hidden = !state.example;
  $("kQuality").textContent = m.quality != null ? m.quality + "/100" : "\u2013";
  $("kFrames").textContent = m.frames || 1;
  $("kStable").textContent = m.stability != null ? m.stability + " %" : "1 foto";
  $("analysisSub").textContent = m.frames > 1 ? `Medimos cinco zonas en ${m.frames} fotos y usamos el valor central de cada medida.` : "Medimos cinco zonas de tu rostro en la foto.";
  const curA = answers(), hasA = hasCoreAnswers(curA);
  const sc = Object.fromEntries(p.concerns.map((c) => [c.k, c.v])), hv = healthOf({ scores: sc, answers: hasA ? curA : null });
  const spr = Object.fromEntries(p.concerns.filter((c) => c.s).map((c) => [c.k, c.s]));
  $("concerns").innerHTML = listRows(hv, spr, !hasA);
  $("recoList").innerHTML = recoItems(hv);
  $("radar2").innerHTML = radar([{ vals: hv, color: css("--accent"), label: "" }], null, true);
  const best = IND.filter((i) => hv[i.k] != null).sort((a, b) => hv[b.k] - hv[a.k]), worst = best[best.length - 1];
  $("heroAnalysis").innerHTML = `Lo mejor de tu piel: <b>${best[0].name.toLowerCase()} (${hv[best[0].k]})</b> y <b>${best[1].name.toLowerCase()} (${hv[best[1].k]})</b>.`;
  $("heroCare").textContent = hv[worst.k] < 75 ? `${worst.name} est\xE1 en ${hv[worst.k]}/100. ${worst.tip}` : "No hay nada marcado que cuidar. Mant\xE9n tu rutina y el protector solar.";
  $("mapInfo").innerHTML = mapInfo();
  $("photoHint").textContent = [...state.warnings || [], "Por el brillo medido, la foto sugiere piel " + p.photoType.toLowerCase() + "."].join(" ");
  $("scoreRing").innerHTML = gauge(p.score);
  $("scoreText").textContent = scoreTitle(p.score);
  $("scoreSub").textContent = p.score >= 80 ? "Tu piel se ve equilibrada en casi todos los indicadores." : p.score >= 65 ? "Vas bien, con uno o dos puntos que conviene cuidar." : p.score >= 50 ? "Hay varias cosas que mejorar con una rutina constante." : "Con una rutina constante ver\xE1s cambios en unas semanas.";
  $("toneBox").innerHTML = p.tone ? `<span class="toneSw" style="background:${toneColor(p.tone.ita)}"></span><span><b>Tono de piel: ${p.tone.cat}</b><small>ITA\xB0 ${p.tone.ita} \xB7 aproximado, depende de la luz</small></span>` : "";
  $("zoneRows").innerHTML = ZONES.map((z) => {
    const v = m.zones[z.key], s = m.spread && m.spread[z.key] || {};
    const cell = (k) => `<td class="num">${v[k]}${s[k] != null ? `<span class="muted"> \xB1${s[k]}</span>` : ""}</td>`;
    return `<tr><td><span class="sw" style="background:var(${z.color})"></span>${z.name}</td>${cell("shine")}${cell("red")}${cell("texture")}${cell("spots")}<td class="num">${v.n ?? "\u2013"}</td></tr>`;
  }).join("");
  document.querySelectorAll("[data-layer]").forEach((c) => c.classList.toggle("on", c.dataset.layer === (state.layer || "mapa")));
  drawView();
}
function ring(v) {
  const r = 34, c = 2 * Math.PI * r, col = v >= 75 ? css("--ok") : v >= 55 ? css("--z3") : css("--warn");
  return `<svg viewBox="0 0 84 84" width="84" height="84" role="img" aria-label="Puntaje ${v} de 100"><circle cx="42" cy="42" r="${r}" fill="none" stroke="${css("--line")}" stroke-width="8"/><circle cx="42" cy="42" r="${r}" fill="none" stroke="${col}" stroke-width="8" stroke-linecap="round" stroke-dasharray="${(c * v / 100).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 42 42)"/><text x="42" y="49" text-anchor="middle" font-size="22" font-weight="700" fill="${css("--ink")}" font-family="Outfit, system-ui">${v}</text></svg>`;
}
const toneColor = (ita) => {
  const t = Math.max(0, Math.min(1, (ita + 30) / 90));
  const mix = (a, b) => Math.round(a + (b - a) * t);
  return `rgb(${mix(92, 246)},${mix(58, 214)},${mix(40, 190)})`;
};
function drawView() {
  const cv = $("view"), ctx = cv.getContext("2d");
  if (state.example || !state.best) {
    cv.width = 520;
    cv.height = 640;
    ctx.fillStyle = css("--surface2");
    ctx.fillRect(0, 0, 520, 640);
    ctx.strokeStyle = css("--line");
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(260, 330, 170, 230, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(200, 290, 30, 11, 0, 0, Math.PI * 2);
    ctx.ellipse(320, 290, 30, 11, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(260, 460, 52, 14, 0, 0, Math.PI * 2);
    ctx.stroke();
    const fake = { frente: [[170, 200], [350, 200], [340, 140], [180, 140]], nariz: [[245, 300], [275, 300], [290, 400], [230, 400]], mejI: [[330, 340], [400, 330], [395, 420], [330, 420]], mejD: [[120, 330], [190, 340], [190, 420], [125, 420]], menton: [[225, 500], [295, 500], [285, 540], [235, 540]] };
    const fp = {};
    for (const z of ZONES) fp[z.key] = fake[z.key].map(([x, y]) => ({ x, y }));
    if (["mapa", "detalle"].includes(state.layer || "mapa") && state.metrics && state.metrics.zones) {
      ctx.fillStyle = "#e9d9d6";
      ctx.fillRect(0, 0, 520, 640);
      ctx.fillStyle = "#d8bfb9";
      ctx.beginPath();
      ctx.ellipse(260, 330, 170, 230, 0, 0, Math.PI * 2);
      ctx.fill();
      drawGlowMap(ctx, fp, state.metrics.zones, 1);
    } else for (const z of ZONES) zonePath(ctx, fp[z.key], css(z.color), z.name, 2.5, 1);
    return;
  }
  const al = state.best.aligned, P = al.P;
  const xs = FACE_OVAL.map((i) => P[i].x), ys = FACE_OVAL.map((i) => P[i].y);
  const fw = Math.max(...xs) - Math.min(...xs), fh = Math.max(...ys) - Math.min(...ys);
  const x0 = Math.max(0, Math.min(...xs) - fw * 0.3), x1 = Math.min(AW, Math.max(...xs) + fw * 0.3), y0 = Math.max(0, Math.min(...ys) - fh * 0.28), y1 = Math.min(AH, Math.max(...ys) + fh * 0.16);
  const k = 520 / (x1 - x0);
  cv.width = 520;
  cv.height = Math.round((y1 - y0) * k);
  ctx.fillStyle = css("--surface2");
  ctx.fillRect(0, 0, cv.width, cv.height);
  ctx.drawImage(al.canvas, x0, y0, x1 - x0, y1 - y0, 0, 0, cv.width, cv.height);
  const T = (p) => ({ x: (p.x - x0) * k, y: (p.y - y0) * k });
  let layer = state.layer || "mapa";
  if (layer === "detalle") layer = ui.mapMetric === "textura" ? "mapa" : ui.mapMetric;
  if (layer === "mapa") {
    const pp = {};
    for (const z of ZONES) pp[z.key] = state.best.polys[z.key].map(T);
    drawGlowMap(ctx, pp, state.metrics.zones, k);
  } else if (layer === "zonas") {
    for (const z of ZONES) zonePath(ctx, state.best.polys[z.key].map(T), css(z.color), z.name, 2.5, k);
  } else if (layer === "puntos") {
    ctx.fillStyle = "rgba(255,255,255,.85)";
    for (let i = 0; i < 468; i++) {
      const q = T(P[i]);
      ctx.fillRect(q.x - 1.2, q.y - 1.2, 2.4, 2.4);
    }
    ctx.strokeStyle = "rgba(255,179,122,.95)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    FACE_OVAL.forEach((i, j) => {
      const q = T(P[i]);
      j ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y);
    });
    ctx.closePath();
    ctx.stroke();
  } else {
    const bit = { brillo: 1, manchas: 2, rojez: 4, ojeras: 8 }[layer], col = { brillo: [0, 230, 255], manchas: [190, 90, 255], rojez: [255, 40, 40], ojeras: [70, 130, 255] }[layer];
    const lay = state.best.layers, img = ctx.getImageData(0, 0, cv.width, cv.height), d = img.data;
    for (let yy = 0; yy < cv.height; yy++) for (let xx = 0; xx < cv.width; xx++) {
      const sx = Math.floor(x0 + xx / k), sy = Math.floor(y0 + yy / k);
      const f = lay[sy * AW + sx];
      const i = (yy * cv.width + xx) * 4;
      if (bit === 8) {
        if (f & 8) {
          d[i] = d[i] * 0.5 + col[0] * 0.5;
          d[i + 1] = d[i + 1] * 0.5 + col[1] * 0.5;
          d[i + 2] = d[i + 2] * 0.5 + col[2] * 0.5;
        } else {
          d[i] *= 0.45;
          d[i + 1] *= 0.45;
          d[i + 2] *= 0.45;
        }
      } else if (f >> 4) {
        if (f & bit) {
          d[i] = col[0];
          d[i + 1] = col[1];
          d[i + 2] = col[2];
        }
      } else {
        d[i] *= 0.45;
        d[i + 1] *= 0.45;
        d[i + 2] *= 0.45;
      }
    }
    ctx.putImageData(img, 0, 0);
    ctx.font = "600 15px Outfit, system-ui, sans-serif";
    ctx.fillStyle = "#fff";
    ctx.fillText({ brillo: "Celeste: reflejos de grasa", manchas: "Morado: puntos m\xE1s oscuros", rojez: "Rojo: zonas m\xE1s rojizas", ojeras: "Azul: zona bajo los ojos que se compara con el p\xF3mulo" }[layer], 12, cv.height - 14);
  }
}
function zonePath(ctx, pts, color, label, lw) {
  ctx.save();
  ctx.beginPath();
  pts.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
  ctx.closePath();
  ctx.globalAlpha = 0.16;
  ctx.fillStyle = color;
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.strokeStyle = color;
  ctx.lineWidth = lw;
  ctx.stroke();
  const cx = avg(...pts.map((p) => p.x)), top = Math.min(...pts.map((p) => p.y));
  ctx.font = "600 13px Outfit, system-ui, sans-serif";
  const tw = ctx.measureText(label).width;
  ctx.fillStyle = color;
  ctx.fillRect(cx - tw / 2 - 6, top - 24, tw + 12, 19);
  ctx.fillStyle = "#fff";
  ctx.fillText(label, cx - tw / 2, top - 10);
  ctx.restore();
}
function renderResult() {
  const a = answers();
  const d = decide(state.metrics, a);
  const r = buildRoutine(d, a);
  $("example4").hidden = !state.example;
  $("skinType").textContent = d.type;
  const tags = [];
  if (d.sensible) tags.push('<span class="tag warn">Sensible</span>');
  if (d.safePreg) tags.push('<span class="tag safe">Apto embarazo/lactancia</span>');
  if (d.safeMed) tags.push('<span class="tag safe">Compat. tratamiento m\xE9dico</span>');
  if (d.safeDerm) tags.push('<span class="tag safe">Barrera calmante</span>');
  if (d.usedNet) tags.push('<span class="tag">Red neuronal v2.6</span>');
  else tags.push(d.agree ? '<span class="tag">La foto coincide</span>' : '<span class="tag warn">La foto sugiere: ' + d.photoType + "</span>");
  $("tags").innerHTML = tags.join(" ");
  const sb = $("safetyBanner");
  if (sb) {
    const notes = [];
    if (d.safePreg) notes.push("Se omitieron retinoides y \xE1cidos exfoliantes fuertes por embarazo/lactancia, priorizando activos suaves como \xE1cido azelaico, ceramidas y filtros minerales.");
    if (d.safeMed) notes.push("Por tu tratamiento dermatol\xF3gico activo, la rutina se limita a limpieza suave, reparaci\xF3n de barrera y fotoprotecci\xF3n para no interferir con tu prescripci\xF3n.");
    if (d.safeDerm) notes.push("Se aplic\xF3 un protocolo calmante sin exfoliantes irritantes pensado para piel con tendencia a ros\xE1cea o dermatitis.");
    sb.hidden = !notes.length;
    if (notes.length) $("safetyText").textContent = notes.join(" ");
  }
  $("typeNote").textContent = d.usedNet ? netModel.meta.factory ? `La red neuronal de la app combin\xF3 tus respuestas y las medidas de la foto, y eligi\xF3 este tipo con ${Math.round(d.net.p * 100)} % de confianza.` : `La red neuronal, afinada con ${netModel.meta.n} voluntarios evaluados por un experto, eligi\xF3 este tipo con ${Math.round(d.net.p * 100)} % de confianza.` : d.agree ? "Tus respuestas y el brillo medido en la foto apuntan al mismo tipo de piel." : "Usamos tus respuestas, que pesan m\xE1s que la foto: la luz y la hora del d\xEDa cambian el brillo medido.";
  const probs = (pr) => `<div class="probs">${TYPES.map((t, i) => `<div><span>${t}</span><i style="width:${Math.round(pr[i] * 100)}%"></i><span class="mono">${Math.round(pr[i] * 100)}%</span></div>`).join("")}</div>`;
  $("sources").innerHTML = [
    `<div class="src"><span>Cuestionario</span><b>${d.rulesType}</b></div>`,
    `<div class="src"><span>Foto (reglas de brillo)</span><b>${d.photoType}</b></div>`,
    d.net ? `<div class="src"><span>${netModel.meta.factory ? "Red neuronal de la app" : `Red neuronal (afinada con ${netModel.meta.n} voluntarios)`}</span><b>${d.net.type}</b>${probs(d.net.probs)}</div>` : `<div class="src off"><span>Red neuronal</span><b>No disponible en este navegador.</b></div>`,
    d.cnn ? `<div class="src"><span>Red de im\xE1genes (Colab)</span><b>${d.cnn.type}</b>${probs(d.cnn.probs)}</div>` : ""
  ].join("");
  const names = { brillo: "controlar el brillo", rojez: "calmar el enrojecimiento", textura: "suavizar la textura y los poros", manchas: "unificar el tono", ojeras: "atenuar las ojeras" };
  const extra = [a.q6 === "frecuente" ? " Como te salen granitos seguido, la rutina incluye ingredientes para prevenirlos." : "", a.q8 && a.q8 !== "diario" ? " Lo que m\xE1s ayudar\xEDa a tu piel es usar protector solar todos los d\xEDas." : ""].join("");
  $("focus").textContent = (r.top.length ? "Seg\xFAn tu foto, conviene " + r.top.map((k) => names[k]).join(" y ") + ", siempre con protector solar diario." : "Tu foto no muestra preocupaciones marcadas. Mant\xE9n una rutina b\xE1sica con protector solar diario.") + extra;
  renderRoutineOnly(d);
  lastDecision = d;
  saveHistory(d);
  renderEvolution();
  renderUV(uv.value == null);
  $("compare").innerHTML = compareText(d);
  $("resRing").innerHTML = gauge(d.score, { levels: false });
  const hv4 = healthOf({ scores: Object.fromEntries(d.concerns.map((c) => [c.k, c.v])), answers: a });
  $("res6").innerHTML = `<div class="head"><h3>Tus indicadores</h3><span class="small muted">0 a 100 \xB7 m\xE1s alto es mejor</span></div><div class="res6">${radar([{ vals: hv4, color: css("--accent"), label: "" }], null, true)}<div class="concerns">${healthBars(hv4)}</div></div>`;
}
function renderRoutineOnly(d0) {
  const a = answers();
  const d = d0 || decide(state.metrics, a);
  const r = buildRoutine(d, a);
  const li = (s) => {
    const k = ingredientFor(s[0] + " " + s[1]);
    return `<li><div><b>${s[0]}</b><span>${s[1]}</span>${k ? `<button type="button" class="ilink" data-ing="${k}">Ver ingrediente: ${ING[k].n}</button>` : ""}</div></li>`;
  };
  $("am").innerHTML = r.am.map(li).join("");
  $("pm").innerHTML = r.pm.map(li).join("");
}
function prefillAnswers() {
  if (hasCoreAnswers(answers())) return;
  const p = perfil();
  if (!p || !p.respuestas) {
    $("prefillNote").hidden = true;
    return;
  }
  setAnswers(p.respuestas);
  $("prefillNote").hidden = false;
}
function updateQuiz() {
  const a = answers();
  const left = QS.filter((q) => !a[q]).length;
  $("toResult").disabled = left > 0;
  $("quizLeft").textContent = left ? `Falta${left > 1 ? "n" : ""} ${left} respuesta${left > 1 ? "s" : ""}` : "Listo para generar tu rutina";
}
function setAnswers(a) {
  for (const [q, v] of Object.entries(a || {})) {
    if (SAFE_QS.includes(q)) {
      const cb = $(q);
      if (cb) cb.checked = !!v;
    } else if (v) {
      const el = document.querySelector(`input[name=${q}][value=${v}]`);
      if (el) el.checked = true;
    }
  }
  updateQuiz();
}
const ING = {
  niacinamida: { n: "Niacinamida", kw: ["niacinamida"], tags: ["brillo", "rojez", "textura", "manchas"], tipos: "Todos, en especial grasa y mixta", conc: "2\u20135 % (hasta 10 %)", uso: "Ma\xF1ana y/o noche, despu\xE9s de limpiar y antes de la hidratante.", ojo: "Muy bien tolerada. Si arde, baja a una concentraci\xF3n de 2\u20135 %.", mezcla: "Combina bien con casi todo, incluso retinol y \xE1cido hialur\xF3nico.", emb: "Se considera segura." },
  salicilico: { n: "\xC1cido salic\xEDlico (BHA)", kw: ["salic\xEDlico", "bha"], tags: ["brillo", "textura"], tipos: "Grasa, mixta, con puntos negros", conc: "0,5\u20132 %", uso: "Limpiador diario o t\xF3nico/s\xE9rum 2\u20133 noches por semana en zona T.", ojo: "Puede resecar. Empieza pocos d\xEDas por semana. Usa protector solar.", mezcla: "No en la misma noche que retinol o \xE1cido glic\xF3lico al empezar.", emb: "En limpiador suele aceptarse; en s\xE9rum, consulta al m\xE9dico." },
  hialuronico: { n: "\xC1cido hialur\xF3nico", kw: ["hialur\xF3nico"], tags: ["seca", "textura"], tipos: "Todos", conc: "0,1\u20132 %", uso: "Sobre la piel ligeramente h\xFAmeda y luego sella con hidratante.", ojo: "En clima muy seco (sierra), siempre ci\xE9rralo con una crema encima.", mezcla: "Combina con todo.", emb: "Seguro." },
  ceramidas: { n: "Ceramidas", kw: ["ceramida"], tags: ["seca", "sensible", "rojez"], tipos: "Seca, sensible, piel irritada", conc: "Sin un porcentaje est\xE1ndar; b\xFAscalas en los primeros ingredientes", uso: "En la hidratante, ma\xF1ana y noche.", ojo: "Muy bien toleradas; ayudan a reparar la barrera de la piel.", mezcla: "Combinan con todo; \xFAtiles junto a retinol.", emb: "Seguras." },
  vitc: { n: "Vitamina C (\xE1cido asc\xF3rbico)", kw: ["vitamina c", "asc\xF3rbico"], tags: ["manchas", "ojeras", "sol"], tipos: "Todos excepto piel muy sensible", conc: "10\u201315 % (derivados m\xE1s suaves si eres sensible)", uso: "En la ma\xF1ana, antes del protector solar. Gu\xE1rdala lejos de la luz.", ojo: "Si se pone naranja oscura, ya se oxid\xF3. Puede picar al inicio.", mezcla: "Mejor no en la misma rutina que \xE1cidos fuertes o per\xF3xido de benzoilo.", emb: "Se considera segura." },
  retinol: { n: "Retinol", kw: ["retinol"], tags: ["textura", "manchas", "brillo"], tipos: "Adultos con textura, poros o l\xEDneas finas", conc: "0,1\u20130,3 % para empezar", uso: "Solo de noche, 2\u20133 veces por semana, en poca cantidad (tama\xF1o de una arveja).", ojo: "Irrita y reseca al principio. Protector solar obligatorio. No en menores de 16 sin indicaci\xF3n.", mezcla: "No la misma noche que \xE1cido glic\xF3lico o salic\xEDlico.", emb: "No usar en embarazo ni lactancia." },
  azelaico: { n: "\xC1cido azelaico", kw: ["azelaico"], tags: ["manchas", "rojez", "textura"], tipos: "Mixta, sensible con rojez, tono irregular", conc: "10 % cosm\xE9tico (15\u201320 % con receta)", uso: "Noches alternas al inicio, luego diario.", ojo: "Puede picar unos minutos las primeras semanas.", mezcla: "Combina bien con niacinamida.", emb: "Se considera de las opciones m\xE1s seguras." },
  glicolico: { n: "\xC1cido glic\xF3lico (AHA)", kw: ["glic\xF3lico", "aha"], tags: ["textura", "manchas"], tipos: "Normal, grasa o mixta no sensible", conc: "5\u201310 %", uso: "1\u20133 noches por semana.", ojo: "Aumenta la sensibilidad al sol. Ev\xEDtalo si tu piel es sensible.", mezcla: "No la misma noche que retinol o salic\xEDlico.", emb: "En baja concentraci\xF3n suele aceptarse; consulta." },
  centella: { n: "Centella asi\xE1tica", kw: ["centella"], tags: ["rojez", "sensible"], tipos: "Sensible, con rojez", conc: "Extracto, sin porcentaje est\xE1ndar", uso: "S\xE9rum o crema, ma\xF1ana y noche.", ojo: "Muy suave.", mezcla: "Combina con todo.", emb: "Generalmente segura." },
  pantenol: { n: "Pantenol (vitamina B5)", kw: ["pantenol"], tags: ["sensible", "seca", "rojez"], tipos: "Seca, sensible", conc: "1\u20135 %", uso: "En crema o s\xE9rum calmante.", ojo: "Muy suave.", mezcla: "Combina con todo.", emb: "Seguro." },
  peroxido: { n: "Per\xF3xido de benzoilo", kw: ["benzoilo"], tags: ["brillo", "textura"], tipos: "Piel con granitos o espinillas", conc: "2,5 % (m\xE1s concentraci\xF3n irrita m\xE1s sin funcionar mucho mejor)", uso: "Capa fina solo sobre los granitos, de noche.", ojo: "Reseca y puede decolorar toallas y almohadas. Si los granos son grandes, dolorosos o dejan cicatriz, consulta a un dermat\xF3logo.", mezcla: "No en la misma rutina que retinol o vitamina C.", emb: "Consulta a tu m\xE9dico." },
  zinc: { n: "Zinc (PCA de zinc)", kw: ["zinc"], tags: ["brillo"], tipos: "Grasa", conc: "Alrededor de 1 %", uso: "En limpiador o s\xE9rum.", ojo: "Suave; ayuda a controlar el brillo.", mezcla: "Combina con niacinamida.", emb: "Seguro." },
  escualano: { n: "Escualano", kw: ["escualano"], tags: ["seca"], tipos: "Seca, normal", conc: "Como aceite o dentro de la crema", uso: "Unas gotas al final de la noche.", ojo: "No es comedog\xE9nico en la mayor\xEDa de personas.", mezcla: "Combina con todo.", emb: "Seguro." },
  glicerina: { n: "Glicerina", kw: ["glicerina"], tags: ["seca"], tipos: "Todos", conc: "3\u201310 % en cremas", uso: "Presente en la mayor\xEDa de hidratantes.", ojo: "Muy bien tolerada.", mezcla: "Combina con todo.", emb: "Segura." },
  cafeina: { n: "Cafe\xEDna (contorno de ojos)", kw: ["cafe\xEDna"], tags: ["ojeras"], tipos: "Todos", conc: "1\u20135 %", uso: "Ma\xF1ana, con toques suaves bajo el ojo.", ojo: "Efecto leve y temporal. Las ojeras tambi\xE9n dependen de gen\xE9tica, sue\xF1o y alergias.", mezcla: "Combina con todo.", emb: "Uso t\xF3pico generalmente seguro." },
  fps: { n: "Protector solar FPS 50+", kw: ["protector solar", "fps"], tags: ["sol", "manchas", "rojez"], tipos: "Todos, todos los d\xEDas", conc: "FPS 50+ y amplio espectro (UVA/UVB)", uso: "Dos dedos de producto para cara y cuello cada ma\xF1ana; reaplica cada 2\u20133 horas al aire libre.", ojo: "En Ecuador el \xEDndice UV llega a extremo casi a diario, incluso nublado.", mezcla: "Siempre el \xFAltimo paso de la ma\xF1ana.", emb: "Prefiere filtros minerales (\xF3xido de zinc, di\xF3xido de titanio)." }
};
function ingredientFor(text) {
  const t = text.toLowerCase();
  for (const [k, v] of Object.entries(ING)) if (v.kw.some((w) => t.includes(w))) return k;
  return null;
}
const TAGN = { brillo: "Brillo", rojez: "Rojez", textura: "Textura", manchas: "Manchas", ojeras: "Ojeras", seca: "Piel seca", sensible: "Sensible", sol: "Sol" };
let ingTag = "", ingQ = "";
function renderProducts(focus) {
  const list = Object.entries(ING).filter(([, v]) => (!ingTag || v.tags.includes(ingTag)) && (!ingQ || (v.n + " " + v.tipos + " " + v.uso).toLowerCase().includes(ingQ)));
  $("ingTags").innerHTML = [["", "Todos"], ...Object.entries(TAGN)].map(([k, n]) => `<button type="button" class="chip${ingTag === k ? " on" : ""}" data-tag="${k}">${n}</button>`).join("");
  $("ingList").innerHTML = list.length ? list.map(([k, v]) => `<details class="ing" id="ing-${k}"${focus === k ? " open" : ""}><summary><b>${v.n}</b><span>${v.tags.map((t) => TAGN[t]).join(" \xB7 ")}</span></summary><dl>
    <dt>Para</dt><dd>${v.tipos}</dd><dt>Concentraci\xF3n</dt><dd>${v.conc}</dd><dt>C\xF3mo usar</dt><dd>${v.uso}</dd><dt>Precauciones</dt><dd>${v.ojo}</dd><dt>Combinaciones</dt><dd>${v.mezcla}</dd><dt>Embarazo</dt><dd>${v.emb}</dd></dl></details>`).join("") : '<p class="small muted">Ning\xFAn ingrediente coincide.</p>';
  if (focus) setTimeout(() => {
    const el = $("ing-" + focus);
    if (el) el.scrollIntoView({ block: "center" });
  }, 50);
}
let lastDecision = null, clearArmed = false;
const featOf = (m) => ZONES.flatMap((z) => METRICS.map((k) => (m.zones[z.key][k] || 0) / 100)).concat([(m.ojeras || 0) / 100]);
const featFix = (f) => f.length === 21 ? f : f.concat(Array(21 - f.length).fill(0)).slice(0, 21);
const vols = () => DB.list("voluntarios").sort((a, b) => a.t < b.t ? -1 : 1);
function saveValidation() {
  const code = $("valCode").value.trim(), expert = $("valExpert").value;
  if (state.example || !lastDecision) {
    $("valMsg").textContent = "Primero analiza la foto real del voluntario.";
    return;
  }
  if (!code || !expert) {
    $("valMsg").textContent = "Escribe el c\xF3digo del voluntario y elige el tipo de piel que dio el experto.";
    return;
  }
  const z = state.metrics.zones, t = (/* @__PURE__ */ new Date()).toISOString(), id = newId("v");
  const rec = {
    id,
    perfil: perfilId,
    code,
    t,
    expert,
    app: lastDecision.rulesType,
    photo: lastDecision.photoType,
    net: lastDecision.net ? lastDecision.net.type : "",
    cnn: lastDecision.cnn ? lastDecision.cnn.type : "",
    sensible: lastDecision.sensible,
    calidad: state.metrics.quality,
    estabilidad: state.metrics.stability,
    fotos: state.metrics.frames,
    puntaje: lastDecision.score,
    tono: lastDecision.tone ? lastDecision.tone.cat : "",
    ita: state.metrics.ita,
    ...Object.fromEntries(lastDecision.concerns.map((c) => [c.k, c.v])),
    ...answers(),
    feat: featOf(state.metrics)
  };
  for (const zz of ZONES) for (const k of METRICS) rec[`${zz.key}_${k}`] = z[zz.key][k];
  DB.put("voluntarios", rec);
  let photoMsg = "";
  if ($("valPhoto").checked && state.crop) {
    DB.put("fotos", { id, data: state.crop.toDataURL("image/jpeg", 0.9) });
    photoMsg = " Foto guardada para Colab.";
  }
  $("valMsg").textContent = `Guardado ${code}: experto ${expert}, app ${lastDecision.rulesType}.${photoMsg} Llevas ${DB.list("voluntarios").length} voluntarios.`;
  $("valCode").value = "";
  $("valExpert").value = "";
}
function confusion(v, key) {
  let cm = '<div class="tablebox"><table class="cm"><thead><tr><th>Experto \u2193 / ' + (key === "app" ? "App" : "Red") + " \u2192</th>" + TYPES.map((t) => `<th>${t}</th>`).join("") + "</tr></thead><tbody>";
  for (const ex of TYPES) cm += `<tr><th>${ex}</th>` + TYPES.map((ap) => {
    const k = v.filter((e) => e.expert === ex && e[key] === ap).length;
    return `<td class="${ex === ap && k ? "hit" : ""}">${k || ""}</td>`;
  }).join("") + "</tr>";
  return cm + "</tbody></table></div>";
}
function renderValidation() {
  const v = vols();
  const counts = TYPES.map((t) => v.filter((e) => e.expert === t).length);
  $("dataStats").innerHTML = `<div class="stat"><b>${v.length}</b><span>voluntarios con experto</span></div>` + TYPES.map((t, i) => `<div class="stat"><b>${counts[i]}</b><span>${t.toLowerCase()}</span></div>`).join("") + `<div class="stat"><b>${DB.list("fotos").length}</b><span>fotos para Colab</span></div>`;
  if (!v.length) {
    $("valStats").innerHTML = '<p class="small muted">A\xFAn no hay comparaciones guardadas. Al final de cada an\xE1lisis, abre \u201CFeria: guardar la opini\xF3n del experto\u201D.</p>';
    return;
  }
  const n = v.length, pct = (k) => Math.round(k / n * 100) + " %";
  const hitApp = v.filter((e) => e.app === e.expert).length, hitPhoto = v.filter((e) => e.photo === e.expert).length;
  $("valStats").innerHTML = `<div class="stats"><div class="stat"><b>${pct(hitApp)}</b><span>acierto cuestionario + foto</span></div><div class="stat"><b>${pct(hitPhoto)}</b><span>acierto solo foto (reglas)</span></div>${netModel && !netModel.meta.factory ? `<div class="stat"><b>${Math.round(netModel.meta.cvAcc * 100)} %</b><span>acierto red neuronal (validaci\xF3n cruzada)</span></div>` : ""}</div>${confusion(v, "app")}<p class="small muted">La diagonal verde son los aciertos.</p>`;
}
async function downloadFile(name, blob) {
  const dl = window.claude && window.claude.use ? await window.claude.use("downloads").catch(() => null) : null;
  if (dl) {
    try {
      await dl.save({ filename: name, data: blob instanceof Blob ? new Uint8Array(await blob.arrayBuffer()) : blob });
      return true;
    } catch {
      return false;
    }
  }
  if (window.AndroidApp) {
    try {
      const b = blob instanceof Blob ? blob : new Blob([blob]);
      const u8 = new Uint8Array(await b.arrayBuffer());
      let bin = "";
      for (let i = 0; i < u8.length; i += 32768) bin += String.fromCharCode.apply(null, u8.subarray(i, i + 32768));
      window.AndroidApp.saveFile(name, b.type || "application/octet-stream", btoa(bin));
      return true;
    } catch (e) {
      return false;
    }
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4e3);
  return true;
}
async function downloadCsv() {
  const v = vols();
  if (!v.length) {
    $("labMsg").textContent = "No hay datos para descargar todav\xEDa.";
    return;
  }
  const cols = [...new Set(v.flatMap(Object.keys))].filter((c) => c !== "feat" && c !== "id" && c !== "perfil");
  const csv = [cols.join(",")].concat(v.map((e) => cols.map((c) => `"${String(e[c] ?? "").replace(/"/g, '""')}"`).join(","))).join("\n");
  await downloadFile("validacion_lector_piel.csv", new Blob(["\uFEFF" + csv], { type: "text/csv" }));
  $("labMsg").textContent = "Archivo CSV listo (se abre con Excel).";
}
function clearValidation() {
  if (!clearArmed) {
    clearArmed = true;
    $("valClear").textContent = "Pulsa otra vez para borrar todo";
    setTimeout(() => {
      clearArmed = false;
      $("valClear").textContent = "Borrar datos de validaci\xF3n";
    }, 4e3);
    return;
  }
  DB.clear("voluntarios");
  DB.clear("fotos");
  clearArmed = false;
  $("valClear").textContent = "Borrar datos de validaci\xF3n";
  $("labMsg").textContent = "Datos de validaci\xF3n y fotos borrados.";
  renderLab();
}
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 3988292384 ^ c >>> 1 : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
const crc32 = (b) => {
  let c = 4294967295;
  for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ c >>> 8;
  return (c ^ 4294967295) >>> 0;
};
function makeZip(files) {
  const enc = new TextEncoder(), parts = [], central = [];
  let off = 0;
  for (const f of files) {
    const name = enc.encode(f.name), crc = crc32(f.data), sz = f.data.length, now = /* @__PURE__ */ new Date(), dosDate = now.getFullYear() - 1980 << 9 | now.getMonth() + 1 << 5 | now.getDate(), dosTime = now.getHours() << 11 | now.getMinutes() << 5;
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 67324752, true);
    h.setUint16(4, 20, true);
    h.setUint16(8, 0, true);
    h.setUint16(10, dosTime, true);
    h.setUint16(12, dosDate, true);
    h.setUint32(14, crc, true);
    h.setUint32(18, sz, true);
    h.setUint32(22, sz, true);
    h.setUint16(26, name.length, true);
    parts.push(new Uint8Array(h.buffer), name, f.data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 33639248, true);
    c.setUint16(4, 20, true);
    c.setUint16(6, 20, true);
    c.setUint16(12, dosTime, true);
    c.setUint16(14, dosDate, true);
    c.setUint32(16, crc, true);
    c.setUint32(20, sz, true);
    c.setUint32(24, sz, true);
    c.setUint16(28, name.length, true);
    c.setUint32(42, off, true);
    central.push(new Uint8Array(c.buffer), name);
    off += 30 + name.length + sz;
  }
  const csz = central.reduce((a, b) => a + b.length, 0);
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 101010256, true);
  e.setUint16(8, files.length, true);
  e.setUint16(10, files.length, true);
  e.setUint32(12, csz, true);
  e.setUint32(16, off, true);
  return new Blob([...parts, ...central, new Uint8Array(e.buffer)], { type: "application/zip" });
}
async function downloadZip() {
  const v = vols(), files = [];
  for (const e of v) {
    const ph = DB.get("fotos", e.id), u = ph && ph.data;
    if (!u) continue;
    const safe = e.code.replace(/[^\w-]+/g, "_");
    files.push({ name: `fotos/${e.expert.toLowerCase()}/${safe}_${e.t.slice(0, 19).replace(/[:T]/g, "-")}.jpg`, data: b64bytes(u.split(",")[1]) });
  }
  if (!files.length) {
    $("cnnMsg").textContent = "A\xFAn no hay fotos guardadas. Al guardar la opini\xF3n del experto, deja marcada la casilla \u201CGuardar tambi\xE9n la foto\u201D.";
    return;
  }
  await downloadFile("fotos.zip", makeZip(files));
  $("cnnMsg").textContent = `fotos.zip listo con ${files.length} fotos en carpetas seca, normal, mixta y grasa. S\xFAbelo en el paso 1 del cuaderno de Colab.`;
}
const NKEY = "lectorPiel.red.v26";
const FACTORY_NET = { "dim": 28, "mean": [0.35678, 0.1964, 0.43989, 0.34756, 0.21304, 0.19723, 0.21044, 0.19742, 0.26094, 0.19706, 0.5851, 0.29622, 0.19277, 0.27169, 0.33769, 0.19785, 0.47662, 0.35077, 0.17262, 0.33877, 0.44062, 0.22062, 0.39123, 0.396, 0.21277, 0.52908, 0.29738, 0.17354], "std": [0.25225, 0.09242, 0.26803, 0.09377, 0.17546, 0.09074, 0.17612, 0.09187, 0.18092, 0.09237, 0.09208, 0.17115, 0.39447, 0.44483, 0.47292, 0.39838, 0.49945, 0.47721, 0.37791, 0.47329, 0.49646, 0.41466, 0.48803, 0.48906, 0.40927, 0.49915, 0.45711, 0.37871], "weights": [{ "shape": [28, 16], "data": [0.17335, 0.11649, 0.1636, 0.16771, -0.19503, -0.26807, -0.34764, 0.20263, -0.25368, -0.05004, -0.12465, 0.16519, 0.24692, -0.18053, -485e-5, 0.1858, -0.26798, 0.09304, 0.10241, 0.16835, -0.04426, -0.02311, 0.09656, -0.01465, 0.15715, 0.16448, 0.21256, 0.05882, 0.17199, -0.10001, -0.15375, 0.11815, 0.092, 0.03085, 0.28535, 0.20799, -0.11003, -0.07922, -0.08712, 0.38365, -0.18932, -0.07321, -0.16065, 856e-5, 0.21128, -0.05082, -0.03343, 0.25134, -0.09078, 0.13003, 0.06211, 0.11685, -0.06557, 0.058, 237e-5, 0.01197, 0.20306, 0.28686, 0.23234, 0.08228, 0.10377, -0.24287, -0.24398, 0.05543, -0.0751, 0.25613, -0.37772, 0.4025, -0.13793, -0.21467, -0.2201, -0.31433, -0.15862, 0.12321, -0.01627, 0.21249, 0.14105, 107e-5, -0.01748, 0.07454, -0.37877, -0.03538, 0.03088, 0.08401, -0.14099, -0.07697, -0.02763, 0.02098, 0.25116, 0.1471, 0.21297, 0.06236, 0.09857, -0.2997, -0.24007, 0.04198, -0.26557, 0.16105, -0.39111, 0.277, -0.15687, -0.10927, -0.10315, -0.30003, -0.2107, 0.11637, -0.10704, 0.21197, 0.08067, 0.07243, -457e-5, 0.14253, -0.12882, 0.04563, 0.13951, 0.07683, -0.12353, -0.02546, -0.04938, -0.0109, 0.19945, 0.27856, 0.22108, 832e-5, 0.06548, -0.20604, -0.19025, 0.06658, -0.26655, 0.21066, -0.15902, 0.34349, -0.02974, -0.02114, -0.12962, -0.16215, -0.2262, -0.01014, -0.20967, 0.26984, 0.1067, 0.0548, 0.12009, 0.11204, -0.20259, 0.06649, 0.13311, 0.20597, -0.03042, 0.047, 0.05722, 0.07969, 0.16539, 0.25787, 0.29544, 0.07465, 0.04223, -0.27107, -0.03385, 0.05898, 0.38545, -0.10284, 0.61629, -0.06064, -0.11833, -0.14237, -0.16033, 0.66994, -0.11892, -0.16112, -0.08847, -0.10006, 0.21969, -0.20178, -0.05907, 0.21401, -0.04536, 0.17371, -0.05497, 0.32415, -0.16219, -0.17342, -0.21794, 0.02098, -0.25731, 982e-5, -0.15825, 0.1928, 0.20165, -0.04256, 943e-5, 0.20274, -0.2043, -0.30097, 0.05413, 0.17029, 0.20925, 0.39419, 0.2621, -0.02849, 0.21027, 0.31429, 0.29661, -0.06973, -0.18704, -0.16892, 0.01295, -0.2738, 0.15227, -0.28579, -0.12052, -0.0651, 0.13587, 0.21335, 0.21699, -0.03315, 0.09104, -0.19527, 712e-5, -0.13769, -0.3284, 0.24701, 0.23703, -0.25938, 0.16772, 0.21075, 0.12949, -0.19666, -0.12653, -0.37141, -0.30742, 0.11703, -0.1636, -0.39144, -0.18488, -0.1263, 0.23775, 0.09506, -0.21632, 0.20822, -0.16797, 0.35293, -0.0617, 0.11694, -0.20182, -0.19968, -0.13734, -0.05841, -0.09862, 0.3593, -0.05698, 0.35755, 0.2823, -0.21689, -0.01211, 0.33816, -857e-5, 781e-5, -0.07958, -675e-5, -0.01246, 748e-5, -0.02193, 0.04606, -0.09484, -0.08047, -0.14836, 0.06773, 505e-5, 0.04016, 0.09617, 0.04414, 0.09905, -0.02104, 0.0103, -0.05418, -699e-5, 896e-5, 11e-5, -0.06338, 0.03645, -291e-5, 0.04476, -96e-4, 0.02094, 0.02038, -0.02551, -0.01028, -0.11293, 0.0162, 0.09434, 0.07671, 0.02567, -0.02004, 0.02843, 0.01684, 0.07787, 0.10973, 0.13606, -0.07753, -0.03348, -0.07717, -0.0949, -0.04294, -0.07674, -0.38305, 0.01757, 0.10165, 0.26405, 0.30677, 0.22673, -0.02685, 0.07079, 0.03167, 0.12548, -0.08425, -0.21508, 0.07282, 0.08712, -0.33291, 0.15184, 0.0417, 0.0311, -0.22957, -0.11748, -0.08197, -0.10824, 0.04148, 0.01651, -0.15533, -0.02233, -0.14191, -109e-5, 0.07709, -0.04383, 0.06601, -0.09423, 0.38147, -0.05838, 0.15106, -0.15009, -0.26606, -0.11919, -0.02034, -0.10038, 0.1529, -0.09876, 0.26906, 0.25784, -0.17886, -0.05014, 0.30651, 0.09826, -0.19584, 0.03182, -0.04846, 0.20431, 0.22481, 0.23507, 0.02094, 0.13937, -0.04617, 0.0424, -0.16689, -0.14633, 0.06789, 0.02853, -0.16069, 0.03944, 0.09198, -0.04795, 0.11783, -0.05329, -0.08909, -0.07773, 377e-5, -0.07324, -0.05496, 0.04285, 0.01417, -0.03356, -0.02216, 715e-5, -0.03095, -0.16476, 0.1238, 0.01914, -0.07881, -0.17878, -0.16309, -0.17942, -0.02254, -0.0913, 0.12013, -0.09624, 0.18266, 0.21689, -0.06071, -0.03756, 0.23127, 0.06264, -0.03186, -0.18487, 662e-5, -0.27152, -0.07808, -316e-5, -0.18092, -0.1967, 0.02405, -0.27766, 0.18403, -0.03829, 0.20754, 0.30509, -0.189, 0.03656, 0.05715, 0.06764, -0.04389, 0.17177, -0.0365, -0.05088, 0.03943, -0.01141, -0.11841, 0.08555, -0.08814, 0.0361, -0.0705, -0.16021, 0.13791, -0.12145, -0.01835, 0.16209, 0.03642, 0.14882, 0.14747, 0.06417, 0.1999, 0.27705, 0.11928, 0.26709, -0.14808, 0.01857, -0.17212, -0.20683, 0.08456] }, { "shape": [16], "data": [0.53759, 0.22825, 0.11477, -0.73382, 0.92027, -947e-5, -0.09494, -0.05158, -0.99159, 0.08858, -0.79174, -0.53763, 0.82877, 0.09706, 0.14527, 0.81241] }, { "shape": [16, 4], "data": [-0.26381, 0.36293, 0.3429, -0.46747, -0.27969, -0.54015, 0.25489, 0.52091, 0.27093, -0.23212, 0.48369, -0.50347, 0.27802, -0.12488, -0.53957, 0.39331, 0.34014, 0.21195, 119e-5, -0.61906, 0.41328, 0.23987, -0.49786, -0.30487, 0.36741, 0.27624, -0.46314, -0.24524, -0.06517, -0.10751, 0.61193, -0.45554, 0.62206, -0.14423, -0.3252, -0.14615, 0.35203, -0.29775, -0.41189, 0.36532, 0.59959, -0.15092, -0.19886, -0.25268, -0.09149, -0.24843, -0.18189, 0.53307, -0.31676, -0.38012, 0.29343, 0.43988, -0.23068, 0.41238, 0.1507, -0.32382, -0.30258, 0.37525, -0.09025, 0.03133, -0.41037, -0.38651, 0.34856, 0.44201] }, { "shape": [4], "data": [-1.05032, 0.66547, 0.82378, -0.56268] }], "useAnswers": true, "factory": true, "n": 6500, "simAcc": 0.8907, "qAcc": 0.7213, "qAll": 0.7687, "loss": [0.3271, 0.2989, 0.2903, 0.286, 0.282, 0.2762, 0.2722, 0.2718, 0.275, 0.2717, 0.2704, 0.2729, 0.272, 0.2753, 0.2699, 0.2719, 0.2722, 0.2705, 0.2755, 0.2709, 0.2718, 0.2715, 0.271, 0.2734, 0.2724, 0.2707, 0.269, 0.2707, 0.2687, 0.268, 0.2722, 0.2678, 0.2705, 0.2665, 0.2739, 0.2687, 0.2693, 0.2663, 0.2691, 0.2698], "acc": [0.8769, 0.8846, 0.8918, 0.8942, 0.8935, 0.8968, 0.8955, 0.8954, 0.8946, 0.8969, 0.8965, 0.8965, 0.8982, 0.8952, 0.8968, 0.8968, 0.8969, 0.8949, 0.894, 0.8966, 0.8974, 0.8955, 0.8969, 0.8958, 0.8991, 0.8963, 0.8974, 0.8991, 0.9012, 0.8971, 0.8974, 0.8972, 0.8966, 0.8991, 0.8986, 0.8983, 0.8986, 0.8972, 0.8994, 0.8971] };
let netModel = null;
const Q1 = ["tirante", "comoda", "zonaT", "todo"], Q2 = ["nunca", "aveces", "frecuente"], Q5 = ["pocos", "nariz", "todo"], Q6 = ["nunca", "aveces", "frecuente"], Q7 = ["nunca", "aveces", "seguido"];
function photoFeaturesForNet(feat21) {
  const f = featFix(feat21);
  const sh = [0, 1, 2, 3, 4].map((i) => f[i * 4]);
  const tx = [0, 1, 2, 3, 4].map((i) => f[i * 4 + 2]);
  const tMean = (sh[0] + sh[1]) / 2, uMean = (sh[2] + sh[3] + sh[4]) / 3;
  const contrast = (tMean - uMean + 1) / 2, meanSh = avg(...sh);
  const out = [];
  for (let i = 0; i < 5; i++) out.push(sh[i], tx[i]);
  out.push(contrast, meanSh);
  return out;
}
function netInput(feat, a, useAnswers) {
  const x = photoFeaturesForNet(feat);
  if (useAnswers) {
    for (const [q, opts] of [["q1", Q1], ["q2", Q2], ["q5", Q5], ["q6", Q6], ["q7", Q7]]) opts.forEach((o) => x.push(a[q] === o ? 1 : 0));
  }
  return x;
}
function buildNet(dim, units = 16, l2 = 2e-3, lr = 0.01) {
  const m = tf.sequential();
  m.add(tf.layers.dense({ inputShape: [dim], units, activation: "relu", kernelRegularizer: tf.regularizers.l2({ l2 }) }));
  m.add(tf.layers.dropout({ rate: 0.25 }));
  m.add(tf.layers.dense({ units: 4, activation: "softmax" }));
  m.compile({ optimizer: tf.train.adam(lr), loss: "categoricalCrossentropy", metrics: ["accuracy"] });
  return m;
}
function rng(seed) {
  return () => {
    seed = seed * 1664525 + 1013904223 >>> 0;
    return seed / 4294967296;
  };
}
function standardize(X) {
  const d = X[0].length, mean = Array(d).fill(0), std = Array(d).fill(0);
  for (const r of X) r.forEach((v, j) => mean[j] += v / X.length);
  for (const r of X) r.forEach((v, j) => std[j] += (v - mean[j]) ** 2 / X.length);
  return { mean, std: std.map((s) => Math.sqrt(s) || 1) };
}
const applyStd = (X, s) => X.map((r) => r.map((v, j) => (v - s.mean[j]) / s.std[j]));
function balanceDataset(X, Y, r) {
  const byC = [[], [], [], []];
  Y.forEach((c, i) => byC[c].push(i));
  const maxC = Math.max(...byC.map((a) => a.length));
  const Xb = [], Yb = [];
  byC.forEach((idxs, c) => {
    if (!idxs.length) return;
    for (let k = 0; k < maxC; k++) {
      const i = idxs[k < idxs.length ? k : Math.floor(r() * idxs.length)];
      Xb.push(X[i]);
      Yb.push(c);
    }
  });
  return { Xb, Yb };
}
async function fitNet(X, Y, epochs, opts = {}, onEpoch) {
  const s = standardize(X);
  const units = opts.units || 16, l2 = opts.l2 || 2e-3, lr = opts.lr || 0.01;
  const r = rng(1337);
  const { Xb, Yb } = opts.balance ? balanceDataset(X, Y, r) : { Xb: X, Yb: Y };
  const m = buildNet(X[0].length, units, l2, lr);
  const xs = tf.tensor2d(applyStd(Xb, s)), ys = tf.oneHot(tf.tensor1d(Yb, "int32"), 4).toFloat();
  await m.fit(xs, ys, { epochs, batchSize: Math.min(24, Xb.length), shuffle: true, verbose: 0, callbacks: onEpoch ? { onEpochEnd: onEpoch } : void 0 });
  xs.dispose();
  ys.dispose();
  return { m, s, units };
}
async function trainNet() {
  if (!window.tf) {
    $("trainMsg").textContent = "TensorFlow.js no carg\xF3 en este navegador.";
    return;
  }
  const useAnswers = $("netAnswers").checked;
  const v = vols().filter((e) => Array.isArray(e.feat) && TYPES.includes(e.expert));
  const classes = new Set(v.map((e) => e.expert));
  if (v.length < 8 || classes.size < 2) {
    $("trainMsg").textContent = `Tienes ${v.length} voluntarios \xFAtiles. Necesitas al menos 8, de al menos 2 tipos de piel, para entrenar.`;
    return;
  }
  $("btnTrain").disabled = true;
  const X = v.map((e) => netInput(featFix(e.feat), e, useAnswers)), Y = v.map((e) => TYPES.indexOf(e.expert));
  const smallN = v.length < 30;
  const cfg = { units: smallN ? 8 : 16, l2: smallN ? 0.01 : 4e-3, lr: 6e-3, balance: true };
  const K = Math.min(5, v.length), order = v.map((_, i) => i), r = rng(42);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  const preds = new Array(v.length);
  const EP = smallN ? 85 : 110;
  for (let f = 0; f < K; f++) {
    $("trainMsg").textContent = `Validaci\xF3n cruzada: parte ${f + 1} de ${K}\u2026`;
    await tf.nextFrame();
    const test = order.filter((_, i) => i % K === f), train = order.filter((_, i) => i % K !== f);
    const { m: m2, s: s2 } = await fitNet(train.map((i) => X[i]), train.map((i) => Y[i]), EP, cfg);
    const out = tf.tidy(() => m2.predict(tf.tensor2d(applyStd(test.map((i) => X[i]), s2))).argMax(1).dataSync());
    test.forEach((i, k) => preds[i] = out[k]);
    m2.dispose();
  }
  const cvAcc = preds.filter((p, i) => p === Y[i]).length / v.length;
  const rulesAcc = v.filter((e) => e.app === e.expert).length / v.length;
  const loss = [], acc = [];
  $("trainMsg").textContent = "Entrenando la red final balanceada con todos los voluntarios\u2026";
  const { m, s, units } = await fitNet(X, Y, EP, cfg, async (ep, logs) => {
    loss.push(logs.loss);
    acc.push(logs.acc ?? logs.accuracy);
    if (ep % 5 === 4) {
      drawTrainChart(loss, acc, EP);
      await tf.nextFrame();
    }
  });
  drawTrainChart(loss, acc, EP);
  const weights = m.getWeights().map((t) => ({ shape: t.shape, data: Array.from(t.dataSync()) }));
  const cmRecs = v.map((e, i) => ({ expert: e.expert, red: TYPES[preds[i]] }));
  const meta = { n: v.length, units, cvAcc, rulesAcc, useAnswers, dim: X[0].length, mean: s.mean, std: s.std, weights, t: Date.now(), cm: cmRecs, loss: loss.filter((_, i) => i % 2 === 0), acc: acc.filter((_, i) => i % 2 === 0) };
  if (netModel) netModel.model.dispose();
  netModel = { model: m, meta };
  store.set(NKEY, meta);
  if (cvAcc >= rulesAcc) $("netUse").checked = true;
  store.set("lectorPiel.usarRed", $("netUse").checked);
  $("btnTrain").disabled = false;
  $("trainMsg").textContent = `Red afinada y guardada con ${v.length} voluntarios (${units} neuronas ocultas). Se restaurar\xE1 autom\xE1ticamente al volver a abrir la app.`;
  renderNet();
  renderValidation();
}
function loadFactoryNet() {
  const m = buildNet(FACTORY_NET.dim, 16);
  m.setWeights(FACTORY_NET.weights.map((w) => tf.tensor(w.data, w.shape)));
  if (netModel) netModel.model.dispose();
  netModel = { model: m, meta: FACTORY_NET };
  if ($("netAnswers")) $("netAnswers").checked = true;
}
function restoreNet() {
  if (!window.tf) return;
  $("netUse").checked = store.get("lectorPiel.usarRed", true) !== false;
  const meta = store.get(NKEY, null);
  if (meta && meta.weights && (meta.dim === 28 || meta.dim === 12)) {
    try {
      const units = meta.units || meta.weights[1] && meta.weights[1].shape[0] || 16;
      const m = buildNet(meta.dim, units);
      m.setWeights(meta.weights.map((w) => tf.tensor(w.data, w.shape)));
      if (netModel) netModel.model.dispose();
      netModel = { model: m, meta };
      if ($("netAnswers")) $("netAnswers").checked = !!meta.useAnswers;
      return;
    } catch (e) {
      console.warn("No se pudo restaurar la red afinada; cargo la de f\xE1brica.", e);
    }
  }
  loadFactoryNet();
}
function netPredict(m, a) {
  if (!netModel || !m || !m.zones || !m.zones.frente) return null;
  if (!window.tf || netModel.meta.useAnswers && (!a.q1 || !a.q2 || !a.q5 || !a.q6 || !a.q7)) return null;
  const x = applyStd([netInput(featOf(m), a, netModel.meta.useAnswers)], netModel.meta);
  const probs = tf.tidy(() => Array.from(netModel.model.predict(tf.tensor2d(x)).dataSync()));
  const i = probs.indexOf(Math.max(...probs));
  return { type: TYPES[i], p: probs[i], probs };
}
function drawTrainChart(loss, acc, EP) {
  const W = 640, H = 200, L = 44, R = 14, T = 12, B = 30;
  const maxL = Math.max(...loss, 0.1), x = (i) => L + i * (W - L - R) / Math.max(1, loss.length - 1);
  const yl = (v) => T + (1 - v / maxL) * (H - T - B), ya = (v) => T + (1 - v) * (H - T - B);
  let g = `<line x1="${L}" x2="${W - R}" y1="${H - B}" y2="${H - B}" stroke="${css("--line")}"/><text x="${L}" y="${H - 8}" font-size="13" fill="${css("--muted")}">\xE9poca 1</text><text x="${W - R}" y="${H - 8}" font-size="13" text-anchor="end" fill="${css("--muted")}">\xE9poca ${EP}</text>`;
  g += `<polyline fill="none" stroke="${css("--warn")}" stroke-width="3" points="${loss.map((v, i) => `${x(i).toFixed(1)},${yl(v).toFixed(1)}`).join(" ")}"/>`;
  g += `<polyline fill="none" stroke="${css("--accent")}" stroke-width="3" points="${acc.map((v, i) => `${x(i).toFixed(1)},${ya(v).toFixed(1)}`).join(" ")}"/>`;
  $("trainChart").innerHTML = `<div class="chartbox"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Curva de aprendizaje">${g}</svg></div><div class="legend"><span><i style="background:var(--warn)"></i>Error (p\xE9rdida): debe bajar</span><span><i style="background:var(--accent)"></i>Acierto en entrenamiento: debe subir</span></div>`;
}
function renderNet() {
  const svg = $("netSvg"), W = 740, H = 310;
  const useA = $("netAnswers") ? $("netAnswers").checked : true;
  const nIn = 12 + (useA ? 16 : 0);
  const nH = netModel && netModel.meta.dim === nIn && netModel.meta.units ? netModel.meta.units : 16;
  const col = (n, x, top = 22, bot = H - 22) => Array.from({ length: n }, (_, i) => ({ x, y: n === 1 ? H / 2 : top + i * (bot - top) / (n - 1) }));
  const I = col(nIn, 140), Hd = col(nH, 395, 34, H - 34), O = col(4, 625, 74, H - 74);
  let g = "";
  const w = netModel && netModel.meta.dim === nIn ? netModel.meta.weights : null;
  const ink = css("--accent"), warn = css("--warn"), line = css("--line");
  const edge = (a, b, val, maxv) => {
    const t = w ? Math.min(1, Math.abs(val) / maxv) : 0.25;
    return `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="${w ? val > 0 ? ink : warn : line}" stroke-opacity="${(w ? 0.08 + t * 0.68 : 0.5).toFixed(2)}" stroke-width="${w ? (0.5 + t * 2).toFixed(2) : 0.7}"/>`;
  };
  const max1 = w ? Math.max(...w[0].data.map(Math.abs), 1e-4) : 1, max2 = w ? Math.max(...w[2].data.map(Math.abs), 1e-4) : 1;
  I.forEach((a, i) => Hd.forEach((b, j) => {
    g += edge(a, b, w ? w[0].data[i * nH + j] : 0, max1);
  }));
  Hd.forEach((a, i) => O.forEach((b, j) => {
    g += edge(a, b, w ? w[2].data[i * 4 + j] : 0, max2);
  }));
  const node = (p, r, fill) => `<circle cx="${p.x}" cy="${p.y}" r="${r}" fill="${fill}" stroke="${css("--surface")}" stroke-width="1.5"/>`;
  I.forEach((p, i) => {
    g += node(p, 4.5, i < 10 ? css(ZONES[Math.floor(i / 2)].color) : i < 12 ? css("--accent-2") : css("--muted"));
  });
  Hd.forEach((p) => {
    g += node(p, 6.2, css("--ink"));
  });
  O.forEach((p, i) => {
    g += node(p, 10, ink) + `<text x="${p.x + 16}" y="${p.y + 5}" font-size="14.5" font-weight="600" fill="${css("--ink")}">${TYPES[i]}</text>`;
  });
  const lbl = (x, t, s) => `<text x="${x}" y="${H - 4}" font-size="11.8" text-anchor="middle" fill="${css("--muted")}">${t}</text>` + (s ? `<text x="${x}" y="13" font-size="11.8" text-anchor="middle" fill="${css("--muted")}">${s}</text>` : "");
  g += lbl(140, `${nIn} entradas depuradas`, "\xF3pticas" + (useA ? " + respuestas" : "")) + lbl(395, `${nH} neuronas ocultas`, "") + lbl(625, "4 biotipos", "");
  ZONES.forEach((z, k) => {
    const p = I[k * 2];
    g += `<text x="${p.x - 12}" y="${p.y + 6}" font-size="11.5" text-anchor="end" fill="${css(z.color)}">${z.name}</text>`;
  });
  g += `<text x="${I[10].x - 12}" y="${I[10].y + 7}" font-size="11.5" text-anchor="end" fill="${css("--accent-2")}">Contraste T/U</text>`;
  if (useA) g += `<text x="${I[18].x - 12}" y="${I[18].y + 4}" font-size="11.5" text-anchor="end" fill="${css("--muted")}">Cuestionario</text>`;
  svg.innerHTML = g;
  const pill = $("netPill");
  if (netModel && netModel.meta.factory) {
    pill.className = "pill ok";
    pill.textContent = "De f\xE1brica v2.6 \xB7 activa";
    $("factoryBtn").hidden = true;
    $("trainResult").innerHTML = `<div class="info"><b>Modelo v2.6 de f\xE1brica (28 entradas limpias)</b><span>Entrenado con 6 500 casos simulados calibrados a criterios dermatol\xF3gicos: combina brillo y textura de las 5 zonas, contraste zona T vs. U y respuestas cl\xEDnicas (incluyendo granitos). En simulaci\xF3n alcanza ${Math.round(netModel.meta.simAcc * 100)} % de acierto (frente a ${Math.round(netModel.meta.qAll * 100)} % usando solo el cuestionario).</span><span><b>Transparencia cient\xEDfica:</b> al ser datos simulados, su desempe\xF1o real con pacientes debe validarse contra especialistas activando el Modo Feria abajo.</span></div>`;
    if (!$("trainChart").innerHTML) drawTrainChart(netModel.meta.loss, netModel.meta.acc, netModel.meta.loss.length);
  } else if (netModel) {
    const mt = netModel.meta;
    $("factoryBtn").hidden = false;
    pill.className = "pill ok";
    pill.textContent = `Afinada \xB7 ${mt.n} voluntarios`;
    $("trainResult").innerHTML = `<div class="stats"><div class="stat"><b>${Math.round(mt.cvAcc * 100)} %</b><span>acierto red (validaci\xF3n cruzada)</span></div><div class="stat"><b>${Math.round(mt.rulesAcc * 100)} %</b><span>acierto reglas base</span></div><div class="stat"><b>${new Date(mt.t).toLocaleDateString("es-EC")}</b><span>entrenamiento guardado</span></div></div>${confusion(mt.cm, "red")}<p class="small muted">${mt.cvAcc > mt.rulesAcc ? "La red afinada supera a las reglas base con estos voluntarios." : "Con pocos voluntarios el acierto puede fluctuar; agregar m\xE1s casos por tipo mejora la generalizaci\xF3n."}</p>`;
    if (mt.loss && !$("trainChart").innerHTML) drawTrainChart(mt.loss, mt.acc, mt.loss.length);
  } else {
    pill.className = "pill";
    pill.textContent = "Sin entrenar";
    $("trainResult").innerHTML = "";
  }
}
let cnn = null;
const CKEY = "lectorPiel.cnn";
const normClass = (s) => {
  const t = s.trim().toLowerCase();
  return TYPES.find((x) => x.toLowerCase() === t) || s.trim();
};
async function loadCnnFiles(list) {
  const files = [...list], json = files.find((f) => f.name.endsWith(".json")), bins = files.filter((f) => f.name.endsWith(".bin")), txt = files.find((f) => f.name.endsWith(".txt"));
  if (!json || !bins.length) {
    $("cnnMsg").textContent = "Faltan archivos: selecciona model.json y todos los .bin al mismo tiempo.";
    return;
  }
  try {
    $("cnnMsg").textContent = "Cargando la red\u2026";
    const spec = JSON.parse(await json.text());
    const kind = spec.format === "graph-model" ? "graph" : "layers";
    const handler = tf.io.browserFiles([json, ...bins]);
    const model = kind === "graph" ? await tf.loadGraphModel(handler) : await tf.loadLayersModel(handler);
    const classes = txt ? (await txt.text()).split(/\r?\n/).filter(Boolean).map(normClass) : ["Grasa", "Mixta", "Normal", "Seca"];
    cnn = { model, kind, classes };
    let saved = false;
    try {
      await model.save("indexeddb://lector-cnn");
      store.set(CKEY, { kind, classes });
      saved = true;
    } catch (e) {
      console.warn(e);
    }
    $("cnnMsg").textContent = `Red de im\xE1genes lista (${classes.join(", ")}).` + (saved ? " Qued\xF3 guardada en este navegador." : " Vuelve a cargarla si cierras la p\xE1gina.");
    if (state.crop) predictCnn();
  } catch (e) {
    console.error(e);
    $("cnnMsg").textContent = "No se pudo cargar la red: " + String(e.message || e).slice(0, 160);
  }
}
async function restoreCnn() {
  const meta = store.get(CKEY, null);
  if (!meta || !window.tf) return;
  try {
    const model = meta.kind === "graph" ? await tf.loadGraphModel("indexeddb://lector-cnn") : await tf.loadLayersModel("indexeddb://lector-cnn");
    cnn = { model, ...meta };
    $("cnnMsg").textContent = `Red de im\xE1genes cargada (${meta.classes.join(", ")}).`;
  } catch (e) {
    console.warn("Sin red de im\xE1genes guardada", e);
  }
}
function predictCnn() {
  if (!cnn || !state.crop) {
    state.cnnPred = null;
    return;
  }
  try {
    const out = tf.tidy(() => {
      let y = cnn.model.predict(tf.browser.fromPixels(state.crop).toFloat().expandDims(0));
      if (Array.isArray(y)) y = y[0];
      return Array.from(y.dataSync());
    });
    const probs = TYPES.map((t) => {
      const i2 = cnn.classes.indexOf(t);
      return i2 >= 0 ? out[i2] : 0;
    });
    const i = probs.indexOf(Math.max(...probs));
    state.cnnPred = { type: TYPES[i], p: probs[i], probs };
  } catch (e) {
    console.warn(e);
    state.cnnPred = null;
  }
}
function renderRepeat() {
  const h = myAnalyses();
  const now = h.length ? h[h.length - 1].t : 0;
  const recent = h.filter((e) => now - e.t < 20 * 6e4).slice(-5);
  if (recent.length < 2) {
    $("repeat").innerHTML = '<p class="small muted">A\xFAn no hay varios an\xE1lisis seguidos. Haz 3 an\xE1lisis de la misma persona, uno tras otro.</p>';
    return;
  }
  const rows = SERIES.filter(([k]) => recent.some((e) => e.scores[k] != null)).map(([k, name]) => {
    const vs = recent.map((e) => e.scores[k] ?? 0), range = Math.max(...vs) - Math.min(...vs);
    return `<tr><td>${name}</td>${vs.map((x) => `<td class="num">${x}</td>`).join("")}<td class="num"><b style="color:${range <= 8 ? css("--ok") : css("--warn")}">${range}</b></td></tr>`;
  }).join("");
  $("repeat").innerHTML = `<div class="tablebox"><table><thead><tr><th>Medida</th>${recent.map((_, i) => `<th>An\xE1lisis ${i + 1}</th>`).join("")}<th>Diferencia</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}
function renderLab() {
  renderValidation();
  renderNet();
  renderRepeat();
}
function loadQrLib() {
  return new Promise((res, rej) => {
    if (window.QRCode) return res();
    const s = document.createElement("script");
    s.src = "https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js";
    s.onload = res;
    s.onerror = rej;
    document.head.appendChild(s);
  });
}
async function toggleShare() {
  const p = $("qrPanel");
  p.hidden = !p.hidden;
  if (p.hidden) return;
  const framed = (() => {
    try {
      return window.top !== window;
    } catch {
      return true;
    }
  })();
  if (!/^https?:/.test(location.protocol) || framed || /localhost|127\.0\.0\.1/.test(location.hostname)) {
    $("qr").hidden = true;
    $("qrText").textContent = "Para abrirlo en el celular, primero publica el archivo en una p\xE1gina web gratuita (por ejemplo GitHub Pages). Luego, desde esa p\xE1gina, este bot\xF3n muestra el c\xF3digo QR.";
    return;
  }
  try {
    await loadQrLib();
    $("qr").hidden = false;
    $("qr").innerHTML = "";
    new QRCode($("qr"), { text: location.href.split("#")[0], width: 200, height: 200 });
    $("qrText").textContent = "Escanea con la c\xE1mara del celular para abrir Lector de Piel.";
  } catch {
    $("qr").hidden = true;
    $("qrText").textContent = "No se pudo generar el c\xF3digo QR sin conexi\xF3n. Direcci\xF3n: " + location.href.split("#")[0];
  }
}
$("btnCam").addEventListener("click", startCamera);
$("btnShoot").addEventListener("click", shootNow);
$("btnUpload").addEventListener("click", () => $("file").click());
$("btnPhone").addEventListener("click", () => $("filePhone").click());
for (const id of ["file", "filePhone"]) $(id).addEventListener("change", (e) => {
  const f = e.target.files && e.target.files[0];
  e.target.value = "";
  if (f) fromFile(f);
});
$("btnShare").addEventListener("click", toggleShare);
$("city").addEventListener("change", () => {
  if ($("city").value === "geo") return;
  store.set("lectorPiel.ciudad", $("city").value);
  store.set(LKEY, null);
  $("locTitle").textContent = CITIES[$("city").value][0];
  $("locText").textContent = "Ciudad elegida de la lista.";
  updateUV();
});
$("btnGeo").addEventListener("click", () => locate(false));
$("valSave").addEventListener("click", saveValidation);
$("valCsv").addEventListener("click", downloadCsv);
$("valClear").addEventListener("click", clearValidation);
$("btnZip").addEventListener("click", downloadZip);
$("btnCnn").addEventListener("click", () => $("cnnFiles").click());
$("cnnFiles").addEventListener("change", (e) => {
  const f = e.target.files;
  if (f && f.length) loadCnnFiles(f);
  e.target.value = "";
});
$("btnTrain").addEventListener("click", () => trainNet().catch((e) => {
  console.error(e);
  $("btnTrain").disabled = false;
  $("trainMsg").textContent = "Fall\xF3 el entrenamiento: " + String(e.message || e).slice(0, 140);
}));
$("netAnswers").addEventListener("change", renderNet);
$("factoryBtn").addEventListener("click", () => {
  store.set(NKEY, null);
  loadFactoryNet();
  $("trainChart").innerHTML = "";
  renderNet();
  renderValidation();
});
$("netUse").addEventListener("change", () => store.set("lectorPiel.usarRed", $("netUse").checked));
$("toQuestions").addEventListener("click", () => goStep(3));
document.querySelectorAll("[data-next=q]").forEach((b) => b.addEventListener("click", () => goStep(3)));
$("quiz").addEventListener("change", updateQuiz);
$("quiz").addEventListener("submit", (e) => {
  e.preventDefault();
  predictCnn();
  renderResult();
  goStep(4);
});
$("quiz").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && e.target.tagName !== "BUTTON") e.preventDefault();
});
$("backAnalysis").addEventListener("click", () => goStep(2));
$("btnExample").addEventListener("click", () => {
  state = { metrics: EXAMPLE, example: true, layer: "mapa" };
  setAnswers(EXAMPLE_ANSWERS);
  renderAnalysis();
  renderResult();
  goStep(4);
});
document.querySelectorAll("[data-restart]").forEach((b) => b.addEventListener("click", () => {
  $("quiz").reset();
  updateQuiz();
  resetCapture();
  goStep(1);
}));
document.querySelectorAll("[data-layer]").forEach((c) => c.addEventListener("click", () => {
  state.layer = c.dataset.layer;
  document.querySelectorAll("[data-layer]").forEach((x) => x.classList.toggle("on", x === c));
  drawView();
}));
document.querySelectorAll("[data-view]").forEach((b) => b.addEventListener("click", () => showView(b.dataset.view)));
$("profileBtn").addEventListener("click", () => {
  renderProfiles();
  $("profileDlg").showModal();
});
$("profileClose").addEventListener("click", () => $("profileDlg").close());
$("profileList").addEventListener("click", (e) => {
  const pick = e.target.closest(".pick"), del = e.target.closest(".del");
  if (pick) {
    setPerfil(pick.dataset.id);
    $("quiz").reset();
    updateQuiz();
    $("profileDlg").close();
    return;
  }
  if (del) {
    if (delArmed !== del.dataset.id) {
      delArmed = del.dataset.id;
      del.textContent = "\xBFSeguro? Pulsa otra vez";
      return;
    }
    const id = del.dataset.id;
    DB.list("analisis").filter((a) => a.perfil === id).forEach((a) => DB.del("analisis", a.id));
    DB.del("perfiles", id);
    if (perfilId === id) setPerfil(DB.list("perfiles")[0].id);
    delArmed = null;
    renderProfiles();
  }
});
$("profileForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const n = $("profileNew").value.trim();
  if (!n) return;
  const id = newId("p");
  DB.put("perfiles", { id, nombre: n.slice(0, 40), creado: Date.now() });
  $("profileNew").value = "";
  setPerfil(id);
  $("quiz").reset();
  updateQuiz();
  renderProfiles();
});
$("histList").addEventListener("click", (e) => {
  const b = e.target.closest(".hdel");
  if (!b) return;
  if (delArmed !== b.dataset.id) {
    delArmed = b.dataset.id;
    b.textContent = "\xBFSeguro?";
    return;
  }
  DB.del("analisis", b.dataset.id);
  delArmed = null;
  renderHistory();
});
$("btnBackup").addEventListener("click", exportBackup);
$("vozBtn").addEventListener("click", () => {
  voz.on = !voz.on;
  store.set(VKEY, voz.on);
  renderVozBtn();
  if (voz.on) say("Voz activada. Te ir\xE9 dando las indicaciones.");
  else shutUp();
});
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-say]");
  if (!b) return;
  if (!voz.on) {
    voz.on = true;
    store.set(VKEY, true);
    renderVozBtn();
  }
  say(b.dataset.say === "result" ? speechResult() : b.dataset.say === "routine" && lastDecision ? speechRoutine(lastDecision) : "");
});
renderVozBtn();
$("mapMetric").addEventListener("change", () => {
  ui.mapMetric = $("mapMetric").value;
  if (state.layer !== "detalle") state.layer = "mapa";
  document.querySelectorAll("[data-layer]").forEach((x) => x.classList.toggle("on", x.dataset.layer === state.layer));
  $("mapInfo").innerHTML = mapInfo();
  drawView();
});
$("histKeys").addEventListener("click", (e) => {
  const c = e.target.closest("[data-hkey]");
  if (!c) return;
  ui.histKey = c.dataset.hkey;
  renderHistory();
});
document.addEventListener("click", (e) => {
  const g = e.target.closest("[data-goto]");
  if (g) showView(g.dataset.goto);
});
$("btnPrint").addEventListener("click", () => window.print());
if (window.AndroidApp) $("btnPrint").hidden = true;
$("btnRepDl").addEventListener("click", async () => {
  const ok = await downloadReport();
  $("repMsg").textContent = "Reporte descargado. Puedes abrirlo, imprimirlo o enviarlo.";
});
$("btnRestore").addEventListener("click", () => $("restoreFile").click());
$("restoreFile").addEventListener("change", (e) => {
  const f = e.target.files && e.target.files[0];
  e.target.value = "";
  if (f) importBackup(f);
});
$("ingSearch").addEventListener("input", () => {
  ingQ = $("ingSearch").value.trim().toLowerCase();
  renderProducts();
});
$("ingTags").addEventListener("click", (e) => {
  const c = e.target.closest(".chip");
  if (!c) return;
  ingTag = c.dataset.tag;
  renderProducts();
});
document.addEventListener("click", (e) => {
  const b = e.target.closest(".ilink");
  if (b) {
    ingTag = "";
    ingQ = "";
    $("ingSearch").value = "";
    showView("prod", b.dataset.ing);
  }
});
if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol) && document.querySelector("link[rel=manifest]")) navigator.serviceWorker.register("sw.js").catch(() => {
});
const redraw = () => {
  if (!$("viewHist").hidden) renderHistory();
  if (!$("viewRep").hidden) renderReport();
  if (state.metrics && !$("step2").hidden) renderAnalysis();
  if (state.metrics && !$("step4").hidden) {
    renderResult();
    renderEvolution();
  }
  if (!$("viewLab").hidden) renderLab();
};
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", redraw);
new MutationObserver(redraw).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
const TKEY = "lectorPiel.tema";
const FKEY = "lectorPiel.feria";
function isDarkNow() {
  const t = document.documentElement.dataset.theme;
  return t ? t === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
}
function applyTheme(t) {
  if (t === "dark" || t === "light") {
    document.documentElement.dataset.theme = t;
    store.set(TKEY, t);
  } else {
    delete document.documentElement.dataset.theme;
    store.set(TKEY, null);
  }
  const dark = isDarkNow();
  const ic = $("themeIcon"), btn = $("themeBtn");
  if (ic) ic.innerHTML = dark ? '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>' : '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>';
  if (btn) btn.title = dark ? "Cambiar a tema claro" : "Cambiar a tema oscuro";
}
function applyFairMode(on) {
  store.set(FKEY, !!on);
  const fp = $("fairPanel"), vb = $("valBox"), btn = $("fairModeBtn");
  if (fp) fp.hidden = !on;
  if (vb) vb.hidden = !on;
  if (btn) {
    btn.setAttribute("aria-pressed", on ? "true" : "false");
    btn.textContent = on ? "Desactivar modo feria" : "Activar modo feria";
    btn.className = on ? "btn soft" : "btn ghost";
  }
  if (on && !$("viewLab").hidden) renderLab();
}
if ($("themeBtn")) $("themeBtn").addEventListener("click", () => applyTheme(isDarkNow() ? "light" : "dark"));
if ($("fairModeBtn")) $("fairModeBtn").addEventListener("click", () => applyFairMode(!store.get(FKEY, false)));
applyTheme(store.get(TKEY, null));
applyFairMode(store.get(FKEY, false));
const dbReady = (async () => {
  await DB.init();
  if (!perfil()) perfilId = DB.list("perfiles")[0].id;
  showPerfil();
})();
fillCities();
{
  const saved = store.get(LKEY, null);
  updateUV(saved && $("city").value === "geo" ? saved : null);
}
if (window.tf) {
  try {
    tf.setBackend("cpu");
  } catch {
  }
  restoreNet();
  restoreCnn();
}
loadModel();
window.__app = { DB, analyzeFrame, runAnalysis, state: () => state, zonePolys, trainNet, netPredict };
document.addEventListener("visibilitychange", () => {
  if (document.hidden && stream && $("video").hidden) camOffTimer = setTimeout(releaseCamera, 60 * 1e3);
});
window.addEventListener("pagehide", releaseCamera);
