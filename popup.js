// ============================================
// POPUP SCRIPT - Controls the extension popup
// ============================================

document.addEventListener('DOMContentLoaded', async () => {
  const toggle = document.getElementById('toggleAutoApply');
  const statusText = document.getElementById('statusText');
  const appliedCount = document.getElementById('appliedCount');
  const pendingCount = document.getElementById('pendingCount');
  const responseRate = document.getElementById('responseRate');

  // Load current state
  const data = await chrome.storage.local.get(['autoApplyEnabled', 'myAutoApplyData']);
  const isEnabled = data.autoApplyEnabled || false;
  const applications = data.myAutoApplyData || [];

  // Set toggle state
  toggle.checked = isEnabled;
  updateStatus(isEnabled);

  // Calculate stats
  updateStats(applications);

  // Toggle handler
  toggle.addEventListener('change', async (e) => {
    const enabled = e.target.checked;

    // Save state
    await chrome.storage.local.set({ autoApplyEnabled: enabled });

    // Update UI
    updateStatus(enabled);

    // Send message to content script
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab) {
      chrome.tabs.sendMessage(tab.id, {
        action: 'toggleAutoApply',
        enabled: enabled
      }).catch(() => {
        // Content script might not be loaded yet
        console.log('Content script not ready. Will activate on next page load.');
      });
    }

    // Show confirmation
    if (enabled) {
      showToast('✅ Auto-apply enabled! Visit Upwork/Freelancer to start.');
    } else {
      showToast('⏸️ Auto-apply paused.');
    }
  });

  // Dashboard button
  document.getElementById('openDashboard').addEventListener('click', () => {
    chrome.tabs.create({ url: chrome.runtime.getURL('dashboard.html') });
  });

  // View applications button
  document.getElementById('viewApplications').addEventListener('click', () => {
    chrome.tabs.create({ url: chrome.runtime.getURL('applications.html') });
  });

  // Generate Proposal button
  document.getElementById('generateProposal').addEventListener('click', () => {
    chrome.tabs.create({ url: chrome.runtime.getURL('generate-proposal.html') });
  });

  // Settings button
  document.getElementById('openSettings').addEventListener('click', () => {
    chrome.tabs.create({ url: chrome.runtime.getURL('settings.html') });
  });

  function updateStatus(enabled) {
    if (enabled) {
      statusText.textContent = '🟢 Active - Monitoring projects';
      statusText.className = 'status active';
    } else {
      statusText.textContent = '⏸️ Inactive';
      statusText.className = 'status inactive';
    }
  }

  function updateStats(applications) {
    // Filter today's applications
    const today = new Date().toDateString();
    const todayApps = applications.filter(app => {
      const appDate = new Date(app.timestamp).toDateString();
      return appDate === today;
    });

    appliedCount.textContent = todayApps.length;

    // Count pending (applications with no response)
    const pending = todayApps.filter(app => app.status === 'applied').length;
    pendingCount.textContent = pending;

    // Calculate response rate (mock - you'd track actual responses)
    const responses = todayApps.filter(app => app.status === 'response').length;
    const rate = todayApps.length > 0 ? Math.round((responses / todayApps.length) * 100) : 0;
    responseRate.textContent = `${rate}%`;
  }

  function showToast(message) {
    const toast = document.createElement('div');
    toast.textContent = message;
    toast.style.cssText = `
      position: fixed;
      top: 10px;
      left: 50%;
      transform: translateX(-50%);
      background: rgba(0, 0, 0, 0.8);
      color: white;
      padding: 10px 20px;
      border-radius: 5px;
      z-index: 10000;
      font-size: 13px;
    `;
    document.body.appendChild(toast);

    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transition = 'opacity 0.3s';
      setTimeout(() => toast.remove(), 300);
    }, 2000);
  }

  // Auto-refresh stats every 10 seconds
  setInterval(async () => {
    const data = await chrome.storage.local.get(['myAutoApplyData']);
    const apps = data.myAutoApplyData || [];
    updateStats(apps);
  }, 10000);
});