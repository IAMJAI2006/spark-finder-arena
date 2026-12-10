// The seven industries from the original Spark Finder career planet.
export const INDUSTRIES = {
  aerospace: { name: 'Engineering', icon: '🚀', color: '#f0a46e' },
  medicine: { name: 'Medicine', icon: '🩺', color: '#f08c86' },
  health: { name: 'Health', icon: '🌱', color: '#9fd08f' },
  civil: { name: 'Civil engineering', icon: '🌉', color: '#e9c46a' },
  finance: { name: 'Finance', icon: '💰', color: '#a4b8ef' },
  service: { name: 'Civil service', icon: '🚒', color: '#b5cba9' },
  education: { name: 'Education', icon: '📚', color: '#c3a6ff' },
};
export const industry = (id) => INDUSTRIES[id] ?? { name: 'Careers', icon: '✨', color: '#e9f587' };

// Explorer avatars. Some unlock as players level up.
export const AVATARS = [
  { emoji: '🧑‍🚀', level: 1 }, { emoji: '👩‍🔬', level: 1 }, { emoji: '🧑‍⚕️', level: 1 }, { emoji: '👷', level: 1 },
  { emoji: '🧑‍🏫', level: 1 }, { emoji: '🧑‍🚒', level: 1 }, { emoji: '🧑‍💻', level: 1 }, { emoji: '🧑‍🎨', level: 1 },
  { emoji: '🦸', level: 3 }, { emoji: '🤖', level: 4 }, { emoji: '🦊', level: 5 }, { emoji: '🐉', level: 7 },
];
export const COLORS = ['#e9f587', '#8ddfaa', '#ffd260', '#ff98c2', '#ae9bff', '#7fd3f7'];

export const OPTION_STYLES = [
  { shape: '▲', color: '#f2675a', label: 'A' },
  { shape: '◆', color: '#3f9be8', label: 'B' },
  { shape: '●', color: '#e5a91a', label: 'C' },
  { shape: '■', color: '#2fae6f', label: 'D' },
];

export const KIND_LABELS = { quiz: 'Career challenge', career: 'Guess the career', skill: 'Skill match', ai: '✨ AI Spark Riddle' };

/** Level n starts at 40·(n−1)² XP. */
export function levelInfo(xp = 0) {
  const level = Math.floor(Math.sqrt(xp / 40)) + 1;
  const start = 40 * (level - 1) ** 2;
  const next = 40 * level ** 2;
  return { level, progress: (xp - start) / (next - start), toNext: next - xp };
}
