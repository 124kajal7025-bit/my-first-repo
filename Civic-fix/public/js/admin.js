// admin.js — dispatch dashboard

const STATUS_FLOW = ['Submitted', 'Acknowledged', 'In Progress', 'Resolved'];
const CATEGORY_COLORS = {
  'Pothole': '#ff6b35',
  'Garbage': '#9aa1aa',
  'Water Leak': '#4d9fd6',
  'Streetlight Failure': '#ffc72c',
  'Other': '#c084fc',
};
const PRIORITY_RADIUS = { Low: 6, Medium: 8, High: 10, Critical: 13 };

let adminToken = localStorage.getItem('civicfix_admin_token') || null;
let map = null;
let markersLayer = null;

// ---- login ---------------------------------------------------------------
const loginShell = document.getElementById('loginShell');
const dashboardShell = document.getElementById('dashboardShell');

async function tryLogin(code) {
  try {
    const { token } = await API.adminLogin(code);
    adminToken = token;
    localStorage.setItem('civicfix_admin_token', token);
    enterDashboard();
  } catch {
    showToast('Incorrect admin code');
  }
}

document.getElementById('loginBtn').addEventListener('click', () => {
  tryLogin(document.getElementById('adminCode').value.trim());
});
document.getElementById('adminCode').addEventListener('keydown', e => {
  if (e.key === 'Enter') tryLogin(e.target.value.trim());
});

function enterDashboard() {
  loginShell.style.display = 'none';
  dashboardShell.style.display = 'block';
  if (!map) initMap();
  refreshAll();
}

if (adminToken) enterDashboard();

// ---- map ------------------------------------------------------------------
function initMap() {
  map = L.map('adminMap').setView([19.0760, 72.8777], 12);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '© OpenStreetMap contributors',
  }).addTo(map);
  markersLayer = L.layerGroup().addTo(map);
}

function renderMarkers(reports) {
  markersLayer.clearLayers();
  reports.forEach(r => {
    const circle = L.circleMarker([r.lat, r.lng], {
      radius: PRIORITY_RADIUS[r.priority] || 6,
      color: CATEGORY_COLORS[r.category] || '#fff',
      fillColor: CATEGORY_COLORS[r.category] || '#fff',
      fillOpacity: r.status === 'Resolved' ? 0.25 : 0.75,
      weight: r.priority === 'Critical' ? 3 : 1.5,
    });
    circle.bindPopup(`
      <strong>${r.category}</strong> · ${r.priority}<br/>
      ${r.description || '(no description)'}<br/>
      <em>${r.status}</em>
    `);
    circle.addTo(markersLayer);
  });
}

// ---- filters + refresh -----------------------------------------------------
['filterCategory', 'filterStatus', 'filterPriority'].forEach(id => {
  document.getElementById(id).addEventListener('change', refreshAll);
});
document.getElementById('refreshBtn').addEventListener('click', refreshAll);

async function refreshAll() {
  const params = {
    category: document.getElementById('filterCategory').value,
    status: document.getElementById('filterStatus').value,
    priority: document.getElementById('filterPriority').value,
  };
  const [reports, stats] = await Promise.all([API.listReports(params), API.analytics()]);
  renderMarkers(reports);
  renderQueue(reports);
  renderStats(stats);
}

// ---- stats row --------------------------------------------------------------
function renderStats(stats) {
  const row = document.getElementById('statsRow');
  const topCategory = Object.entries(stats.byCategory).sort((a, b) => b[1] - a[1])[0];
  row.innerHTML = `
    <div class="stat-card"><div class="stat-value">${stats.total}</div><div class="stat-label">Total reports</div></div>
    <div class="stat-card"><div class="stat-value">${stats.byPriority.Critical + stats.byPriority.High}</div><div class="stat-label">High + critical</div></div>
    <div class="stat-card"><div class="stat-value">${stats.avgResolutionHours ?? '—'}</div><div class="stat-label">Avg. resolution (hrs)</div></div>
    <div class="stat-card"><div class="stat-value" style="font-size:16px;">${topCategory ? topCategory[0] : '—'}</div><div class="stat-label">Top category</div></div>
  `;
}

// ---- queue list ---------------------------------------------------------------
function renderQueue(reports) {
  const list = document.getElementById('queueList');
  if (reports.length === 0) {
    list.innerHTML = `<div class="empty-state"><strong>Queue is clear</strong>No reports match these filters.</div>`;
    return;
  }
  list.innerHTML = reports.map(queueCardHTML).join('');

  reports.forEach(r => {
    document.querySelectorAll(`[data-report="${r.id}"] .status-btn`).forEach(btn => {
      btn.addEventListener('click', async () => {
        await API.setStatus(r.id, btn.dataset.status, adminToken);
        showToast(`${r.category} report set to ${btn.dataset.status}`);
        refreshAll();
      });
    });
  });
}

function queueCardHTML(r) {
  return `
    <div class="report-card" data-report="${r.id}">
      <img class="report-thumb" src="${r.photoUrl}" alt="" />
      <div class="report-main">
        <div class="report-top-row">
          <span class="category-tag">${r.category}</span>
          <span class="priority-pill ${priorityClass(r.priority)}">${r.priority} · ${r.priorityScore}</span>
        </div>
        <div class="report-desc">${r.description || '<em>No description</em>'}</div>
        <div class="report-meta">
          <span>${timeAgo(r.createdAt)}</span>
          <span>${r.upvotes} upvote${r.upvotes === 1 ? '' : 's'}</span>
          <span>conf. ${Math.round((r.categoryConfidence || 0) * 100)}%</span>
        </div>
        <div class="status-actions">
          ${STATUS_FLOW.map(s => `<button class="btn status-btn ${s === r.status ? 'active' : ''}" data-status="${s}">${s}</button>`).join('')}
        </div>
      </div>
    </div>`;
}
