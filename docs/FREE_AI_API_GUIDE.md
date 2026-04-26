# 🆓 Free AI API Keys Guide

## Best Free Options for This Extension

### 🥇 Option 1: OpenRouter (RECOMMENDED - Easiest & Best)

**Why OpenRouter is Best for You:**
- ✅ $5 FREE credits when you sign up
- ✅ Access to MULTIPLE AI models (Claude, GPT-4, Llama, etc.)
- ✅ No credit card required initially
- ✅ Pay-as-you-go after free credits
- ✅ Very cheap: $0.001-0.01 per application

**How to Get It:**

1. **Sign Up:**
   - Go to: https://openrouter.ai/
   - Click "Sign In" → "Sign up with Google/GitHub/Email"
   - Complete registration

2. **Get Your API Key:**
   - After login, go to: https://openrouter.ai/keys
   - Click "Create Key"
   - Give it a name: "Freelance Auto Apply"
   - Copy the API key (starts with `sk-or-v1-...`)

3. **Configure Extension:**
   ```javascript
   // In config.js, use these settings:
   aiApiKey: "sk-or-v1-YOUR-KEY-HERE",
   aiEndpoint: "https://openrouter.ai/api/v1/chat/completions",
   aiModel: "anthropic/claude-3.5-sonnet",  // Best quality/price
   // Or use: "openai/gpt-4o-mini" for cheaper option
   ```

4. **Cost Estimate with $5 Free Credits:**
   - ~500-1000 applications before you need to add funds
   - After that: $0.001-0.01 per application

---

### 🥈 Option 2: Google AI Studio (Gemini) - FREE Forever

**Why Gemini is Great:**
- ✅ Completely FREE (generous quota)
- ✅ 60 requests per minute (more than enough)
- ✅ No credit card required
- ✅ Quality comparable to GPT-4

**How to Get It:**

1. **Sign Up:**
   - Go to: https://aistudio.google.com/
   - Sign in with your Google account
   - Accept terms of service

2. **Get Your API Key:**
   - Click "Get API Key" button
   - Click "Create API Key"
   - Copy the key (starts with `AIza...`)

3. **Configure Extension:**
   ```javascript
   // In config.js:
   aiApiKey: "AIzaSy-YOUR-KEY-HERE",
   aiEndpoint: "https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent",
   aiModel: "gemini-1.5-flash",  // Fast and free
   ```

4. **Note:** You'll need to modify the API call in content.js slightly (I can help with this)

5. **Cost:**
   - **100% FREE** up to 1,500 requests per day
   - Perfect for this extension!

---

### 🥉 Option 3: Anthropic Claude (Free Trial)

**Why Claude:**
- ✅ Best quality proposals (most human-like)
- ✅ $5 FREE credits on signup
- ✅ ~500-1000 free applications

**How to Get It:**

1. **Sign Up:**
   - Go to: https://console.anthropic.com/
   - Click "Sign Up"
   - Enter email and create password

2. **Get Your API Key:**
   - Go to: https://console.anthropic.com/settings/keys
   - Click "Create Key"
   - Copy the key (starts with `sk-ant-...`)

3. **Configure Extension:**
   ```javascript
   // In config.js (already configured for Claude):
   aiApiKey: "sk-ant-YOUR-KEY-HERE",
   aiEndpoint: "https://api.anthropic.com/v1/messages",
   aiModel: "claude-sonnet-4-20250514",
   ```

4. **Cost After Free Credits:**
   - Claude Sonnet: ~$0.005-0.01 per application
   - Still very cheap!

---

### 🥉 Option 4: OpenAI (GPT-4) - $5 Free Trial

**Why OpenAI:**
- ✅ $5 FREE credits for new users
- ✅ High quality proposals
- ✅ Well-known and reliable

**How to Get It:**

1. **Sign Up:**
   - Go to: https://platform.openai.com/signup
   - Create account with email
   - **Note:** May require phone verification

2. **Get Your API Key:**
   - Go to: https://platform.openai.com/api-keys
   - Click "Create new secret key"
   - Copy the key (starts with `sk-...`)

3. **Configure Extension:**
   ```javascript
   // In config.js:
   aiApiKey: "sk-YOUR-OPENAI-KEY",
   aiEndpoint: "https://api.openai.com/v1/chat/completions",
   aiModel: "gpt-4o-mini",  // Cheaper than gpt-4
   ```

4. **Cost After Free Credits:**
   - GPT-4o-mini: ~$0.002-0.005 per application
   - GPT-4: ~$0.01-0.02 per application

---

## 📊 Comparison Table

