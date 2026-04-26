// ============================================
// GENERATE PROPOSAL FROM URL - Main Script
// ============================================

// DOM Elements
const jobUrlInput = document.getElementById('jobUrl');
const generateBtn = document.getElementById('generateBtn');
const clearBtn = document.getElementById('clearBtn');
const btnText = document.getElementById('btnText');
const btnSpinner = document.getElementById('btnSpinner');
const statusMessage = document.getElementById('statusMessage');
const resultContainer = document.getElementById('resultContainer');
const jobDetails = document.getElementById('jobDetails');
const proposalText = document.getElementById('proposalText');
const copyBtn = document.getElementById('copyBtn');
const openJobBtn = document.getElementById('openJobBtn');
const scoreBadge = document.getElementById('scoreBadge');

let currentJobData = null;
let currentJobUrl = null;

// Load user settings
chrome.storage.local.get(['userSettings'], (data) => {
  if (data.userSettings) {
    Object.assign(MY_CONFIG, data.userSettings);
    console.log('✅ User settings loaded');
  }
});

// Event Listeners
generateBtn.addEventListener('click', handleGenerate);
clearBtn.addEventListener('click', handleClear);
copyBtn.addEventListener('click', handleCopy);
openJobBtn.addEventListener('click', handleOpenJob);

jobUrlInput.addEventListener('keypress', (e) => {
  if (e.key === 'Enter') {
    handleGenerate();
  }
});

// ============================================
// Main Generate Handler
// ============================================
async function handleGenerate() {
  let url = jobUrlInput.value.trim();

  if (!url) {
    showStatus('Please enter a job URL', 'error');
    return;
  }

  // Ensure URL has protocol (http:// or https://)
  if (!/^https?:\/\//i.test(url)) {
    url = 'https://' + url;
    // Update the input field to show the corrected URL
    jobUrlInput.value = url;
  }

  // Validate URL
  if (!isValidUpworkUrl(url)) {
    showStatus('Invalid Upwork job URL. Please use format: https://www.upwork.com/jobs/~...', 'error');
    return;
  }

  // Check if AI is configured
  if (!MY_CONFIG.aiApiKey || MY_CONFIG.aiApiKey === 'your-api-key-here') {
    showStatus('⚠️ AI API key not configured. Please go to Settings to add your API key.', 'error');
    setTimeout(() => {
      chrome.tabs.create({ url: chrome.runtime.getURL('settings.html') });
    }, 2000);
    return;
  }

  setLoading(true);
  showStatus('🔍 Fetching job details from URL...', 'loading');
  resultContainer.classList.remove('show');

  try {
    // Step 1: Fetch and extract job data
    currentJobUrl = url;
    currentJobData = await fetchJobDataFromUrl(url);

    if (!currentJobData) {
      throw new Error('Could not extract job details from the URL');
    }

    showStatus('🤖 Analyzing job and generating proposal with AI...', 'loading');

    // Step 2: Score the project
    const score = await scoreProject(currentJobData);

    if (!score) {
      throw new Error('Failed to score the project');
    }

    console.log(`✅ Project scored: ${score.score}/100 - ${score.reason}`);

    // Step 3: Generate proposal
    const proposal = await generateProposal(currentJobData);

    if (!proposal) {
      throw new Error('Failed to generate proposal');
    }

    // Display results
    displayResults(currentJobData, proposal, score);
    showStatus(`✅ Successfully generated proposal! (Score: ${score.score}/100)`, 'success');

  } catch (error) {
    console.error('Error generating proposal:', error);
    showStatus(`❌ Error: ${error.message}`, 'error');
  } finally {
    setLoading(false);
  }
}

