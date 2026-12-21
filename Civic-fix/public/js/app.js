// app.js — citizen-facing report flow

const CATEGORY_SEVERITY_PREVIEW = {
  'Water Leak': 4, 'Pothole': 3, 'Streetlight Failure': 2, 'Garbage': 1, 'Other': 1,
};
const CLIENT_KEYWORDS = {
  'Pothole': ['pothole', 'road damage', 'crack', 'sinkhole', 'broken road', 'hole in road', 'asphalt'],
  'Garbage': ['garbage', 'trash', 'litter', 'waste', 'dump', 'overflowing bin', 'rubbish'],
  'Water Leak': ['water leak', 'leak', 'pipe burst', 'flooding', 'sewage', 'drain', 'water logging', 'pipeline'],
  'Streetlight Failure': ['streetlight', 'street light', 'lamp post', 'light not working', 'dark street', 'bulb fused', 'no light'],
};

function clientClassify(description) {
  const text = (description || '').toLowerCase();
  let best = { category: 'Other', hits: 0 };
  for (const cat of Object.keys(CLIENT_KEYWORDS)) {
    const hits = CLIENT_KEYWORDS[cat].filter(k => text.includes(k)).length;
    if (hits > best.hits) best = { category: cat, hits };
  }
  const confidence = best.hits === 0 ? 0.3 : Math.min(0.55 + best.hits * 0.15, 0.85);
  return { category: best.category, confidence };
}

function previewPriority(category) {
  const s = CATEGORY_SEVERITY_PREVIEW[category] ?? 1;
  if (s >= 4) return 'High';
  if (s >= 3) return 'Medium';
  return 'Low';
}

// ---- state ---------------------------------------------------------------
let selectedFile = null;
let selectedLat = null;
let selectedLng = null;
let confirmStage = false; // false = preview stage, true = ready to submit
let pendingDuplicate = null;

// ---- photo dropzone --------------------------------------------------------
const photoInput = document.getElementById('photoInput');
const photoPreview = document.getElementById('photoPreview');
const dropzoneHint = document.getElementById('dropzoneHint');

photoInput.addEventListener('change', () => {
  const file = photoInput.files[0];
  if (!file) return;
  selectedFile = file;
  const url = URL.createObjectURL(file);
  photoPreview.src = url;
  photoPreview.style.display = 'block';
  dropzoneHint.textContent = file.name;
  resetConfirmStage();
});

// ---- map + geolocation ------------------------------------------------------
const map = L.map('map').setView([19.0760, 72.8777], 13); // default: Mumbai
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
  attribution: '© OpenStreetMap contributors',
}).addTo(map);

let marker = null;
const geoStatus = document.getElementById('geoStatus');

function setLocation(lat, lng, source) {
  selectedLat = lat;
  selectedLng = lng;
  if (marker) marker.setLatLng([lat, lng]);
  else marker = L.marker([lat, lng], { draggable: true }).addTo(map);
  marker.on('dragend', () => {
    const p = marker.getLatLng();
    setLocation(p.lat, p.lng, 'dragged pin');
  });
  map.setView([lat, lng], 16);
  geoStatus.textContent = `Location set (${source}) · ${lat.toFixed(5)}, ${lng.toFixed(5)}`;
  geoStatus.classList.add('ok');
  resetConfirmStage();
}

document.getElementById('locateBtn').addEventListener('click', () => {
  if (!navigator.geolocation) {
    showToast('Geolocation not supported on this device — tap the map instead');
    return;
  }
  geoStatus.textContent = 'Locating…';
  navigator.geolocation.getCurrentPosition(
    pos => setLocation(pos.coords.latitude, pos.coords.longitude, 'GPS'),
    () => showToast('Could not get GPS location — tap the map to drop a pin instead')
  );
});

map.on('click', e => setLocation(e.latlng.lat, e.latlng.lng, 'manual pin'));

// ---- description + live preview --------------------------------------------
const descriptionEl = document.getElementById('description');
const charCount = document.getElementById('charCount');
descriptionEl.addEventListener('input', () => {
  charCount.textContent = descriptionEl.value.length;
  resetConfirmStage();
});

const detectPanel = document.getElementById('detectPanel');
const categorySelect = document.getElementById('categorySelect');
const confidenceValue = document.getElementById('confidenceValue');
const priorityValue = document.getElementById('priorityValue');
const submitBtn = document.getElementById('submitBtn');

