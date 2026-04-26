// ============================================
// DASHBOARD LOGIC - Real-time activity feed
// ============================================

document.addEventListener('DOMContentLoaded', () => {
    console.log('📊 Dashboard initialized');

    // Load config and initial state
    loadDashboardState();

    // Listen for storage changes (updates from content scripts)
    chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName === 'local') {
            if (changes.lastScanResult) {
                addFeedItem(changes.lastScanResult.newValue);
                updateStats();
            }
        }
    });

    // Refresh stats periodically
    setInterval(updateStats, 5000);
});

async function loadDashboardState() {
    const data = await chrome.storage.local.get(['autoApplyEnabled', 'applicationCount', 'lastSeenJobIds', 'userSettings']);

    // Update config preview with saved settings or defaults
    try {
        const settings = data.userSettings || {};
        const config = typeof MY_CONFIG !== 'undefined' ? { ...MY_CONFIG, ...settings } : settings;

        if (config) {
            if (document.getElementById('autoSubmitValue')) {
                document.getElementById('autoSubmitValue').textContent = config.autoSubmit ? 'Enabled (Bot Mode)' : 'Disabled (Safety Mode)';
                document.getElementById('autoSubmitValue').style.color = config.autoSubmit ? 'var(--success)' : 'var(--danger)';
            }

            // Update other config previews if they exist
            const minBudgetElement = document.querySelector('.filter-item:nth-child(1) .filter-value');
            if (minBudgetElement) minBudgetElement.textContent = `$${config.minBudget || 100}`;

            const minScoreElement = document.querySelector('.filter-item:nth-child(2) .filter-value');
            if (minScoreElement) minScoreElement.textContent = `${config.minScore || 70}%`;
        }
    } catch (e) {
        console.log('Error updating dashboard config preview:', e);
    }

    updateStats();
}

async function updateStats() {
    chrome.storage.local.get(['applicationCount', 'processedProjects', 'lastSeenJobIds'], (data) => {
        const counts = data.applicationCount || { today: 0 };
        const processedCount = data.processedProjects ? new Set(data.processedProjects).size : 0;
        const totalScanned = data.lastSeenJobIds ? new Set(data.lastSeenJobIds).size : 0;

        document.getElementById('statsBids').textContent = counts.today || 0;
        document.getElementById('statsScanned').textContent = totalScanned;

        // Calculate dummy response rate/score for aesthetics
        const score = totalScanned > 0 ? Math.min(85, Math.round((processedCount / totalScanned) * 100)) : 0;
        document.getElementById('statsScore').textContent = score + '%';
    });
}

function addFeedItem(data) {
    const feed = document.getElementById('liveFeed');
    const item = document.createElement('div');
    item.className = `feed-item ${data.status === 'applied' ? 'success' : data.status === 'error' ? 'danger' : 'warning'}`;

    const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

    let statusBadge = '';
    if (data.status === 'applied') statusBadge = '<span class="feed-badge badge-success">Application Sent</span>';
    else if (data.status === 'skipped') statusBadge = '<span class="feed-badge badge-warning">Skipped (Low Score/Filter)</span>';
    else if (data.status === 'ready') statusBadge = '<span class="feed-badge badge-primary">Proposal Ready</span>';

    item.innerHTML = `
        <div class="feed-header">
            <span class="feed-title">${data.title}</span>
            <span class="feed-time">${time}</span>
        </div>
        <div class="feed-meta">
            <span>Platform: ${data.platform}</span>
            <span>Score: ${data.score || 'N/A'}/100</span>
            ${statusBadge}
        </div>
        <p style="font-size: 13px; color: #666; margin-top: 8px;">${data.reason || 'Project analyzed by AI'}</p>
    `;

    // Add to top
    feed.insertBefore(item, feed.firstChild);

    // Keep only last 20 items
    if (feed.children.length > 20) {
        feed.removeChild(feed.lastChild);
    }
}

// Dummy listener for demonstration if needed
// In a real extension, content.js would use:
// chrome.storage.local.set({ lastScanResult: { title: '...', status: '...', platform: '...', score: 85, reason: '...' } });
