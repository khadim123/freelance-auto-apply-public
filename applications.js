// ============================================
// APPLICATIONS HISTORY PAGE
// ============================================

let allApplications = [];
let currentFilter = 'all';
let searchQuery = '';

// Initialize page
document.addEventListener('DOMContentLoaded', async () => {
  try {
    await loadApplications();
    setupEventListeners();
    renderApplications();
    updateStats();
  } catch (error) {
    console.error('Error initializing applications page:', error);
  }
});

// Load applications from storage
async function loadApplications() {
  const data = await chrome.storage.local.get(['myAutoApplyData']);
  allApplications = data.myAutoApplyData || [];
  
  // Sort by most recent first
  allApplications.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
}

// Setup event listeners
function setupEventListeners() {
  // Platform filter
  const platformFilter = document.getElementById('platformFilter');
  if (platformFilter) {
    platformFilter.addEventListener('change', (e) => {
      currentFilter = e.target.value;
      renderApplications();
    });
  }

  // Status filter
  const statusFilter = document.getElementById('statusFilter');
  if (statusFilter) {
    statusFilter.addEventListener('change', (e) => {
      renderApplications();
    });
  }

  // Date filter
  const dateFilter = document.getElementById('dateFilter');
  if (dateFilter) {
    dateFilter.addEventListener('change', (e) => {
      currentFilter = e.target.value;
      renderApplications();
    });
  }

  // Refresh button
  const refreshBtn = document.getElementById('refreshBtn');
  if (refreshBtn) {
    refreshBtn.addEventListener('click', async () => {
      await loadApplications();
      renderApplications();
      updateStats();
    });
  }

  // Export button
  const exportBtn = document.getElementById('exportBtn');
  if (exportBtn) {
    exportBtn.addEventListener('click', exportData);
  }

  // Clear button
  const clearBtn = document.getElementById('clearBtn');
  if (clearBtn) {
    clearBtn.addEventListener('click', async () => {
      if (confirm('Are you sure you want to clear all application history? This cannot be undone.')) {
        await chrome.storage.local.set({ myAutoApplyData: [] });
        allApplications = [];
        renderApplications();
        updateStats();
      }
    });
  }
}

// Filter applications based on current filter and search
function getFilteredApplications() {
  let filtered = [...allApplications];

  // Apply time/platform filter
  if (currentFilter === 'today') {
    const today = new Date().toDateString();
    filtered = filtered.filter(app => {
      const appDate = new Date(app.timestamp).toDateString();
      return appDate === today;
    });
  } else if (currentFilter === 'week') {
    const weekAgo = Date.now() - (7 * 24 * 60 * 60 * 1000);
    filtered = filtered.filter(app => {
      return new Date(app.timestamp).getTime() > weekAgo;
    });
  } else if (currentFilter !== 'all') {
    // Platform filter
    filtered = filtered.filter(app => app.platform === currentFilter);
  }

  // Apply search query
  if (searchQuery) {
    filtered = filtered.filter(app => {
      const searchText = `${app.title} ${app.platform}`.toLowerCase();
      return searchText.includes(searchQuery);
    });
  }

  return filtered;
}

