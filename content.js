// ============================================
// CONTENT SCRIPT - Main Auto-Apply Logic
// Runs on Upwork, Freelancer, and Guru pages
// ============================================

let isAutoApplyEnabled = false;
let processedProjects = new Set();
let applicationCount = { today: 0, hour: 0 };
let lastHourReset = Date.now();
let lastApplicationTime = 0;
let inCooldownMode = false;
let autoReloadTimer = null;
let lastReloadTime = parseInt(sessionStorage.getItem('lastAutoReload')) || 0;
let lastSeenJobIds = new Set();
let newJobsDetected = 0;
let isProcessingProject = false; // Mutex lock to prevent race conditions
let jobQueue = []; // Queue to hold jobs waiting to be processed
let isProcessingQueue = false; // Flag to indicate if queue processor is running

// Helper to check if extension context is still valid
function isContextValid() {
  try {
    return typeof chrome !== 'undefined' && chrome.runtime && !!chrome.runtime.id;
  } catch (e) {
    return false;
  }
}

// FIX: Upwork internal state issue (visitedJobs.reduce is not a function)
if (window.location.hostname.includes('upwork.com')) {
  const sanitizeUpworkStorage = () => {
    // List of keys Upwork uses to track visited/recent jobs which often get corrupted
    const keysToFix = ['visited-jobs', 'visitedJobs', 'recent-jobs', 'recentJobs', 'visited_jobs'];

    [localStorage, sessionStorage].forEach(storage => {
      keysToFix.forEach(key => {
        try {
          const val = storage.getItem(key);
          if (val === null) return;

          let needsReset = false;
          try {
            const parsed = JSON.parse(val);
            if (!Array.isArray(parsed)) {
              needsReset = true;
            }
          } catch (e) {
            needsReset = true;
          }

          if (needsReset) {
            console.warn(`⚠️ Upwork ${key} is corrupted (${val.substring(0, 20)}...), resetting to [] to prevent crash.`);
            storage.setItem(key, '[]');
          }
        } catch (e) {
          // Ignore storage access errors
        }
      });
    });
  };

  // Run immediately
  sanitizeUpworkStorage();

  // Also run it periodically in case Upwork's own scripts write bad data again
  // (This can happen if they try to save a 'highlighted' URL)
  setInterval(sanitizeUpworkStorage, 3000);
}

// Initialize on page load
console.log('🤖 Auto-Apply Extension loaded on:', window.location.hostname);

// Check if this page needs auto-fill (from auto-open feature)
checkForAutoFill().catch(err => {
  console.log('No auto-fill data found or error:', err);
});

// Load state from storage
chrome.storage.local.get(['autoApplyEnabled', 'processedProjects', 'lastSeenJobIds', 'userSettings'], (data) => {
  // Apply saved user settings if they exist
  if (data.userSettings) {
    Object.assign(MY_CONFIG, data.userSettings);
    console.log('✅ Custom configuration loaded');
  }

  isAutoApplyEnabled = data.autoApplyEnabled || false;
  processedProjects = new Set(data.processedProjects || []);
  lastSeenJobIds = new Set(data.lastSeenJobIds || []);

  if (isAutoApplyEnabled) {
    console.log('✅ Auto-apply is ENABLED');
    console.log(`📊 Tracking ${lastSeenJobIds.size} previously seen jobs`);
    startMonitoring();
  } else {
    console.log('⏸️ Auto-apply is DISABLED');
  }
});

// Listen for toggle messages from popup
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'toggleAutoApply') {
    isAutoApplyEnabled = request.enabled;

    if (isAutoApplyEnabled) {
      console.log('✅ Auto-apply ENABLED by user');
      startMonitoring();
    } else {
      console.log('⏸️ Auto-apply DISABLED by user');
      // Clear auto-reload timer when disabled
      if (autoReloadTimer) {
        clearInterval(autoReloadTimer);
        autoReloadTimer = null;
        console.log('⏸️ Auto-reload timer cleared');
      }
    }

    sendResponse({ success: true });
  } else if (request.action === 'reloadConfig') {
    // Reload config when settings change
    if (request.config) {
      Object.assign(MY_CONFIG, request.config);
      console.log('✅ Config reloaded from settings');

      // Restart auto-reload with new settings if monitoring is active
      if (isAutoApplyEnabled) {
        setupAutoReload();
        console.log('🔄 Auto-reload settings updated');
      }
    }
    sendResponse({ success: true });
  }
  return true;
});

// Start monitoring for new projects
async function startMonitoring() {
  // Since we use 'document_start', we must wait for elements to exist
  await waitForPageReady();

  console.log('👀 Starting to monitor for projects...');

  // Detect which platform we're on
  const hostname = window.location.hostname;

  // Initial scan
  if (hostname.includes('upwork.com')) {
    monitorUpwork();
  } else if (hostname.includes('freelancer.com')) {
    monitorFreelancer();
  } else if (hostname.includes('guru.com')) {
    monitorGuru();
  }

  // Re-scan periodically for new projects
  setInterval(() => {
    if (!isContextValid()) return; // Stop if extension reloaded

    if (isAutoApplyEnabled) {
      if (hostname.includes('upwork.com')) {
        monitorUpwork();
      } else if (hostname.includes('freelancer.com')) {
        monitorFreelancer();
      } else if (hostname.includes('guru.com')) {
        monitorGuru();
      }
    }
  }, 30000); // Check every 30 seconds

  // Setup MutationObserver to detect new jobs loaded dynamically
  setupDynamicJobDetection();

  // Detect scroll to bottom (load more jobs)
  setupScrollDetection();

  // Setup auto-reload if enabled
  setupAutoReload();
}

// Setup auto-reload functionality for immediate new job detection
function setupAutoReload() {
  // Clear any existing timer
  if (autoReloadTimer) {
    clearInterval(autoReloadTimer);
    autoReloadTimer = null;
  }

  // Check if auto-reload is enabled
  if (!MY_CONFIG.autoReloadEnabled) {
    console.log('⏸️ Auto-reload is disabled');
    return;
  }

  const intervalMinutes = MY_CONFIG.autoReloadInterval || 5;
  const intervalMs = intervalMinutes * 60 * 1000;

  console.log(`🔄 Auto-reload enabled: will reload every ${intervalMinutes} minutes`);

  // Set up the timer
  autoReloadTimer = setInterval(() => {
    if (!isAutoApplyEnabled) {
      console.log('⏸️ Auto-apply disabled, skipping auto-reload');
      return;
    }

    if (!isContextValid()) {
      console.log('⚠️ Extension context invalid, stopping auto-reload');
      clearInterval(autoReloadTimer);
      return;
    }

    const timeSinceLastReload = Date.now() - lastReloadTime;
    const intervalMinutes = MY_CONFIG.autoReloadInterval || 5;
    const intervalMs = intervalMinutes * 60 * 1000;
    const minReloadGap = 60000; // Minimum 1 minute between reloads

    if (timeSinceLastReload < minReloadGap) {
      console.log('⏸️ Too soon since last reload, waiting...');
      return;
    }

    // Only reload if we are on a feed/search page
    const url = window.location.href;
    const isFeedPage = url.includes('/nx/find-work/') ||
      url.includes('/jobs/') ||
      url.includes('/dashboard') ||
      url.includes('/search/');

    if (!isFeedPage) {
      console.log('⏸️ Not on a job feed page, skipping auto-reload to avoid disruption');
      return;
    }

    console.log('🔄 Auto-reloading page to detect new jobs...');
    lastReloadTime = Date.now();

    // Store the last reload time to avoid reload loops
    sessionStorage.setItem('lastAutoReload', lastReloadTime.toString());

    // Show notification before reload
    showAutoReloadNotification();

    // Reload after a short delay with multiple methods
    setTimeout(() => {
      try {
        console.log('🚀 Executing reload...');
        window.location.reload();
      } catch (e) {
        console.warn('⚠️ Standard reload failed, trying fallback...', e);
        window.location.href = window.location.href;
      }
    }, 2000);
  }, intervalMs);

  console.log('✅ Auto-reload timer set');
}

// Show notification before auto-reload
function showAutoReloadNotification() {
  // Create notification banner
  const banner = document.createElement('div');
  banner.style.cssText = `
    position: fixed;
    top: 20px;
    right: 20px;
    background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
    color: white;
    padding: 15px 20px;
    border-radius: 8px;
    box-shadow: 0 4px 12px rgba(0,0,0,0.3);
    z-index: 10000;
    font-size: 14px;
    font-weight: 600;
    display: flex;
    align-items: center;
    gap: 10px;
  `;
  banner.innerHTML = `
    <span style="font-size: 20px;">🔄</span>
    <span>Auto-reloading to detect new jobs...</span>
  `;
  document.body.appendChild(banner);

  // Remove after 1.5 seconds
  setTimeout(() => {
    banner.remove();
  }, 1500);
}

// Setup MutationObserver to detect new jobs added to DOM
function setupDynamicJobDetection() {
  console.log('👁️ Setting up dynamic job detection...');

  const hostname = window.location.hostname;

  // Create observer to watch for new job cards
  const observer = new MutationObserver((mutations) => {
    if (!isAutoApplyEnabled) return;

    let newJobsAdded = false;

    mutations.forEach(mutation => {
      if (mutation.addedNodes.length > 0) {
        mutation.addedNodes.forEach(node => {
          if (node.nodeType === 1) { // Element node
            // Check if it's a job card or contains job cards
            if (node.classList && (
              node.classList.contains('air3-card-section') ||
              node.classList.contains('air3-card-hover') ||
              node.classList.contains('job-tile')
            )) {
              newJobsAdded = true;
            } else if (node.querySelector) {
              const hasJobCards = node.querySelector('section.air3-card-section, .job-tile');
              if (hasJobCards) newJobsAdded = true;
            }
          }
        });
      }
    });

    if (newJobsAdded) {
      console.log('🆕 New jobs detected! Re-scanning...');
      // Wait a moment for DOM to settle, then scan
      setTimeout(() => {
        if (hostname.includes('upwork.com')) {
          monitorUpwork();
        } else if (hostname.includes('freelancer.com')) {
          monitorFreelancer();
        } else if (hostname.includes('guru.com')) {
          monitorGuru();
        }
      }, 1000);
    }
  });

  // Start observing the document body for changes
  observer.observe(document.body, {
    childList: true,
    subtree: true
  });

  console.log('✅ Dynamic job detection active');
}

// Setup scroll detection for "Load More" scenarios
function setupScrollDetection() {
  let scrollTimeout;
  let lastScrollTop = 0;

  window.addEventListener('scroll', () => {
    clearTimeout(scrollTimeout);

    scrollTimeout = setTimeout(() => {
      if (!isAutoApplyEnabled) return;

      const scrollTop = window.pageYOffset || document.documentElement.scrollTop;
      const scrollHeight = document.documentElement.scrollHeight;
      const clientHeight = document.documentElement.clientHeight;

      // Check if scrolled near bottom (80% or more)
      const scrollPercentage = (scrollTop + clientHeight) / scrollHeight;

      if (scrollPercentage > 0.8 && scrollTop > lastScrollTop) {
        console.log('📜 Scrolled near bottom - checking for new jobs...');

        const hostname = window.location.hostname;
        setTimeout(() => {
          if (hostname.includes('upwork.com')) {
            monitorUpwork();
          } else if (hostname.includes('freelancer.com')) {
            monitorFreelancer();
          } else if (hostname.includes('guru.com')) {
            monitorGuru();
          }
        }, 2000); // Wait 2 seconds for new jobs to load
      }

      lastScrollTop = scrollTop;
    }, 500); // Debounce scroll events
  });

  console.log('✅ Scroll detection active');
}

// ============================================
// UPWORK MONITORING
// ============================================
function monitorUpwork() {
  console.log('🔍 Scanning Upwork for projects...');

  // Multiple selectors to catch different Upwork layouts
  // New Upwork feed: article tags, job tiles, etc.
  const selectors = [
    'section.air3-card-section.air3-card-hover',  // New Upwork layout (2025)
    'article[data-ev-label]',           // Main job article
    '[data-test="job-tile"]',           // Job tile wrapper
    '.job-tile',                         // Alternative class
    'section[class*="JobTile"]',        // Job tile section
    'div[class*="job-tile"]',           // Div wrapper
    'article.job-tile-container'        // Container article
  ];

  let jobCards = [];
  for (const selector of selectors) {
    const cards = document.querySelectorAll(selector);
    if (cards.length > 0) {
      jobCards = Array.from(cards);
      console.log(`✅ Found ${jobCards.length} job cards using selector: ${selector}`);
      break;
    }
  }

  if (jobCards.length === 0) {
    console.log('⚠️ No job cards found.');
    console.log('💡 Make sure you are on: https://www.upwork.com/nx/find-work/');
    console.log('💡 Or the "My Feed" section with job listings visible.');
    return;
  }

  console.log(`📊 Processing ${jobCards.length} job cards...`);

  // Track current batch of job IDs
  const currentJobIds = new Set();
  let newJobsInThisScan = 0;

  jobCards.forEach((card, index) => {
    try {
      const projectData = extractUpworkProjectData(card);

      if (projectData && projectData.title !== 'Untitled Project') {
        currentJobIds.add(projectData.id);

        // Check if this is a NEW job (not seen before)
        const isNewJob = !lastSeenJobIds.has(projectData.id);
        const isNotProcessed = !processedProjects.has(projectData.id);

        if (isNewJob) {
          newJobsInThisScan++;
          console.log(`🆕 NEW JOB DETECTED: ${projectData.title}`);

          // Highlight new job with special indicator
          highlightNewJobCard(card);

          // Play sound for new job if enabled
          if (MY_CONFIG.playSoundOnMatch) {
            playNotificationSound();
          }
        }

        if (isNotProcessed) {
          console.log(`📝 Processing: ${projectData.title} ${isNewJob ? '(NEW!)' : '(existing)'}`);
          processProject(projectData, card);
        } else {
          console.log(`⏭️ Already processed: ${projectData.title}`);
        }
      }
    } catch (error) {
      console.error('Error processing Upwork job card:', error);
    }
  });

  // Update lastSeenJobIds with current batch
  currentJobIds.forEach(id => lastSeenJobIds.add(id));

  // Save to storage
  saveLastSeenJobIds();

  // Show notification if new jobs were found
  if (newJobsInThisScan > 0) {
    newJobsDetected += newJobsInThisScan;
    console.log(`🎉 Found ${newJobsInThisScan} NEW job(s) in this scan! (Total new today: ${newJobsDetected})`);
    showNewJobsNotification(newJobsInThisScan, 'upwork');
  } else {
    console.log('ℹ️ No new jobs in this scan');
  }
}

