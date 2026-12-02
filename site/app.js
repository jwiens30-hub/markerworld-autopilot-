// MakerWorld Autopilot dashboard.
// Reads latest.json (written by src/generate.py) and renders model cards,
// STL thumbnails, an interactive 3D viewer and a per-model release checklist.
// The checklist state lives only in this browser's localStorage.

const OK = "stl_exported_basic_file_check_passed";
const STEPS = [
  ["sliced", "In Bambu Studio geslict & Vorschau geprüft"],
  ["printed", "Testdruck erfolgreich"],
  ["photos", "Eigene Fotos erstellt"],
  ["text", "Beschreibung & Tags geprüft"],
  ["published", "Auf MakerWorld veröffentlicht"],
];
const STATUS_TEXT = {
  [OK]: ["STL bereit", "pill-ok"],
  stl_export_failed: ["Export fehlgeschlagen", "pill-err"],
  openscad_not_installed: ["Nur SCAD", "pill-warn"],
};

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

let data = null;

// ---------- checklist storage ----------
const key = (m) => `mwa:${data.date}:${m.slug}`;
const loadCheck = (m) => { try { return JSON.parse(localStorage.getItem(key(m))) || {}; } catch { return {}; } };
const saveCheck = (m, v) => { try { localStorage.setItem(key(m), JSON.stringify(v)); } catch {} };
const doneCount = (m) => STEPS.filter(([k]) => loadCheck(m)[k]).length;

