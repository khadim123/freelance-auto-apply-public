// ============================================
// YOUR PERSONAL CONFIGURATION
// Edit this file with your information
// ============================================

const MY_CONFIG = {
  // ===== YOUR PROFILE =====
  name: "[YOUR NAME]",
  title: "[YOUR TITLE]",

  skills: [
    // Add your skills here
    "Full-Stack Development",
    "AI Application Development",
    "JavaScript",
    "React",
    "Node.js"
  ],

  experience: `[YOUR EXPERIENCE SUMMARY]`,

  rate: 0, // Your hourly rate in USD

  portfolio: [
    "Project 1 description",
    "Project 2 description"
  ],

  // Portfolio link to include in proposals
  portfolioLink: "",

  // Intro video link to include in proposals
  loomVideoLink: "",

  // Quick proposal template (optional)
  proposalTemplate: "",

  // ===== AI CONFIGURATION =====
  // If using Claude/Anthropic API
  // aiApiKey: "your-api-key-here",
  // aiEndpoint: "https://api.anthropic.com/v1/messages",
  // aiModel: "claude-sonnet-4-20250514",

  // Or if using OpenAI
  // aiApiKey: "your-openai-key",
  // aiEndpoint: "https://api.openai.com/v1/chat/completions",
  // aiModel: "gpt-4",

  // Or if using Google Gemini AI (FREE!)
  // aiApiKey: "your-api-key-here",
  // aiEndpoint: "https://generativelanguage.googleapis.com/v1beta/models/gemini-pro:generateContent",
  // aiModel: "gemini-2.0-flash",

  aiApiKey: "your-api-key-here",
  aiEndpoint: "https://openrouter.ai/api/v1/chat/completions",
  aiModel: "openai/gpt-4o-mini", 

  // ===== FILTERS =====
  minBudget: 10,
  maxBudget: 5000,
  minScore: 70, // Only apply if AI scores project 70% or higher
  maxProposals: 15, // Only apply if job has less than this many proposals
  minClientRating: 4.5, // 0-5 stars
  verifiedPaymentOnly: true, // Only bid on verified clients

  preferredCountries: [],
  excludeCountries: [],

  excludeKeywords: [
    "adult",
    "gambling",
    "crypto"
  ],

  // ===== PLATFORMS =====
  platforms: {
    upwork: true,
    freelancer: false,
    guru: false
  },

  // ===== AUTO-FILL SETTINGS =====
  defaultBidStrategy: 'smart', // 'smart', 'middle', 'competitive'
  defaultDeliveryDays: 7,
  bidMargin: 0.9,
  hourlyRateMultiplier: 1.0,

  // ===== AUTO-OPEN & AUTO-FILL =====
  autoOpenMatchedJobs: true,
  autoFillOnOpen: false,  // Changed to false - only generate proposal, don't auto-fill
  autoOpenDelay: 2000,

  // ===== JOB DETECTION & FILTERING =====
  autoReloadEnabled: false,
  autoReloadInterval: 5,
  liveModeInterval: 15000, // Check every 15 seconds in "Live Mode"

  // ===== BEHAVIOR (ACCOUNT SAFETY FIRST!) =====
  autoSubmit: false, // Set to true for fully automatic bidding like a bot

  notifyOnApply: true,
  playSoundOnMatch: true,

  // ===== RATE LIMITING (EXTREMELY IMPORTANT FOR ACCOUNT SAFETY!) =====
  maxApplicationsPerHour: 2,
  maxApplicationsPerDay: 10,

  // ===== ANTI-DETECTION FEATURES =====
  randomDelay: true,
  minDelayMinutes: 5,
  maxDelayMinutes: 15,
  humanLikePatterns: true,

  // ===== SAFETY COOLDOWN PERIODS =====
  cooldownAfterApplication: 15,
  dailyCooldownHours: 2,

  // ===== STORAGE =====
  storageKey: "myAutoApplyData"
};

// Don't edit below this line
if (typeof module !== 'undefined' && module.exports) {
  module.exports = MY_CONFIG;
}