function extractUpworkProjectData(card) {
  try {
    // Try multiple selectors for title (Upwork changes these frequently)
    const titleSelectors = [
      'h3.job-tile-title a',                    // New Upwork 2025 layout
      'h3 a.air3-link',                         // Alternative new layout
      'h2 a',                                    // Common structure
      'h3 a',                                    // Alternative
      '[data-test="job-title"]',                // Data attribute
      'a[href*="/jobs/"]',                      // Link containing /jobs/
      '.job-tile-title a',                      // Class-based
      'h2.h5',                                   // Heading styles
      'a.up-n-link'                             // Upwork link class
    ];

    let titleElement = null;
    let link = '';

    for (const selector of titleSelectors) {
      titleElement = card.querySelector(selector);
      if (titleElement) {
        link = titleElement.href || titleElement.closest('a')?.href || '';
        if (link) break;
      }
    }

    const title = titleElement?.textContent?.trim() || 'Untitled Project';

    // Extract proposal count
    const proposalSelectors = [
      '[data-test="proposals"]',                // New Upwork 2025
      '.proposals',
      'span[class*="proposal"]',
      'div[class*="proposal"]'
    ];

    let proposalCount = 0;
    for (const selector of proposalSelectors) {
      const proposalEl = card.querySelector(selector);
      if (proposalEl) {
        const text = proposalEl.textContent.trim();
        // Extract number from text like "5 to 10" or "Less than 5" or "10+" or "5"
        const match = text.match(/(\d+)/);
        if (match) {
          proposalCount = parseInt(match[1]);
          console.log(`📊 Found ${proposalCount} proposals for: ${title}`);
          break;
        }
      }
    }

    // Alternative: Try to find proposals in any text within card
    if (proposalCount === 0) {
      const cardText = card.textContent;
      const proposalMatch = cardText.match(/(\d+)\s*(?:to\s*\d+\s*)?proposals?/i);
      if (proposalMatch) {
        proposalCount = parseInt(proposalMatch[1]);
        console.log(`📊 Found ${proposalCount} proposals (from text search) for: ${title}`);
      } else if (cardText.toLowerCase().includes('less than 5')) {
        proposalCount = 4; // Conservative estimate
        console.log(`📊 Found "Less than 5" proposals for: ${title}`);
      }
    }

    // Extract description - try multiple selectors
    const descSelectors = [
      '[data-test="job-description-text"]',     // New Upwork 2025
      '.job-description',
      '[data-test="job-description"]',
      '.job-tile-description',
      '.text-body',
      'p[class*="description"]',
      'div[class*="description"]',
      'span[data-test="job-description-text"]'  // Specific to new layout
    ];

    let description = '';
    for (const selector of descSelectors) {
      const descEl = card.querySelector(selector);
      if (descEl && descEl.textContent.trim().length > 50) {
        description = descEl.textContent.trim();
        break;
      }
    }

    // Extract budget
    const budgetSelectors = [
      'strong[data-test="job-type"]',           // New Upwork 2025 - job type includes budget
      '[data-test="budget"]',
      'small .text-caption strong',             // Budget in caption area
      '.budget',
      'strong[class*="budget"]',
      'span[class*="budget"]',
      'div[class*="budget"]'
    ];

    let budget = 'Not specified';
    for (const selector of budgetSelectors) {
      const budgetEl = card.querySelector(selector);
      if (budgetEl && budgetEl.textContent.includes('$')) {
        budget = budgetEl.textContent.trim();
        break;
      }
    }

    // Extract skills/tags
    const skillsSelectors = [
      'a.air3-token[data-test="attr-item"]',    // New Upwork 2025
      '[data-test="attr-item"]',
      '[data-test="token"]',
      '.up-skill-badge',
      'span[class*="token"]',
      'button[class*="token"]',
      'a[class*="skill"]',
      'ul.air3-token-wrap a'                    // Token wrap in new layout
    ];

    let skills = [];
    for (const selector of skillsSelectors) {
      const skillsElements = card.querySelectorAll(selector);
      if (skillsElements.length > 0) {
        skills = Array.from(skillsElements).map(el => el.textContent.trim()).filter(Boolean);
        break;
      }
    }

    // Extract client rating
    const ratingSelectors = [
      '[data-test="rating"]',
      '.air3-rating',
      'span.up-rating-active',
      '.job-tile-rating'
    ];
    let clientRating = 5; // Default if not found
    for (const selector of ratingSelectors) {
      const el = card.querySelector(selector);
      if (el) {
        const match = el.textContent.match(/(\d+\.?\d*)/);
        if (match) {
          clientRating = parseFloat(match[1]);
          break;
        }
      }
    }

    // Extract country
    const countrySelectors = [
      '[data-test="client-country"]',
      '.job-tile-location',
      '.client-location',
      'span[class*="location"]'
    ];
    let country = 'Unknown';
    for (const selector of countrySelectors) {
      const el = card.querySelector(selector);
      if (el) {
        country = el.textContent.trim();
        break;
      }
    }

    // Extract payment verification status
    // Look for verified icon or specific text "Payment verified"
    const verifiedSelectors = [
      '[data-test="payment-verified"]',
      '.air3-icon.verified',
      '.payment-verified-icon',
      '[data-qa="payment-verified"]',
      '.is-verified',
      '.verified-payment',
      'span[title*="Payment verified"]',
      'div[title*="Payment verified"]',
      'use[href*="verified"]'
    ];

    let verifiedIcon = null;
    for (const selector of verifiedSelectors) {
      verifiedIcon = card.querySelector(selector);
      if (verifiedIcon) break;
    }

    const hasVerifiedText = card.textContent.includes('Payment verified') ||
      card.textContent.includes('Payment Method Verified');
    const paymentVerified = (verifiedIcon !== null) || hasVerifiedText;

    if (paymentVerified) {
      console.log(`✅ Payment verified for: ${title}`);
    } else {
      console.log(`❌ Payment NOT verified for: ${title}`);
    }

    // Construct a clean canonical link from ID (~xxxxxxxx)
    let cleanLink = link;
    const jobIdMatch = link.match(/~[0-9a-f]+/i);
    if (jobIdMatch) {
      cleanLink = `https://www.upwork.com/jobs/${jobIdMatch[0]}/`;
    }

    // Generate unique ID
    const id = cleanLink || `upwork-${title.replace(/\s+/g, '-').toLowerCase()}-${Date.now()}`;

    console.log(`🔍 Extracted: "${title}" | Budget: ${budget} | Country: ${country} | Rating: ${clientRating} | Proposals: ${proposalCount} | Verified: ${paymentVerified ? '✅' : '❌'}`);

    return {
      id,
      title,
      description,
      budget,
      skills,
      platform: 'upwork',
      url: cleanLink,
      element: card,
      proposalCount: proposalCount,
      paymentVerified: paymentVerified,
      clientRating: clientRating,
      country: country
    };
  } catch (error) {
    console.error('Error extracting Upwork data:', error);
    return null;
  }
}

// ============================================
// FREELANCER MONITORING
// ============================================
let lastFreelancerJobCount = 0;
let freelancerJobCheckInterval = null;

function monitorFreelancer() {
  console.log('🔍 Scanning Freelancer for projects...');

  // Try multiple selector strategies for different Freelancer pages
  const selectors = [
    '.JobSearchCard-item',           // Standard card
    '.JobSearchCard',                // Container wrapper
    '.project-item',                 // Legacy
    '[data-project-card]',           // Generic data attribute
    '[data-project-id]',             // ID attribute
    'tr.JobSearchCard-item',         // Table row variation
    '.project-list-item',            // Dashboard list item
    '[data-item-id]',                // Dashboard data attribute
    '.feed-item',                    // Feed items on dashboard
    'article[data-project]',         // Article-based layout
    '.fl-card',                      // Freelancer card component
    '.ProjectCard'                   // Newer card component
  ];

  let jobCards = [];
  let usedSelector = '';

  for (const selector of selectors) {
    const cards = document.querySelectorAll(selector);
    if (cards.length > 0) {
      jobCards = Array.from(cards);
      usedSelector = selector;
      console.log(`✅ Found ${jobCards.length} job cards using selector: ${selector}`);
      break;
    }
  }

  if (jobCards.length === 0) {
    console.log('⚠️ No job cards found on Freelancer.');
    return;
  }

  console.log(`📊 Found ${jobCards.length} raw elements`);

  // FILTER: Only keep elements that look like actual job cards
  jobCards = jobCards.filter(card => {
    // 1. Exclude tiny elements (bookmark buttons, etc.)
    const rect = card.getBoundingClientRect();
    if (rect.width < 200 || rect.height < 50) return false;

    // 2. Exclude elements with certain non-job classes
    const classes = card.className.toLowerCase();
    if (typeof classes === 'string' && (classes.includes('bookmark') || classes.includes('btn') || classes.includes('button'))) return false;

    // 3. Ensure it's not a hidden element
    if (window.getComputedStyle(card).display === 'none') return false;

    return true;
  });

  console.log(`📊 Processing ${jobCards.length} validated job cards`);

  // Detect NEW jobs (more than before)
  if (lastFreelancerJobCount > 0 && jobCards.length > lastFreelancerJobCount) {
    const newJobsCount = jobCards.length - lastFreelancerJobCount;
    console.log(`🆕 ${newJobsCount} NEW JOB(S) DETECTED!`);

    // Show notification for new jobs
    showNewJobsNotification(newJobsCount, 'freelancer');

    // Play sound if enabled
    if (MY_CONFIG.playSoundOnMatch) {
      playNotificationSound();
    }

    // Add visual indicator on page
    addNewJobsBanner(newJobsCount, 'freelancer');
  }

  lastFreelancerJobCount = jobCards.length;

  jobCards.forEach((card, index) => {
    try {
      const projectData = extractFreelancerProjectData(card);

      // Only process if we successfully extracted a title and ID
      if (projectData && projectData.title !== 'Untitled Project' && !processedProjects.has(projectData.id)) {
        console.log(`📝 New project found: ${projectData.title}`);

        // Highlight new job card
        highlightNewJobCard(card, index === 0); // Highlight first one more prominently

        processProject(projectData, card);
      }
    } catch (error) {
      console.error('Error processing Freelancer job card:', error);
    }
  });
}

// Continuously monitor for new jobs on Freelancer
function startFreelancerAutoDetection() {
  console.log('🔍 Starting Freelancer auto-detection...');

  // Initial scan
  monitorFreelancer();

  // Check every 30 seconds for new jobs
  if (freelancerJobCheckInterval) {
    clearInterval(freelancerJobCheckInterval);
  }

  freelancerJobCheckInterval = setInterval(() => {
    if (isAutoApplyEnabled && window.location.hostname.includes('freelancer.com')) {
      console.log('🔄 Checking for new Freelancer jobs...');
      monitorFreelancer();
    }
  }, 30000); // 30 seconds

  console.log('✅ Freelancer auto-detection active (checking every 30 seconds)');
}

// Stop Freelancer auto-detection
function stopFreelancerAutoDetection() {
  if (freelancerJobCheckInterval) {
    clearInterval(freelancerJobCheckInterval);
    freelancerJobCheckInterval = null;
    console.log('⏸️ Freelancer auto-detection stopped');
  }
}

function extractFreelancerProjectData(card) {
  try {
    // Title selectors - comprehensive list for all Freelancer layouts
    const titleSelectors = [
      // ProjectCard layout (new dashboard) - these are NOT links!
      'h2.Title-text',
      '.Title-text',
      '.Project-title',
      '.Project-title-text',
      'h2[class*="Title"]',

      // ProjectCard with links
      '.ProjectCard h2 a',
      '.ProjectCard h3 a',
      '.ProjectCard-title a',
      '.ProjectCard a[href*="/projects/"]',

      // JobSearchCard layout (search/browse)
      '.JobSearchCard-primary-heading-link',
      'a.JobSearchCard-primary-heading-link',
      '.JobSearchCard-primary-heading a',

      // Generic layouts
      'h2 a[href*="/projects/"]',
      'h3 a[href*="/projects/"]',
      '.project-title a',
      '.project-title',
      '.Project-title',
      'a[href*="/projects/"]'
    ];

    let titleElement = null;
    let link = '';

    for (const selector of titleSelectors) {
      titleElement = card.querySelector(selector);
      if (titleElement && titleElement.textContent.trim().length > 3) {
        // Try to find link - might be parent, sibling, or in card
        if (titleElement.href) {
          link = titleElement.href;
        } else if (titleElement.closest('a')) {
          link = titleElement.closest('a').href;
        } else {
          // Look for link in the card
          const linkInCard = card.querySelector('a[href*="/projects/"]');
          link = linkInCard ? linkInCard.href : '';
        }
        console.log(`🔍 Found title with selector: ${selector} | Link: ${link ? '✅' : '❌'}`);
        break;
      }
    }

    const title = titleElement?.textContent?.trim() || 'Untitled Project';
    console.log(`📌 Extracted title: "${title}"`);

    // Description selectors - comprehensive list
    const descSelectors = [
      // ProjectCard layout
      '.Description',
      '[class*="Description"]',
      '.ProjectCard p',
      '.ProjectCard-description',
      '.ProjectCard [class*="description"]',

      // JobSearchCard layout
      '.JobSearchCard-primary-description',
      '.JobSearchCard-description',

      // Generic
      '.project-description',
      'p[class*="description"]',
      'div[class*="description"]'
    ];

    let description = '';
    for (const selector of descSelectors) {
      const el = card.querySelector(selector);
      if (el && el.textContent.trim().length > 20) {
        description = el.textContent.trim();
        console.log(`📝 Found description with selector: ${selector} (${description.length} chars)`);
        break;
      }
    }

    // Budget selectors - comprehensive list (removed invalid :contains selector)
    const budgetSelectors = [
      // ProjectCard layout
      '.BudgetUpgradeWrapper',
      '.BudgetUpgradeWrapper-budget',
      '[class*="Budget"]',
      '.ProjectCard [class*="budget"]',
      '.ProjectCard [class*="price"]',

      // JobSearchCard layout
      '.JobSearchCard-primary-price',
      '.JobSearchCard-secondary-price',

      // Generic
      '.project-budget',
      '[class*="budget"]',
      '[class*="price"]',
      'span[data-id*="budget"]'
    ];

    let budget = 'Not specified';
    for (const selector of budgetSelectors) {
      const el = card.querySelector(selector);
      if (el && (el.textContent.includes('$') || el.textContent.includes('USD'))) {
        budget = el.textContent.trim();
        console.log(`💰 Found budget: ${budget}`);
        break;
      }
    }

    // Skills selectors - comprehensive list
    const skillsSelectors = [
      // ProjectCard layout
      '.Skills a',
      '[class*="Skills"] a',
      '.ProjectCard a[class*="tag"]',
      '.ProjectCard a[class*="skill"]',
      '.ProjectCard span[class*="tag"]',

      // JobSearchCard layout
      '.JobSearchCard-primary-tagsLink',
      '.JobSearchCard-secondary-entry a',
      '.JobSearchCard-primary-tags a',

      // Generic
      '.project-skills a',
      '[class*="tag"] a',
      '[class*="skill"] a'
    ];

    let skills = [];
    for (const selector of skillsSelectors) {
      const skillsElements = card.querySelectorAll(selector);
      if (skillsElements.length > 0) {
        // Filter out non-skill links (avoid job URLs)
        skills = Array.from(skillsElements)
          .map(el => el.textContent.trim())
          .filter(text => text && !text.includes('http') && text.length < 50)
          .filter(Boolean);
        console.log(`🏷️ Found ${skills.length} skills with selector: ${selector}`);
        if (skills.length > 0) break;
      }
    }

    // ID generation
    const cleanLink = link.split('?')[0]; // Remove query params for consistent ID
    const id = card.getAttribute('data-project-id') ||
      card.getAttribute('data-item-id') ||
      cleanLink ||
      `freelancer-${title.replace(/[^a-z0-9]/gi, '-').toLowerCase()}-${Date.now()}`;

    // Validation
    if (title === 'Untitled Project' || title.length < 3) {
      console.log('⚠️ Invalid title, skipping card');

      // DEBUG: Log card HTML structure to help identify selectors
      console.log('🔍 DEBUG - Card classes:', card.className);
      console.log('🔍 DEBUG - Card HTML preview:', card.innerHTML.substring(0, 500));

      return null;
    }

    if (!description || description.length < 20) {
      console.log('⚠️ Description too short or missing - attempting AI anyway');
    }

    // If no link found, try to construct from card's onclick or data attributes
    if (!link) {
      const cardLink = card.querySelector('a');
      if (cardLink && cardLink.href && cardLink.href.includes('/projects/')) {
        link = cardLink.href;
        console.log(`🔗 Found fallback link: ${link}`);
      } else {
        console.log('⚠️ No project link found - card may not be clickable');
        // For dashboard cards without direct links, we can still process them
        link = `https://www.freelancer.com/projects/${id}`;
      }
    }

    // Extract proposal count
    const proposalSelectors = [
      '.JobSearchCard-secondary-entry', // "x bids"
      '.ProjectCard-bids',
      '[class*="Bids"]',
      'span[data-id="bid-count"]'
    ];

    let proposalCount = 0;
    for (const selector of proposalSelectors) {
      const el = card.querySelector(selector);
      if (el) {
        const match = el.textContent.match(/(\d+)/);
        if (match) {
          proposalCount = parseInt(match[1]);
          console.log(`📊 Found ${proposalCount} proposals for: ${title}`);
          break;
        }
      }
    }

    // Extract client rating
    const ratingSelectors = [
      '.Rating',
      '.StarRating',
      '[class*="Rating"]',
      '.JobSearchCard-primary-item-rating'
    ];
    let clientRating = 5; // Default if not found
    for (const selector of ratingSelectors) {
      const el = card.querySelector(selector);
      if (el) {
        const match = el.textContent.match(/(\d+\.?\d*)/);
        if (match) {
          clientRating = parseFloat(match[1]);
          break;
        }
      }
    }

    // Extract country
    const countrySelectors = [
      '.JobSearchCard-primary-heading-location',
      '.Location',
      '[class*="Location"]',
      'span[data-id="location"]'
    ];
    let country = 'Unknown';
    for (const selector of countrySelectors) {
      const el = card.querySelector(selector);
      if (el) {
        country = el.textContent.trim();
        break;
      }
    }

    // Check payment verification
    const verified = card.querySelector('.PaymentVerified, [class*="Verified"], .is-verified') !== null;

    console.log(`✅ Successfully extracted: "${title}" | Budget: ${budget} | Country: ${country} | Rating: ${clientRating} | Link: ${link ? '✅' : '❌'}`);

    return {
      id,
      title,
      description: description || title,
      budget,
      skills,
      platform: 'freelancer',
      url: link,
      element: card,
      proposalCount,
      clientRating,
      country,
      paymentVerified: verified
    };
  } catch (error) {
    console.error('❌ Error extracting Freelancer data:', error);
    // DEBUG: Log card structure
    console.log('🔍 DEBUG - Card that caused error:', card);
    return null;
  }
}