// ============================================
// Fetch Job Data from URL
// ============================================
async function fetchJobDataFromUrl(url) {
  let tab = null;
  let listener = null;

  try {
    // Instead of fetching directly (which causes 403), we'll open the page
    // and use a content script to extract data
    console.log('🔍 Opening job page to extract data...');

    // Create tab with the job URL
    tab = await chrome.tabs.create({ url: url, active: false });

    // Wait for page to load with proper cleanup
    await new Promise((resolve, reject) => {
      let timeoutId;

      listener = (tabId, changeInfo) => {
        if (tabId === tab.id && changeInfo.status === 'complete') {
          clearTimeout(timeoutId);
          chrome.tabs.onUpdated.removeListener(listener);
          listener = null;
          resolve();
        }
      };

      chrome.tabs.onUpdated.addListener(listener);

      // Timeout after 10 seconds
      timeoutId = setTimeout(() => {
        if (listener) {
          chrome.tabs.onUpdated.removeListener(listener);
          listener = null;
        }
        resolve(); // Continue anyway
      }, 10000);
    });

    // Small delay to ensure page is fully loaded
    await sleep(1000);

    // Inject script to extract job data
    console.log('📊 Extracting job data from page...');
    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: extractJobDataFromPage,
      args: [url]
    });

    if (!results || !results[0] || !results[0].result) {
      throw new Error('Could not extract job data from page');
    }

    const jobData = results[0].result;

    // Check if extraction returned an error
    if (jobData.error) {
      throw new Error(jobData.message || 'Failed to extract job data');
    }

    console.log('✅ Job data extracted:', jobData);

    return jobData;
  } catch (error) {
    console.error('Error fetching job data:', error);
    throw error;
  } finally {
    // Always clean up: remove listener and close tab
    if (listener) {
      try {
        chrome.tabs.onUpdated.removeListener(listener);
      } catch (e) {
        console.log('Listener already removed');
      }
    }

    if (tab && tab.id) {
      try {
        await chrome.tabs.remove(tab.id);
        console.log('✅ Background tab closed');
      } catch (e) {
        console.log('Tab already closed or removed');
      }
    }
  }
}

// Helper sleep function
function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// ============================================
// Extract Job Data from Page (runs in page context)
// ============================================
function extractJobDataFromPage(url) {
  const doc = document;
  try {
    // Extract title
    const titleSelectors = [
      'h2[class*="job-title"]',
      'h4[class*="job-title"]',
      '[data-test="job-title"]',
      '.up-card-section h2',
      '.job-details-title',
      'h2.m-0'
    ];

    let title = '';
    for (const selector of titleSelectors) {
      const el = doc.querySelector(selector);
      if (el && el.textContent.trim()) {
        title = el.textContent.trim();
        break;
      }
    }

    // Extract description
    const descSelectors = [
      '[data-test="description"]',
      '.job-description',
      '.description',
      '[class*="job-description"]',
      '.break'
    ];

    let description = '';
    for (const selector of descSelectors) {
      const el = doc.querySelector(selector);
      if (el && el.textContent.trim().length > 100) {
        description = el.textContent.trim();
        break;
      }
    }

    // Extract budget
    const budgetSelectors = [
      '[data-test="budget"]',
      '.job-budget',
      '[class*="budget"]',
      'strong[class*="budget"]'
    ];

    let budget = 'Not specified';
    for (const selector of budgetSelectors) {
      const el = doc.querySelector(selector);
      if (el && el.textContent.includes('$')) {
        budget = el.textContent.trim();
        break;
      }
    }

    // Try to find budget in text
    if (budget === 'Not specified') {
      const bodyText = doc.body.textContent;
      const budgetMatch = bodyText.match(/\$[\d,]+(?:\.\d{2})?/);
      if (budgetMatch) {
        budget = budgetMatch[0];
      }
    }

    // Extract skills
    const skillsSelectors = [
      '[data-test="skills-list"] a',
      '.up-skill-badge',
      '[class*="skill"] a',
      '[data-test="token"]',
      '.air3-token'
    ];

    let skills = [];
    for (const selector of skillsSelectors) {
      const skillsElements = doc.querySelectorAll(selector);
      if (skillsElements.length > 0) {
        skills = Array.from(skillsElements)
          .map(el => el.textContent.trim())
          .filter(Boolean);
        break;
      }
    }

    // Extract proposal count
    let proposalCount = 0;
    const proposalText = doc.body.textContent;
    const proposalMatch = proposalText.match(/(\d+)\s*(?:to\s*\d+\s*)?proposals?/i);
    if (proposalMatch) {
      proposalCount = parseInt(proposalMatch[1]);
    }

    // Extract job ID from URL
    const jobIdMatch = url.match(/~([0-9a-f]+)/i);
    const id = jobIdMatch ? `upwork-${jobIdMatch[1]}` : url;

    console.log('📊 Extracted job data:', { title, descriptionLength: description.length, budget, skillsCount: skills.length });

    // Return the data (this will be serialized and sent back)
    return {
      id,
      title: title || 'Untitled Project',
      description: description || 'No description available',
      budget,
      skills,
      platform: 'upwork',
      url,
      proposalCount,
      paymentVerified: true, // Assume verified for URL-based extraction
      clientRating: 5, // Default
      country: 'Unknown'
    };
  } catch (error) {
    console.error('Error extracting job data from page:', error);
    // Return error object
    return {
      error: true,
      message: error.message || 'Failed to extract job data'
    };
  }
}

