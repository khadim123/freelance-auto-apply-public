// ============================================
// SETTINGS PAGE SCRIPT
// ============================================

document.addEventListener('DOMContentLoaded', async () => {
  // Load settings from storage or use defaults from config
  await loadSettings();

  // Save button
  document.getElementById('saveBtn').addEventListener('click', saveSettings);

  // Reset button
  document.getElementById('resetBtn').addEventListener('click', resetSettings);
});

async function loadSettings() {
  try {
    // Get saved settings from storage
    const data = await chrome.storage.local.get(['userSettings']);
    const savedSettings = data.userSettings || {};

    // Merge with defaults from MY_CONFIG
    const settings = {
      rate: savedSettings.rate || MY_CONFIG.rate,
      portfolioLink: savedSettings.portfolioLink || MY_CONFIG.portfolioLink || '',
      proposalTemplate: savedSettings.proposalTemplate !== undefined ? savedSettings.proposalTemplate : (MY_CONFIG.proposalTemplate || ''),
      minScore: savedSettings.minScore || MY_CONFIG.minScore,
      maxPerHour: savedSettings.maxApplicationsPerHour || MY_CONFIG.maxApplicationsPerHour,
      maxPerDay: savedSettings.maxApplicationsPerDay || MY_CONFIG.maxApplicationsPerDay,
      randomDelay: savedSettings.randomDelay !== undefined ? savedSettings.randomDelay : MY_CONFIG.randomDelay,
      playSoundOnMatch: savedSettings.playSoundOnMatch !== undefined ? savedSettings.playSoundOnMatch : MY_CONFIG.playSoundOnMatch,
      platformUpwork: savedSettings.platforms?.upwork !== undefined ? savedSettings.platforms.upwork : MY_CONFIG.platforms.upwork,
      platformFreelancer: savedSettings.platforms?.freelancer !== undefined ? savedSettings.platforms.freelancer : MY_CONFIG.platforms.freelancer,
      platformGuru: savedSettings.platforms?.guru !== undefined ? savedSettings.platforms.guru : MY_CONFIG.platforms.guru,
      bidStrategy: savedSettings.defaultBidStrategy || MY_CONFIG.defaultBidStrategy || 'smart',
      defaultDeliveryDays: savedSettings.defaultDeliveryDays || MY_CONFIG.defaultDeliveryDays || 7,
      hourlyRateMultiplier: savedSettings.hourlyRateMultiplier || MY_CONFIG.hourlyRateMultiplier || 1.0,
      bidMargin: savedSettings.bidMargin || MY_CONFIG.bidMargin || 90,
      autoOpenMatchedJobs: savedSettings.autoOpenMatchedJobs !== undefined ? savedSettings.autoOpenMatchedJobs : MY_CONFIG.autoOpenMatchedJobs,
      autoFillOnOpen: savedSettings.autoFillOnOpen !== undefined ? savedSettings.autoFillOnOpen : MY_CONFIG.autoFillOnOpen,
      maxProposals: savedSettings.maxProposals !== undefined ? savedSettings.maxProposals : (MY_CONFIG.maxProposals || 5),
      autoReloadEnabled: savedSettings.autoReloadEnabled !== undefined ? savedSettings.autoReloadEnabled : (MY_CONFIG.autoReloadEnabled || false),
      autoReloadInterval: savedSettings.autoReloadInterval || MY_CONFIG.autoReloadInterval || 5
    };

    // Populate form
    document.getElementById('rate').value = settings.rate;
    document.getElementById('portfolioLink').value = settings.portfolioLink;
    document.getElementById('proposalTemplate').value = settings.proposalTemplate;
    document.getElementById('minScore').value = settings.minScore;
    document.getElementById('maxPerHour').value = settings.maxPerHour;
    document.getElementById('maxPerDay').value = settings.maxPerDay;
    document.getElementById('randomDelay').checked = settings.randomDelay;
    document.getElementById('playSoundOnMatch').checked = settings.playSoundOnMatch;
    document.getElementById('platformUpwork').checked = settings.platformUpwork;
    document.getElementById('platformFreelancer').checked = settings.platformFreelancer;
    document.getElementById('platformGuru').checked = settings.platformGuru;
    document.getElementById('bidStrategy').value = settings.bidStrategy;
    document.getElementById('defaultDeliveryDays').value = settings.defaultDeliveryDays;
    document.getElementById('hourlyRateMultiplier').value = settings.hourlyRateMultiplier;
    document.getElementById('bidMargin').value = settings.bidMargin;
    document.getElementById('autoOpenMatchedJobs').checked = settings.autoOpenMatchedJobs;
    document.getElementById('autoFillOnOpen').checked = settings.autoFillOnOpen;
    document.getElementById('maxProposals').value = settings.maxProposals;
    document.getElementById('autoReloadEnabled').checked = settings.autoReloadEnabled;
    document.getElementById('autoReloadInterval').value = settings.autoReloadInterval;

    console.log('✅ Settings loaded');
  } catch (error) {
    console.error('Error loading settings:', error);
    showAlert('Error loading settings', 'error');
  }
}