// ============================================
// GURU MONITORING
// ============================================
function monitorGuru() {
  console.log('🔍 Scanning Guru for projects...');

  const jobCards = document.querySelectorAll('.tableRow, .jobRow, [data-job-id]');

  if (jobCards.length === 0) {
    console.log('⚠️ No job cards found on Guru.');
    return;
  }

  console.log(`Found ${jobCards.length} job cards`);

  jobCards.forEach((card) => {
    try {
      const projectData = extractGuruProjectData(card);

      if (projectData && !processedProjects.has(projectData.id)) {
        console.log(`📝 New project found: ${projectData.title}`);
        processProject(projectData, card);
      }
    } catch (error) {
      console.error('Error processing Guru job card:', error);
    }
  });
}

function extractGuruProjectData(card) {
  try {
    const titleElement = card.querySelector('.jobTitle, h3 a');
    const descElement = card.querySelector('.jobDescription, .description');
    const budgetElement = card.querySelector('.jobBudget, .budget');
    const skillsElements = card.querySelectorAll('.jobSkills a, .skill');

    const title = titleElement?.textContent?.trim() || 'Untitled Project';
    const description = descElement?.textContent?.trim() || '';
    const budget = budgetElement?.textContent?.trim() || 'Not specified';
    const skills = Array.from(skillsElements).map(el => el.textContent.trim()).filter(Boolean);

    const link = titleElement?.href || '';
    const id = card.getAttribute('data-job-id') || link || `guru-${Date.now()}`;

    return {
      id,
      title,
      description,
      budget,
      skills,
      platform: 'guru',
      url: link,
      element: card
    };
  } catch (error) {
    console.error('Error extracting Guru data:', error);
    return null;
  }
}

// ============================================
// JOB QUEUE SYSTEM - Process all jobs sequentially
// ============================================
async function addToJobQueue(projectData, cardElement) {
  // Skip if already processed
  if (!projectData.id || processedProjects.has(projectData.id)) {
    console.log(`⏭️ Already processed: ${projectData.title}`);
    return;
  }

  // Add to queue
  jobQueue.push({ projectData, cardElement });
  console.log(`➕ Added to queue: "${projectData.title}" (Queue size: ${jobQueue.length})`);

  // Start processing queue if not already running
  if (!isProcessingQueue) {
    processJobQueue();
  }
}

// Process jobs from queue one by one
async function processJobQueue() {
  if (isProcessingQueue) {
    console.log('⏸️ Queue processor already running');
    return;
  }

  isProcessingQueue = true;
  console.log(`🔄 Starting job queue processor (${jobQueue.length} jobs in queue)`);

  while (jobQueue.length > 0) {
    const job = jobQueue.shift(); // Get first job from queue
    const { projectData, cardElement } = job;

    console.log(`\n📦 Processing from queue: "${projectData.title}" (${jobQueue.length} remaining)`);

    try {
      await processProjectFromQueue(projectData, cardElement);
    } catch (error) {
      console.error(`❌ Error processing job from queue:`, error);
    }

    // Add a small delay between processing jobs to avoid overwhelming the system
    if (jobQueue.length > 0) {
      await sleep(2000); // 2 second delay between jobs
    }
  }

  isProcessingQueue = false;
  console.log('✅ Job queue processing complete');
}

// ============================================
// PROCESS PROJECT WITH AI (called from queue)
// ============================================
async function processProjectFromQueue(projectData, cardElement) {
  // Double-check if already processed (race condition safety)
  if (!projectData.id || processedProjects.has(projectData.id)) {
    console.log(`⏭️ Already processed (double-check): ${projectData.title}`);
    return;
  }

  // Mark as processed immediately to avoid duplicates
  processedProjects.add(projectData.id);
  saveProcessedProjects();

  try {

    // FILTER CHECK: Check proposal count filter
    if (MY_CONFIG.maxProposals > 0 && projectData.proposalCount > 0) {
      if (projectData.proposalCount >= MY_CONFIG.maxProposals) {
        console.log(`⏭️ Skipping "${projectData.title}" - has ${projectData.proposalCount} proposals (limit: ${MY_CONFIG.maxProposals})`);
        addVisualIndicator(cardElement, 'skipped', `Too many proposals (${projectData.proposalCount}/${MY_CONFIG.maxProposals})`);
        processedProjects.add(projectData.id);
        saveProcessedProjects();
        updateDashboard({ title: projectData.title, status: 'skipped', platform: projectData.platform, reason: 'Too many proposals' });
        return;
      }
    }

    // FILTER CHECK: Client Rating
    if (MY_CONFIG.minClientRating > 0 && projectData.clientRating < MY_CONFIG.minClientRating) {
      console.log(`⏭️ Skipping "${projectData.title}" - Low rating: ${projectData.clientRating}`);
      addVisualIndicator(cardElement, 'skipped', `Low client rating (${projectData.clientRating})`);
      processedProjects.add(projectData.id);
      saveProcessedProjects();
      updateDashboard({ title: projectData.title, status: 'skipped', platform: projectData.platform, reason: 'Low client rating' });
      return;
    }

    // FILTER CHECK: Verified Payment
    if (MY_CONFIG.verifiedPaymentOnly && !projectData.paymentVerified) {
      console.log(`⏭️ Skipping "${projectData.title}" - Payment not verified`);
      addVisualIndicator(cardElement, 'skipped', 'Payment not verified');
      processedProjects.add(projectData.id);
      saveProcessedProjects();
      return;
    }


    // SAFETY CHECK 1: Check rate limits
    if (!checkRateLimits()) {
      console.log('⏸️ Rate limit reached. Pausing auto-apply.');
      showSafetyNotification('Rate Limit Reached', 'Daily/hourly limit hit. Take a break!');
      return;
    }

    // SAFETY CHECK 2: Check cooldown period
    if (inCooldownMode) {
      console.log('⏸️ In cooldown mode. Waiting before next application.');
      return;
    }

    // SAFETY CHECK 3: Check minimum delay between applications
    const timeSinceLastApp = Date.now() - lastApplicationTime;
    const minDelay = (MY_CONFIG.minDelayMinutes || 10) * 60 * 1000;

    if (lastApplicationTime > 0 && timeSinceLastApp < minDelay) {
      const remainingMinutes = Math.ceil((minDelay - timeSinceLastApp) / 60000);
      console.log(`⏸️ Waiting ${remainingMinutes} more minutes before next application (anti-detection)`);
      return;
    }

    // SAFETY CHECK 4: Add random delay if enabled (SHORT delay for processing)
    if (MY_CONFIG.randomDelay) {
      // Use SHORT random delay (5-15 seconds) between processing, not the long delay
      const shortDelayMs = Math.floor(Math.random() * 10000) + 5000; // 5-15 seconds
      console.log(`⏸️ Adding random delay: ${Math.round(shortDelayMs / 1000)}s (human-like behavior)`);
      await sleep(shortDelayMs);
    }

    console.log(`🤖 Processing: ${projectData.title}`);

    // Step 1: Score the project with AI
    const score = await scoreProject(projectData);

    if (!score || score.score < MY_CONFIG.minScore) {
      console.log(`❌ Project scored ${score?.score || 0}/100 (minimum: ${MY_CONFIG.minScore}). Skipping.`);
      addVisualIndicator(cardElement, 'skipped', score?.reason || 'Below threshold');
      updateDashboard({ title: projectData.title, status: 'skipped', platform: projectData.platform, score: score?.score, reason: score?.reason || 'Low score' });
      return;
    }

    console.log(`✅ Project scored ${score.score}/100: ${score.reason}`);

    // Step 2: Generate proposal with AI
    const proposal = await generateProposal(projectData);

    if (!proposal) {
      console.log('❌ Failed to generate proposal');
      addVisualIndicator(cardElement, 'error', 'Could not generate proposal');
      return;
    }

    console.log(`📝 Generated proposal (${proposal.length} chars)`);

    // Step 3: Check if auto-open is enabled
    if (MY_CONFIG.autoOpenMatchedJobs && projectData.url) {
      console.log('🚀 Auto-opening job in new tab...');
      updateDashboard({ title: projectData.title, status: 'ready', platform: projectData.platform, score: score.score, reason: 'High score! Auto-opening...' });

      // Store proposal data for the new tab
      await storeProposalForAutoFill(projectData, proposal, score);

      // Wait a bit to avoid spamming (rate limiting)
      await sleep(MY_CONFIG.autoOpenDelay || 2000);

      // Open job in new tab
      window.open(projectData.url, '_blank');

      // Show notification
      addVisualIndicator(cardElement, 'ready', '✅ Opened in new tab - Auto-filling...');
    } else {
      // Step 4: Apply or preview (original behavior)
      if (MY_CONFIG.autoSubmit) {
        await submitApplication(projectData, proposal, cardElement);
      } else {
        // Show preview - user must click submit manually
        showProposalPreview(projectData, proposal, score, cardElement);
      }
    }

    // Update counters
    applicationCount.today++;
    applicationCount.hour++;
    lastApplicationTime = Date.now();

    // SAFETY: Trigger cooldown after application
    if (MY_CONFIG.cooldownAfterApplication > 0) {
      startCooldown(MY_CONFIG.cooldownAfterApplication);
    }

    // SAFETY: Check if daily limit reached, trigger extended cooldown
    if (applicationCount.today >= MY_CONFIG.maxApplicationsPerDay) {
      console.log('🛑 Daily limit reached! Starting extended cooldown period.');
      showSafetyNotification('Daily Limit Reached',
        `You've applied to ${MY_CONFIG.maxApplicationsPerDay} jobs today. Taking a break to protect your account.`);
      if (MY_CONFIG.dailyCooldownHours > 0) {
        startCooldown(MY_CONFIG.dailyCooldownHours * 60);
      }
    }

    // Log application
    logApplication(projectData, proposal, score);
  } catch (error) {
    console.error('❌ Error in processProjectFromQueue:', error);
  }
}

// ============================================
// LEGACY FUNCTION - Redirects to queue system
// ============================================
async function processProject(projectData, cardElement) {
  // Simply add to queue instead of processing directly
  await addToJobQueue(projectData, cardElement);
}

// ============================================
// AI INTEGRATION - SCORE PROJECT
// ============================================
async function scoreProject(projectData) {
  console.log('🤖 Asking AI to score project...');

  const prompt = `Rate this freelance job from 0-100. Output ONLY JSON.

USER SKILLS: ${MY_CONFIG.skills.join(', ')}
USER RATE: $${MY_CONFIG.rate}/hour

JOB TITLE: ${projectData.title}
JOB SKILLS: ${projectData.skills.join(', ')}
BUDGET: ${projectData.budget}

Score based on:
- Skills match (50 pts)
- Budget (30 pts)  
- Quality (20 pts)

JSON ONLY:
{"score": 85, "reason": "Match reason", "apply": true}`;

  try {
    const response = await callAI(prompt);

    // Parse JSON response - handle markdown code blocks and incomplete JSON
    let jsonStr = response.trim();
    
    // Remove markdown code block if present
    const codeBlockMatch = jsonStr.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (codeBlockMatch) {
      jsonStr = codeBlockMatch[1].trim();
    }
    
    // Try to extract JSON object - be greedy and capture trailing incomplete parts
    const jsonMatch = jsonStr.match(/\{[\s\S]*?\n\s*"apply":\s*(?:true|false)\s*\}|\{[\s\S]*?\n\s*\}/);
    
    if (!jsonMatch) {
      // Fallback: try to find any JSON object
      const fallbackMatch = jsonStr.match(/\{[\s\S]*\}/);
      if (fallbackMatch) {
        jsonStr = fallbackMatch[0];
      }
    } else {
      jsonStr = jsonMatch[0];
    }
    
    // Ensure the JSON is properly closed
    let braceCount = 0;
    let lastValidIndex = 0;
    for (let i = 0; i < jsonStr.length; i++) {
      if (jsonStr[i] === '{') braceCount++;
      if (jsonStr[i] === '}') {
        braceCount--;
        if (braceCount === 0) {
          lastValidIndex = i;
          break;
        }
      }
    }
    
    if (lastValidIndex > 0) {
      jsonStr = jsonStr.substring(0, lastValidIndex + 1);
    }
    
    // Try to parse
    try {
      const result = JSON.parse(jsonStr);
      
      // Validate required fields
      if (typeof result.score === 'number' && result.score >= 0 && result.score <= 100 && result.reason) {
        return result;
      } else {
        console.warn('⚠️ AI response missing required fields:', result);
        return null;
      }
    } catch (parseError) {
      console.error('❌ Failed to parse extracted JSON:', jsonStr);
      console.error('Parse error:', parseError.message);
      
      // Last resort: manually construct response if we can find score
      const scoreMatch = response.match(/"score"\s*:\s*(\d+)/);
      const reasonMatch = response.match(/"reason"\s*:\s*"([^"]+)"/);
      
      if (scoreMatch) {
        const fallbackResult = {
          score: parseInt(scoreMatch[1]),
          reason: reasonMatch ? reasonMatch[1] : 'AI evaluation complete',
          apply: true
        };
        console.warn('⚠️ Using fallback extracted values:', fallbackResult);
        return fallbackResult;
      }
      
      return null;
    }
  } catch (error) {
    console.error('❌ Error scoring project:', error.message);
    
    // Graceful fallback: Return a neutral score so extension doesn't crash
    // If AI API is down, use basic heuristics
    console.warn('⚠️ AI scoring failed, using basic heuristic score');
    
    let fallbackScore = MY_CONFIG.minScore || 60; // Start with minimum acceptable score
    let reason = 'Basic scoring (AI unavailable): ';
    
    // Simple heuristics when AI fails
    if (projectData.skills && projectData.skills.length > 0) {
      // Check if any of user's skills match project skills
      const userSkills = MY_CONFIG.skills || [];
      const matchedSkills = projectData.skills.filter(skill => 
        userSkills.some(userSkill => 
          skill.toLowerCase().includes(userSkill.toLowerCase()) ||
          userSkill.toLowerCase().includes(skill.toLowerCase())
        )
      );
      
      if (matchedSkills.length > 0) {
        fallbackScore += Math.min(20, matchedSkills.length * 5);
        reason += `matched ${matchedSkills.length} skill(s)`;
      }
    }
    
    // Check budget if available
    if (projectData.budget && projectData.budget.includes('$')) {
      const budgetNumbers = projectData.budget.match(/\d+/g);
      if (budgetNumbers && budgetNumbers.length > 0) {
        const minBudget = parseInt(budgetNumbers[0]);
        const userRate = MY_CONFIG.rate || 50;
        
        // If budget seems reasonable relative to user's rate
        if (minBudget >= userRate * 5) {
          fallbackScore += 15;
          reason += ', reasonable budget';
        }
      }
    }
    
    // Cap at 100
    fallbackScore = Math.min(fallbackScore, 100);
    
    return {
      score: fallbackScore,
      reason: reason,
      apply: fallbackScore >= (MY_CONFIG.minScore || 60)
    };
  }
}

