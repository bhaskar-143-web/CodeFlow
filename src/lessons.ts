import { foundationLessons } from './lessonsData/foundations';
import { collectionsAndLoopsLessons } from './lessonsData/collectionsAndLoops';
import { advancedAndFullStackLessons } from './lessonsData/advancedAndFullStack';
import { moreCoreAndLoopsLessons } from './lessonsData/moreCoreAndLoops';
import { moreAdvancedAndFullStackLessons } from './lessonsData/moreAdvancedAndFullStack';

export type Lesson = {
  id: string;
  concept: string;
  subtopic: string;
  title: string;
  goal: string;
  logic: string;
  question: string;
  code: string;
  input?: string;
};

const baseLessons: Lesson[] = [
  ...foundationLessons,
  ...collectionsAndLoopsLessons,
  ...advancedAndFullStackLessons,
];

export const concepts = [...new Set(baseLessons.map(lesson => lesson.concept))];

const conceptRank = new Map(concepts.map((name, index) => [name, index]));

// Group every expansion example cleanly under its topic (01 → 25) while keeping base order intact.
export const lessons: Lesson[] = [
  ...baseLessons,
  ...moreCoreAndLoopsLessons,
  ...moreAdvancedAndFullStackLessons,
].sort((a, b) => (conceptRank.get(a.concept) ?? 999) - (conceptRank.get(b.concept) ?? 999));