categorySelect.addEventListener('change', () => {
  priorityValue.textContent = previewPriority(categorySelect.value);
});

function resetConfirmStage() {
  confirmStage = false;
  pendingDuplicate = null;
  submitBtn.textContent = 'Submit report';
}

function runPreview() {
  const { category, confidence } = clientClassify(descriptionEl.value);
  categorySelect.value = category;
  confidenceValue.textContent = `${Math.round(confidence * 100)}%`;
  priorityValue.textContent = previewPriority(category);
  detectPanel.style.display = 'block';
  confirmStage = true;
  submitBtn.textContent = 'Confirm & file report';
}

// ---- submit -------------------------------------------------------------
submitBtn.addEventListener('click', async () => {
  if (!selectedFile) return showToast('Add a photo first');
  if (selectedLat === null) return showToast('Set a location first');

  if (pendingDuplicate) {
    await fileReport({ forceNew: true });
    return;
  }

  if (!confirmStage) {
    runPreview();
    return;
  }

  await fileReport({ forceNew: false });
});

async function fileReport({ forceNew }) {
  submitBtn.disabled = true;
  submitBtn.textContent = 'Submitting…';
  try {
    const form = new FormData();
    form.append('photo', selectedFile);
    form.append('description', descriptionEl.value);
    form.append('lat', selectedLat);
    form.append('lng', selectedLng);
    form.append('overrideCategory', categorySelect.value);
    if (forceNew) form.append('forceNew', 'true');

    const { ok, status, data } = await API.submitReport(form);

    if (status === 409 && data.duplicate) {
      pendingDuplicate = data.existingReport;
      showToast(data.message);
      submitBtn.textContent = 'File as new report anyway';
      submitBtn.disabled = false;
      return;
    }

    if (!ok) throw new Error(data.error || 'Something went wrong');

    saveMyReport(data.id);
    showToast(`Report filed — ${data.category}, ${data.priority} priority`);
    resetForm();
    loadMyReports();
  } catch (err) {
    showToast(err.message);
    submitBtn.disabled = false;
    submitBtn.textContent = 'Submit report';
  }
}

function resetForm() {
  selectedFile = null;
  selectedLat = null;
  selectedLng = null;
  photoInput.value = '';
  photoPreview.style.display = 'none';
  dropzoneHint.textContent = 'Tap to take a photo or choose one from your gallery';
  descriptionEl.value = '';
  charCount.textContent = '0';
  detectPanel.style.display = 'none';
  geoStatus.textContent = 'No location set — tap the map to drop a pin';
  geoStatus.classList.remove('ok');
  if (marker) { map.removeLayer(marker); marker = null; }
  submitBtn.disabled = false;
  resetConfirmStage();
}

// ---- my reports (tracked locally per device — no full auth in this demo) ----
function saveMyReport(id) {
  const ids = JSON.parse(localStorage.getItem('civicfix_my_reports') || '[]');
  ids.unshift(id);
  localStorage.setItem('civicfix_my_reports', JSON.stringify(ids.slice(0, 30)));
}

async function loadMyReports() {
  const ids = JSON.parse(localStorage.getItem('civicfix_my_reports') || '[]');
  const container = document.getElementById('myReports');
  if (ids.length === 0) {
    container.innerHTML = `<div class="empty-state"><strong>Nothing filed yet</strong>Reports you submit on this device will show up here.</div>`;
    return;
  }
  const reports = await API.listReports({ ids: ids.join(',') });
  reports.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
  container.innerHTML = reports.map(reportCardHTML).join('');
}

function reportCardHTML(r) {
  const stampCls = stampClass(r.status);
  const prioCls = priorityClass(r.priority);
  return `
    <div class="report-card">
      <img class="report-thumb" src="${r.photoUrl}" alt="" />
      <div class="report-main">
        <div class="report-top-row">
          <span class="category-tag">${r.category}</span>
          <span class="stamp ${stampCls}">${r.status}</span>
        </div>
        <div class="report-desc">${r.description || '<em>No description</em>'}</div>
        <div class="report-meta">
          <span class="priority-pill ${prioCls}">${r.priority}</span>
          <span>${timeAgo(r.createdAt)}</span>
          <span>${r.upvotes} upvote${r.upvotes === 1 ? '' : 's'}</span>
        </div>
      </div>
    </div>`;
}

loadMyReports();