// ============================================
// AI INTEGRATION - GENERATE PROPOSAL
// ============================================
async function generateProposal(projectData) {
  // Check if user has a custom template configured
  if (MY_CONFIG.proposalTemplate && MY_CONFIG.proposalTemplate.trim().length > 0) {
    console.log('📝 Using custom proposal template...');
    return MY_CONFIG.proposalTemplate.trim();
  }

  console.log('🤖 Asking AI to generate proposal...');

  // Include all portfolio links for any type of project
  let additionalLinksLine = `\n🚀 Portfolio Projects:\n1. https://missingcrew.vercel.app/\n2. https://aisolutionhq.com/\n3. https://www.atlas-suisse.ch/\n4. https://www.actinessmethode.com/\n5. https://salon-platform-eosin.vercel.app/\n6. https://heco-portal.vercel.app/\n7. https://sambotea.com/\n8. https://action.kreyatifservices.com/\n9. https://sepispa.com/`;
  console.log('🎯 Including all portfolio project links for this proposal.');

  const portfolioLine = MY_CONFIG.portfolioLink ?
    `\nI have already Completed projects website: ${MY_CONFIG.portfolioLink}` : '';

  // Add Loom video link if available
  const loomVideoLine = MY_CONFIG.loomVideoLink ?
    `\nIntroduction Video: ${MY_CONFIG.loomVideoLink}` : '';

  // Add profile-building touch for Upwork proposals
  const profileBuildingNote = projectData.platform === 'upwork' ? 
    '\n- IMPORTANT: Add a natural variation of this at the end: "I have experience on other platforms but I\'m focused on building my Upwork profile, so I\'m offering competitive rates and unlimited revisions to ensure your complete satisfaction."' : '';

  const prompt = `Write a SHORT professional freelance proposal for me in tick mark format.

MY BACKGROUND:
Name: ${MY_CONFIG.name}
Title: ${MY_CONFIG.title}
Skills: ${MY_CONFIG.skills.join(', ')}
Experience: ${MY_CONFIG.experience}
Rate: $${MY_CONFIG.rate}/hour${portfolioLine}${loomVideoLine}${additionalLinksLine}

PROJECT DETAILS:
Title: ${projectData.title}
Description: ${projectData.description}
Budget: ${projectData.budget}

INSTRUCTIONS:
- Length: Keep it SHORT and professional
- You must include all portfolio websites links provided below for any type of project.
- Format: Use tick marks (✓) and bullet points (•) for easy scanning
- Structure: 
  * FIRST LINE MUST BE EYE-CATCHING - Start with an emoji and powerful opening statement
  * Opening line should grab attention and show you understand their specific need
  * 5-7 bullet points of relevant skills/experience
  * 3-5 tick marks of what they get
  * Portfolio link
  * Profile-building note (for Upwork only - mention competitive pricing & building profile)
- Tone: Professional, confident, direct
- Be specific about my relevant experience matching the project
- Don't over-promise or use fluff words
- Sound human, not robotic
${additionalLinksLine ? `- Include these project links in the proposal:${additionalLinksLine}` : ''}
  - Include these completed projects links: ${MY_CONFIG.portfolioLink || 'completed projects links'}
${MY_CONFIG.loomVideoLink ? `- MUST include the Loom introduction video: ${MY_CONFIG.loomVideoLink}` : ''}${profileBuildingNote}

EXAMPLE FORMAT:
🎯 Hi [Client Name]! I can deliver your [specific project need] with [key technology/skill] - ready to start immediately!

✓ My Expertise:
• Skill 1 relevant to project
• Skill 2 relevant to project  
• Skill 3 relevant to project

✓ Fast delivery
✓ Clean code
✓ Clear communication

I have already Completed projects website: [links]
${MY_CONFIG.loomVideoLink ? 'Video Introduction: ' + MY_CONFIG.loomVideoLink : ''}

${projectData.platform === 'upwork' ? 'Note: I have solid experience on other platforms, but I\'m actively building my Upwork profile. This means competitive rates and unlimited revisions for you!' : ''}

CRITICAL: The very first line MUST start with an eye-catching emoji and powerful statement to grab attention!

Respond with EXACTLY the final proposal text and absolutely nothing else. DO NOT output any internal thoughts, reasoning, scratchpads, or word counting. Start directly with the first line emoji.`;

  try {
    const proposal = await callAI(prompt);
    return proposal.trim();
  } catch (error) {
    console.error('❌ Error generating proposal:', error.message);
    
    // Graceful fallback: generate a simple proposal when AI is unavailable
    console.warn('⚠️ AI proposal generation failed, creating fallback proposal');
    
    let fallbackProposal = `🎯 Hi! I can help with this project.\n\n`;
    
    // Add skills if available
    if (MY_CONFIG.skills && MY_CONFIG.skills.length > 0) {
      fallbackProposal += `✓ My Expertise:\n`;
      MY_CONFIG.skills.slice(0, 5).forEach(skill => {
        fallbackProposal += `• ${skill}\n`;
      });
      fallbackProposal += `\n`;
    }
    
    // Add generic benefits
    fallbackProposal += `✓ Professional delivery\n`;
    fallbackProposal += `✓ Clear communication\n`;
    fallbackProposal += `✓ On-time completion\n\n`;
    
    // Add portfolio if available
    if (MY_CONFIG.portfolioLink) {
      fallbackProposal += `I have already Completed projects website: ${MY_CONFIG.portfolioLink}\n`;
    }
    
    // Add Loom video if available
    if (MY_CONFIG.loomVideoLink) {
      fallbackProposal += `Video: ${MY_CONFIG.loomVideoLink}\n`;
    }
    
    // Add Upwork profile building note
    if (projectData.platform === 'upwork') {
      fallbackProposal += `\nBuilding my Upwork profile with competitive rates and quality work.`;
    }
    
    return fallbackProposal;
  }
}

// ============================================
// AI API CALLER (Anthropic/OpenAI)
// ============================================
async function callAI(prompt, retries = 2) {
  // Check which AI provider is being used
  const isAnthropic = MY_CONFIG.aiEndpoint.includes('anthropic');
  const isGemini = MY_CONFIG.aiEndpoint.includes('generativelanguage.googleapis.com');

  try {
    let requestBody;
    let headers = {
      'Content-Type': 'application/json'
    };
    let endpoint = MY_CONFIG.aiEndpoint.trim();
    
    // Fix common URL mistakes where users copy-paste 'api/v1' for openai
    endpoint = endpoint.replace('api.openai.com/api/v1', 'api.openai.com/v1');

    if (isGemini) {
      // Google Gemini API format - API key goes in URL
      let baseUrl = endpoint.split('/models')[0];
      endpoint = `${baseUrl}/models/${MY_CONFIG.aiModel}:generateContent?key=${MY_CONFIG.aiApiKey}`;
      
      console.log('🔑 Using Gemini API endpoint:', endpoint.replace(MY_CONFIG.aiApiKey, 'HIDDEN'));
      
      requestBody = {
        contents: [{
          parts: [{
            text: prompt
          }]
        }],
        generationConfig: {
          temperature: 0.7,
          maxOutputTokens: 4096  // Increased to prevent truncation
        }
      };
    } else if (isAnthropic) {
      // Anthropic API format
      headers['x-api-key'] = MY_CONFIG.aiApiKey;
      headers['anthropic-version'] = '2023-06-01';

      requestBody = {
        model: MY_CONFIG.aiModel,
        max_tokens: 4096,  // Increased to prevent truncation
        messages: [{
          role: 'user',
          content: prompt
        }]
      };
    } else {
      // OpenAI API format (also works with OpenRouter)
      headers['Authorization'] = `Bearer ${MY_CONFIG.aiApiKey}`;
      // OpenRouter specific headers
      headers['HTTP-Referer'] = 'https://github.com/freelance-auto-apply';
      headers['X-Title'] = 'Freelance Auto Apply';

      requestBody = {
        model: MY_CONFIG.aiModel,
        messages: [
          {
            role: 'system',
            content: 'You are an expert freelance proposal generator. You output ONLY the final proposal text. You NEVER output your reasoning, word counts, or raw instructions.'
          },
          {
            role: 'user',
            content: prompt
          }
        ],
        max_tokens: 4096,  // Increased to prevent truncation
        temperature: 0.7
      };
    }

    const data = await new Promise((resolve, reject) => {
      chrome.runtime.sendMessage({
        action: 'fetchAI',
        endpoint: endpoint,
        options: {
          method: 'POST',
          headers: headers,
          body: JSON.stringify(requestBody)
        }
      }, (res) => {
        if (chrome.runtime.lastError) {
          return reject(new Error(chrome.runtime.lastError.message));
        }
        if (!res || !res.success) {
          const errMsg = res ? res.error : 'Unknown error from background fetch';
          console.error('AI API Error:', errMsg);
          
          if (isGemini && errMsg.includes('401')) {
            console.error('❌ Gemini API Key Error:');
            console.error('1. Go to https://makersuite.google.com/app/apikey');
            console.error('2. Create or copy your API key');
            console.error('3. Update config.js with: aiApiKey: "YOUR_NEW_KEY"');
            console.error('4. Make sure the Generative Language API is enabled in your Google Cloud project');
          }
          
          return reject(new Error(errMsg));
        }
        resolve(res.data);
      });
    });

    // Log raw response for debugging
    console.log('📡 Raw API response:', JSON.stringify(data).substring(0, 500));

    // Extract response based on API
    let content = '';
    try {
      if (isGemini) {
        if (!data.candidates || !data.candidates[0]) {
          console.error('❌ Gemini: No candidates in response:', data);
          throw new Error('Invalid Gemini response format - no candidates');
        }
        const candidate = data.candidates[0];
        
        // Check for content.parts
        if (!candidate.content || !candidate.content.parts || candidate.content.parts.length === 0) {
          console.error('❌ Gemini: No content parts:', candidate);
          throw new Error('Invalid Gemini response format - no content parts');
        }
        
        // Try to extract text from first part
        content = (candidate.content.parts[0].text || '').trim();
        
        // Handle blocked/filtered content
        if (!content && candidate.content.parts[0].inlineData) {
          console.warn('⚠️ Gemini returned image/binary data instead of text');
        }
      } else if (isAnthropic) {
        if (!data.content || !Array.isArray(data.content) || data.content.length === 0) {
          console.error('❌ Anthropic: No content array:', data);
          throw new Error('Invalid Anthropic response format');
        }
        content = (data.content[0].text || '').trim();
      } else {
        if (!data.choices || !Array.isArray(data.choices) || data.choices.length === 0) {
          console.error('❌ OpenAI: No choices in response:', data);
          throw new Error('Invalid OpenAI response format');
        }
        const choice = data.choices[0];
        if (!choice.message) {
          console.error('❌ OpenAI: No message object:', choice);
          throw new Error('Invalid OpenAI response format - no message object');
        }
        
        // Extract content - try message.content first
        content = (choice.message.content || '').trim();
        
        // Handle empty content for various finish reasons
        if (!content) {
          const finishReason = choice.finish_reason || choice.native_finish_reason || 'unknown';
          
          if (finishReason === 'length') {
            console.warn('⚠️ OpenAI response truncated due to token limit (finish_reason: length)');
            // Try to extract from reasoning field as fallback
            if (choice.message.reasoning) {
              content = (choice.message.reasoning || '').trim();
              console.warn('⚠️ Using reasoning field as fallback content');
            }
          } else if (finishReason === 'content_filter') {
            console.warn('⚠️ API response filtered by content policy (finish_reason: content_filter)');
            // Try to extract from reasoning field for filtered responses
            if (choice.message.reasoning) {
              content = (choice.message.reasoning || '').trim();
              console.warn('⚠️ Using reasoning field as fallback for filtered response');
            }
          }
        }
      }
    } catch (parseError) {
      console.error('❌ Failed to extract content from API response:', parseError.message);
      console.error('📡 Full response for debugging:', JSON.stringify(data));
      throw parseError;
    }
    
    // Validate content is not empty
    if (!content || content.length === 0) {
      console.error('❌ AI API returned empty response after parsing');
      console.error('📡 Response object:', JSON.stringify(data));
      
      // Check for finish_reason to provide context
      let errorMessage = 'AI API returned empty response after parsing';
      if (data.choices && data.choices[0]) {
        const finishReason = data.choices[0].finish_reason || data.choices[0].native_finish_reason;
        if (finishReason === 'length') {
          errorMessage = 'AI API response was truncated (token limit reached). Increase max_tokens or simplify the prompt.';
        } else if (finishReason === 'content_filter') {
          errorMessage = 'AI response was filtered by content policy. Try with a different prompt or check your API settings.';
        }
      }
      
      // Check for error/warning messages in response
      const errorMsg = data.error?.message || data.message || data.warning || '';
      if (errorMsg) {
        console.error('⚠️ API warning/error:', errorMsg);
        errorMessage = errorMsg;
      }
      
      throw new Error(errorMessage);
    }
    
    // Warn if response was truncated
    if (data.choices && data.choices[0] && data.choices[0].finish_reason === 'length') {
      console.warn('⚠️ AI response was truncated due to token limit (finish_reason: length)');
    }
    
    console.log('✅ AI API response received (' + content.length + ' chars)');
    return content;
  } catch (error) {
    if (retries > 0 && (error.message.includes('429') || error.message.includes('503') || error.message.includes('502') || error.message.includes('500') || error.message.includes('Failed to fetch'))) {
      console.warn(`🔄 AI API failed (${error.message}). Retrying in 2 seconds... (${retries} retries left)`);
      await new Promise(r => setTimeout(r, 2000));
      return callAI(prompt, retries - 1);
    }
    
    console.error('Error calling AI API:', error);
    throw error;
  }
}

// ============================================
// SHOW PROPOSAL PREVIEW (Manual Mode)
// ============================================
function showProposalPreview(projectData, proposal, score, cardElement) {
  // Create overlay with proposal preview
  const overlay = document.createElement('div');
  overlay.style.cssText = `
  position: fixed;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  background: white;
  padding: 30px;
  border-radius: 12px;
  box-shadow: 0 10px 40px rgba(0,0,0,0.3);
  z-index: 10000;
  max-width: 600px;
  max-height: 80vh;
  overflow-y: auto;
`;

  overlay.innerHTML = `
  <div style="margin-bottom: 20px;">
    <h3 style="margin: 0 0 10px 0; color: #333;">🤖 AI-Generated Proposal</h3>
    <div style="font-size: 14px; color: #666; margin-bottom: 5px;">
      <strong>${projectData.title}</strong>
    </div>
    <div style="font-size: 13px; color: #14a800; font-weight: 600;">
      Score: ${score.score}/100 - ${score.reason}
    </div>
  </div>
  
  <div style="background: #f5f7fa; padding: 15px; border-radius: 8px; margin-bottom: 20px; line-height: 1.6;">
    ${proposal.replace(/\n/g, '<br>')}
  </div>
  
  <div style="display: flex; gap: 10px; flex-direction: column;">
    ${(window.location.hostname.includes('freelancer.com') || window.location.hostname.includes('upwork.com')) ? `
      <button id="autoFillProposal" style="padding: 14px; background: linear-gradient(135deg, #14a800 0%, #0d7500 100%); color: white; border: none; border-radius: 8px; font-weight: 700; cursor: pointer; font-size: 15px; box-shadow: 0 4px 12px rgba(20, 168, 0, 0.3);">
        ✨ Auto-Fill Proposal
      </button>
    ` : ''}
    <div style="display: flex; gap: 10px;">
      <button id="openProject" style="flex: 1; padding: 12px; background: #667eea; color: white; border: none; border-radius: 6px; font-weight: 600; cursor: pointer;">
        🔗 Open Project
      </button>
      <button id="copyProposal" style="flex: 1; padding: 12px; background: #667eea; color: white; border: none; border-radius: 6px; font-weight: 600; cursor: pointer;">
        📋 Copy
      </button>
      <button id="closePreview" style="flex: 1; padding: 12px; background: #e1e8ed; color: #333; border: none; border-radius: 6px; font-weight: 600; cursor: pointer;">
        Close
      </button>
    </div>
  </div>
`;

  // Create backdrop
  const backdrop = document.createElement('div');
  backdrop.style.cssText = `
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: rgba(0,0,0,0.5);
  z-index: 9999;
`;

  document.body.appendChild(backdrop);
  document.body.appendChild(overlay);

  // Event handlers - Auto-fill button (Freelancer & Upwork)
  const autoFillBtn = overlay.querySelector('#autoFillProposal');
  if (autoFillBtn) {
    autoFillBtn.addEventListener('click', async () => {
      autoFillBtn.textContent = '⏳ Auto-filling...';
      autoFillBtn.disabled = true;

      // Detect platform and use appropriate auto-fill function
      let filled = false;
      if (window.location.hostname.includes('freelancer.com')) {
        filled = await autoFillFreelancerProposal(proposal, projectData);
      } else if (window.location.hostname.includes('upwork.com')) {
        filled = await autoFillUpworkProposal(proposal, projectData);
      }

      if (filled) {
        autoFillBtn.textContent = '✅ Filled!';
        autoFillBtn.style.background = '#14a800';

        // Close modal after short delay
        setTimeout(() => {
          backdrop.remove();
          overlay.remove();
        }, 1500);
      } else {
        autoFillBtn.textContent = '❌ Not on proposal page';
        autoFillBtn.style.background = '#f44336';

        setTimeout(() => {
          autoFillBtn.textContent = '✨ Auto-Fill Proposal';
          autoFillBtn.style.background = 'linear-gradient(135deg, #14a800 0%, #0d7500 100%)';
          autoFillBtn.disabled = false;
        }, 2000);
      }
    });
  }

  // Open project button
  overlay.querySelector('#openProject').addEventListener('click', () => {
    if (projectData.url) {
      window.open(projectData.url, '_blank');
    } else {
      alert('⚠️ Project URL not available');
    }
  });

  // Copy proposal button
  overlay.querySelector('#copyProposal').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(proposal);

      const btn = overlay.querySelector('#copyProposal');
      const originalText = btn.textContent;
      btn.textContent = '✅ Copied!';

      setTimeout(() => {
        btn.textContent = originalText;
      }, 2000);
    } catch (error) {
      console.warn('⚠️ Clipboard copy failed:', error.message);
      const btn = overlay.querySelector('#copyProposal');
      btn.textContent = '❌ Copy failed';
      setTimeout(() => {
        btn.textContent = '📋 Copy Proposal';
      }, 2000);
    }
  });

  // Close button
  overlay.querySelector('#closePreview').addEventListener('click', () => {
    backdrop.remove();
    overlay.remove();
  });

  // Click backdrop to close
  backdrop.addEventListener('click', () => {
    backdrop.remove();
    overlay.remove();
  });

  addVisualIndicator(cardElement, 'ready', 'Proposal ready - click to view');

  // Show notification with sound
  if (isContextValid()) {
    chrome.runtime.sendMessage({
      action: 'showNotification',
      title: '✅ Proposal Generated',
      message: `Ready to apply to: ${projectData.title.substring(0, 50)}...`,
      icon: 'success'
    });
  }

  // Play notification sound
  playNotificationSound();
}