// ============================================
// AI Functions (from content.js)
// ============================================
async function scoreProject(projectData) {
  console.log('🎯 Asking AI to score project...');

  const prompt = `You are helping me decide if I should apply to this freelance project.

MY PROFILE:
- Skills: ${MY_CONFIG.skills.join(', ')}
- Experience: ${MY_CONFIG.experience}
- Rate: $${MY_CONFIG.rate}/hour

PROJECT:
- Title: ${projectData.title}
- Description: ${projectData.description}
- Budget: ${projectData.budget}
- Skills needed: ${projectData.skills.join(', ')}

Score this project from 0-100 based on:
1. Do my skills match? (50 points)
2. Is the budget reasonable? (30 points)
3. Does it sound like a quality project? (20 points)

CRITICAL: Respond with ONLY a valid JSON object, no extra text before or after:
{"score": 85, "reason": "Great match! Your skills align well..."}`;

  try {
    const response = await callAI(prompt);
    console.log('📊 AI Response received, length:', response.length);

    // Remove markdown code blocks if present (```json ... ```)
    let cleanedResponse = response.trim();

    // Remove markdown code fences
    if (cleanedResponse.startsWith('```')) {
      cleanedResponse = cleanedResponse.replace(/^```(?:json|JSON)?\s*\n?/i, '').replace(/\n?```\s*$/, '');
    }

    // Remove any leading/trailing whitespace again
    cleanedResponse = cleanedResponse.trim();

    // Try to find JSON object in the response
    let jsonString = cleanedResponse;

    // If response doesn't start with {, try to find the first { and last }
    if (!jsonString.startsWith('{')) {
      const firstBrace = jsonString.indexOf('{');
      const lastBrace = jsonString.lastIndexOf('}');

      if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
        jsonString = jsonString.substring(firstBrace, lastBrace + 1);
      }
    }

    console.log('🔍 Attempting to parse JSON:', jsonString.substring(0, 100) + '...');

    const parsed = JSON.parse(jsonString);

    // Validate the parsed object has required fields
    if (typeof parsed.score !== 'number' || typeof parsed.reason !== 'string') {
      throw new Error('Invalid response structure');
    }

    // Ensure score is within valid range
    parsed.score = Math.max(0, Math.min(100, parsed.score));

    console.log(`✅ Successfully parsed score: ${parsed.score}/100`);
    return parsed;

  } catch (e) {
    console.warn('⚠️ AI scoring failed:', e.message);

    // Return a fallback score instead of throwing
    console.warn('⚠️ Using basic heuristic score as fallback');
    return {
      score: 65,
      reason: 'AI scoring unavailable - using default score based on skills match. Ensure API is properly configured.'
    };
  }
}

async function generateProposal(projectData) {
  // Check if user has a custom template configured
  if (MY_CONFIG.proposalTemplate && MY_CONFIG.proposalTemplate.trim().length > 0) {
    console.log('✅ Using custom proposal template...');
    return MY_CONFIG.proposalTemplate.trim();
  }

  console.log('📝 Generating short, eye-catching proposal with AI...');

  // Include all portfolio links for any type of project
  let additionalLinksLine = `\n🚀 Portfolio Projects:\n[LINK 1]\n[LINK 2]\n[LINK 3]`;
  console.log('🎯 Including portfolio project links for this proposal.');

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
Title: ${MY_CONFIG.title || 'Full Stack Developer'}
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
    const response = await callAI(prompt);
    return response.trim();
  } catch (error) {
    console.warn('⚠️ AI proposal generation failed:', error.message);
    console.warn('⚠️ Using fallback proposal template');

    // Return a basic fallback proposal
    let fallback = '🎯 Hi! I can help with this project.\n\n';

    if (MY_CONFIG.skills && MY_CONFIG.skills.length > 0) {
      fallback += '✓ My Expertise:\n';
      MY_CONFIG.skills.slice(0, 5).forEach(skill => {
        fallback += `• ${skill}\n`;
      });
      fallback += '\n';
    }

    fallback += '✓ Professional delivery\n';
    fallback += '✓ Clear communication\n';
    fallback += '✓ On-time completion\n\n';

    if (MY_CONFIG.portfolioLink) {
      fallback += `I have already Completed projects website: ${MY_CONFIG.portfolioLink}\n`;
    }

    if (MY_CONFIG.loomVideoLink) {
      fallback += `Video: ${MY_CONFIG.loomVideoLink}\n`;
    }

    return fallback;
  }
}