// Render applications list
function renderApplications() {
  const container = document.getElementById('applicationsList');
  if (!container) {
    console.error('applicationsList container not found');
    return;
  }
  
  const filtered = getFilteredApplications();

  if (filtered.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <div class="empty-state-icon">📭</div>
        <h3>No applications found</h3>
        <p>Start using the extension to see your applications here</p>
      </div>
    `;
    return;
  }

  container.innerHTML = filtered.map(app => createApplicationCard(app)).join('');

  // Add click handlers
  container.querySelectorAll('.app-card').forEach((card, index) => {
    card.addEventListener('click', (e) => {
      if (!e.target.classList.contains('btn')) {
        showProposalModal(filtered[index]);
      }
    });
  });
}

// Create application card HTML
function createApplicationCard(app) {
  const date = new Date(app.timestamp);
  const formattedDate = formatDate(date);
  const scoreClass = app.score >= 80 ? 'high' : app.score >= 60 ? 'medium' : '';

  return `
    <div class="app-card">
      <div class="app-header">
        <div class="app-title">${escapeHtml(app.title)}</div>
        <div class="app-meta">
          <span class="badge platform-${app.platform}">${app.platform}</span>
          <span class="badge score ${scoreClass}">Score: ${app.score}%</span>
        </div>
      </div>
      <div class="app-details">
        ${escapeHtml(app.proposal.substring(0, 200))}${app.proposal.length > 200 ? '...' : ''}
      </div>
      <div class="app-footer">
        <span class="app-date">📅 ${formattedDate}</span>
        <div class="app-actions">
          <div class="app-buttons">
            <a href="${app.url}" target="_blank" class="btn btn-primary">View Project</a>
            <button class="btn btn-secondary" onclick="event.stopPropagation(); copyProposal('${app.id}')">Copy Proposal</button>
          </div>
        </div>
      </div>
    </div>
  `;
}

// Show proposal in modal
function showProposalModal(app) {
  const modal = document.createElement('div');
  modal.style.cssText = `
    position: fixed;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    background: rgba(0, 0, 0, 0.8);
    z-index: 10000;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 20px;
  `;

  modal.innerHTML = `
    <div style="background: white; padding: 30px; border-radius: 15px; max-width: 700px; max-height: 90vh; overflow-y: auto; width: 100%;">
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 20px;">
        <h2 style="margin: 0; color: #333;">${escapeHtml(app.title)}</h2>
        <button id="closeModal" style="background: none; border: none; font-size: 24px; cursor: pointer; color: #999;">×</button>
      </div>
      
      <div style="margin-bottom: 15px;">
        <span class="badge platform-${app.platform}">${app.platform}</span>
        <span class="badge score" style="margin-left: 10px;">Score: ${app.score}%</span>
      </div>

      <div style="background: #f8f9fa; padding: 15px; border-radius: 10px; margin-bottom: 20px;">
        <strong style="color: #666; display: block; margin-bottom: 5px;">Applied on:</strong>
        <span>${formatDate(new Date(app.timestamp))}</span>
      </div>

      <div style="background: #f8f9fa; padding: 20px; border-radius: 10px; margin-bottom: 20px;">
        <strong style="color: #666; display: block; margin-bottom: 10px;">Proposal:</strong>
        <div style="white-space: pre-wrap; line-height: 1.6; color: #333;">${escapeHtml(app.proposal)}</div>
      </div>

      <div style="display: flex; gap: 10px; justify-content: flex-end;">
        <div class="app-buttons">
          <button id="copyBtn" class="btn btn-secondary">📋 Copy Proposal</button>
          <a href="${app.url}" target="_blank" class="btn btn-primary">🔗 View Project</a>
        </div>
      </div>
    </div>
  `;

  document.body.appendChild(modal);

  // Close button
  modal.querySelector('#closeModal').onclick = () => modal.remove();
  modal.onclick = (e) => {
    if (e.target === modal) modal.remove();
  };

  // Copy button
  modal.querySelector('#copyBtn').onclick = async () => {
    try {
      await navigator.clipboard.writeText(app.proposal);
      const btn = modal.querySelector('#copyBtn');
      btn.textContent = '✅ Copied!';
      setTimeout(() => {
        btn.textContent = '📋 Copy Proposal';
      }, 2000);
    } catch (error) {
      console.warn('⚠️ Clipboard copy failed:', error.message);
      const btn = modal.querySelector('#copyBtn');
      btn.textContent = '❌ Copy failed';
      setTimeout(() => {
        btn.textContent = '📋 Copy Proposal';
      }, 2000);
    }
  };
}

// Copy proposal to clipboard
window.copyProposal = async function(appId) {
  const app = allApplications.find(a => a.id === appId);
  if (app) {
    try {
      await navigator.clipboard.writeText(app.proposal);
      
      // Show temporary notification
      const notification = document.createElement('div');
      notification.textContent = '✅ Proposal copied to clipboard!';
      notification.style.cssText = `
        position: fixed;
        top: 20px;
        right: 20px;
        background: #14a800;
        color: white;
        padding: 15px 25px;
        border-radius: 8px;
        box-shadow: 0 5px 20px rgba(0,0,0,0.3);
        z-index: 10000;
        font-weight: 500;
      `;
      document.body.appendChild(notification);
      
      setTimeout(() => {
        notification.style.opacity = '0';
        notification.style.transition = 'opacity 0.3s';
        setTimeout(() => notification.remove(), 300);
      }, 2000);
    } catch (error) {
      console.warn('⚠️ Clipboard copy failed:', error.message);
      
      // Show error notification
      const notification = document.createElement('div');
      notification.textContent = '❌ Copy failed - please focus this tab and try again';
      notification.style.cssText = `
        position: fixed;
        top: 20px;
        right: 20px;
        background: #f44336;
        color: white;
        padding: 15px 25px;
        border-radius: 8px;
        box-shadow: 0 5px 20px rgba(0,0,0,0.3);
        z-index: 10000;
        font-weight: 500;
      `;
      document.body.appendChild(notification);
      
      setTimeout(() => {
        notification.style.opacity = '0';
        notification.style.transition = 'opacity 0.3s';
        setTimeout(() => notification.remove(), 300);
      }, 3000);
    }
  }
};

// Update statistics
function updateStats() {
  const total = allApplications.length;
  
  // Update total apps
  const totalAppsEl = document.getElementById('totalApps');
  if (totalAppsEl) totalAppsEl.textContent = total;

  // Today's applications
  const today = new Date().toDateString();
  const todayApps = allApplications.filter(app => {
    const appDate = new Date(app.timestamp).toDateString();
    return appDate === today;
  });
  const todayAppsEl = document.getElementById('todayApps');
  if (todayAppsEl) todayAppsEl.textContent = todayApps.length;

  // This week
  const weekAgo = Date.now() - (7 * 24 * 60 * 60 * 1000);
  const weekApps = allApplications.filter(app => {
    return new Date(app.timestamp).getTime() > weekAgo;
  });
  const weekAppsEl = document.getElementById('weekApps');
  if (weekAppsEl) weekAppsEl.textContent = weekApps.length;

  // Response rate (placeholder - update based on actual response tracking)
  const responseRateEl = document.getElementById('responseRate');
  if (responseRateEl) {
    const responses = allApplications.filter(app => app.status === 'response').length;
    const rate = total > 0 ? Math.round((responses / total) * 100) : 0;
    responseRateEl.textContent = `${rate}%`;
  }

  // Update count in section header
  const appCountEl = document.getElementById('appCount');
  if (appCountEl) appCountEl.textContent = total;
}

// Export data as JSON
function exportData() {
  const dataStr = JSON.stringify(allApplications, null, 2);
  const blob = new Blob([dataStr], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  
  const a = document.createElement('a');
  a.href = url;
  a.download = `auto-apply-history-${new Date().toISOString().split('T')[0]}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);

  // Show confirmation
  const btn = document.getElementById('exportBtn');
  const originalText = btn.textContent;
  btn.textContent = '✅ Exported!';
  btn.style.background = '#14a800';
  
  setTimeout(() => {
    btn.textContent = originalText;
    btn.style.background = '#667eea';
  }, 2000);
}

// Helper: Format date
function formatDate(date) {
  const now = new Date();
  const diff = now - date;
  const hours = Math.floor(diff / (1000 * 60 * 60));
  const days = Math.floor(diff / (1000 * 60 * 60 * 24));

  if (hours < 1) return 'Just now';
  if (hours < 24) return `${hours} hour${hours > 1 ? 's' : ''} ago`;
  if (days < 7) return `${days} day${days > 1 ? 's' : ''} ago`;
  
  return date.toLocaleDateString('en-US', { 
    year: 'numeric', 
    month: 'short', 
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

// Helper: Escape HTML
function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}