// ============================================
// SUBMIT APPLICATION (Auto Mode)
// ============================================
async function submitApplication(projectData, proposal, cardElement) {
  console.log('🚀 Auto-submitting application...');

  if (!MY_CONFIG.autoSubmit) {
    console.log('⏸️ Auto-submit is disabled in config');
    return;
  }

  try {
    // 1. Store proposal data for auto-fill in case tab opens
    await storeProposalForAutoFill(projectData, proposal, { score: 100, reason: 'Auto-submit' });

    // 2. Platform specific submission
    if (projectData.platform === 'freelancer') {
      // For Freelancer, we usually need to be on the project page
      // If we are currently on the dashboard/search-result, we might need to open the project

      if (window.location.href !== projectData.url) {
        console.log('📂 Opening project page for auto-submission...');
        window.open(projectData.url, '_blank');
        addVisualIndicator(cardElement, 'ready', 'Opening for auto-bid...');
        return;
      }

      // If already on the page, try to fill and submit
      console.log('🎯 On project page, attempting auto-fill and submit...');
      const filled = await autoFillFreelancerProposal(proposal, projectData);

      if (filled) {
        // Find and click the submit button
        const submitBtn = document.querySelector('button[type="submit"], .PlaceBid-button, #place-bid');
        if (submitBtn) {
          console.log('🖱️ Clicking submit button...');
          // Add a small delay for "human" feel
          await sleep(2000);
          submitBtn.click();
          addVisualIndicator(cardElement, 'applied', 'Application submitted!');
        } else {
          console.log('⚠️ Could not find submit button');
        }
      }
    } else if (projectData.platform === 'upwork') {
      if (window.location.href !== projectData.url) {
        window.open(projectData.url, '_blank');
        addVisualIndicator(cardElement, 'ready', 'Opening for auto-bid...');
        return;
      }

      const filled = await autoFillUpworkProposal(proposal, projectData);
      if (filled) {
        const submitBtn = document.querySelector('[data-test="button-submit"], .up-btn-primary[type="submit"]');
        if (submitBtn) {
          await sleep(3000);
          submitBtn.click();
          addVisualIndicator(cardElement, 'applied', 'Application submitted!');
        }
      }
    }

    if (isContextValid()) {
      chrome.runtime.sendMessage({
        action: 'showNotification',
        title: '✅ Application Submitted',
        message: `Applied to: ${projectData.title.substring(0, 50)}...`,
        icon: 'success'
      });
    }
  } catch (error) {
    console.error('❌ Error during auto-submission:', error);
    addVisualIndicator(cardElement, 'error', 'Submission failed');
  }
}

// ============================================
// DASHBOARD UPDATER
// ============================================
function updateDashboard(data) {
  if (!isContextValid()) return;
  chrome.storage.local.set({ lastScanResult: data });

  // Update the floating FABB sidebar if it exists
  updateFabbSidebar(data);
}

// ============================================
// FABB MODALS SYSTEM
// ============================================
let activeFabbModal = null;

function showFabbModal(type) {
  if (activeFabbModal) activeFabbModal.remove();

  const backdrop = document.createElement('div');
  backdrop.id = 'fabb-modal-backdrop';
  backdrop.style.cssText = `
  position: fixed; top: 0; left: 0; width: 100%; height: 100%;
  background: rgba(0,0,0,0.7); z-index: 2000000;
  display: flex; align-items: center; justify-content: center;
  font-family: 'Segoe UI', sans-serif;
`;

  const modal = document.createElement('div');
  modal.id = 'fabb-modal';
  modal.style.cssText = `
  background: #fff; width: 800px; max-height: 90vh;
  border-radius: 4px; overflow-y: auto; color: #333;
  position: relative; box-shadow: 0 10px 30px rgba(0,0,0,0.5);
`;

  let contentHtml = '';
  let title = '';

  if (type === 'countries') {
    title = 'Freelance Auto Bidding Bot - Manage Currencies and Countries';
    contentHtml = `
    <div class="fabb-modal-section">
      <label>Currency codes ⓘ</label>
      <div class="fabb-tag-input">EUR x, GBP x, USD x, CAD x, HKD x, SGD x, NZD x, AUD x</div>
      <p style="font-size:11px; color:#666;">Select Project Currencies</p>
      <label>Country names ⓘ</label>
      <div class="fabb-tag-input">Germany x, Pakistan x</div>
      <p style="font-size:11px; color:#666;">Select Project Country</p>
      <label>Excluded country names ⓘ</label>
      <div class="fabb-tag-input" style="height: 100px; overflow-y:auto;">Sri Lanka x, Bangladesh x, Nigeria x, Afghanistan x, India x...</div>
      <div class="fabb-checkbox-group">
        <label><input type="checkbox" checked> Bid for specific countries</label>
        <label><input type="checkbox" checked> Apply excluded countries</label>
        <label><input type="checkbox" checked> Bid for specific currencies</label>
        <label><input type="checkbox"> Bid in fast mode</label>
      </div>
    </div>
  `;
  } else if (type === 'price') {
    title = 'Freelance Auto Bidding Bot - Manage Bid Price';
    contentHtml = `
    <div class="fabb-modal-section">
      <table class="fabb-table">
        <thead><tr><th>Currency</th><th>Min</th><th>Max</th><th>Bid price</th><th>Delivery</th><th>+</th></tr></thead>
        <tbody>
          <tr><td>USD, AUD...</td><td>5</td><td>30</td><td>25</td><td>1,2,3,4,5,6,7</td><td>✏️ 🗑️</td></tr>
          <tr><td>USD, GBP...</td><td>30</td><td>250</td><td>30</td><td>1</td><td>✏️ 🗑️</td></tr>
          <tr><td>USD, CAD...</td><td>250</td><td>750</td><td>250</td><td>1,2,3,4,5,6,7</td><td>✏️ 🗑️</td></tr>
        </tbody>
      </table>
      <div class="fabb-checkbox-group">
        <label><input type="checkbox" checked> Apply custom price ranges</label>
      </div>
      <div class="fabb-condition-group" style="background:#f9f9f9; padding:15px; border-radius:4px; margin-top:15px;">
         <label style="font-weight:normal;"><input type="radio" name="price-cond"> Increase default bid price by <input type="number" value="5" style="width:50px;"> %</label>
         <label style="font-weight:normal;"><input type="radio" name="price-cond" checked> Decrease default bid price by <input type="number" value="10" style="width:50px;"> %</label>
         <label style="font-weight:normal;"><input type="checkbox"> Apply it in default bid price</label>
         <div style="margin-top:10px;">
           <label style="display:inline;">Minimum bid amount ⓘ</label> <input type="text" value="$ 50" style="width:60px;"> USD
         </div>
      </div>
    </div>
  `;
  } else if (type === 'proposals') {
    title = 'Freelance Auto Bidding Bot - Update Proposal';
    contentHtml = `
    <div class="fabb-modal-section">
      <label>keyword ⓘ</label>
      <input type="text" value="swift {Sep} ios development {Sep} mobile app development" style="width:100%; border:1px solid #ddd; padding:8px;">
      <label>Proposal ⓘ</label>
      <div style="margin-bottom:5px;"><span class="fabb-badge">{Sep}</span> <span class="fabb-badge">{ProjectTitle}</span> <span class="fabb-badge">{ProjDec}</span></div>
      <textarea style="width:100%; height:150px; border:1px solid #ddd; padding:8px;">[Hi|Hey|Hello|Yo]! I am an expert Swift developer with skills including {ProjectSkills}...</textarea>
      <div class="fabb-grid" style="grid-template-columns: 1fr 1fr; gap:10px; margin-top:15px;">
         <div><label>Fixed bid amount</label><input type="text" value="$ 0"> <input type="checkbox"> Apply fixed</div>
         <div><label>Minimum budget limit</label><input type="text" value="$ 0"> <input type="checkbox"> Apply min limit</div>
      </div>
    </div>
  `;
  } else if (type === 'dashboard') {
    title = 'Freelance Auto Bidding Bot - Dashboard';
    contentHtml = `
    <div class="fabb-modal-grid">
      <div class="fabb-grid-item"><label>Total bids ⓘ</label><input type="number" value="1000"></div>
      <div class="fabb-grid-item"><label>Hourly rate ⓘ</label><input type="text" value="$ 50 USD/hour"></div>
      <div class="fabb-grid-item"><label>Sound URL ⓘ</label><input type="text" value="https://..."></div>
      <div class="fabb-grid-item"><label>Country Code ⓘ</label><input type="text" value="PK"></div>
      <div class="fabb-grid-item"><label>Minimum budget ⓘ</label><input type="number" value="5"></div>
      <div class="fabb-grid-item"><label>Max budget ⓘ</label><input type="number" value="100000"></div>
      <div class="fabb-grid-item"><label>Min delay between bids ⓘ</label><input type="number" value="5"><span>seconds</span></div>
      <div class="fabb-grid-item"><label>Max time for bidding ⓘ</label><input type="number" value="20"><span>seconds</span></div>
    </div>
    <div class="fabb-modal-footer">
      <button class="fabb-btn-start" id="fabb-btn-start">START</button>
      <button class="fabb-btn" id="fabb-btn-proposals">Manage Proposal</button>
      <button class="fabb-btn" id="fabb-btn-price">Manage Price</button>
      <button class="fabb-btn" id="fabb-btn-countries">Manage Countries</button>
    </div>
  `;
  }

  modal.innerHTML = `
  <div style="background: #1a1b2e; color: #fff; padding: 12px 20px; display: flex; justify-content: space-between; align-items: center;">
    <span style="font-weight: bold; font-size: 14px;">${title}</span>
    <span id="fabb-modal-close" style="cursor: pointer; font-size: 24px; line-height:1;">&times;</span>
  </div>
  <div style="padding: 25px;">
    ${contentHtml}
    <div style="display: flex; justify-content: flex-end; gap: 10px; margin-top: 30px; border-top:1px solid #eee; padding-top:20px;">
      <button class="fabb-btn-dark" id="fabb-btn-dashboard">Dashboard</button>
      <button class="fabb-btn-primary" id="fabb-modal-save">Save</button>
      <button class="fabb-btn-outline" id="fabb-modal-cancel">Cancel</button>
    </div>
  </div>
  <style>
    .fabb-modal-section label { display: block; font-weight: bold; margin: 15px 0 5px; font-size: 13px; }
    .fabb-tag-input { border: 1px solid #ddd; padding: 10px; border-radius: 4px; background: #fff; min-height: 45px; font-size:12px; }
    .fabb-checkbox-group { margin-top: 25px; display: grid; grid-template-columns: 1fr 1fr; gap: 15px; }
    .fabb-checkbox-group label { font-weight: normal; font-size: 12px; }
    .fabb-table { width: 100%; border-collapse: collapse; margin-top: 15px; }
    .fabb-table th { background: #f8f9fa; border: 1px solid #ddd; padding: 10px; text-align: left; font-size: 12px; }
    .fabb-table td { border: 1px solid #eee; padding: 10px; font-size: 12px; }
    .fabb-modal-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; }
    .fabb-grid-item label { display: block; font-size: 12px; color: #444; font-weight:bold; margin-bottom: 5px; }
    .fabb-grid-item input { width: 100%; padding: 10px; border: 1px solid #ddd; border-radius: 4px; font-size: 13px; }
    .fabb-badge { background:#eee; padding:2px 6px; border-radius:3px; font-size:11px; margin-right:5px; }
    .fabb-btn { padding: 10px 20px; border-radius: 4px; font-size: 13px; cursor: pointer; border: 1px solid #ddd; background: #fff; }
    .fabb-btn-primary { background: #1a1b2e; color: #fff; border: none; padding: 10px 30px; cursor: pointer; border-radius:4px; }
    .fabb-btn-dark { background: #1a1b2e; color: #fff; border: none; padding: 10px 20px; cursor:pointer; border-radius:4px; }
    .fabb-btn-outline { border: 1px solid #ddd; padding: 10px 20px; cursor:pointer; border-radius:4px; background:#fff; }
    .fabb-btn-start { background: #1a1b2e; color: #fff; font-weight: bold; padding: 12px 40px; border: none; border-radius: 4px; cursor:pointer; }
  </style>
`;

  backdrop.appendChild(modal);
  document.body.appendChild(backdrop);
  activeFabbModal = backdrop;

  document.getElementById('fabb-modal-close').onclick = () => backdrop.remove();
  document.getElementById('fabb-modal-cancel').onclick = () => backdrop.remove();

  const startBtn = document.getElementById('fabb-btn-start');
  if (startBtn) {
    startBtn.onclick = () => {
      isAutoApplyEnabled = true;
      chrome.storage.local.set({ autoApplyEnabled: true });
      updateFabbSidebar();
      backdrop.remove();
    };
  }

  document.getElementById('fabb-modal-save').onclick = () => {
    backdrop.remove();
    showSafetyNotification('Settings Saved', 'Bot configuration updated successfully.');
  };

  // Add event listeners for modal navigation buttons (CSP-compliant)
  const proposalsBtn = document.getElementById('fabb-btn-proposals');
  if (proposalsBtn) {
    proposalsBtn.addEventListener('click', () => showFabbModal('proposals'));
  }

  const priceBtn = document.getElementById('fabb-btn-price');
  if (priceBtn) {
    priceBtn.addEventListener('click', () => showFabbModal('price'));
  }

  const countriesBtn = document.getElementById('fabb-btn-countries');
  if (countriesBtn) {
    countriesBtn.addEventListener('click', () => showFabbModal('countries'));
  }

  const dashboardBtn = document.getElementById('fabb-btn-dashboard');
  if (dashboardBtn) {
    dashboardBtn.addEventListener('click', () => showFabbModal('dashboard'));
  }
}

// ============================================
// FABB STYLE UI (SIDEBAR & MODALS)
// ============================================
function injectFabbUI() {
  if (!window.location.hostname.includes('freelancer.com')) return;
  if (document.getElementById('fabb-sidebar')) return;

  const sidebar = document.createElement('div');
  sidebar.id = 'fabb-sidebar';
  sidebar.innerHTML = `
  <div class="fabb-header">
     <div class="fabb-icons">
        <span title="Refresh">🔄</span><span title="Timer">🕙</span><span title="Stats">🕒</span><span title="Help">❓</span><span id="fabb-gear" title="Settings">⚙️</span><span id="fabb-close-sidebar" title="Close">✖️</span>
     </div>
  </div>
  <div class="fabb-content">
     <div class="fabb-item" id="fabb-dash-link" style="cursor:pointer; font-weight:bold;">Dashboard</div>
     <div class="fabb-item">Script status: <span id="fabb-status" style="color: #ff4d4d;">Stopped</span></div>
     <div class="fabb-item">Keyword matched: <span id="fabb-keyword" style="color: #ff4d4d;">False</span></div>
     <div class="fabb-item">Currency matched: <span id="fabb-currency" style="color: #ff4d4d;">False</span></div>
     <div class="fabb-item">Country matched: <span id="fabb-country" style="color: #ff4d4d;">False</span></div>
     <div class="fabb-item">Bid quality score: <span id="fabb-score" style="color: #14a800;">100</span></div>
     <div class="fabb-item">Project status logs</div>
     <div class="fabb-item">Bids placed: <span id="fabb-bids-count">0/1000</span></div>
     <div class="fabb-item fabb-action" id="fabb-bid-now">Bid on this project</div>
     <div class="fabb-item fabb-action">Who placed first bid</div>
     <div class="fabb-item fabb-action" id="fabb-autofill-btn">Autofill bid details</div>
     <div class="fabb-item fabb-action" style="color: #ff4d4d;" id="fabb-stop-btn">Stop script execution</div>
  </div>
  <div class="fabb-footer">FABB © v3.3.0</div>
`;

  const style = document.createElement('style');
  style.textContent = `
  #fabb-sidebar {
    position: fixed; top: 100px; left: 10px; width: 210px;
    background: #1a1b2e; color: #fff;
    font-family: 'Segoe UI', Tahoma, sans-serif; font-size: 13px;
    z-index: 1000000; border: 1px solid #333;
    box-shadow: 0 4px 20px rgba(0,0,0,0.6); border-radius: 4px; overflow: hidden;
  }
  .fabb-header { background: #10111a; padding: 8px 12px; display: flex; justify-content: flex-end; border-bottom: 1px solid #333; }
  .fabb-icons { display: flex; gap: 10px; cursor: pointer; }
  .fabb-content { padding: 5px 0; }
  .fabb-item { padding: 8px 18px; border-bottom: 1px solid #25263a; }
  .fabb-item:last-child { border-bottom:none; }
  .fabb-action { cursor: pointer; color: #7d84ff; }
  .fabb-action:hover { background: #252642; }
  .fabb-footer { background: #10111a; padding: 6px; text-align: center; font-size: 10px; color: #666; }
`;
  document.head.appendChild(style);
  document.body.appendChild(sidebar);

  // Handlers
  document.getElementById('fabb-gear').onclick = () => showFabbModal('dashboard');
  document.getElementById('fabb-dash-link').onclick = () => showFabbModal('dashboard');
  document.getElementById('fabb-close-sidebar').onclick = () => sidebar.remove();

  document.getElementById('fabb-stop-btn').onclick = () => {
    isAutoApplyEnabled = false;
    chrome.storage.local.set({ autoApplyEnabled: false });
    updateFabbSidebar();
  };

  updateFabbSidebar();
}