async function callAI(prompt, retries = 2) {
  // Return empty string if no config
  if (!MY_CONFIG.aiApiKey) {
    throw new Error('AI API Key not configured');
  }

  try {
    const isGemini = MY_CONFIG.aiEndpoint.includes('generativelanguage.googleapis.com');
    const isAnthropic = MY_CONFIG.aiEndpoint.includes('anthropic');

    let headers = {
      'Content-Type': 'application/json'
    };

    let requestBody;
    let endpoint = MY_CONFIG.aiEndpoint.trim();

    // Fix common URL mistakes where users copy-paste 'api/v1' for openai
    endpoint = endpoint.replace('api.openai.com/api/v1', 'api.openai.com/v1');

    if (isGemini) {
      // Gemini API format
      let baseUrl = endpoint.split('/models')[0];
      endpoint = `${baseUrl}/models/${MY_CONFIG.aiModel}:generateContent?key=${MY_CONFIG.aiApiKey}`;

      requestBody = {
        contents: [{
          parts: [{
            text: prompt
          }]
        }],
        generationConfig: {
          temperature: 0.7,
          maxOutputTokens: 2048  // Increased for better responses
        }
      };
    } else if (isAnthropic) {
      // Anthropic API format
      headers['x-api-key'] = MY_CONFIG.aiApiKey;
      headers['anthropic-version'] = '2023-06-01';

      requestBody = {
        model: MY_CONFIG.aiModel,
        max_tokens: 2048,  // Increased for better responses
        messages: [{
          role: 'user',
          content: prompt
        }]
      };
    } else {
      // OpenAI/OpenRouter API format
      headers['Authorization'] = `Bearer ${MY_CONFIG.aiApiKey}`;
      // Add OpenRouter specific headers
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
        temperature: 0.7,
        max_tokens: 2048  // Increased for better responses
      };
    }

    console.log('🤖 Calling AI API:', endpoint.split('?')[0]);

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
          return reject(new Error(res ? res.error : 'Unknown error from background fetch'));
        }
        resolve(res.data);
      });
    });
    console.log('✅ AI API response received');

    // Extract response based on API type
    let aiResponse;

    if (isGemini) {
      if (!data.candidates || !data.candidates[0] || !data.candidates[0].content) {
        console.error('Invalid Gemini response structure:', data);
        throw new Error('Invalid response from Gemini API');
      }
      aiResponse = data.candidates[0].content.parts[0].text;
    } else if (isAnthropic) {
      if (!data.content || !data.content[0] || !data.content[0].text) {
        console.error('Invalid Anthropic response structure:', data);
        throw new Error('Invalid response from Anthropic API');
      }
      aiResponse = data.content[0].text;
    } else {
      if (!data.choices || !data.choices[0] || !data.choices[0].message) {
        console.error('Invalid OpenAI/OpenRouter response structure:', data);
        throw new Error('Invalid response from AI API');
      }
      aiResponse = data.choices[0].message.content;
    }

    if (!aiResponse || aiResponse.trim().length === 0) {
      console.warn('⚠️ AI API returned empty response, checking finish_reason...');

      // Check for content_filter or other finish reasons
      if (data.choices && data.choices[0]) {
        const finishReason = data.choices[0].finish_reason || data.choices[0].native_finish_reason;
        if (finishReason === 'content_filter') {
          console.warn('⚠️ Response filtered by content policy');
        } else if (finishReason === 'length') {
          console.warn('⚠️ Response truncated by token limit');
        }
      }

      throw new Error('AI returned empty response');
    }

    console.log('📝 AI response length:', aiResponse.length, 'characters');
    return aiResponse;

  } catch (error) {
    if (retries > 0 && (error.message.includes('429') || error.message.includes('503') || error.message.includes('502') || error.message.includes('500') || error.message.includes('Failed to fetch'))) {
      console.warn(`🔄 AI API failed (${error.message}). Retrying in 2 seconds... (${retries} retries left)`);
      await new Promise(r => setTimeout(r, 2000));
      return callAI(prompt, retries - 1);
    }

    console.error('❌ AI API Error:', error);

    // Provide more helpful error messages
    if (error.message.includes('Failed to fetch')) {
      throw new Error('Network error: Could not connect to AI API. Check your internet connection.');
    } else if (error.message.includes('401') || error.message.includes('403')) {
      throw new Error('Authentication error: Invalid API key. Please check your settings.');
    } else if (error.message.includes('429')) {
      throw new Error('Rate limit exceeded: Too many requests. Please wait a moment and try again.');
    } else if (error.message.includes('500') || error.message.includes('502') || error.message.includes('503')) {
      throw new Error('AI service temporarily unavailable. Please try again in a moment.');
    }

    throw error;
  }
}

