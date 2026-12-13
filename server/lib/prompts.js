/**
 * The general (no-CV) technical interview questions were first seeded with wording that
 * assumed a CV ("the project on your CV"), which makes no sense after a candidate skips
 * the CV. seed.js now has CV-free wording; this maps the old stored text to the new text
 * wherever a prompt is sent out, so existing databases need no migration.
 */
const REWORDED = new Map([
  ['Walk through the project on your CV that best demonstrates your technical ownership. Explain the architecture, your contribution, and one trade-off you made.',
    'Walk through a project you have built that best shows your technical ownership. Explain the architecture, your own contribution, and one trade-off you made.'],
  ['Choose one technology listed on your CV and explain how you used it in production or a realistic project. What limitation did you encounter?',
    'Choose one technology you have worked with and explain how you used it in production or a realistic project. What limitation did you run into?'],
  ['Describe a difficult bug or production issue related to your CV experience. How did you isolate the cause, verify the fix, and prevent recurrence?',
    'Describe a difficult bug or production issue you have dealt with. How did you isolate the cause, verify the fix, and prevent it from happening again?'],
  ['Take a system or application from your CV and explain how you would scale it for ten times the current traffic while keeping it reliable.',
    'Take a system or application you have built and explain how you would scale it to ten times the traffic while keeping it reliable.'],
  ['Tell us about a technical decision from your CV that you would make differently today. What did you learn?',
    'Tell us about a technical decision from a past project that you would make differently today. What did you learn?'],
]);

export const promptText = (prompt) => (typeof prompt === 'string' ? REWORDED.get(prompt) ?? prompt : prompt);
export const REWORDED_PROMPTS = REWORDED;