function updateFabbSidebar(data) {
  const statusEl = document.getElementById('fabb-status');
  const keywordEl = document.getElementById('fabb-keyword');
  const currencyEl = document.getElementById('fabb-currency');
  const countryEl = document.getElementById('fabb-country');
  const scoreEl = document.getElementById('fabb-score');
  const bidsCountEl = document.getElementById('fabb-bids-count');

  if (statusEl) {
    statusEl.textContent = isAutoApplyEnabled ? 'Running' : 'Stopped';
    statusEl.style.color = isAutoApplyEnabled ? '#14a800' : '#ff4d4d';
  }

  if (data) {
    if (keywordEl) {
      keywordEl.textContent = data.status === 'skipped' && data.reason.includes('Keywords') ? 'False' : 'True';
      keywordEl.style.color = keywordEl.textContent === 'True' ? '#14a800' : '#ff4d4d';
    }
    if (scoreEl) {
      scoreEl.textContent = data.score || '100';
    }

    // Update bids count from storage
    chrome.storage.local.get(['applicationCount'], (result) => {
      const today = result.applicationCount?.today || 0;
      if (bidsCountEl) bidsCountEl.textContent = `${today}/1000`;
    });
  }
}

// Call injection on load
if (window.location.hostname.includes('freelancer.com')) {
  injectFabbUI();
}

// ============================================
// VISUAL INDICATORS
// ============================================
function addVisualIndicator(cardElement, status, message) {
  // Remove existing indicator
  const existing = cardElement.querySelector('.auto-apply-indicator');
  if (existing) existing.remove();

  const colors = {
    skipped: '#ffc107',
    ready: '#14a800',
    applied: '#2196F3',
    error: '#f44336'
  };

  const icons = {
    skipped: '⏭️',
    ready: '✅',
    applied: '🚀',
    error: '❌'
  };

  const indicator = document.createElement('div');
  indicator.className = 'auto-apply-indicator';
  indicator.style.cssText = `
  background: ${colors[status]};
  color: #333;
  padding: 8px 12px;
  border-radius: 6px;
  font-size: 12px;
  font-weight: 600;
  margin-top: 10px;
  display: inline-block;
`;
  indicator.textContent = `${icons[status]} ${message}`;

  cardElement.appendChild(indicator);
}

// ============================================
// RATE LIMITING
// ============================================
function checkRateLimits() {
  // Reset hour counter if needed
  if (Date.now() - lastHourReset > 3600000) {
    applicationCount.hour = 0;
    lastHourReset = Date.now();
  }

  // Check limits
  if (applicationCount.hour >= MY_CONFIG.maxApplicationsPerHour) {
    console.log(`⏸️ Hour limit reached (${MY_CONFIG.maxApplicationsPerHour})`);
    return false;
  }

  if (applicationCount.today >= MY_CONFIG.maxApplicationsPerDay) {
    console.log(`⏸️ Daily limit reached (${MY_CONFIG.maxApplicationsPerDay})`);
    return false;
  }

  return true;
}

// ============================================
// AUTO-OPEN & AUTO-FILL HELPERS
// ============================================

// Store proposal data for auto-fill in new tab
async function storeProposalForAutoFill(projectData, proposal, score) {
  const autoFillData = {
    projectData,
    proposal,
    score,
    timestamp: Date.now(),
    platform: projectData.platform
  };

  // Store with project ID as key
  if (!isContextValid()) {
    try {
      sessionStorage.setItem(`autoFill_${projectData.id}`, JSON.stringify(autoFillData));
      console.warn('⚠️ Extension context invalid - stored autoFill in sessionStorage fallback');
    } catch (e) {
      console.warn('⚠️ Could not store autoFill fallback:', e);
    }
    return;
  }

  const ok = await chromeSetAsync({ [`autoFill_${projectData.id}`]: autoFillData });
  if (!ok) {
    try {
      sessionStorage.setItem(`autoFill_${projectData.id}`, JSON.stringify(autoFillData));
      console.warn('⚠️ chrome.storage.set failed - stored autoFill in sessionStorage fallback');
    } catch (e) {
      console.warn('⚠️ Could not store autoFill fallback:', e);
    }
  } else {
    console.log('💾 Stored proposal for auto-fill:', projectData.id);
  }
}

// Check if current page needs auto-fill
async function checkForAutoFill() {
  const currentUrl = window.location.href;
  console.log('🔍 Checking if this page needs auto-fill:', currentUrl);

  // Get all stored auto-fill data
  if (!isContextValid()) {
    // Try fallback from sessionStorage
    try {
      for (let i = 0; i < sessionStorage.length; i++) {
        const key = sessionStorage.key(i);
        if (key && key.startsWith('autoFill_')) {
          const data = JSON.parse(sessionStorage.getItem(key));
          const isRecent = (Date.now() - data.timestamp) < 300000; // 5 minutes
          const isMatchingUrl = currentUrl.includes(data.projectData.id) || currentUrl === data.projectData.url;
          if (isRecent && isMatchingUrl) {
            if (MY_CONFIG.autoFillOnOpen) {
              await waitForPageReady();
              await performAutoFillOnLoad(data);
            }
            try { sessionStorage.removeItem(key); } catch (e) {}
            return true;
          }
          if (!isRecent) {
            try { sessionStorage.removeItem(key); } catch (e) {}
          }
        }
      }
    } catch (e) {
      console.warn('⚠️ sessionStorage autoFill fallback check failed:', e);
    }
    return false;
  }

  const storage = await chromeGetAsync(null);

  for (const key in storage) {
    if (key.startsWith('autoFill_')) {
      const data = storage[key];

      // Check if this is the right page and data is recent (within 5 minutes)
      const isRecent = (Date.now() - data.timestamp) < 300000; // 5 minutes
      const isMatchingUrl = currentUrl.includes(data.projectData.id) ||
        currentUrl === data.projectData.url;

      if (isRecent && isMatchingUrl) {
        console.log('✅ Found matching auto-fill data!');

        // Wait for page to fully load
        await waitForPageReady();

        // Perform auto-fill
        if (MY_CONFIG.autoFillOnOpen) {
          await performAutoFillOnLoad(data);
        }

        // Clean up stored data
        if (isContextValid()) {
          await chromeRemoveAsync(key);
        }
        return true;
      }

      // Clean up old data (older than 5 minutes)
      if (!isRecent && isContextValid()) {
        await chromeRemoveAsync(key);
      }
    }
  }

  return false;
}

// Wait for page elements to be ready
async function waitForPageReady() {
  console.log('⏳ Waiting for page to be ready...');

  // Wait for page to be interactive
  if (document.readyState !== 'complete') {
    await new Promise(resolve => {
      window.addEventListener('load', resolve);
    });
  }

  // Additional wait for dynamic content
  await sleep(3000);

  console.log('✅ Page ready!');
}

// Perform auto-fill when page loads
async function performAutoFillOnLoad(data) {
  console.log('🤖 Auto-filling proposal on page load...');

  const { projectData, proposal, score } = data;

  // Show notification banner
  showAutoOpenBanner(projectData, score);

  // Wait a bit more for forms to load
  await sleep(2000);

  // Try to detect and fill the proposal form
  let filled = false;

  if (window.location.hostname.includes('freelancer.com')) {
    // Check if we're on the bid page
    if (window.location.href.includes('/projects/') &&
      (document.querySelector('textarea[name="description"]') ||
        document.querySelector('textarea'))) {

      console.log('🎯 Detected Freelancer bid page, auto-filling...');
      filled = await autoFillFreelancerProposal(proposal, projectData);
    } else {
      // We're on project page, need to click "Place a Bid"
      console.log('📄 On project page, looking for "Place a Bid" button...');
      await clickPlaceBidButton();

      // Wait for form to appear
      await sleep(3000);

      filled = await autoFillFreelancerProposal(proposal, projectData);
    }
  } else if (window.location.hostname.includes('upwork.com')) {
    // Check if we're on application page (includes /job/ and cover letter textarea)
    if ((window.location.href.includes('/job/') || window.location.href.includes('/proposals/')) &&
      (document.querySelector('textarea[aria-labelledby*="cover-letter"]') ||
        document.querySelector('textarea[id*="coverLetter"]'))) {

      console.log('🎯 Detected Upwork application page, auto-filling...');
      filled = await autoFillUpworkProposal(proposal, projectData);
    } else {
      // We're on job page, need to click "Apply Now"
      console.log('📄 On job page, looking for "Apply Now" button...');
      await clickApplyNowButton();

      // Wait for form to appear
      await sleep(3000);

      filled = await autoFillUpworkProposal(proposal, projectData);
    }
  }

  if (filled) {
    console.log('✅ Auto-fill successful!');
    showAutoFillSuccessBanner();
  } else {
    console.log('⚠️ Could not auto-fill - form not detected');
    showManualFillNotification(proposal, projectData);
  }
}

// Click "Place a Bid" button on Freelancer
async function clickPlaceBidButton() {
  const buttonSelectors = [
    'button[type="submit"]',
    '.btn-primary',
    '[data-action="bid"]',
    'a[href*="placebid"]'
  ];

  // Try standard selectors first
  for (const selector of buttonSelectors) {
    const button = document.querySelector(selector);
    if (button && button.offsetParent !== null) {
      console.log('🖱️ Clicking standard bid button...');
      button.click();
      return true;
    }
  }

  // Fallback: search by text content
  const bidTexts = ['Place a Bid', 'Submit Proposal'];
  const allButtons = document.querySelectorAll('button');
  for (const button of allButtons) {
    if (bidTexts.some(text => button.textContent.includes(text)) && button.offsetParent !== null) {
      console.log(`🖱️ Clicking button found by text: ${button.textContent.trim()}`);
      button.click();
      return true;
    }
  }

  console.log('⚠️ Could not find "Place a Bid" button');
  return false;
}

// Click "Apply Now" button on Upwork
async function clickApplyNowButton() {
  const buttonSelectors = [
    'button[data-test="apply-button"]',
    '.up-btn-primary',
    '[data-qa="apply-button"]'
  ];

  // Try standard selectors first
  for (const selector of buttonSelectors) {
    const button = document.querySelector(selector);
    if (button && button.offsetParent !== null) {
      console.log('🖱️ Clicking standard apply button...');
      button.click();
      return true;
    }
  }

  // Fallback: search by text content
  const applyTexts = ['Apply Now', 'Submit a Proposal'];
  const allButtons = document.querySelectorAll('button');
  for (const button of allButtons) {
    if (applyTexts.some(text => button.textContent.includes(text)) && button.offsetParent !== null) {
      console.log(`🖱️ Clicking button found by text: ${button.textContent.trim()}`);
      button.click();
      return true;
    }
  }

  console.log('⚠️ Could not find "Apply Now" button');
  return false;
}

// Show banner when auto-opened
function showAutoOpenBanner(projectData, score) {
  const banner = document.createElement('div');
  banner.style.cssText = `
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
  color: white;
  padding: 20px;
  text-align: center;
  font-size: 16px;
  font-weight: 600;
  z-index: 999999;
  box-shadow: 0 4px 12px rgba(0,0,0,0.3);
  animation: slideDown 0.5s ease-out;
`;

  banner.innerHTML = `
  <style>
    @keyframes slideDown {
      from { transform: translateY(-100%); }
      to { transform: translateY(0); }
    }
  </style>
  <div style="max-width: 1200px; margin: 0 auto;">
    <div style="font-size: 18px; margin-bottom: 8px;">
      🤖 Auto-Apply Assistant
    </div>
    <div style="font-size: 14px; opacity: 0.95;">
      ${projectData.title} (Score: ${score.score}/100) - Auto-filling proposal...
    </div>
  </div>
`;

  document.body.appendChild(banner);

  // Auto-dismiss after 10 seconds
  setTimeout(() => {
    if (banner.parentElement) {
      banner.style.animation = 'slideDown 0.3s ease-out reverse';
      setTimeout(() => banner.remove(), 300);
    }
  }, 10000);
}

// Show success banner after auto-fill
function showAutoFillSuccessBanner() {
  const banner = document.createElement('div');
  banner.style.cssText = `
  position: fixed;
  top: 80px;
  right: 20px;
  background: linear-gradient(135deg, #14a800 0%, #0d7500 100%);
  color: white;
  padding: 20px 25px;
  border-radius: 12px;
  box-shadow: 0 8px 24px rgba(0,0,0,0.2);
  z-index: 999998;
  font-size: 16px;
  font-weight: 600;
  animation: slideInRight 0.3s ease-out;
`;

  banner.innerHTML = `
  <style>
    @keyframes slideInRight {
      from { transform: translateX(400px); opacity: 0; }
      to { transform: translateX(0); opacity: 1; }
    }
  </style>
  <div style="display: flex; align-items: center; gap: 12px;">
    <span style="font-size: 32px;">✅</span>
    <div>
      <div style="font-size: 18px; margin-bottom: 4px;">Proposal Auto-Filled!</div>
      <div style="font-size: 14px; opacity: 0.9;">Review details and submit when ready</div>
    </div>
  </div>
`;

  document.body.appendChild(banner);

  // Auto-dismiss after 8 seconds
  setTimeout(() => {
    if (banner.parentElement) {
      banner.style.animation = 'slideInRight 0.3s ease-out reverse';
      setTimeout(() => banner.remove(), 300);
    }
  }, 8000);
}

// Show notification if manual fill needed
async function showManualFillNotification(proposal, projectData) {
  const banner = document.createElement('div');
  banner.style.cssText = `
  position: fixed;
  top: 80px;
  right: 20px;
  background: #ff9800;
  color: #333;
  padding: 20px 25px;
  border-radius: 12px;
  box-shadow: 0 8px 24px rgba(0,0,0,0.2);
  z-index: 999998;
  font-size: 16px;
  font-weight: 600;
`;

  banner.innerHTML = `
  <div>
    <div style="font-size: 18px; margin-bottom: 8px;">⚠️ Manual Fill Required</div>
    <div style="font-size: 14px; opacity: 0.9; margin-bottom: 12px;">
      Could not auto-fill. Click "Place a Bid" and the proposal will be in your clipboard.
    </div>
    <button id="copyProposalBtn" style="
      background: white;
      color: #ff9800;
      border: none;
      padding: 10px 20px;
      border-radius: 6px;
      font-weight: 700;
      cursor: pointer;
    ">📋 Copy Proposal</button>
  </div>
`;

  document.body.appendChild(banner);

  // Copy proposal on click
  banner.querySelector('#copyProposalBtn').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(proposal);
      banner.querySelector('#copyProposalBtn').textContent = '✅ Copied!';
      setTimeout(() => banner.remove(), 2000);
    } catch (error) {
      console.warn('⚠️ Clipboard copy failed:', error.message);
      banner.querySelector('#copyProposalBtn').textContent = '❌ Copy failed - focus tab and retry';
    }
  });

  // Auto-copy to clipboard (with error handling)
  try {
    await navigator.clipboard.writeText(proposal);
    console.log('✅ Proposal auto-copied to clipboard');
  } catch (error) {
    console.log('ℹ️ Clipboard API unavailable (document not focused), using text selection fallback');
    // Don't throw - this is not critical, user can still copy manually
  }
}

// ============================================
// STORAGE HELPERS
// ============================================
// Safe wrappers for chrome.storage to avoid uncaught exceptions when the
// extension context is invalidated (common during navigation or extension reload).
function chromeSetAsync(items) {
  return new Promise((resolve) => {
    try {
      if (!isContextValid()) return resolve(false);
      chrome.storage.local.set(items, () => {
        try {
          if (chrome.runtime && chrome.runtime.lastError) {
            console.warn('⚠️ chrome.storage.set error:', chrome.runtime.lastError);
            return resolve(false);
          }
          resolve(true);
        } catch (e) {
          console.warn('⚠️ chrome.storage.set callback exception:', e);
          resolve(false);
        }
      });
    } catch (e) {
      console.warn('⚠️ chrome.storage.set threw:', e);
      resolve(false);
    }
  });
}

