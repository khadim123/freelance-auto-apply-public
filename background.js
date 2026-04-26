// ============================================
// BACKGROUND SERVICE WORKER
// Handles alarms, notifications, and extension lifecycle
// ============================================

// Install event - runs when extension is first installed
chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === 'install') {
    console.log('🎉 Auto-Apply Extension installed!');
    
    // Set default values
    chrome.storage.local.set({
      autoApplyEnabled: false,
      myAutoApplyData: [],
      installDate: new Date().toISOString()
    });

    // Open welcome page
    chrome.tabs.create({
      url: chrome.runtime.getURL('applications.html')
    });
  } else if (details.reason === 'update') {
    console.log('📦 Extension updated!');
  }
});

// Create periodic alarm for scanning (every 2 minutes)
chrome.alarms.create('scanProjects', {
  periodInMinutes: 2
});

// Handle alarm events
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'scanProjects') {
    checkAndNotify();
  }
});

// Check if user should be notified
async function checkAndNotify() {
  const data = await chrome.storage.local.get(['autoApplyEnabled', 'myAutoApplyData']);
  
  if (!data.autoApplyEnabled) return;

  const applications = data.myAutoApplyData || [];
  const today = new Date().toDateString();
  const todayApps = applications.filter(app => {
    const appDate = new Date(app.timestamp).toDateString();
    return appDate === today;
  });

  // If enabled but no applications yet today, remind user
  if (todayApps.length === 0) {
    // Check if user is on a freelance platform
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tabs[0] && tabs[0].url) {
      const url = tabs[0].url;
      if (url.includes('upwork.com') || url.includes('freelancer.com') || url.includes('guru.com')) {
        // User is on platform but no applications - extension might need refresh
        console.log('User on platform but no applications detected');
      }
    }
  }
}

// Listen for messages from content scripts
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'showNotification') {
    showNotification(request.title, request.message, request.icon);
    sendResponse({ success: true });
  } else if (request.action === 'getConfig') {
    // Content script requesting config
    sendResponse({ config: MY_CONFIG });
  } else if (request.action === 'logApplication') {
    logApplication(request.data);
    sendResponse({ success: true });
  } else if (request.action === 'fetchAI') {
    fetch(request.endpoint, request.options)
      .then(async (response) => {
        if (!response.ok) {
          const errorText = await response.text();
          sendResponse({ success: false, error: `HTTP ${response.status}: ${errorText}` });
        } else {
          const data = await response.json();
          sendResponse({ success: true, data });
        }
      })
      .catch((error) => {
        sendResponse({ success: false, error: error.message });
      });
    return true; // Keep channel open for async response
  }
  
  return true; // Keep channel open for async response
});

// Show browser notification
function showNotification(title, message, iconType = 'success') {
  const icons = {
    success: 'icons/icon48.png',
    error: 'icons/icon48.png',
    info: 'icons/icon48.png'
  };

  chrome.notifications.create({
    type: 'basic',
    iconUrl: icons[iconType] || icons.info,
    title: title || '🤖 Auto-Apply',
    message: message || 'Action completed',
    priority: 2
  });
}

// Log application to storage
async function logApplication(appData) {
  const data = await chrome.storage.local.get(['myAutoApplyData']);
  const applications = data.myAutoApplyData || [];
  
  applications.push({
    ...appData,
    timestamp: new Date().toISOString()
  });

  await chrome.storage.local.set({
    myAutoApplyData: applications
  });
}

// Badge management - show number of today's applications
async function updateBadge() {
  const data = await chrome.storage.local.get(['myAutoApplyData']);
  const applications = data.myAutoApplyData || [];
  
  const today = new Date().toDateString();
  const todayApps = applications.filter(app => {
    const appDate = new Date(app.timestamp).toDateString();
    return appDate === today;
  });

  if (todayApps.length > 0) {
    chrome.action.setBadgeText({ text: todayApps.length.toString() });
    chrome.action.setBadgeBackgroundColor({ color: '#14a800' });
  } else {
    chrome.action.setBadgeText({ text: '' });
  }
}

// Update badge every minute
setInterval(updateBadge, 60000);
updateBadge(); // Initial update

// Handle extension icon click (optional - shows popup by default)
chrome.action.onClicked.addListener((tab) => {
  // You can add custom behavior here if needed
  console.log('Extension icon clicked');
});

// Clean up old data (keep only last 30 days)
async function cleanupOldData() {
  const data = await chrome.storage.local.get(['myAutoApplyData']);
  const applications = data.myAutoApplyData || [];
  
  const thirtyDaysAgo = Date.now() - (30 * 24 * 60 * 60 * 1000);
  const recentApps = applications.filter(app => {
    const appTime = new Date(app.timestamp).getTime();
    return appTime > thirtyDaysAgo;
  });

  if (recentApps.length < applications.length) {
    await chrome.storage.local.set({
      myAutoApplyData: recentApps
    });
    console.log(`🧹 Cleaned up ${applications.length - recentApps.length} old applications`);
  }
}

// Run cleanup daily
chrome.alarms.create('cleanup', {
  periodInMinutes: 1440 // 24 hours
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'cleanup') {
    cleanupOldData();
  }
});

console.log('🚀 Background service worker initialized');