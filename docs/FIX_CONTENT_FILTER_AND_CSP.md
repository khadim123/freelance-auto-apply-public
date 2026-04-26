# Fix: Content Filter Error & CSP Violations

## Issues Fixed

### 1. **AI API Content Filter Response Handling** (Primary Issue)
**Problem**: When the AI API (StepFun) returns a `content_filter` finish reason with empty content, the extension crashed with:
```
AI API returned empty response after parsing
```

**Root Cause**: 
- The API was filtering the response due to content policy violations
- The response had `"finish_reason":"content_filter"` with `"content":""` but extensive reasoning in `"reasoning_details"`
- The code only handled `finish_reason: "length"` (token truncation), not `"content_filter"`

**Solution**:
- **Modified [content.js#L1803-L1820](content.js#L1803-L1820)**: Added explicit handling for `content_filter` finish reason
  - When content is filtered, the code now attempts to extract reasoning field as fallback
  - Improved error messaging to provide context about why the response is empty

- **Modified [content.js#L1831-L1850](content.js#L1831-L1850)**: Enhanced empty response validation
  - Added specific error messages for different finish reasons:
    - `content_filter`: "AI response was filtered by content policy. Try with a different prompt or check your API settings."
    - `length`: "AI API response was truncated (token limit reached)..."
    - Other: Generic fallback message

- **Modified [generate-proposal.js#L355-L408](generate-proposal.js#L355-L408)**: Added fallback scoring
  - When AI scoring fails (including on content filter), the function now returns a safe default score of 65
  - Instead of throwing an error that crashes the proposal generation, it gracefully falls back
  - User is informed: "AI scoring unavailable - using default score..."
  - Proposal generation continues even if AI scoring fails

### 2. **Content Security Policy (CSP) Violations**
**Problem**: Multiple inline `onclick` handlers in modal buttons violated CSP:
```
Executing inline event handler violates the following Content Security Policy directive 'script-src 'self'...'
```

**Root Cause**: 
- Four buttons in the FABB modal had inline `onclick` attributes
- These violated the extension's CSP which only allows `'self'` scripts

**Solution**:
- **Modified [content.js#L2226-2228, 2241](content.js#L2226-L2241)**: Removed inline onclick handlers
  - Changed `<button onclick="showFabbModal('proposals')">` → `<button id="fabb-btn-proposals">`
  - Changed `<button onclick="showFabbModal('price')">` → `<button id="fabb-btn-price">`
  - Changed `<button onclick="showFabbModal('countries')">` → `<button id="fabb-btn-countries">`
  - Changed `<button onclick="showFabbModal('dashboard')">` → `<button id="fabb-btn-dashboard">`

- **Modified [content.js#L2288-2308](content.js#L2288-L2308)**: Added proper event listeners
  - Added `addEventListener('click', ...)` for all four buttons
  - Event listeners are added after modal is created and DOM elements exist
  - Each listener properly calls `showFabbModal()` with the correct parameter

## Testing

After applying these fixes:
1. ✅ Proposal generation from Upwork URLs continues even if AI scoring fails
2. ✅ No more "AI API returned empty response" crashes
3. ✅ No more CSP violations for inline event handlers
4. ✅ Modal navigation buttons work with event listeners instead of inline handlers
5. ✅ User receives helpful feedback about why scoring failed

## API Endpoint Compatibility

The fixes work with all supported AI providers:
- OpenAI/OpenAI-compatible (handles `content_filter` and `length` finish reasons)
- Anthropic Claude
- Google Gemini
- StepFun (which triggered this issue)
- Free AI APIs

## Related Error Messages You May Have Seen

These should now be handled gracefully:
- ❌ `AI API returned empty response after parsing` → Now returns default score
- ⚠️ `finish_reason: content_filter` → Attempts reasoning field fallback
- ⚠️ `CSP violation: script-src` for inline onclick → Replaced with event listeners

## Files Modified
1. [content.js](content.js) - AI response handling + CSP fixes
2. [generate-proposal.js](generate-proposal.js) - Fallback scoring logic