function chromeGetAsync(keys) {
  return new Promise((resolve) => {
    try {
      if (!isContextValid()) return resolve({});
      chrome.storage.local.get(keys, (result) => {
        try {
          if (chrome.runtime && chrome.runtime.lastError) {
            console.warn('⚠️ chrome.storage.get error:', chrome.runtime.lastError);
            return resolve({});
          }
          resolve(result || {});
        } catch (e) {
          console.warn('⚠️ chrome.storage.get callback exception:', e);
          resolve({});
        }
      });
    } catch (e) {
      console.warn('⚠️ chrome.storage.get threw:', e);
      resolve({});
    }
  });
}

function chromeRemoveAsync(keys) {
  return new Promise((resolve) => {
    try {
      if (!isContextValid()) return resolve(false);
      chrome.storage.local.remove(keys, () => {
        try {
          if (chrome.runtime && chrome.runtime.lastError) {
            console.warn('⚠️ chrome.storage.remove error:', chrome.runtime.lastError);
            return resolve(false);
          }
          resolve(true);
        } catch (e) {
          console.warn('⚠️ chrome.storage.remove callback exception:', e);
          resolve(false);
        }
      });
    } catch (e) {
      console.warn('⚠️ chrome.storage.remove threw:', e);
      resolve(false);
    }
  });
}

async function saveProcessedProjects() {
  // Keep only last 1000 projects to avoid storage bloat
  const projectsArray = Array.from(processedProjects).slice(-1000);

  // Try to save safely; if it fails, fallback to sessionStorage so state isn't lost
  const ok = await chromeSetAsync({ processedProjects: projectsArray });
  if (!ok) {
    try {
      sessionStorage.setItem('processedProjects_fallback', JSON.stringify(projectsArray));
      console.warn('⚠️ Saved processedProjects to sessionStorage fallback');
    } catch (e) {
      console.warn('⚠️ Could not save processedProjects to fallback storage:', e);
    }
  }
}

async function saveLastSeenJobIds() {
  // Keep only last 2000 jobs to avoid storage bloat
  const idsArray = Array.from(lastSeenJobIds).slice(-2000);

  const ok = await chromeSetAsync({ lastSeenJobIds: idsArray });
  if (!ok) {
    try {
      sessionStorage.setItem('lastSeenJobIds_fallback', JSON.stringify(idsArray));
      console.warn('⚠️ Saved lastSeenJobIds to sessionStorage fallback');
    } catch (e) {
      console.warn('⚠️ Could not save lastSeenJobIds to fallback storage:', e);
    }
  }
}

function logApplication(projectData, proposal, score) {
  if (!isContextValid()) return;

  chrome.runtime.sendMessage({
    action: 'logApplication',
    data: {
      platform: projectData.platform,
      title: projectData.title,
      description: projectData.description.substring(0, 200),
      budget: projectData.budget,
      skills: projectData.skills,
      url: projectData.url,
      proposal: proposal,
      score: score.score,
      scoreReason: score.reason,
      status: 'applied',
      timestamp: new Date().toISOString()
    }
  });
}

// ============================================
// UTILITY FUNCTIONS
// ============================================

// Check if project matches exclude keywords
function hasExcludedKeywords(projectData) {
  const text = `${projectData.title} ${projectData.description}`.toLowerCase();
  return MY_CONFIG.excludeKeywords.some(keyword => text.includes(keyword.toLowerCase()));
}

// ============================================
// SAFETY FUNCTIONS (ANTI-DETECTION)
// ============================================

// Get random delay between min and max (in milliseconds)
function getRandomDelay() {
  const minMs = (MY_CONFIG.minDelayMinutes || 10) * 60 * 1000;
  const maxMs = (MY_CONFIG.maxDelayMinutes || 30) * 60 * 1000;
  return Math.floor(Math.random() * (maxMs - minMs + 1)) + minMs;
}

// Sleep function for delays
function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// Start cooldown period
function startCooldown(minutes) {
  inCooldownMode = true;
  console.log(`🛡️ SAFETY COOLDOWN: Waiting ${minutes} minutes before next action`);

  setTimeout(() => {
    inCooldownMode = false;
    console.log('✅ Cooldown period ended. Resuming monitoring.');
  }, minutes * 60 * 1000);
}

// Show safety notification
function showSafetyNotification(title, message) {
  if (!isContextValid()) return;

  chrome.runtime.sendMessage({
    action: 'showNotification',
    title: `🛡️ ${title}`,
    message: message,
    icon: 'info'
  });
}

// Simulate human-like mouse movements (optional)
function simulateHumanBehavior() {
  if (!MY_CONFIG.humanLikePatterns) return;

  // Add slight random delays in actions
  // Scroll a bit (humans browse)
  const scrollAmount = Math.floor(Math.random() * 200);
  window.scrollBy(0, scrollAmount);

  // Move mouse randomly (if possible)
  // This makes it harder for platforms to detect automation
}

// Enhanced rate limit check with warnings
function checkRateLimitsWithWarnings() {
  const result = checkRateLimits();

  if (!result) {
    // Calculate when user can apply again
    const hourlyLimitHit = applicationCount.hour >= MY_CONFIG.maxApplicationsPerHour;
    const dailyLimitHit = applicationCount.today >= MY_CONFIG.maxApplicationsPerDay;

    if (dailyLimitHit) {
      showSafetyNotification(
        'Daily Limit Protection',
        `You've reached ${MY_CONFIG.maxApplicationsPerDay} applications today. This protects your account from being flagged.`
      );
    } else if (hourlyLimitHit) {
      showSafetyNotification(
        'Hourly Limit Protection',
        `You've reached ${MY_CONFIG.maxApplicationsPerHour} applications this hour. Waiting to appear human-like.`
      );
    }
  }

  return result;
}

// Play notification sound when good job found
function playNotificationSound() {
  // Check if sound is enabled in config
  if (!MY_CONFIG.playSoundOnMatch) {
    console.log('🔇 Sound disabled in config');
    return;
  }

  try {
    console.log('🔔 Playing notification sound...');

    // Browsers block audio until user interacts with the page
    if (navigator.userActivation && !navigator.userActivation.hasBeenActive) {
      console.log('🔇 Audio blocked by browser (waiting for user to click anywhere on the page)');
      return;
    }

    // Create audio context
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    const audioContext = new AudioContext();

    // Create oscillator for first tone
    const oscillator1 = audioContext.createOscillator();
    const gainNode1 = audioContext.createGain();

    oscillator1.connect(gainNode1);
    gainNode1.connect(audioContext.destination);

    // Configure first tone
    oscillator1.frequency.value = 800; // Hz
    oscillator1.type = 'sine';

    // Volume envelope
    const now = audioContext.currentTime;
    gainNode1.gain.setValueAtTime(0, now);
    gainNode1.gain.linearRampToValueAtTime(0.2, now + 0.01);
    gainNode1.gain.exponentialRampToValueAtTime(0.01, now + 0.2);

    // Play first tone
    oscillator1.start(now);
    oscillator1.stop(now + 0.2);

    // Second tone (higher pitch) - delayed
    setTimeout(() => {
      const oscillator2 = audioContext.createOscillator();
      const gainNode2 = audioContext.createGain();

      oscillator2.connect(gainNode2);
      gainNode2.connect(audioContext.destination);

      oscillator2.frequency.value = 1000; // Hz
      oscillator2.type = 'sine';

      const now2 = audioContext.currentTime;
      gainNode2.gain.setValueAtTime(0, now2);
      gainNode2.gain.linearRampToValueAtTime(0.2, now2 + 0.01);
      gainNode2.gain.exponentialRampToValueAtTime(0.01, now2 + 0.2);

      oscillator2.start(now2);
      oscillator2.stop(now2 + 0.2);

      console.log('✅ Notification sound played successfully!');
    }, 100);

  } catch (error) {
    console.error('❌ Could not play notification sound:', error);
    // Fallback: try system beep
    try {
      const audio = new Audio('data:audio/wav;base64,UklGRnoGAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQoGAACBhYqFbF1fdJivrJBhNjVgodDbq2EcBj+a2/LDciUFLIHO8tiJNwgZaLvt559NEAxQp+PwtmMcBjiR1/LMeSwFJHfH8N2QQAoUXrTp66hVFApGn+DyvmwhBTGH0fPTgjMGHm7A7+OZSA0PVK3m77BdGAg+luLxx3ElBiuBzvLaizsIGWS57OihUBELTKXh8bllHAU2jdXyzn0vBSh+zPDajzsKFmG46+mjUBELTKXh8bllHAU2jdXyzn0vBSh+zPDajzsKFmG46+mjUBELTKXh8bllHAU2jdXyzn0vBSh+zPDajzsKFmG46+mjUBELTKXh8bllHAU2jdXyzn0vBSh+zPDajzsKFmG46+mjUBELTKXh8bllHAU2jdXyzn0vBSh+zPDajzsKFmG46+mjUBELTKXh8bllHAU2jdXyzn0vBSh+zPDajzsKFmG46+mjUBELTKXh8bllHAU2jdXyzn0vBSh+zPDajzsKFmG46+mjUBELTKXh8bllHAU2jdXyzn0vBSh+zPDajzsKFmG46+mjUBELTKXh8bllHAU2jdXyzn0vBSh+zPDajzsKFmG46+mjUBELTKXh8bllHAU2jdXyzn0vBSh+zPDajzsKFmG46+mjUBELTKXh8bllHAU2jdXyzn0vBSh+zPDajzsKFmG46+mjUBELTKXh8bllHAU2jdXyzn0vBSh+zPDajzsKFmG46+mjUBELTKXh8bllHAU2jdXyzn0vBSh+zPDajzsKFmG46+mjUBELTKXh8bllHAU2jdXyzn0vBSh+zPDajzsKFmG46+mjUBELTKXh8bllHAU2jdXyzn0vBSh+zPDajzsKFmG46+mjUBELTKXh8bllHAU2jdXyzn0vBSh+zPDajzsKFmG46+mjUBELTKXh8bllHAU2jdXyzn0vBSh+zPDajzsKFmG46+mjUBELTKXh8bllHAU2jdXyzn0vBSh+zPDajzsKFmG46+mjUBELTKXh8bllHAU2jdXyzn0vBSh+zPDajzsKFmG46+mjUBELTKXh8bllHAU2jdXyzn0vBSh+zPDajzsKFmG46+mjUBELTKXh8bllHAU2jdXyzn0vBSh+zPDajzsKFmG46+mjUBELTKXh8bllHAU2jdXyzn0vBSh+zPDajzsKFmG46+mjUBELTKXh8bllHAU2jdXyzn0vBSh+zPDajzsKFmG46+mjUBELTKXh8bllHAU2jdXyzn0vBSh+zPDajzsKFmG46+mjUBELTKXh8bllHAU2jdXyzn0vBSh+zPDajzsKFmG46+mjUBELTKXh8bllHAU2jdXyzn0vBSh+zPDajzsKFmG46+mjUBELTKXh8bllHAU2jdXyzn0vBSh+zPDajzsKFmG46+mjUBELTKXh8bllHAU2jdXyzn0vBSh+zPDajzsKFmG46+mjUBELTKXh8bllHAU2jdXyzn0vBSh+zPDajzsKFmG46+mjUBELTKXh8bllHAU2jdXyzn0vBSh+zPDajzsKFmG46+mjUBELTKXh8bllHAU2jdXyzn0vBSh+zPDajzsKFmG46+mjUBELTKXh8bllHAU2jdXyzn0vBSh+zPDajzsKFmG46+mjUBELTKXh8bllHAU2jdXyzn0vBSh+zPDajzsKFmG46+mjUBELTKXh8bllHAU2jdXyzn0vBSh+zPDajzsKFmG46+mjUBELTKXh8bllHAU2jdXyzn0vBSh+zPDajzsKFmG46+mjUBELTKXh8bllHAU2jdXyzn0vBSh+zPDajzsKFmG46+mjUBELTKXh8bllHAU2jdXyzn0vBSh+zPDajzsKFmG46+mjUBELTKXh8bllHAU2jdXyzn0vBSh+zPDajzsKFmG46+mjUBELTKXh8bllHAU2jdXyzn0vBSh+zPDajzsKFmG46+mjUBELTKXh8bllHAU2jdXyzn0vBSh+zPDajzsKFmG46+mjUBELTKXh8bllHAU2jdXyzn0vBSh+zPDajzsKFmG46+mjUBELTKXh8bllHAU2jdXyzn0vBSh+zPDajzsKFmG46+mjUBELTKXh8bllHAU2jdXyzn0vBSh+zPDajzsKFmG46+mjUBELTKXh8bllHAU2jdXyzn0vBSh+zPDajzsKFmG46+mjUBELTKXh8bllHAU2jdXyzn0vBSh+zPDajzsKFmG46+mjUBELTKXh8bllHAU2jdXyzn0vBSh+zPDajzsKFmG46+mjUBELTKXh8bllHAU2jdXyzn0vBSh+zPDajzsKFmG46+mjUBELTKXh8bllHAU2jdXyzn0vBSh+zPDajzsKFmG46+mjUBELTKXh8bllHAU2jdXyzn0vBSh+zPDajzsKFmG46+mjUBELTKXh8bllHAU2jdXyzn0vBSh+zPDajzsKFmG46+mjUBELTKXh8bllHAU2jdXyzn0vBSh+zPDajzsKFmG46+mjUBELTKXh8bllHAU2jdXy');
      audio.play().catch(e => {
        console.log('🔇 Browser prevented audio playback (requires user interaction first)');
      });
    } catch (e) {
      console.log('Fallback audio also failed');
    }
  }
}

// ============================================
// AUTO-FILL UPWORK PROPOSAL
// ============================================
async function autoFillUpworkProposal(proposal, projectData) {
  console.log('🤖 Attempting to auto-fill Upwork proposal...');

  try {
    // Try to find the proposal textarea (Upwork uses different selectors)
    const textareaSelectors = [
      'textarea[aria-labelledby*="cover-letter"]',
      'textarea[placeholder*="cover letter"]',
      'textarea[id*="coverLetter"]',
      'textarea[name="cover_letter"]',
      'textarea.up-textarea',
      '[data-test="cover-letter"] textarea',
      'textarea[aria-label*="Cover Letter"]',
      'textarea'
    ];

    let textarea = null;
    for (const selector of textareaSelectors) {
      textarea = document.querySelector(selector);
      if (textarea && textarea.offsetParent !== null && textarea.offsetHeight > 100) {
        console.log(`✅ Found Upwork proposal textarea with selector: ${selector}`);
        break;
      }
    }

    if (!textarea) {
      console.log('⚠️ Upwork proposal textarea not found on this page');
      console.log('💡 Navigate to the job page and click "Apply Now" first');
      return false;
    }

    // Fill the textarea
    textarea.value = proposal;
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    textarea.dispatchEvent(new Event('change', { bubbles: true }));
    // Upwork uses React, trigger their events
    const nativeInputValueSetter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
    nativeInputValueSetter.call(textarea, proposal);
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    console.log('✅ Upwork proposal text filled');

    // Try to fill bid amount for Upwork
    await autoFillUpworkBidAmount(projectData);

    // Scroll to textarea to show user
    textarea.scrollIntoView({ behavior: 'smooth', block: 'center' });

    // Highlight the filled textarea
    const originalBorder = textarea.style.border;
    textarea.style.border = '3px solid #14a800';
    textarea.style.boxShadow = '0 0 15px rgba(20, 168, 0, 0.3)';

    setTimeout(() => {
      textarea.style.border = originalBorder;
      textarea.style.boxShadow = '';
    }, 3000);

    // Add visual confirmation banner
    showAutoFillConfirmation();

    return true;
  } catch (error) {
    console.error('❌ Error auto-filling Upwork proposal:', error);
    return false;
  }
}