// ============================================
// Display Results
// ============================================
function displayResults(jobData, proposal, score) {
  // Display job details
  jobDetails.innerHTML = `
    <h3>📋 ${jobData.title}</h3>
    <p><strong>Budget:</strong> ${jobData.budget}</p>
    <p><strong>Skills:</strong> ${jobData.skills.join(', ') || 'Not specified'}</p>
    <p><strong>Proposals:</strong> ${jobData.proposalCount || 'Unknown'}</p>
    <p><strong>Description:</strong> ${jobData.description.substring(0, 200)}${jobData.description.length > 200 ? '...' : ''}</p>
  `;

  // Display score badge
  const scoreColor = score.score >= 70 ? '#9ae6b4' : score.score >= 50 ? '#fbd38d' : '#feb2b2';
  const scoreTextColor = score.score >= 70 ? '#22543d' : score.score >= 50 ? '#7c2d12' : '#742a2a';
  scoreBadge.innerHTML = `
    <span class="score-badge" style="background: ${scoreColor}; color: ${scoreTextColor};">
      ${score.score >= 70 ? '🌟' : score.score >= 50 ? '⭐' : '📊'} ${score.score}/100
    </span>
  `;
  scoreBadge.title = score.reason;

  // Display proposal
  proposalText.value = proposal;

  // Show open job button
  openJobBtn.style.display = 'flex';

  // Show result container
  resultContainer.classList.add('show');
}

// ============================================
// Helper Functions
// ============================================
function isValidUpworkUrl(url) {
  return url.includes('upwork.com/jobs/') && url.includes('~');
}

function setLoading(loading) {
  generateBtn.disabled = loading;
  jobUrlInput.disabled = loading;

  if (loading) {
    btnText.style.display = 'none';
    btnSpinner.style.display = 'inline-block';
  } else {
    btnText.style.display = 'inline';
    btnSpinner.style.display = 'none';
  }
}

function showStatus(message, type) {
  statusMessage.textContent = message;
  statusMessage.className = `status-message show ${type}`;

  if (type === 'error') {
    setTimeout(() => {
      statusMessage.classList.remove('show');
    }, 5000);
  }
}

function handleClear() {
  jobUrlInput.value = '';
  proposalText.value = '';
  resultContainer.classList.remove('show');
  statusMessage.classList.remove('show');
  currentJobData = null;
  currentJobUrl = null;
  jobUrlInput.focus();
}

async function handleCopy() {
  // First, ensure the window/document is focused
  window.focus();
  proposalText.focus();

  try {
    // Try modern clipboard API first
    await navigator.clipboard.writeText(proposalText.value);
    showCopySuccess();
  } catch (error) {
    console.log('Clipboard API failed, trying fallback method...');

    // Fallback: Use the old-school selection method
    try {
      proposalText.select();
      proposalText.setSelectionRange(0, proposalText.value.length);
      const successful = document.execCommand('copy');

      if (successful) {
        showCopySuccess();
      } else {
        throw new Error('execCommand failed');
      }
    } catch (fallbackError) {
      console.error('Both copy methods failed:', fallbackError);

      // Last resort: Show manual copy instructions
      proposalText.select();
      showStatus('⚠️ Please press Ctrl+C (or Cmd+C) to copy the proposal', 'error');
    }
  }
}

function showCopySuccess() {
  const originalText = copyBtn.textContent;
  copyBtn.textContent = '✅ Copied!';
  copyBtn.style.background = '#9ae6b4';
  copyBtn.style.color = '#22543d';

  setTimeout(() => {
    copyBtn.textContent = originalText;
    copyBtn.style.background = '';
    copyBtn.style.color = '';
  }, 2000);
}

function handleOpenJob() {
  if (currentJobUrl) {
    chrome.tabs.create({ url: currentJobUrl });
  }
}

console.log('✅ Generate Proposal from URL page loaded');
