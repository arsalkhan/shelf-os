import { SHELF_AREAS } from './settings';

const KEYWORDS = {
  S: ['allah', 'faith', 'maghrib', 'meditat', 'pray', 'quran', 'spiritual', 'worship'],
  H: ['exercise', 'food', 'gym', 'health', 'run', 'sleep', 'strength', 'swim', 'weight', 'workout'],
  E: ['book', 'entertain', 'film', 'game', 'hobby', 'movie', 'music', 'play', 'show'],
  L: ['call', 'children', 'dinner', 'family', 'friend', 'kids', 'love', 'parent', 'relationship'],
  F: ['business', 'career', 'case study', 'client', 'finance', 'income', 'interview', 'marketing', 'money', 'portfolio', 'proposal', 'sales', 'work'],
};

export function getTaskShelfArea(task) {
  const labels = (task?.labels || []).map((label) => String(label).toLowerCase());
  const labeledArea = SHELF_AREAS.find((area) => labels.includes(area.label.toLowerCase()));
  if (labeledArea) return labeledArea;

  const content = String(task?.content || '').toLowerCase();
  const inferredCode = Object.entries(KEYWORDS).find(([, words]) => (
    words.some((word) => content.includes(word))
  ))?.[0] || 'F';
  return SHELF_AREAS.find((area) => area.code === inferredCode) || SHELF_AREAS[4];
}

export function labelsForShelfArea(labels, areaCode) {
  const shelfLabels = new Set(SHELF_AREAS.map((area) => area.label.toLowerCase()));
  const preserved = (labels || []).filter((label) => !shelfLabels.has(String(label).toLowerCase()));
  const selected = SHELF_AREAS.find((area) => area.code === areaCode);
  return selected ? [...preserved, selected.label] : preserved;
}
