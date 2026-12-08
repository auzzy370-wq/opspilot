// Browser port of src/lib/triage/rules.ts (the server's fallback triage engine).
(function () {
  const CATEGORY_RULES = {
    BILLING: [
      [/\b(invoice|billing|charged?|refund|payment|subscription|receipt|credit card|overcharged?|pricing)\b/gi, 2],
      [/\b(plan|upgrade|downgrade|renew(al)?)\b/gi, 1],
    ],
    TECHNICAL: [
      [/\b(error|bug|crash(es|ed)?|broken|not working|fails?|failure|500|timeout|outage|down|slow|exception)\b/gi, 2],
      [/\b(api|integration|webhook|sync|loading)\b/gi, 1],
    ],
    ACCOUNT: [
      [/\b(log ?in|sign ?in|password|locked out|2fa|mfa|account access|reset|verify|verification|sso)\b/gi, 2],
      [/\b(email address|profile|username)\b/gi, 1],
    ],
    FEATURE_REQUEST: [
      [/\b(feature request|would be (great|nice)|please add|suggestion|wish|roadmap|could you add)\b/gi, 3],
      [/\b(enhancement|improvement)\b/gi, 1],
    ],
  };
  const URGENT = /\b(urgent|asap|emergency|critical|immediately|production (is )?down|outage|can'?t access|locked out|data loss)\b/i;
  const HIGH = /\b(blocked|broken|not working|failing|error|crash|charged twice|overcharged)\b/i;
  const LOW = /\b(question|how do i|wondering|curious|feature request|suggestion)\b/i;

  const REPLIES = {
    BILLING: "Hi there,\n\nThanks for reaching out about your billing. I'm looking into the charges on your account now and will follow up with what I find, including any correction if one is needed.\n\nBest,\nSupport Team",
    TECHNICAL: "Hi there,\n\nSorry for the trouble. To help us reproduce this, could you share the steps you took, any error message you saw, and roughly when it happened? We're investigating and will keep you posted.\n\nBest,\nSupport Team",
    ACCOUNT: "Hi there,\n\nThanks for contacting us about your account. For security, we may need to verify a few details before making changes. In the meantime, you can use the \"Forgot password\" link on the sign-in page to reset your password.\n\nBest,\nSupport Team",
    FEATURE_REQUEST: "Hi there,\n\nThank you for the suggestion! I've shared it with our product team. We can't promise a timeline, but customer feedback like yours directly shapes what we build next.\n\nBest,\nSupport Team",
    OTHER: "Hi there,\n\nThanks for getting in touch. We've received your message and a member of our team will get back to you shortly.\n\nBest,\nSupport Team",
  };

  function classifyCategory(text) {
    const scores = Object.entries(CATEGORY_RULES).map(([category, rules]) => ({
      category,
      score: rules.reduce((sum, [re, w]) => sum + ((text.match(re) || []).length * w), 0),
    })).sort((a, b) => b.score - a.score);
    if (scores[0].score === 0) return { category: "OTHER", score: 0, runnerUp: 0 };
    return { category: scores[0].category, score: scores[0].score, runnerUp: scores[1].score };
  }

  function classifyPriority(text, category) {
    if (URGENT.test(text)) return "URGENT";
    if (HIGH.test(text)) return "HIGH";
    if (LOW.test(text) || category === "FEATURE_REQUEST") return "LOW";
    return "MEDIUM";
  }

  function summarize(subject, body, max = 160) {
    const clean = body.replace(/\s+/g, " ").trim();
    const m = clean.match(/^.*?[.!?](\s|$)/);
    const first = m ? m[0].trim() : clean;
    const base = first.length >= 20 ? first : clean || subject;
    return base.length > max ? base.slice(0, max - 1).trimEnd() + "…" : base;
  }

  window.rulesTriage = function (subject, body) {
    const text = subject + "\n" + body;
    const { category, score, runnerUp } = classifyCategory(text);
    const priority = classifyPriority(text, category);
    const confidence = score === 0 ? 0.3 : Math.min(0.85, 0.45 + 0.1 * score + 0.05 * (score - runnerUp));
    return { category, priority, summary: summarize(subject, body), suggestedReply: REPLIES[category], confidence: Math.round(confidence * 100) / 100 };
  };
})();