// Auto-fill Upwork bid amount
async function autoFillUpworkBidAmount(projectData) {
  try {
    // Calculate suggested bid
    let suggestedBid = null;
    const strategy = MY_CONFIG.defaultBidStrategy || 'smart';

    if (projectData.budget && projectData.budget.includes('$')) {
      const numbers = projectData.budget.match(/\d+/g);
      if (numbers && numbers.length > 0) {
        const minBudget = parseInt(numbers[0]);
        const maxBudget = numbers.length > 1 ? parseInt(numbers[1]) : minBudget;

        if (strategy === 'smart') {
          const estimatedHours = Math.floor((minBudget + maxBudget) / 2 / (MY_CONFIG.rate || 50));
          const adjustedRate = (MY_CONFIG.rate || 50) * (MY_CONFIG.hourlyRateMultiplier || 1.0);
          suggestedBid = Math.floor(estimatedHours * adjustedRate);
          suggestedBid = Math.max(minBudget, Math.min(suggestedBid, maxBudget));
          console.log(`💰 Smart bid for Upwork: $${suggestedBid}`);
        } else if (strategy === 'competitive') {
          suggestedBid = Math.floor(maxBudget * (MY_CONFIG.bidMargin || 0.9));
          console.log(`💰 Competitive bid for Upwork: $${suggestedBid}`);
        } else {
          suggestedBid = Math.floor((minBudget + maxBudget) / 2);
          console.log(`💰 Middle bid for Upwork: $${suggestedBid}`);
        }
      }
    }

    // Try to find Upwork bid input
    const bidSelectors = [
      'input[aria-labelledby*="hourly-rate"]',
      'input[placeholder*="rate"]',
      'input[name="hourly_rate"]',
      'input[id*="rate"]',
      '[data-test="hourly-rate"] input',
      'input[type="number"]'
    ];

    let bidInput = null;
    for (const selector of bidSelectors) {
      bidInput = document.querySelector(selector);
      if (bidInput && bidInput.offsetParent !== null && bidInput.type === 'number') {
        console.log(`✅ Found Upwork bid input with selector: ${selector}`);
        break;
      }
    }

    if (bidInput && suggestedBid) {
      // For Upwork, if it's hourly rate, use the configured rate
      const isHourlyRate = bidInput.getAttribute('aria-labelledby')?.includes('hourly') ||
        bidInput.placeholder?.toLowerCase().includes('hourly');

      if (isHourlyRate) {
        const adjustedRate = (MY_CONFIG.rate || 50) * (MY_CONFIG.hourlyRateMultiplier || 1.0);
        bidInput.value = adjustedRate;
        console.log(`✅ Upwork hourly rate filled: $${adjustedRate}/hr`);
      } else {
        bidInput.value = suggestedBid;
        console.log(`✅ Upwork bid amount filled: $${suggestedBid}`);
      }

      // Trigger React events
      const nativeInputValueSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      nativeInputValueSetter.call(bidInput, bidInput.value);
      bidInput.dispatchEvent(new Event('input', { bubbles: true }));
      bidInput.dispatchEvent(new Event('change', { bubbles: true }));

      // Highlight the field
      const originalBorder = bidInput.style.border;
      bidInput.style.border = '2px solid #14a800';
      setTimeout(() => {
        bidInput.style.border = originalBorder;
      }, 3000);
    }
  } catch (error) {
    console.error('⚠️ Could not auto-fill Upwork bid amount:', error);
  }
}

// ============================================
// AUTO-FILL FREELANCER PROPOSAL
// ============================================
async function autoFillFreelancerProposal(proposal, projectData) {
  console.log('🤖 Attempting to auto-fill Freelancer proposal...');

  try {
    // Try to find the proposal textarea
    const textareaSelectors = [
      'textarea[name="description"]',
      'textarea[placeholder*="proposal"]',
      'textarea[placeholder*="cover"]',
      'textarea[placeholder*="describe"]',
      'textarea.proposal-textarea',
      'textarea[id*="proposal"]',
      'textarea[id*="description"]',
      '#descriptionFreelancer',
      'textarea'
    ];

    let textarea = null;
    for (const selector of textareaSelectors) {
      textarea = document.querySelector(selector);
      if (textarea && textarea.offsetParent !== null) { // Check if visible
        console.log(`✅ Found proposal textarea with selector: ${selector}`);
        break;
      }
    }

    if (!textarea) {
      console.log('⚠️ Proposal textarea not found on this page');
      console.log('💡 Navigate to the project page and click "Submit a Proposal" first');
      return false;
    }

    // Fill the textarea
    textarea.value = proposal;
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    textarea.dispatchEvent(new Event('change', { bubbles: true }));
    console.log('✅ Proposal text filled');

    // Try to fill bid amount
    await autoFillBidAmount(projectData);

    // Try to fill delivery time
    await autoFillDeliveryTime();

    // Scroll to textarea to show user
    textarea.scrollIntoView({ behavior: 'smooth', block: 'center' });

    // Highlight the filled textarea
    const originalBorder = textarea.style.border;
    textarea.style.border = '3px solid #14a800';
    textarea.style.boxShadow = '0 0 15px rgba(20, 168, 0, 0.3)';

    setTimeout(() => {
      textarea.style.border = originalBorder;
      textarea.style.boxShadow = '';
    }, 3000);

    // Add visual confirmation banner
    showAutoFillConfirmation();

    return true;
  } catch (error) {
    console.error('❌ Error auto-filling proposal:', error);
    return false;
  }
}

// Auto-fill bid amount
async function autoFillBidAmount(projectData) {
  try {
    // Calculate suggested bid based on budget and strategy
    let suggestedBid = null;
    const strategy = MY_CONFIG.defaultBidStrategy || 'smart';

    if (projectData.budget && projectData.budget.includes('$')) {
      // Extract numbers from budget
      const numbers = projectData.budget.match(/\d+/g);
      if (numbers && numbers.length > 0) {
        const minBudget = parseInt(numbers[0]);
        const maxBudget = numbers.length > 1 ? parseInt(numbers[1]) : minBudget;

        // Calculate based on strategy
        if (strategy === 'smart') {
          // Smart: Estimate hours and use your rate
          const estimatedHours = Math.floor((minBudget + maxBudget) / 2 / (MY_CONFIG.rate || 50));
          const adjustedRate = (MY_CONFIG.rate || 50) * (MY_CONFIG.hourlyRateMultiplier || 1.0);
          suggestedBid = Math.floor(estimatedHours * adjustedRate);

          // Ensure it's within budget range
          suggestedBid = Math.max(minBudget, Math.min(suggestedBid, maxBudget));
          console.log(`💰 Smart bid: $${suggestedBid} (${estimatedHours}h × $${adjustedRate}/h, range: $${minBudget}-$${maxBudget})`);
        } else if (strategy === 'competitive') {
          // Competitive: Bid slightly below max
          suggestedBid = Math.floor(maxBudget * (MY_CONFIG.bidMargin || 0.9));
          console.log(`💰 Competitive bid: $${suggestedBid} (${Math.floor((MY_CONFIG.bidMargin || 0.9) * 100)}% of max: $${maxBudget})`);
        } else {
          // Middle: Simple middle of range
          suggestedBid = Math.floor((minBudget + maxBudget) / 2);
          console.log(`💰 Middle bid: $${suggestedBid} (from budget: ${projectData.budget})`);
        }
      }
    } else if (MY_CONFIG.defaultBidStrategy === 'smart') {
      // No budget specified, use default based on your rate
      suggestedBid = (MY_CONFIG.rate || 50) * (MY_CONFIG.defaultDeliveryDays || 7) * 4; // Assuming 4h/day
      console.log(`💰 Default smart bid: $${suggestedBid} (no budget specified)`);
    }

    // Try to find bid amount input
    const bidSelectors = [
      'input[name="amount"]',
      'input[name="bid"]',
      'input[placeholder*="bid"]',
      'input[placeholder*="amount"]',
      'input[id*="bid"]',
      'input[id*="amount"]',
      'input[type="number"]'
    ];

    let bidInput = null;
    for (const selector of bidSelectors) {
      bidInput = document.querySelector(selector);
      if (bidInput && bidInput.offsetParent !== null && bidInput.type === 'number') {
        console.log(`✅ Found bid input with selector: ${selector}`);
        break;
      }
    }

    if (bidInput && suggestedBid) {
      bidInput.value = suggestedBid;
      bidInput.dispatchEvent(new Event('input', { bubbles: true }));
      bidInput.dispatchEvent(new Event('change', { bubbles: true }));
      console.log(`✅ Bid amount filled: $${suggestedBid}`);

      // Highlight the field
      const originalBorder = bidInput.style.border;
      bidInput.style.border = '2px solid #14a800';
      setTimeout(() => {
        bidInput.style.border = originalBorder;
      }, 3000);
    }
  } catch (error) {
    console.error('⚠️ Could not auto-fill bid amount:', error);
  }
}

// Auto-fill delivery time
async function autoFillDeliveryTime() {
  try {
    // Try to find delivery time input/select
    const deliverySelectors = [
      'input[name="period"]',
      'input[name="delivery"]',
      'select[name="period"]',
      'select[name="delivery"]',
      'input[placeholder*="days"]',
      'input[id*="delivery"]',
      'input[id*="period"]'
    ];

    let deliveryInput = null;
    for (const selector of deliverySelectors) {
      deliveryInput = document.querySelector(selector);
      if (deliveryInput && deliveryInput.offsetParent !== null) {
        console.log(`✅ Found delivery input with selector: ${selector}`);
        break;
      }
    }

    if (deliveryInput) {
      // Use configured delivery days
      const suggestedDays = MY_CONFIG.defaultDeliveryDays || 7;

      if (deliveryInput.tagName === 'SELECT') {
        // Find option with value closest to suggested
        const options = Array.from(deliveryInput.options);
        const bestOption = options.find(opt => opt.value == suggestedDays) || options[1];
        if (bestOption) {
          deliveryInput.value = bestOption.value;
          deliveryInput.dispatchEvent(new Event('change', { bubbles: true }));
          console.log(`✅ Delivery time selected: ${bestOption.text}`);
        }
      } else if (deliveryInput.type === 'number') {
        deliveryInput.value = suggestedDays;
        deliveryInput.dispatchEvent(new Event('input', { bubbles: true }));
        deliveryInput.dispatchEvent(new Event('change', { bubbles: true }));
        console.log(`✅ Delivery time filled: ${suggestedDays} days`);
      }

      // Highlight the field
      const originalBorder = deliveryInput.style.border;
      deliveryInput.style.border = '2px solid #14a800';
      setTimeout(() => {
        deliveryInput.style.border = originalBorder;
      }, 3000);
    }
  } catch (error) {
    console.error('⚠️ Could not auto-fill delivery time:', error);
  }
}

// Show auto-fill confirmation banner
function showAutoFillConfirmation() {
  const banner = document.createElement('div');
  banner.style.cssText = `
  position: fixed;
  top: 20px;
  right: 20px;
  background: linear-gradient(135deg, #14a800 0%, #0d7500 100%);
  color: white;
  padding: 20px 25px;
  border-radius: 12px;
  box-shadow: 0 8px 24px rgba(0,0,0,0.2);
  z-index: 999999;
  font-size: 16px;
  font-weight: 600;
  animation: slideInRight 0.3s ease-out;
`;

  banner.innerHTML = `
  <style>
    @keyframes slideInRight {
      from { transform: translateX(400px); opacity: 0; }
      to { transform: translateX(0); opacity: 1; }
    }
  </style>
  <div style="display: flex; align-items: center; gap: 12px;">
    <span style="font-size: 24px;">✅</span>
    <div>
      <div style="font-size: 16px; margin-bottom: 4px;">Proposal Auto-Filled!</div>
      <div style="font-size: 13px; opacity: 0.9;">Review the details and submit when ready</div>
    </div>
  </div>
`;

  document.body.appendChild(banner);

  // Auto-dismiss after 5 seconds
  setTimeout(() => {
    banner.style.animation = 'slideInRight 0.3s ease-out reverse';
    setTimeout(() => banner.remove(), 300);
  }, 5000);
}

// Show notification for new jobs detected
function showNewJobsNotification(count, platform) {
  const platformName = platform.charAt(0).toUpperCase() + platform.slice(1);

  if (isContextValid()) {
    chrome.runtime.sendMessage({
      action: 'showNotification',
      title: `🆕 ${count} New Job${count > 1 ? 's' : ''} on ${platformName}!`,
      message: `${count} new freelance job${count > 1 ? 's have' : ' has'} been posted. Check them out!`,
      icon: 'info'
    });
  }

  console.log(`✅ Notification sent: ${count} new job(s) on ${platformName}`);
}

// Add banner at top of page for new jobs
function addNewJobsBanner(count, platform) {
  // Remove existing banner if present
  const existingBanner = document.getElementById('auto-apply-new-jobs-banner');
  if (existingBanner) {
    existingBanner.remove();
  }

  const platformName = platform.charAt(0).toUpperCase() + platform.slice(1);

  const banner = document.createElement('div');
  banner.id = 'auto-apply-new-jobs-banner';
  banner.style.cssText = `
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
  color: white;
  padding: 15px 20px;
  text-align: center;
  font-size: 16px;
  font-weight: 600;
  z-index: 999999;
  box-shadow: 0 4px 12px rgba(0,0,0,0.15);
  animation: slideDown 0.3s ease-out;
`;

  banner.innerHTML = `
  <style>
    @keyframes slideDown {
      from { transform: translateY(-100%); }
      to { transform: translateY(0); }
    }
    @keyframes pulse {
      0%, 100% { transform: scale(1); }
      50% { transform: scale(1.05); }
    }
  </style>
  <div style="display: flex; align-items: center; justify-content: center; gap: 10px;">
    <span style="animation: pulse 2s infinite;">🆕</span>
    <span>${count} New Job${count > 1 ? 's' : ''} Detected on ${platformName}!</span>
    <button id="dismissNewJobsBanner" style="
      background: rgba(255,255,255,0.2);
      border: 1px solid rgba(255,255,255,0.3);
      color: white;
      padding: 5px 15px;
      border-radius: 20px;
      cursor: pointer;
      font-size: 14px;
      margin-left: 15px;
    ">Dismiss</button>
  </div>
`;

  document.body.appendChild(banner);

  // Add dismiss functionality
  const dismissBtn = document.getElementById('dismissNewJobsBanner');
  if (dismissBtn) {
    dismissBtn.addEventListener('click', () => {
      banner.style.animation = 'slideDown 0.3s ease-out reverse';
      setTimeout(() => banner.remove(), 300);
    });
  }

  // Auto-dismiss after 10 seconds
  setTimeout(() => {
    if (banner.parentElement) {
      banner.style.animation = 'slideDown 0.3s ease-out reverse';
      setTimeout(() => banner.remove(), 300);
    }
  }, 10000);
}

// Highlight new job card with visual effect
function highlightNewJobCard(cardElement, isPrimary = false) {
  // Add pulsing border to indicate new job
  const originalBorder = cardElement.style.border;
  const originalBoxShadow = cardElement.style.boxShadow;

  if (isPrimary) {
    // Primary highlight (most recent job)
    cardElement.style.cssText += `
    border: 3px solid #667eea !important;
    box-shadow: 0 0 20px rgba(102, 126, 234, 0.5) !important;
    animation: newJobPulse 2s ease-in-out infinite;
  `;
  } else {
    // Secondary highlight
    cardElement.style.cssText += `
    border: 2px solid #14a800 !important;
    box-shadow: 0 0 15px rgba(20, 168, 0, 0.3) !important;
  `;
  }

  // Add "NEW" badge
  const existingBadge = cardElement.querySelector('.auto-apply-new-badge');
  if (!existingBadge) {
    const badge = document.createElement('div');
    badge.className = 'auto-apply-new-badge';
    badge.style.cssText = `
    position: absolute;
    top: 10px;
    right: 10px;
    background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
    color: white;
    padding: 5px 12px;
    border-radius: 20px;
    font-size: 12px;
    font-weight: 700;
    z-index: 10;
    box-shadow: 0 2px 8px rgba(0,0,0,0.2);
    animation: pulse 2s infinite;
  `;
    badge.textContent = '🆕 NEW';

    // Make card position relative if not already
    const position = window.getComputedStyle(cardElement).position;
    if (position === 'static') {
      cardElement.style.position = 'relative';
    }

    cardElement.appendChild(badge);
  }

  // Add CSS animation if not exists
  if (!document.getElementById('auto-apply-animations')) {
    const style = document.createElement('style');
    style.id = 'auto-apply-animations';
    style.textContent = `
    @keyframes newJobPulse {
      0%, 100% { 
        box-shadow: 0 0 20px rgba(102, 126, 234, 0.5);
      }
      50% { 
        box-shadow: 0 0 30px rgba(102, 126, 234, 0.8);
      }
    }
    @keyframes pulse {
      0%, 100% { transform: scale(1); }
      50% { transform: scale(1.05); }
    }
  `;
    document.head.appendChild(style);
  }
}

// DEBUG HELPER: Test extraction on a specific card (run in console)
window.testFreelancerExtraction = function (cardElement = null) {
  const card = cardElement || document.querySelector('.ProjectCard');
  if (!card) {
    console.error('❌ No card found. Try: testFreelancerExtraction(document.querySelector(".ProjectCard"))');
    return;
  }
  console.log('🧪 Testing extraction on card:', card);
  const result = extractFreelancerProjectData(card);
  console.log('📦 Extraction result:', result);
  return result;
};

// DEBUG HELPER: Test all cards
window.testAllFreelancerCards = function () {
  const cards = document.querySelectorAll('.ProjectCard');
  console.log(`🧪 Testing extraction on ${cards.length} cards...`);
  cards.forEach((card, index) => {
    console.log(`\n--- Card ${index + 1} ---`);
    const result = extractFreelancerProjectData(card);
    if (result) {
      console.log(`✅ Success: "${result.title}"`);
    } else {
      console.log('❌ Failed to extract');
    }
  });
};

console.log('🎉 Auto-Apply Extension initialized!');
console.log('🛡️ SAFETY MODE: Active with anti-detection features');
console.log('🔧 DEBUG: Run testFreelancerExtraction() or testAllFreelancerCards() in console to test');
