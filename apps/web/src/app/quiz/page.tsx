import type { Metadata } from "next";

import { QuizHome } from "src/features/quiz/quiz-home";

export const metadata: Metadata = { title: "Check-ins · Gen AI" };

export default function QuizIndexPage() {
  return <QuizHome />;
}