// ---------- UI helpers ----------
let toastTimer;
function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 1800);
}
async function copy(text, msg) {
  try { await navigator.clipboard.writeText(text); toast(msg); }
  catch { toast("Kopieren nicht möglich"); }
}
function md(src) {
  let out = "", list = false;
  for (const raw of src.split("\n")) {
    const l = raw.trimEnd();
    let m;
    if (list && !/^- /.test(l)) { out += "</ul>"; list = false; }
    if ((m = l.match(/^(#{1,4}) (.*)/))) { const n = Math.min(m[1].length + 1, 4); out += `<h${n}>${esc(m[2])}</h${n}>`; }
    else if ((m = l.match(/^- (.*)/))) { if (!list) { out += "<ul>"; list = true; } out += `<li>${esc(m[1])}</li>`; }
    else if (l) out += `<p>${esc(l)}</p>`;
  }
  return out + (list ? "</ul>" : "");
}
document.querySelectorAll("dialog").forEach((d) => {
  d.addEventListener("click", (e) => { if (e.target === d || e.target.closest("[data-close]")) d.close(); });
});

// ---------- stats + rendering ----------
function updateStats() {
  const ms = data.models;
  const total = ms.length * STEPS.length;
  const done = ms.reduce((n, m) => n + doneCount(m), 0);
  const pct = total ? Math.round((done / total) * 100) : 0;
  $("#s-total").textContent = ms.length;
  $("#s-stl").textContent = `${ms.filter((m) => m.stl_status === OK).length} / ${ms.length}`;
  $("#s-progress").textContent = pct + " %";
  $("#s-bar").style.width = pct + "%";
  $("#s-published").textContent = ms.filter((m) => loadCheck(m).published).length;
}

function matches(m) {
  const q = $("#search").value.trim().toLowerCase();
  const f = $("#filter").value;
  const hay = [m.title, m.slug, m.description, ...(m.tags || [])].join(" ").toLowerCase();
  if (q && !hay.includes(q)) return false;
  if (f === "stl") return m.stl_status === OK;
  if (f === "error") return m.stl_status !== OK;
  if (f === "open") return !loadCheck(m).published;
  if (f === "done") return !!loadCheck(m).published;
  return true;
}

function card(m) {
  const [label, cls] = STATUS_TEXT[m.stl_status] || [m.stl_status, "pill-warn"];
  const state = loadCheck(m);
  const n = doneCount(m);
  const el = document.createElement("article");
  el.className = "card" + (state.published ? " is-done" : "");
  el.dataset.slug = m.slug;
  el.innerHTML = `
    <button class="thumb" ${m.stl ? "" : "disabled"} aria-label="3D-Vorschau von ${esc(m.title)} öffnen">
      <span class="num">#${m.number}</span>
      <span class="ph">${m.stl ? "Rendere Vorschau …" : "Keine STL vorhanden"}</span>
      ${m.stl ? '<span class="hint">3D ansehen</span>' : ""}
    </button>
    <div class="card-body">
      <div class="card-title"><h3>${esc(m.title)}</h3><span class="pill ${cls}">${esc(label)}</span></div>
      ${m.description ? `<p class="card-desc">${esc(m.description)}</p>` : ""}
      <div class="tags">${(m.tags || []).map((t) => `<span class="tag">#${esc(t)}</span>`).join("")}</div>
      ${m.caution ? `<p class="caution">⚠ ${esc(m.caution)}</p>` : ""}
      <div class="actions">
        <a class="btn" href="${esc(m.stl || "#")}" download ${m.stl ? "" : 'aria-disabled="true"'}>STL</a>
        <a class="btn btn-ghost" href="${esc(m.scad)}" download>SCAD</a>
        <button class="btn btn-ghost" data-act="desc">Text</button>
      </div>
      <details class="check">
        <summary><span>Freigabe</span><span class="muted" data-count>${n} / ${STEPS.length}</span></summary>
        <ul>${STEPS.map(([k, t]) => `<li><label><input type="checkbox" data-step="${k}" ${state[k] ? "checked" : ""}> ${t}</label></li>`).join("")}</ul>
      </details>
    </div>`;

  el.querySelector(".thumb").addEventListener("click", () => m.stl && openViewer(m));
  el.querySelector('[data-act="desc"]').addEventListener("click", () => openDesc(m));
  el.querySelectorAll("[data-step]").forEach((cb) =>
    cb.addEventListener("change", () => {
      const s = loadCheck(m);
      s[cb.dataset.step] = cb.checked;
      saveCheck(m, s);
      el.querySelector("[data-count]").textContent = `${doneCount(m)} / ${STEPS.length}`;
      el.classList.toggle("is-done", !!s.published);
      updateStats();
    })
  );
  if (thumbs.has(m.slug)) setThumb(el, thumbs.get(m.slug));
  return el;
}

function render() {
  const grid = $("#grid");
  const list = data.models.filter(matches);
  grid.replaceChildren(...list.map(card));
  if (!list.length) grid.innerHTML = '<p class="empty">Keine passenden Modelle.</p>';
}

// ---------- description dialog ----------
async function openDesc(m) {
  const dlg = $("#desc");
  $("#desc-title").textContent = m.title;
  $("#desc-body").innerHTML = '<p class="muted">Lade …</p>';
  $("#desc-tags").textContent = (m.tags || []).join(", ");
  dlg.showModal();
  let text = "";
  try {
    const r = await fetch(m.description_md || `${m.folder}/makerworld_description.md`);
    if (!r.ok) throw new Error(r.status);
    text = await r.text();
    $("#desc-body").innerHTML = md(text);
  } catch {
    $("#desc-body").innerHTML = '<p class="muted">Beschreibung konnte nicht geladen werden.</p>';
  }
  $("#copy-desc").onclick = () => copy(text, "Beschreibung kopiert");
  $("#copy-tags").onclick = () => copy((m.tags || []).join(", "), "Tags kopiert");
}

// ---------- 3D (three.js, loaded lazily so the page works without it) ----------
let lib;
async function three() {
  if (!lib) {
    const [T, { STLLoader }, { OrbitControls }] = await Promise.all([
      import("three"),
      import("three/addons/STLLoader.js"),
      import("three/addons/OrbitControls.js"),
    ]);
    lib = { T, loader: new STLLoader(), OrbitControls };
  }
  return lib;
}

function buildScene(T, geometry) {
  geometry.computeVertexNormals();
  geometry.rotateX(-Math.PI / 2); // OpenSCAD is Z-up, three.js is Y-up
  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  const center = box.getCenter(new T.Vector3());
  geometry.translate(-center.x, -box.min.y, -center.z);
  geometry.computeBoundingSphere();
  const r = geometry.boundingSphere.radius;

  const scene = new T.Scene();
  const accent = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() || "#0f766e";
  const mesh = new T.Mesh(geometry, new T.MeshStandardMaterial({ color: accent, roughness: 0.55, metalness: 0.05 }));
  scene.add(mesh);
  scene.add(new T.HemisphereLight(0xffffff, 0x667788, 1.6));
  const sun = new T.DirectionalLight(0xffffff, 1.8);
  sun.position.set(r * 2, r * 4, r * 3);
  scene.add(sun);
  const grid = new T.GridHelper(Math.ceil((r * 3) / 10) * 10, Math.ceil((r * 3) / 10), 0x94a3b8, 0x94a3b8);
  grid.material.opacity = 0.25;
  grid.material.transparent = true;
  scene.add(grid);

  const camera = new T.PerspectiveCamera(35, 4 / 3, r / 50, r * 50);
  const target = new T.Vector3(0, (box.max.y - box.min.y) / 2, 0);
  camera.position.set(r * 1.9, r * 1.6, r * 2.3);
  camera.lookAt(target);
  const size = box.getSize(new T.Vector3());
  // Report in OpenSCAD axes (X, Y, Z) after the Z-up -> Y-up rotation.
  return { scene, camera, target, dims: [size.x, size.z, size.y] };
}

const thumbs = new Map();
function setThumb(el, url) {
  const btn = el.querySelector(".thumb");
  btn.querySelector(".ph")?.remove();
  if (!btn.querySelector("img")) {
    const img = document.createElement("img");
    img.alt = "";
    img.src = url;
    btn.prepend(img);
  }
}

async function renderThumbs() {
  let T, loader, renderer;
  try {
    ({ T, loader } = await three());
    renderer = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize(400, 300, false);
  } catch {
    document.querySelectorAll(".thumb .ph").forEach((p) => (p.textContent = "3D-Vorschau nicht verfügbar"));
    return;
  }
  for (const m of data.models.filter((x) => x.stl)) {
    try {
      const geo = await loader.loadAsync(m.stl);
      const { scene, camera } = buildScene(T, geo);
      renderer.render(scene, camera);
      thumbs.set(m.slug, renderer.domElement.toDataURL("image/png"));
      geo.dispose();
      const el = document.querySelector(`.card[data-slug="${CSS.escape(m.slug)}"]`);
      if (el) setThumb(el, thumbs.get(m.slug));
    } catch {
      const ph = document.querySelector(`.card[data-slug="${CSS.escape(m.slug)}"] .ph`);
      if (ph) ph.textContent = "Vorschau fehlgeschlagen";
    }
  }
  renderer.dispose();
}

let viewer = null;
async function openViewer(m) {
  const dlg = $("#viewer");
  const stage = $("#viewer-stage");
  $("#viewer-title").textContent = `#${m.number} ${m.title}`;
  $("#viewer-dims").textContent = "";
  stage.querySelector("canvas")?.remove();
  const msg = $("#viewer-msg");
  msg.hidden = false;
  msg.textContent = "Lade Modell …";
  dlg.showModal();
  try {
    const { T, loader, OrbitControls } = await three();
    const geo = await loader.loadAsync(m.stl);
    if (!dlg.open) return geo.dispose();
    const { scene, camera, target, dims } = buildScene(T, geo);
    const renderer = new T.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    stage.appendChild(renderer.domElement);
    msg.hidden = true;
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.copy(target);
    controls.enableDamping = true;
    controls.autoRotate = true;
    controls.autoRotateSpeed = 1.2;
    controls.addEventListener("start", () => (controls.autoRotate = false));
    const resize = () => {
      const w = stage.clientWidth, h = stage.clientHeight;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(stage);
    resize();
    renderer.setAnimationLoop(() => { controls.update(); renderer.render(scene, camera); });
    $("#viewer-dims").textContent = `Abmessungen ca. ${dims.map((d) => d.toFixed(1)).join(" × ")} mm (X × Y × Z)`;
    viewer = { renderer, controls, geo, ro };
  } catch (e) {
    msg.textContent = "3D-Vorschau konnte nicht geladen werden.";
  }
}
$("#viewer").addEventListener("close", () => {
  if (!viewer) return;
  viewer.renderer.setAnimationLoop(null);
  viewer.ro.disconnect();
  viewer.controls.dispose();
  viewer.geo.dispose();
  viewer.renderer.dispose();
  viewer.renderer.domElement.remove();
  viewer = null;
});

// ---------- boot ----------
(async () => {
  try {
    const res = await fetch("latest.json", { cache: "no-store" });
    if (!res.ok) throw new Error("Noch kein Lauf vorhanden");
    data = await res.json();
  } catch (e) {
    $("#updated").textContent = "Keine Daten";
    $("#grid").innerHTML = `<p class="empty">${esc(e.message)}. Starte zuerst den Workflow „Daily model generation“ in GitHub Actions.</p>`;
    return;
  }
  const when = new Date(data.generated_at_utc || data.date);
  $("#updated").textContent = "Letzter Lauf: " + (isNaN(when) ? data.date : when.toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short" }));
  $("#printer").textContent = data.printer_target || "";
  $("#search").addEventListener("input", render);
  $("#filter").addEventListener("change", render);
  updateStats();
  render();
  renderThumbs();
})();