| Provider | Free Credits | Best For | Setup Difficulty | Quality |
|----------|-------------|----------|------------------|---------|
| **OpenRouter** | $5 | Best overall | ⭐ Easy | ⭐⭐⭐⭐⭐ |
| **Google Gemini** | FREE Forever | Unlimited free use | ⭐⭐ Moderate | ⭐⭐⭐⭐ |
| **Anthropic Claude** | $5 | Best quality | ⭐ Easy | ⭐⭐⭐⭐⭐ |
| **OpenAI GPT-4** | $5 | Well-known brand | ⭐⭐ Moderate | ⭐⭐⭐⭐⭐ |

---

## 🎯 My Recommendation

### For Beginners: **Google Gemini**
- 100% FREE forever
- No credit card needed
- 1,500 requests/day = plenty for freelancing
- Good quality proposals

### For Best Quality: **OpenRouter**
- $5 free gets you 500-1000 applications
- Easy to use (compatible with current code)
- Access to multiple models
- Cheap after free credits run out

---

## 💰 Cost Breakdown (After Free Credits)

With 5 applications per day:

| Service | Cost/App | Daily Cost | Monthly Cost |
|---------|----------|------------|--------------|
| Gemini | $0 | $0 | **$0** 🆓 |
| OpenRouter (Claude) | $0.005 | $0.025 | **$0.75** |
| OpenRouter (GPT-4o-mini) | $0.002 | $0.01 | **$0.30** |
| Claude Direct | $0.007 | $0.035 | **$1.05** |
| GPT-4o-mini | $0.003 | $0.015 | **$0.45** |

**Reality Check:** If you get just ONE freelance job from these applications, it pays for months or years of API usage! 💰

---

## 🚀 Quick Start Guide

### Fastest Setup (5 minutes):

1. **Go to OpenRouter:** https://openrouter.ai/
2. **Sign up** (no credit card needed)
3. **Get API key:** https://openrouter.ai/keys
4. **Copy this into config.js:**
   ```javascript
   aiApiKey: "sk-or-v1-YOUR-KEY-HERE",  // ← Paste your key
   aiEndpoint: "https://openrouter.ai/api/v1/chat/completions",
   aiModel: "anthropic/claude-3.5-sonnet",
   ```
5. **Done!** You have $5 free credits (~500-1000 applications)

---

## 🔧 How to Update config.js

Open `config.js` and find this section:

```javascript
// ===== AI CONFIGURATION =====
// If using Claude/Anthropic API
aiApiKey: "your-api-key-here",  // ← REPLACE THIS
aiEndpoint: "https://api.anthropic.com/v1/messages",
aiModel: "claude-sonnet-4-20250514",
```

**Replace with your chosen service:**

### For OpenRouter:
```javascript
aiApiKey: "sk-or-v1-xxxxxxxxxxxx",  // Your OpenRouter key
aiEndpoint: "https://openrouter.ai/api/v1/chat/completions",
aiModel: "anthropic/claude-3.5-sonnet",
```

### For Google Gemini:
```javascript
aiApiKey: "AIzaSyxxxxxxxxxx",  // Your Gemini key
aiEndpoint: "https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent",
aiModel: "gemini-1.5-flash",
```

### For OpenAI:
```javascript
aiApiKey: "sk-xxxxxxxxxxxx",  // Your OpenAI key
aiEndpoint: "https://api.openai.com/v1/chat/completions",
aiModel: "gpt-4o-mini",
```

---

## ⚠️ Important Security Notes

1. **Never share your API key publicly**
   - Don't commit to GitHub
   - Don't post in forums
   - Keep it secret!

2. **Set spending limits** (if available)
   - OpenAI/Anthropic allow usage limits
   - Prevents accidental overspending

3. **Monitor usage**
   - Check your dashboard weekly
   - Track how many credits you're using

---

## 🆘 Troubleshooting

### "API Key Invalid" Error
- Double-check you copied the full key
- Make sure no extra spaces
- Verify key is active in provider dashboard

### "Rate Limit Exceeded"
- You're making requests too fast
- Extension already has rate limiting built-in
- Check your provider's limits

### "Insufficient Credits"
- Free trial ended
- Add payment method (usually just $5-10 is plenty)
- Or switch to Google Gemini (free forever)

---

## 🎓 Final Tips

1. **Start with Google Gemini** if you want completely free
2. **Use OpenRouter** for best balance of quality and cost
3. **Monitor your usage** in the provider dashboard
4. **One successful job pays for months** of API costs
5. **Quality over quantity** - don't worry about costs too much

---

## 📞 Need Help?

- **OpenRouter Docs:** https://openrouter.ai/docs
- **Gemini Docs:** https://ai.google.dev/docs
- **Anthropic Docs:** https://docs.anthropic.com/
- **OpenAI Docs:** https://platform.openai.com/docs

---

**Bottom Line:** You can start using this extension TODAY for FREE with Google Gemini, or get $5 free credits from OpenRouter/Claude/OpenAI that will last for 500-1000 applications! 🚀
