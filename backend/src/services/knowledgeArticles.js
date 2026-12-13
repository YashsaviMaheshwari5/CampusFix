export const knowledgeArticles = [
  { id: 'maintenance-report', title: 'Report a maintenance issue', category: 'Maintenance', url: '/knowledge#maintenance-report', content: 'Give the campus team enough information to find and repair the issue. Include the building and room number, describe what is broken and when it started, and attach a clear photo when useful.' },
  { id: 'campus-wifi', title: 'Troubleshoot campus Wi-Fi', category: 'Internet', url: '/knowledge#campus-wifi', content: 'Try basic network checks before reporting a campus connectivity problem. Confirm Wi-Fi is enabled, reconnect to the official campus network, and include your building and approximate time in your report.' },
  { id: 'shared-spaces', title: 'Keep shared spaces clean', category: 'Cleanliness', url: '/knowledge#shared-spaces', content: 'Report cleanliness issues with a precise location so facilities staff can respond. Choose the correct building or common area, describe the cleanup needed, and use High priority only for urgent health concerns.' },
  { id: 'power-issue', title: 'Report a power issue', category: 'Electricity', url: '/knowledge#power-issue', content: 'Electrical faults can be hazardous. Keep a safe distance and report them promptly. Do not touch exposed wiring. State whether power is out for one room or a wider area, and mention visible sparks, smoke, or burning smells as urgent.' },
  { id: 'campusfix-tips', title: 'CampusFix complaint tips', category: 'CampusFix', url: '/knowledge#campusfix-tips', content: 'A clear complaint helps the right campus team understand and resolve the issue. Use a short, specific title, select the closest matching category, and track progress from your dashboard.' },
];

const tokenize = (value) => value.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || [];
export function retrieveKnowledge(question) {
  const terms = new Set(tokenize(question));
  const matches = knowledgeArticles.map((article) => {
    const words = tokenize(`${article.title} ${article.category} ${article.content}`);
    const score = words.reduce((sum, word) => sum + (terms.has(word) ? 1 : 0), 0);
    return { article, score };
  }).filter((item) => item.score > 0).sort((a, b) => b.score - a.score).slice(0, 3);
  if (!matches.length) return [];
  const bestScore = matches[0].score;
  return matches.filter(({ score }) => score >= Math.max(1, Math.ceil(bestScore * 0.35))).map(({ article }) => article);
}
