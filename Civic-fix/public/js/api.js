// api.js — thin wrapper around the CivicFix REST API

const API = {
  async submitReport(formData) {
    const res = await fetch('/api/reports', { method: 'POST', body: formData });
    const data = await res.json();
    if (!res.ok && !data.duplicate) throw new Error(data.error || 'Submit failed');
    return { ok: res.ok, status: res.status, data };
  },

  async upvote(id) {
    const res = await fetch(`/api/reports/${id}/upvote`, { method: 'POST' });
    return res.json();
  },

  async listReports(params = {}) {
    const query = new URLSearchParams(Object.entries(params).filter(([, v]) => v));
    const res = await fetch(`/api/reports?${query.toString()}`);
    return res.json();
  },

  async getReport(id) {
    const res = await fetch(`/api/reports/${id}`);
    return res.json();
  },

  async setStatus(id, status, token) {
    const res = await fetch(`/api/reports/${id}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'x-admin-token': token },
      body: JSON.stringify({ status }),
    });
    return res.json();
  },

  async adminLogin(code) {
    const res = await fetch('/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
    });
    if (!res.ok) throw new Error('Incorrect code');
    return res.json();
  },

  async analytics() {
    const res = await fetch('/api/analytics');
    return res.json();
  },
};

function showToast(message) {
  const toast = document.getElementById('toast');
  if (!toast) return;
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => toast.classList.remove('show'), 3200);
}

function stampClass(status) {
  return {
    'Submitted': 'stamp-submitted',
    'Acknowledged': 'stamp-acknowledged',
    'In Progress': 'stamp-inprogress',
    'Resolved': 'stamp-resolved',
  }[status] || 'stamp-submitted';
}

function priorityClass(priority) {
  return {
    'Low': 'priority-low',
    'Medium': 'priority-medium',
    'High': 'priority-high',
    'Critical': 'priority-critical',
  }[priority] || 'priority-low';
}

function timeAgo(iso) {
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}