async function saveSettings() {
  try {
    const settings = {
      rate: parseInt(document.getElementById('rate').value) || MY_CONFIG.rate,
      portfolioLink: document.getElementById('portfolioLink').value.trim(),
      proposalTemplate: document.getElementById('proposalTemplate').value.trim(),
      minScore: parseInt(document.getElementById('minScore').value) || MY_CONFIG.minScore,
      maxApplicationsPerHour: parseInt(document.getElementById('maxPerHour').value) || MY_CONFIG.maxApplicationsPerHour,
      maxApplicationsPerDay: parseInt(document.getElementById('maxPerDay').value) || MY_CONFIG.maxApplicationsPerDay,
      randomDelay: document.getElementById('randomDelay').checked,
      playSoundOnMatch: document.getElementById('playSoundOnMatch').checked,
      platforms: {
        upwork: document.getElementById('platformUpwork').checked,
        freelancer: document.getElementById('platformFreelancer').checked,
        guru: document.getElementById('platformGuru').checked
      },
      defaultBidStrategy: document.getElementById('bidStrategy').value,
      defaultDeliveryDays: parseInt(document.getElementById('defaultDeliveryDays').value) || 7,
      hourlyRateMultiplier: parseFloat(document.getElementById('hourlyRateMultiplier').value) || 1.0,
      bidMargin: parseInt(document.getElementById('bidMargin').value) / 100 || 0.9,
      autoOpenMatchedJobs: document.getElementById('autoOpenMatchedJobs').checked,
      autoFillOnOpen: document.getElementById('autoFillOnOpen').checked,
      maxProposals: parseInt(document.getElementById('maxProposals').value) || 0,
      autoReloadEnabled: document.getElementById('autoReloadEnabled').checked,
      autoReloadInterval: parseInt(document.getElementById('autoReloadInterval').value) || 5
    };

    // Validation
    if (settings.minScore < 0 || settings.minScore > 100) {
      showAlert('Minimum score must be between 0 and 100', 'error');
      return;
    }

    if (settings.maxApplicationsPerHour < 1 || settings.maxApplicationsPerHour > 100) {
      showAlert('Max per hour must be between 1 and 100', 'error');
      return;
    }

    if (settings.maxApplicationsPerDay < 1 || settings.maxApplicationsPerDay > 100) {
      showAlert('Max per day must be between 1 and 100', 'error');
      return;
    }

    if (settings.maxProposals < 0 || settings.maxProposals > 50) {
      showAlert('Max proposals must be between 0 and 50', 'error');
      return;
    }

    if (settings.autoReloadInterval < 1 || settings.autoReloadInterval > 30) {
      showAlert('Auto-reload interval must be between 1 and 30 minutes', 'error');
      return;
    }

    // Save to storage
    await chrome.storage.local.set({ userSettings: settings });

    // Update MY_CONFIG in memory (for content scripts to pick up)
    Object.assign(MY_CONFIG, settings);

    showAlert('✅ Settings saved successfully! Reload any open freelance platform pages for changes to take effect.', 'success');
    console.log('✅ Settings saved:', settings);

    // Send message to content scripts to reload config
    chrome.tabs.query({}, (tabs) => {
      tabs.forEach(tab => {
        if (tab.url && (tab.url.includes('upwork.com') || tab.url.includes('freelancer.com') || tab.url.includes('guru.com'))) {
          chrome.tabs.sendMessage(tab.id, { action: 'reloadConfig', config: settings }).catch(() => {
            // Tab might not have content script loaded
          });
        }
      });
    });

  } catch (error) {
    console.error('Error saving settings:', error);
    showAlert('Error saving settings: ' + error.message, 'error');
  }
}

async function resetSettings() {
  if (!confirm('Reset all settings to defaults? This cannot be undone.')) {
    return;
  }

  try {
    // Clear saved settings
    await chrome.storage.local.remove(['userSettings']);
    
    // Reload page to show defaults
    showAlert('✅ Settings reset to defaults', 'success');
    setTimeout(() => location.reload(), 1000);
  } catch (error) {
    console.error('Error resetting settings:', error);
    showAlert('Error resetting settings', 'error');
  }
}

function showAlert(message, type) {
  const alert = document.getElementById('alert');
  alert.textContent = message;
  alert.className = `alert ${type}`;
  alert.style.display = 'block';

  // Auto-hide after 5 seconds
  setTimeout(() => {
    alert.style.display = 'none';
  }, 5000);
}
