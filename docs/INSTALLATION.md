# 🚀 Installation Guide - Freelance Auto-Apply Extension

## ✅ Extension is Ready!

All required files have been created and the extension is ready to install.

## 📋 Pre-Installation Checklist

Before installing, you **MUST** configure your settings:

### 1. Edit `config.js` File

Open `config.js` and update with your information:

```javascript
const MY_CONFIG = {
  // ===== YOUR PROFILE =====
  name: "Your Name",              // ← Change this
  title: "Full Stack Developer",  // ← Change this
  
  skills: [
    "JavaScript",
    "React",
    // ← Add your actual skills
  ],
  
  experience: `Your experience description...`,  // ← Update this
  
  rate: 50,  // ← Your hourly rate in USD
  
  // ===== AI CONFIGURATION (CRITICAL!) =====
  aiApiKey: "your-api-key-here",  // ← ADD YOUR API KEY!
  aiEndpoint: "https://api.anthropic.com/v1/messages",
  aiModel: "claude-sonnet-4-20250514",
  
  // Or for OpenAI:
  // aiApiKey: "sk-your-openai-key",
  // aiEndpoint: "https://api.openai.com/v1/chat/completions",
  // aiModel: "gpt-4",
  
  // ===== BEHAVIOR =====
  autoSubmit: false,  // RECOMMENDED: Keep false for manual review
  maxApplicationsPerHour: 3,
  maxApplicationsPerDay: 10,
};
```

**⚠️ IMPORTANT:** Without a valid API key, the extension won't work!

## 🔧 Installation Steps

### Step 1: Load Extension in Chrome

1. Open Chrome and go to: `chrome://extensions/`
2. Enable **"Developer mode"** (toggle in top-right corner)
3. Click **"Load unpacked"**
4. Select the folder containing this extension
5. The extension should now appear in your extensions list

### Step 2: Verify Installation

You should see:
- ✅ Extension icon in Chrome toolbar (purple gradient with robot face)
- ✅ No errors in the extensions page
- ✅ Extension shows as "Freelance Auto-Apply Assistant v1.0.0"

### Step 3: Test the Extension

1. Click the extension icon in toolbar
2. You should see a popup with:
   - Toggle switch (OFF by default)
   - Stats showing 0 applications
   - "View All Applications" button
   - "Settings" button

3. Click "View All Applications"
   - Opens dashboard page
   - Shows "No Applications Yet" message

## 🎯 How to Use

### First-Time Setup

1. **Configure `config.js`** with your profile and API key
2. **Reload the extension** after config changes:
   - Go to `chrome://extensions/`
   - Click the refresh icon on your extension

### Daily Usage

1. **Enable Auto-Apply:**
   - Click extension icon
   - Toggle the switch to ON
   - Status changes to "🟢 Active - Monitoring projects"

2. **Visit Freelance Platforms:**
   - Go to Upwork job search: `https://www.upwork.com/nx/search/jobs/`
   - Or Freelancer: `https://www.freelancer.com/jobs/`
   - Or Guru: `https://www.guru.com/d/jobs/`

3. **Watch It Work:**
   - Extension will scan job listings automatically
   - Projects are scored by AI (0-100)
   - If score ≥ minScore (default 70), AI generates proposal
   - In **manual mode** (recommended): Popup shows proposal for you to review
   - Click "Copy Proposal" and paste into application form

4. **Track Applications:**
   - Click "View All Applications" to see dashboard
   - Shows all applications with stats and proposals

## ⚙️ Configuration Options

### Safety Settings (Recommended for Beginners)

```javascript
autoSubmit: false,              // Manual review mode
maxApplicationsPerHour: 3,      // Conservative limit
maxApplicationsPerDay: 10,      // Safe daily limit
minScore: 70,                   // Only apply to good matches
```

### Advanced Settings (Use with Caution)

```javascript
autoSubmit: true,               // Fully automatic (risky!)
maxApplicationsPerHour: 5,      // Aggressive
maxApplicationsPerDay: 20,      // High volume
minScore: 60,                   // Lower standards
```

## 🔍 Troubleshooting

### Extension doesn't appear after loading
- Check for errors in `chrome://extensions/`
- Make sure all files are present (see file list below)
- Try reloading the extension

### "No job cards found" message in console
- Make sure you're on the jobs feed page, not individual job page
- Platform HTML structure may have changed (selectors need updating)
- Open browser console (F12) to see detailed logs

### AI not generating proposals
- Check API key is correct in `config.js`
- Verify you have API credits/quota
- Check browser console for API errors
- Test API key separately using curl or Postman

### Extension not monitoring automatically
- Make sure toggle is ON (check popup)
- Reload the page after enabling
- Check browser console for errors

## 📁 Required Files Checklist

All files are present and ready:

```
✅ manifest.json (1,306 bytes)
✅ popup.html (5,699 bytes)
✅ popup.js (4,149 bytes)
✅ applications.html (9,083 bytes)
✅ applications.js (10,317 bytes)
✅ background.js (5,396 bytes)
✅ content.js (21,303 bytes)
✅ config.js (2,150 bytes)
✅ icons/icon16.png (541 bytes)
✅ icons/icon48.png (1,308 bytes)
✅ icons/icon128.png (2,859 bytes)
```

## 💰 API Costs

**Anthropic Claude (Recommended):**
- Sonnet 4: ~$3 per 1M input tokens, ~$15 per 1M output tokens
- Average cost per application: $0.005-0.01 (half a cent)
- 10 applications/day = ~$0.05-0.10/day

**OpenAI GPT-4:**
- Slightly more expensive
- Similar quality results

**Budget planning:**
- 100 applications = ~$0.50-1.00
- One successful job easily pays for thousands of applications

## 🛡️ Safety Tips

1. **Start with manual mode** (`autoSubmit: false`)
2. **Use conservative rate limits**
3. **Review AI proposals** before submitting
4. **Monitor application quality** in dashboard
5. **Respect platform terms of service**
6. **Don't spam** - quality over quantity!

## 📊 Monitoring Your Usage

- Check dashboard daily: Click "View All Applications"
- Review proposal quality and scores
- Adjust `minScore` if getting too many/few applications
- Monitor API costs in your AI provider dashboard

## 🎓 Next Steps

1. **Install** the extension
2. **Configure** `config.js` with your info
3. **Test** on a few jobs manually
4. **Monitor** results in dashboard
5. **Adjust** settings based on performance
6. **Scale up** once comfortable

## 🆘 Getting Help

If you encounter issues:

1. Check browser console (F12) for error messages
2. Verify `config.js` settings
3. Test API key independently
4. Check that you're on the correct platform pages
5. Try disabling and re-enabling the extension

---

**Good luck with your freelance applications! 🚀**
